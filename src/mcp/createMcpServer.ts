import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveCameraView } from '../show/CameraState';
import { getPyroLabCatalog } from '../show/FireworkCatalog';
import { resolveProjectBurstDepth } from '../show/BurstDepth';
import {
  resolveLayerLaunchDepth,
  resolveProjectLaunchDepth,
} from '../show/LaunchDepth';
import {
  ChoreographyPatternSpec,
  ChoreographyValidationError,
  applyChoreographyToStore,
  defaultLayerNameForPattern,
} from '../show/ShowChoreography';
import { diagnoseShow, inspectShow } from '../show/ShowDiagnostics';
import { readFwFileFromDisk, saveFwFileToDisk } from './FwFileAccess';
import { LiveBridgeServer } from './LiveBridgeServer';
import {
  McpDomainError,
  formatMcpErrorResult,
  formatMcpJsonResult,
} from './McpError';
import { McpShowSession, validateLaunchDepthCmOrThrow } from './ShowSession';
import {
  BatchStepResult,
  CUE_DETAIL_CANONICAL_FIELDS,
  ResponseMode,
  batchResultEnvelope,
  compactCueTable,
  summarizeWriteResult,
} from './ToolSummarizers';

/** Feature 024 — padrão `summary`; `full` restaura o payload integral antigo. */
function resolveResponseMode(args: { responseMode?: string }): ResponseMode {
  return args.responseMode === 'full' ? 'full' : 'summary';
}

export interface CreatePyroLabMcpServerOptions {
  session?: McpShowSession;
  liveBridge?: LiveBridgeServer;
}

export interface PyroLabMcpServerContext {
  server: McpServer;
  session: McpShowSession;
  liveBridge: LiveBridgeServer;
}

export function createPyroLabMcpServer(
  options: CreatePyroLabMcpServerOptions = {}
): PyroLabMcpServerContext {
  const session = options.session ?? new McpShowSession();
  const liveBridge = options.liveBridge ?? new LiveBridgeServer(session);

  const server = new McpServer({
    name: 'pyrolab-mcp',
    version: '0.1.0',
  });

  // =========================================================================
  // Feature 024 — dispatcher interno (research.md R2): cada tool expõe um
  // invocador puro `async (args) => data`; o registro apenas o embrulha com
  // try/catch + formatação. `batch_execute` reutiliza os mesmos invocadores.
  // =========================================================================
  const toolInvokers = new Map<string, (args: any) => Promise<unknown>>();

  function registerWrappedTool(
    name: string,
    // O SDK sobrecarrega registerTool com generics de zod; a tipagem estrita
    // vive nos call sites originais (inputSchema zod), não neste embrulho.
    spec: any,
    invoke: (...args: any[]) => unknown
  ): void {
    toolInvokers.set(name, invoke as (args: any) => Promise<unknown>);
    server.registerTool(
      name,
      spec,
      (async (args: any) => {
        try {
          return formatMcpJsonResult(await invoke(args));
        } catch (err) {
          return formatMcpErrorResult(err);
        }
      }) as any
    );
  }

  // =========================================================================
  // Resources (Read-Only)
  // =========================================================================

  server.registerResource(
    'pyrolab-catalog',
    'pyrolab://catalog',
    {
      title: 'Catálogo Pirotécnico do PyroLab',
      description:
        'Catálogo completo dos 17 tipos de fogos, 11 paletas de cor, perfis de tempo, limites de coordenadas e orientações coreográficas do PyroLab.',
      mimeType: 'application/json',
    },
    async () => ({
      contents: [
        {
          uri: 'pyrolab://catalog',
          mimeType: 'application/json',
          text: JSON.stringify(getPyroLabCatalog(), null, 2),
        },
      ],
    })
  );

  server.registerResource(
    'pyrolab-current-show',
    'pyrolab://show/current',
    {
      title: 'Show Atual do PyroLab',
      description:
        'Resumo atualizado do rascunho de show pirotécnico atualmente ativo na sessão MCP.',
      mimeType: 'application/json',
    },
    async () => ({
      contents: [
        {
          uri: 'pyrolab://show/current',
          mimeType: 'application/json',
          text: JSON.stringify(
            inspectShow(session.getProject(), {
              sourceFilePath: session.lastSavedPath,
              isDirty: session.isDirty(),
              audioBlobs: session.store.getAudioBlobs(),
            }),
            null,
            2
          ),
        },
      ],
    })
  );

  // =========================================================================
  // Guided Workflow Prompt
  // =========================================================================

  server.registerPrompt(
    'create_custom_fireworks_show',
    {
      title: 'Criar Show Pirotécnico Personalizado no PyroLab',
      description:
        'Fluxo guiado para projetar, compor, diagnosticar e salvar um show de fogos personalizado no PyroLab.',
      argsSchema: {
        theme: z
          .string()
          .describe('Tema ou narrativa do show (ex.: "Ano Novo Dourado e Azul")'),
        durationSec: z
          .string()
          .optional()
          .describe('Duração aproximada em segundos (ex.: "45")'),
        colors: z
          .string()
          .optional()
          .describe('Cores desejadas (ex.: "gold, copper, silver")'),
        mood: z
          .string()
          .optional()
          .describe('Clima/ritmo desejado (ex.: "abertura intensa, meio calmo em câmera lenta, finale épico")'),
      },
    },
    async ({ theme, durationSec, colors, mood }) => {
      const targetDuration = durationSec ? `${durationSec}s` : '45s';
      const colorText = colors ? `Paleta preferencial: ${colors}.` : '';
      const moodText = mood ? `Clima/ritmo: ${mood}.` : '';

      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Crie um show pirotécnico personalizado no PyroLab com o tema "${theme}" e duração aproximada de ${targetDuration}.`,
                colorText,
                moodText,
                '',
                'Siga este fluxo recomendado:',
                '1. Consulte get_pyrolab_catalog para conferir os 17 tipos de fogos, 11 paletas de cor, tempos de subida e limites do céu.',
                '2. Crie o projeto com create_show definindo título, duração, cenário ("black" ou "night-beach"), launchDepthCm opcional (escala 1:10 em cm: 250..100000) e camadas temáticas claras (ex.: Abertura, Ato Principal, Respiro, Gran Finale).',
                '3. Componha os atos combinando compose_choreography (salvo, fan, wave, symmetric_pair, rhythm, finale — podendo definir layerLaunchDepthCm por ato para múltiplos planos de profundidade!) e add_cues (usando burstTime para explosões sincronizadas — em shows musicais, defina sincronizado = som da explosão junto com o momento exato da batida no Play Show, posicionando burstTime ≈ t_batida - 0.116s em camadas distantes para compensar ACOUSTIC_MAX_DELAY + quantização/ataque — e customAfterglowSec para efeitos dramáticos em câmera lenta).',
                '4. Execute inspect_show e diagnose_show para revisar equilíbrio horizontal, lacunas, acúmulos e silêncio final; ajuste o que melhorar a coreografia.',
                '5. Se o usuário estiver com a aba conectada ao vivo, use sync_to_browser; para salvar em arquivo .fw (leve) ou .fwc (completo, preserva músicas), SEMPRE pergunte primeiro em qual pasta/nome e qual formato o usuário deseja antes de chamar save_fw_show.',
              ]
                .filter((line) => line !== undefined)
                .join('\n'),
            },
          },
        ],
      };
    }
  );

  // =========================================================================
  // Group A — Catalog & Reference
  // =========================================================================

  registerWrappedTool(
    'get_pyrolab_catalog',
    {
      title: 'Consultar Catálogo do PyroLab',
      description:
        'Retorna todos os 17 tipos de fogos, 11 paletas de cor, cenários 3D disponíveis (black, night-beach), limites da câmera 3D (x, y, z, yawDeg, pitchDeg), limites e marcos de profundidade de disparo em cm na escala 1:10 (250..100000 cm, incluindo horizonte e curvatura da Terra), limites de profundidade de explosão (burstDepthRange: 250..100000 cm na mesma escala 1:10; automático = explosão no plano de partida efetivo) e de escala manual de explosão por fogo (explosionScaleRange: 25..400%, padrão 100%), perfis de tempo padrão (subida e pós-explosão), sistema de coordenadas do céu (x: 0.04..0.96, y: 0.06..0.82), limites de trajetória/balanço (launchX, launchAngleDeg -60..60, swayIntensity 0..1) e recomendações coreográficas.',
      inputSchema: {},
    },
    async () => getPyroLabCatalog()
  );

  // =========================================================================
  // Group B — Show Lifecycle & .fw Files
  // =========================================================================

  const cameraPatchSchema = z.object({
    x: z.number().optional().describe('Posição lateral X (-180..180, padrão 0)'),
    y: z.number().optional().describe('Altura Y (0.2..110, padrão 17; acima da areia/mar em night-beach)'),
    z: z.number().optional().describe('Profundidade Z (-140..180, padrão 66; negativo avança sobre o mar)'),
    yawDeg: z.number().optional().describe('Giro horizontal em graus (-180..180, padrão 0° olhando para o mar)'),
    pitchDeg: z.number().optional().describe('Inclinação vertical em graus (-82..82, padrão 21°)'),
  });

  registerWrappedTool(
    'create_show',
    {
      title: 'Criar Novo Show',
      description:
        'Inicia um novo show em branco no rascunho ativo da sessão MCP, com título, duração (5..3600s), cenário 3D, enquadramento de câmera, configurações globais e camadas temáticas iniciais opcionais.',
      inputSchema: {
        title: z.string().optional().describe('Título do show (1..120 caracteres, padrão "Novo Show")'),
        durationSec: z.number().optional().describe('Duração total do show em segundos (5..3600, padrão 30)'),
        settings: z
          .object({
            waterEnabled: z.boolean().optional(),
            loopShow: z.boolean().optional(),
            muted: z.boolean().optional(),
            scenario: z
              .string()
              .optional()
              .describe('Cenário 3D do show: "black" (padrão) ou "night-beach"'),
            camera: cameraPatchSchema
              .optional()
              .describe('Enquadramento personalizado da câmera 3D (opcional)'),
            launchDepthCm: z
              .number()
              .optional()
              .describe(
                'Profundidade padrão de disparo do projeto em cm na escala 1:10 (250..100000; 1 cm = 10 cm no cenário 3D; omitir = automático do cenário)'
              ),
            burstDepthCm: z
              .number()
              .optional()
              .describe(
                'Profundidade padrão de explosão do projeto em cm na escala 1:10 (250..100000); omitir = automático (explosão no plano de partida efetivo)'
              ),
            hideAscentVisuals: z
              .boolean()
              .optional()
              .describe(
                'Suprime TODOS os efeitos visuais da subida dos foguetes (corpo/rastro, fumaça, clarão de disparo e luz dinâmica); a simulação e as explosões permanecem intactas; omitir = false (comportamento clássico)'
              ),
            muteLaunchAudio: z
              .boolean()
              .optional()
              .describe(
                'Silencia APENAS o áudio de subida/morteiro dos lançamentos (explosões e jato contínuo do Mine intactos); omitir = false (comportamento clássico)'
              ),
            muteBurstAudio: z
              .boolean()
              .optional()
              .describe(
                'Silencia APENAS o som das explosões dos fogos (estouro, salute, mina, crossette e crackling; áudio de subida e músicas intactos); omitir = false (comportamento clássico)'
              ),
            volumePct: z
              .number()
              .optional()
              .describe(
                'Nível persistente de volume do show em % (inteiro 0..100, padrão 100); fora da faixa ou não inteiro é recusado com erro acionável'
              ),
          })
          .optional()
          .describe('Configurações de apresentação (cenário, câmera 3D, profundidade de disparo/explosão, água/reflexo, loop, mudo, apresentação da subida)'),
        initialLayers: z
          .array(z.string())
          .optional()
          .describe('Nomes das camadas iniciais; cada camada nasce com 1 faixa "Faixa 1"'),
      },
    },
    async (args) => {

        const revision = session.createShow(args);
        const show = inspectShow(session.getProject(), {
          sourceFilePath: session.lastSavedPath,
          isDirty: session.isDirty(),
          audioBlobs: session.store.getAudioBlobs(),
        });
        return { revision, show };
      
    }
  );

  registerWrappedTool(
    'open_fw_show',
    {
      title: 'Abrir Show .fw/.fwc',
      description:
        'Lê um arquivo .fw ou .fwc (v1 a v12) existente no disco, valida extensão e integridade CRC-32, carrega no rascunho ativo preservando 100% do estado autoral (incluindo cenário 3D, câmera, profundidades de projeto/camadas, volume persistente, aba ativa, seleção múltipla e, quando presentes, os bytes de áudio do stash) e retorna o resumo completo. Arquivos .fwc são completos/autocontidos; .fw legados com áudio embutido também restauram o conteúdo.',
      inputSchema: {
        filePath: z.string().describe('Caminho completo ou relativo do arquivo .fw/.fwc existente'),
      },
    },
    async ({ filePath }) => {

        const loaded = await readFwFileFromDisk(filePath);
        const revision = session.loadProjectFromDisk(
          loaded.project,
          loaded.filePath,
          loaded.audioBlobs
        );
        const show = inspectShow(session.getProject(), {
          sourceFilePath: loaded.filePath,
          isDirty: session.isDirty(),
          audioBlobs: session.store.getAudioBlobs(),
        });
        return {
          revision,
          filePath: loaded.filePath,
          show,
        };
      
    }
  );

  registerWrappedTool(
    'save_fw_show',
    {
      title: 'Salvar Show em Arquivo .fw/.fwc',
      description:
        'Salva o rascunho ativo em um arquivo nativo .fw (LEVE — metadados sem bytes de áudio) ou .fwc (COMPLETO/autocontido — embute os bytes do stash quando o destino termina em .fwc), v12, com cenário 3D, câmera, profundidade de disparo e de explosão do projeto e por camada em cm 1:10, escala manual de explosão por fogo, seeds, cores livres, trajetória/balanço, volume persistente, aba ativa, seleção múltipla e áudio. REGRA OBRIGATÓRIA: Sempre pergunte ao usuário em qual pasta/nome salvar (e qual formato — .fw leve ou .fwc completo) antes de chamar esta ferramenta, caso o usuário ainda não tenha informado explicitamente. Não sobrescreve arquivos existentes a menos que overwrite=true seja confirmado explicitamente. Sobrescrever um .fw existente que contém áudio embutido exige confirmAudioDiscard=true (as músicas sairiam do arquivo — prefira destino .fwc); salvar .fwc com itens do stash sem conteúdo exige allowIncompleteAudio=true.',
      inputSchema: {
        filePath: z
          .string()
          .describe('Caminho explícito de destino terminando obrigatoriamente em ".fw" (leve) ou ".fwc" (completo, autocontido)'),
        overwrite: z
          .boolean()
          .optional()
          .describe('Padrão false. Só informe true após confirmação explícita do usuário para substituir arquivo existente.'),
        confirmAudioDiscard: z
          .boolean()
          .optional()
          .describe('Padrão false. Obrigatório true para sobrescrever um .fw existente QUE CONTENHA áudio embutido no formato leve (as músicas serão descartadas do arquivo; prefira salvar em .fwc).'),
        allowIncompleteAudio: z
          .boolean()
          .optional()
          .describe('Padrão false. Obrigatório true para gravar um .fwc quando há itens do stash sem conteúdo (pendentes); reimportar os originais é o recomendado.'),
      },
    },
    async ({ filePath, overwrite, confirmAudioDiscard, allowIncompleteAudio }) => {

        const saved = await saveFwFileToDisk(
          session.getProject(),
          filePath,
          Boolean(overwrite),
          session.store.getAudioBlobs(),
          {
            confirmAudioDiscard: Boolean(confirmAudioDiscard),
            allowIncompleteAudio: Boolean(allowIncompleteAudio),
          }
        );
        session.markSaved(saved.filePath);
        const project = session.getProject();
        return {
          filePath: saved.filePath,
          bytesWritten: saved.bytesWritten,
          revision: session.revision,
          title: project.title,
          cueCount: project.cues.length,
          durationSec: project.durationSec,
        };
      
    }
  );

  registerWrappedTool(
    'update_show_settings',
    {
      title: 'Atualizar Configurações do Show',
      description:
        'Atualiza título, duração total (5..3600s), cenário 3D ("black" ou "night-beach"), enquadramento de câmera 3D (ou null para redefinir), profundidade padrão de disparo em cm na escala 1:10 (250..100000 ou null para automático) e configurações globais (água/reflexo, loop, mudo) do show ativo.',
      inputSchema: {
        title: z.string().optional().describe('Novo título do show (1..120 caracteres)'),
        durationSec: z.number().optional().describe('Nova duração total em segundos (5..3600)'),
        waterEnabled: z.boolean().optional().describe('Ativa ou desativa o reflexo na água/horizonte (usado no cenário "black")'),
        loopShow: z.boolean().optional().describe('Ativa ou desativa o modo loop no Play Show'),
        muted: z.boolean().optional().describe('Ativa ou desativa o áudio mudo'),
        scenario: z
          .string()
          .optional()
          .describe('Cenário 3D do palco: "black" (Fundo Preto) ou "night-beach" (Praia à Noite)'),
        camera: cameraPatchSchema
          .nullable()
          .optional()
          .describe('Ajusta parcial ou totalmente a câmera 3D; informe null para restaurar o enquadramento padrão'),
        launchDepthCm: z
          .number()
          .nullable()
          .optional()
          .describe(
            'Profundidade padrão de disparo do projeto em cm na escala 1:10 (250..100000); informe null para voltar ao padrão automático do cenário'
          ),
        burstDepthCm: z
          .number()
          .nullable()
          .optional()
          .describe(
            'Profundidade padrão de explosão do projeto em cm na escala 1:10 (250..100000); informe null para voltar ao automático (explosão no plano de partida efetivo)'
          ),
        hideAscentVisuals: z
          .boolean()
          .optional()
          .describe(
            'Suprime TODOS os efeitos visuais da subida dos foguetes (corpo/rastro, fumaça, clarão de disparo e luz dinâmica); a simulação e as explosões permanecem intactas; false = comportamento clássico (aplica-se às próximas subidas sem reiniciar a reprodução)'
          ),
        muteLaunchAudio: z
          .boolean()
          .optional()
          .describe(
            'Silencia APENAS o áudio de subida/morteiro dos lançamentos (explosões e jato contínuo do Mine intactos); false = comportamento clássico'
          ),
        muteBurstAudio: z
          .boolean()
          .optional()
          .describe(
            'Silencia APENAS o som das explosões dos fogos (estouro, salute, mina, crossette e crackling; áudio de subida e músicas intactos); false = comportamento clássico'
          ),
        volumePct: z
          .number()
          .optional()
          .describe(
            'Novo nível persistente de volume do show em % (inteiro 0..100, padrão 100); fora da faixa ou não inteiro é recusado com erro acionável'
          ),
      },
    },
    async (args) => {

        const { revision, warnings } = session.updateSettings(args);
        const project = session.getProject();
        return {
          revision,
          title: project.title,
          durationSec: project.durationSec,
          settings: {
            ...project.settings,
            ...(project.settings.camera
              ? { camera: { ...project.settings.camera } }
              : {}),
          },
          cameraView: resolveCameraView(
            project.settings.camera,
            project.settings.scenario
          ),
          launchDepth: resolveProjectLaunchDepth(project.settings),
          burstDepth: resolveProjectBurstDepth(project.settings),
          ...(warnings.length > 0 ? { warnings } : {}),
        };
      
    }
  );

  // =========================================================================
  // Group C — Layer -> Track Hierarchy
  // =========================================================================

  registerWrappedTool(
    'manage_layer',
    {
      title: 'Gerenciar Camadas',
      description:
        'Cria, renomeia, alterna visibilidade/recolhimento, define profundidade própria de disparo (set_launch_depth) ou de explosão (set_burst_depth) em cm na escala 1:10 (ou null para herdar do projeto) ou remove camadas mantendo sempre no mínimo 1 camada no show.',
      inputSchema: {
        action: z
          .enum([
            'create',
            'rename',
            'set_visibility',
            'set_collapsed',
            'set_launch_depth',
            'set_burst_depth',
            'set_ascent',
            'remove',
          ])
          .describe('Operação a executar na camada'),
        layerId: z
          .string()
          .optional()
          .describe('ID da camada (obrigatório para rename, set_visibility, set_collapsed, set_launch_depth, set_burst_depth e remove)'),
        name: z
          .string()
          .optional()
          .describe('Nome da camada (1..40 caracteres; obrigatório em rename, opcional em create)'),
        kind: z
          .enum(['fireworks', 'audio'])
          .optional()
          .describe('Tipo da camada em create (padrão: "fireworks"; imutável após criação)'),
        visible: z
          .boolean()
          .optional()
          .describe('Visibilidade da camada (obrigatório em set_visibility, opcional em create)'),
        collapsed: z
          .boolean()
          .optional()
          .describe('Estado recolhido na timeline (obrigatório em set_collapsed, opcional em create)'),
        launchDepthCm: z
          .number()
          .nullable()
          .optional()
          .describe(
            'Profundidade própria da camada em cm na escala 1:10 (250..100000), ou null para herdar do projeto (obrigatório em set_launch_depth, opcional em create)'
          ),
        burstDepthCm: z
          .number()
          .nullable()
          .optional()
          .describe(
            'Profundidade própria de explosão da camada em cm na escala 1:10 (250..100000), ou null para herdar do projeto (obrigatório em set_burst_depth, opcional em create; exclusivo de camadas de fogos)'
          ),
        hideAscentVisuals: z
          .boolean()
          .nullable()
          .optional()
          .describe(
            'Decisão local da camada sobre os efeitos visuais da subida (true = esconder, false = mostrar); null ou omitido = herdar o projeto (em set_ascent exige ao menos um dos dois campos; exclusivo de camadas de fogos)'
          ),
        muteLaunchAudio: z
          .boolean()
          .nullable()
          .optional()
          .describe(
            'Decisão local da camada sobre o áudio de subida/morteiro (true = silenciar, false = audível); null ou omitido = herdar o projeto (exclusivo de camadas de fogos)'
          ),
        force: z
          .boolean()
          .optional()
          .describe('Obrigatório ser true para remover camada que contenha fogos'),
      },
    },
    async (args) => {

        if (args.action === 'create') {
          const result = session.manageLayer({
            action: 'create',
            name: args.name,
            kind: args.kind,
            visible: args.visible,
            collapsed: args.collapsed,
            launchDepthCm: args.launchDepthCm,
            burstDepthCm: args.burstDepthCm,
            hideAscentVisuals: args.hideAscentVisuals,
            muteLaunchAudio: args.muteLaunchAudio,
          });
          return result;
        }

        if (!args.layerId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `layerId é obrigatório para action "${args.action}".`
          );
        }

        if (args.action === 'rename') {
          if (!args.name) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'name é obrigatório para action "rename".'
            );
          }
          return session.manageLayer({
              action: 'rename',
              layerId: args.layerId,
              name: args.name,
            })
          ;
        }

        if (args.action === 'set_visibility') {
          if (args.visible === undefined) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'visible (boolean) é obrigatório para action "set_visibility".'
            );
          }
          return session.manageLayer({
              action: 'set_visibility',
              layerId: args.layerId,
              visible: args.visible,
            })
          ;
        }

        if (args.action === 'set_collapsed') {
          if (args.collapsed === undefined) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'collapsed (boolean) é obrigatório para action "set_collapsed".'
            );
          }
          return session.manageLayer({
              action: 'set_collapsed',
              layerId: args.layerId,
              collapsed: args.collapsed,
            })
          ;
        }

        if (args.action === 'set_launch_depth') {
          if (args.launchDepthCm === undefined) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'launchDepthCm (number em 250..100000 ou null para herdar) é obrigatório para action "set_launch_depth".'
            );
          }
          return session.manageLayer({
              action: 'set_launch_depth',
              layerId: args.layerId,
              launchDepthCm: args.launchDepthCm,
            })
          ;
        }

        if (args.action === 'set_burst_depth') {
          if (args.burstDepthCm === undefined) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'burstDepthCm (number em 250..100000 ou null para herdar) é obrigatório para action "set_burst_depth".'
            );
          }
          return session.manageLayer({
              action: 'set_burst_depth',
              layerId: args.layerId,
              burstDepthCm: args.burstDepthCm,
            })
          ;
        }

        if (args.action === 'set_ascent') {
          if (
            args.hideAscentVisuals === undefined &&
            args.muteLaunchAudio === undefined
          ) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'Informe ao menos um dentre hideAscentVisuals e muteLaunchAudio na action "set_ascent".',
              'Use true/false para fixar a decisão local ou null por campo para voltar a herdar.'
            );
          }
          return session.manageLayer({
              action: 'set_ascent',
              layerId: args.layerId,
              hideAscentVisuals: args.hideAscentVisuals,
              muteLaunchAudio: args.muteLaunchAudio,
            })
          ;
        }

        return session.manageLayer({
            action: 'remove',
            layerId: args.layerId,
            force: args.force,
          })
        ;
      
    }
  );

  registerWrappedTool(
    'duplicate_layer',
    {
      title: 'Duplicar Camada Inteira',
      description:
        'Duplica uma camada inteira (camada + faixas + cues) em uma única chamada atômica. A cópia entra imediatamente após a camada de origem na ordem canônica das abas, com ids regenerados e nome "<original> cópia" (sufixo numérico único em colisão). A camada de origem permanece intacta.',
      inputSchema: {
        layerId: z
          .string()
          .describe('ID da camada a duplicar (obrigatório)'),
      },
    },
    async ({ layerId }) => {

        return session.duplicateLayer(layerId);
      
    }
  );

  registerWrappedTool(
    'manage_track',
    {
      title: 'Gerenciar Faixas',
      description:
        'Cria, renomeia ou remove faixas dentro de uma camada mantendo sempre no mínimo 1 faixa por camada.',
      inputSchema: {
        action: z
          .enum(['create', 'rename', 'remove'])
          .describe('Operação a executar na faixa'),
        layerId: z
          .string()
          .optional()
          .describe('ID da camada pai (obrigatório para action "create")'),
        trackId: z
          .string()
          .optional()
          .describe('ID da faixa (obrigatório para action "rename" e "remove")'),
        name: z
          .string()
          .optional()
          .describe('Nome da faixa (1..40 caracteres; obrigatório em rename, opcional em create)'),
        force: z
          .boolean()
          .optional()
          .describe('Obrigatório ser true para remover faixa que contenha fogos'),
      },
    },
    async (args) => {

        if (args.action === 'create') {
          if (!args.layerId) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'layerId é obrigatório para action "create".'
            );
          }
          return session.manageTrack({
              action: 'create',
              layerId: args.layerId,
              name: args.name,
            })
          ;
        }

        if (!args.trackId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `trackId é obrigatório para action "${args.action}".`
          );
        }

        if (args.action === 'rename') {
          if (!args.name) {
            throw new McpDomainError(
              'INVALID_INPUT',
              'name é obrigatório para action "rename".'
            );
          }
          return session.manageTrack({
              action: 'rename',
              trackId: args.trackId,
              name: args.name,
            })
          ;
        }

        return session.manageTrack({
            action: 'remove',
            trackId: args.trackId,
            force: args.force,
          })
        ;
      
    }
  );

  // =========================================================================
  // Feature 016 — Audio stash & blocks (manage_audio, FR-015)
  // =========================================================================

  registerWrappedTool(
    'manage_audio',
    {
      title: 'Gerenciar Áudio (Stash e Blocos)',
      description:
        'Gerencia músicas e blocos de áudio do show. Stash: import_asset lê um arquivo do sistema de arquivos do servidor MCP — a duração é medida OFFLINE pelos parsers estruturais, o agente nunca a informa — e delete_asset remove itens em cascata (blocos referenciados somem na mesma entrada de undo). Em conflito de nome, onNameConflict espelha o diálogo da interface web: "copy" cria "<base> cópia N", "replace" troca o conteúdo mantendo o ID (trims clampados) e "reject" recusa citando o nome. Blocos (apenas em camadas de áudio, criadas via manage_layer action "create" kind "audio"): add_cue posiciona um bloco com ocupação exclusiva por faixa (sobreposição ⇒ TRACK_OVERLAP; contíguos aceitos), move_cue move com snap automático em bordas de blocos vizinhos e reporta {cue, moved, snapped, blocked} honestamente, resize_trim ajusta o trecho usado dentro do arquivo (piso MIN_AUDIO_BLOCK_SEC) e remove_cue exclui um bloco. Camadas de áudio não aceitam fogos — use manage_audio para conteúdo de áudio.',
      inputSchema: {
        action: z
          .enum([
            'import_asset',
            'delete_asset',
            'add_cue',
            'move_cue',
            'resize_trim',
            'remove_cue',
          ])
          .describe('Operação a executar no stash de áudio ou nos blocos'),
        filePath: z
          .string()
          .optional()
          .describe(
            'Caminho do arquivo de áudio no servidor MCP (obrigatório em import_asset). Formatos aceitos: MP3, WAV, OGG (+.opus), M4A (+.aac) e FLAC.'
          ),
        onNameConflict: z
          .enum(['copy', 'replace', 'reject'])
          .optional()
          .describe(
            'Política para nome já existente no stash (padrão "copy"): "copy" importa como "<base> cópia N", "replace" substitui o conteúdo mantendo o ID com trims clampados, "reject" recusa citando o nome.'
          ),
        assetId: z
          .string()
          .optional()
          .describe(
            'ID da música no stash (obrigatório em delete_asset e add_cue; descubra os IDs via inspect_show → audioAssets).'
          ),
        trackId: z
          .string()
          .optional()
          .describe(
            'ID da faixa de uma camada de áudio onde o bloco será criado (obrigatório em add_cue; descubra via inspect_show → layers → tracks).'
          ),
        startTime: z
          .number()
          .optional()
          .describe(
            'Início do bloco na timeline global em segundos (add_cue, padrão 0; negativo é clampado para 0).'
          ),
        trimStartSec: z
          .number()
          .optional()
          .describe(
            'Início do trecho usado DENTRO do arquivo de áudio em segundos (add_cue padrão 0; resize_trim obrigatório). Clampado a [0, duração do arquivo] com piso MIN_AUDIO_BLOCK_SEC.'
          ),
        trimEndSec: z
          .number()
          .optional()
          .describe(
            'Fim do trecho usado DENTRO do arquivo de áudio em segundos (add_cue padrão = duração total; resize_trim obrigatório). Clampado a [0, duração do arquivo] com piso MIN_AUDIO_BLOCK_SEC.'
          ),
        cueId: z
          .string()
          .optional()
          .describe(
            'ID do bloco de música (obrigatório em move_cue, resize_trim e remove_cue; descubra via inspect_show → audioCues).'
          ),
        targetTrackId: z
          .string()
          .optional()
          .describe(
            'ID da faixa de destino (obrigatório em move_cue; deve pertencer a uma camada de áudio — camadas de fogos recusam blocos de música).'
          ),
        desiredStartTime: z
          .number()
          .optional()
          .describe(
            'Horário desejado para o bloco na timeline global em segundos (obrigatório em move_cue). Se colidir com vizinhos, o snap encaixa em bordas livres quando possível; caso contrário blocked=true e o bloco permanece onde está.'
          ),
      },
    },
    async (args) => {

        const input =
          args.action === 'import_asset'
            ? {
                action: 'import_asset' as const,
                filePath: args.filePath ?? '',
                onNameConflict: args.onNameConflict,
              }
            : args.action === 'delete_asset'
              ? { action: 'delete_asset' as const, assetId: args.assetId ?? '' }
              : args.action === 'add_cue'
                ? {
                    action: 'add_cue' as const,
                    trackId: args.trackId ?? '',
                    assetId: args.assetId ?? '',
                    startTime: args.startTime,
                    trimStartSec: args.trimStartSec,
                    trimEndSec: args.trimEndSec,
                  }
                : args.action === 'move_cue'
                  ? {
                      action: 'move_cue' as const,
                      cueId: args.cueId ?? '',
                      targetTrackId: args.targetTrackId ?? '',
                      desiredStartTime: args.desiredStartTime,
                    }
                  : args.action === 'resize_trim'
                    ? {
                        action: 'resize_trim' as const,
                        cueId: args.cueId ?? '',
                        trimStartSec: args.trimStartSec,
                        trimEndSec: args.trimEndSec,
                      }
                    : { action: 'remove_cue' as const, cueId: args.cueId ?? '' };
        const result = await session.manageAudio(input);
        return result;
      
    }
  );

  // =========================================================================
  // Group D — Granular & Batch Cue Authoring
  // =========================================================================

  registerWrappedTool(
    'add_cues',
    {
      title: 'Adicionar Fogos (Unitário ou Lote)',
      description:
        'Adiciona 1..500 fogos alocando automaticamente faixas livres sem sobreposição na camada alvo. Aceita startTime ou burstTime (calcula startTime automaticamente para sincronizar o pico da explosão).',
      inputSchema: {
        layerId: z.string().optional().describe('ID da camada alvo (prioridade se informado)'),
        layerName: z
          .string()
          .optional()
          .describe('Nome da camada alvo (busca existente ou cria se createLayerIfMissing=true)'),
        createLayerIfMissing: z
          .boolean()
          .optional()
          .describe('Cria a camada automaticamente se layerName não existir (padrão true)'),
        cues: z
          .array(
            z.object({
              type: z
                .string()
                .describe('Um dos 17 tipos válidos do catálogo PyroLab (ex.: peony, willow, brocade, mine)'),
              colorPalette: z
                .string()
                .optional()
                .describe('Uma das 11 paletas válidas, incluindo "random" (espectro completo) e "custom" (exige customColorHex); padrão "authentic"'),
              customColorHex: z
                .string()
                .optional()
                .describe('Cor livre #rrggbb (usada quando colorPalette = "custom")'),
              seed: z
                .number()
                .int()
                .optional()
                .describe('Seed determinística opcional (1..999999); se omitida, é sorteada automaticamente'),
              startTime: z
                .number()
                .optional()
                .describe('Instante de lançamento em segundos (0..3600); obrigatório se burstTime não informado'),
              burstTime: z
                .number()
                .optional()
                .describe('Instante desejado da detonação em segundos (0..3600); ajusta startTime automaticamente. Para sincronia musical (som da explosão exatamente na batida no Play Show), use burstTime ≈ t_batida - 0.116s em camadas distantes.'),
              x: z.number().optional().describe('Coordenada X normalizada no céu (0.04..0.96)'),
              y: z.number().optional().describe('Coordenada Y normalizada no céu (0.06..0.82)'),
              customAscentSec: z
                .number()
                .optional()
                .describe('Duração customizada de subida (0.25..29.65s para foguetes; proibido > 0 para mine)'),
              customAfterglowSec: z
                .number()
                .optional()
                .describe('Duração customizada pós-explosão (0.35..30.0s; soma total 0.6..30.0s)'),
              launchX: z
                .number()
                .optional()
                .describe('Ponto de partida horizontal na base em [0.04..0.96] (fixo, ignora seed); omitir = automático pela seed. Ignorado com aviso em mine.'),
              launchAngleDeg: z
                .number()
                .optional()
                .describe('Ângulo de disparo em graus em relação à vertical [-60..60] (0 = vertical para cima; fixo, ignora seed); omitir = automático pela seed. Ignorado com aviso em mine.'),
              swayIntensity: z
                .number()
                .optional()
                .describe('Intensidade do balanço lateral na subida em [0..1] (0 = totalmente reto, 1 = máximo; fixo, ignora seed); omitir = automático pela seed. Ignorado com aviso em mine.'),
              explosionScalePct: z
                .number()
                .optional()
                .describe('Escala manual da explosão em % (inteiro 25..400, padrão 100; afeta apenas a detonação — subida e áudio inalterados); fora da faixa é recusado com erro acionável'),
              hideAscentVisuals: z
                .boolean()
                .nullable()
                .optional()
                .describe('Decisão local do fogo sobre os efeitos visuais da subida (true = esconder, false = mostrar); null ou omitido = herdar camada/projeto. Em mine: aceito e persistido sem efeito na simulação (warning não bloqueante).'),
              muteLaunchAudio: z
                .boolean()
                .nullable()
                .optional()
                .describe('Decisão local do fogo sobre o áudio de subida/morteiro (true = silenciar, false = audível); null ou omitido = herdar camada/projeto. Em mine: aceito e persistido sem efeito na simulação.'),
              trackId: z.string().optional().describe('Preferência opcional de faixa na camada (se omitido junto com layerId/layerName, usa automaticamente a primeira faixa livre da primeira camada visível)'),
            })
          )
          .describe('Lista de 1..500 fogos para inserir'),
        responseMode: z
          .enum(['summary', 'full'])
          .optional()
          .describe('Modo de resposta: "summary" (padrão) devolve envelope compacto WriteSummary; "full" devolve o payload integral (cues[], createdCount, warnings brutos)'),
      },
    },
    async (args) => {
      const result = session.addCues(args);
      if (resolveResponseMode(args) === 'full') return result;
      return summarizeWriteResult('add_cues', {
        revision: result.revision,
        affectedCount: result.createdCount,
        ids: result.cues.map((c) => c.id),
        context: { layerId: result.layerId },
        warnings: result.warnings ?? [],
      });
    }
  );

  registerWrappedTool(
    'update_cues',
    {
      title: 'Atualizar Fogos Seletivamente',
      description:
        'Atualiza atributos de fogos específicos por cueIds ou em lote por filtro (camada, janela temporal, tipo), preservando 100% dos fogos e atributos não tocados.',
      inputSchema: {
        cueIds: z.array(z.string()).optional().describe('Lista explícita de IDs de fogos a atualizar'),
        filter: z
          .object({
            layerId: z.string().optional(),
            fromSec: z.number().optional(),
            toSec: z.number().optional(),
            type: z.string().optional(),
          })
          .optional()
          .describe('Filtro alternativo quando cueIds não é informado'),
        patch: z
          .object({
            type: z.string().optional(),
            colorPalette: z.string().optional(),
            customColorHex: z.string().optional(),
            seed: z.number().int().optional(),
            startTime: z.number().optional(),
            burstTime: z.number().optional(),
            shiftTimeSec: z.number().optional(),
            x: z.number().optional(),
            y: z.number().optional(),
            customAscentSec: z.number().nullable().optional(),
            customAfterglowSec: z.number().nullable().optional(),
            launchX: z
              .number()
              .nullable()
              .optional()
              .describe('Ponto de partida na base [0.04..0.96] (fixo) ou null para voltar ao automático pela seed'),
            launchAngleDeg: z
              .number()
              .nullable()
              .optional()
              .describe('Ângulo de disparo [-60..60] graus (fixo) ou null para voltar ao automático pela seed'),
            swayIntensity: z
              .number()
              .nullable()
              .optional()
              .describe('Balanço lateral [0..1] (0 = reto; fixo) ou null para voltar ao automático pela seed'),
            explosionScalePct: z
              .number()
              .nullable()
              .optional()
              .describe('Escala manual da explosão em % (inteiro 25..400) ou null para restaurar o automático (100%); fora da faixa é recusado com erro acionável'),
            hideAscentVisuals: z
              .boolean()
              .nullable()
              .optional()
              .describe('Decisão local do fogo sobre os efeitos visuais da subida (true/false) ou null para voltar a herdar camada/projeto'),
            muteLaunchAudio: z
              .boolean()
              .nullable()
              .optional()
              .describe('Decisão local do fogo sobre o áudio de subida/morteiro (true/false) ou null para voltar a herdar camada/projeto'),
            targetLayerId: z.string().optional(),
          })
          // Feature 024 — opcional no schema: o modo `updates` não envia patch único;
          // a obrigatoriedade (patch OU updates) é validada no domínio com mensagem acionável.
          .optional()
          .describe('Campos a modificar nos fogos selecionados (use null em customAscentSec/customAfterglowSec/launchX/launchAngleDeg/swayIntensity/explosionScalePct para restaurar automático)'),
        updates: z
          .array(
            z.object({
              cueId: z.string().describe('ID do fogo a atualizar'),
              patch: z
                .object({
                  type: z.string().optional(),
                  colorPalette: z.string().optional(),
                  customColorHex: z.string().optional(),
                  seed: z.number().int().optional(),
                  startTime: z.number().optional(),
                  burstTime: z.number().optional(),
                  shiftTimeSec: z.number().optional(),
                  x: z.number().optional(),
                  y: z.number().optional(),
                  customAscentSec: z.number().nullable().optional(),
                  customAfterglowSec: z.number().nullable().optional(),
                  launchX: z.number().nullable().optional(),
                  launchAngleDeg: z.number().nullable().optional(),
                  swayIntensity: z.number().nullable().optional(),
                  explosionScalePct: z.number().nullable().optional(),
                  hideAscentVisuals: z.boolean().nullable().optional(),
                  muteLaunchAudio: z.boolean().nullable().optional(),
                  targetLayerId: z.string().optional(),
                })
                .describe('Campos a modificar neste fogo (mesmas regras do patch único)'),
            })
          )
          .optional()
          .describe('Lista heterogênea de 1..500 pares {cueId, patch} aplicados em uma única chamada atômica; não pode ser misturada com cueIds/filter/patch'),
        responseMode: z
          .enum(['summary', 'full'])
          .optional()
          .describe('Modo de resposta: "summary" (padrão) devolve envelope compacto WriteSummary; "full" devolve o payload integral (updatedCueIds, warnings brutos)'),
      },
    },
    async (args) => {
      const result = session.updateCues(args);
      if (resolveResponseMode(args) === 'full') return result;
      return summarizeWriteResult('update_cues', {
        revision: result.revision,
        affectedCount: result.updatedCount,
        ids: result.updatedCueIds,
        warnings: result.warnings ?? [],
      });
    }
  );

  registerWrappedTool(
    'remove_cues',
    {
      title: 'Remover Fogos',
      description:
        'Remove fogos específicos por cueIds ou por filtro (camada, janela temporal, tipo).',
      inputSchema: {
        cueIds: z.array(z.string()).optional().describe('IDs dos fogos a remover'),
        filter: z
          .object({
            layerId: z.string().optional(),
            fromSec: z.number().optional(),
            toSec: z.number().optional(),
            type: z.string().optional(),
          })
          .optional()
          .describe('Filtro alternativo de seleção'),
        responseMode: z
          .enum(['summary', 'full'])
          .optional()
          .describe('Modo de resposta: "summary" (padrão) devolve envelope compacto WriteSummary; "full" devolve o payload integral (removedCount, remainingCueCount)'),
      },
    },
    async (args) => {
      const result = session.removeCues(args);
      if (resolveResponseMode(args) === 'full') return result;
      return summarizeWriteResult('remove_cues', {
        revision: result.revision,
        affectedCount: result.removedCount,
      });
    }
  );

  // =========================================================================
  // Group E — High-Level Choreography Composers
  // =========================================================================

  registerWrappedTool(
    'compose_choreography',
    {
      title: 'Compor Padrão Coreográfico',
      description:
        'Gera e insere um padrão coreográfico completo (salvo, fan, wave, symmetric_pair, rhythm ou finale) com coordenadas balanceadas dentro do céu e alocação automática de faixas sem sobreposição.',
      inputSchema: {
        layerId: z.string().optional().describe('ID da camada alvo (opcional)'),
        layerName: z
          .string()
          .optional()
          .describe('Nome da camada alvo (criada automaticamente se não existir)'),
        pattern: z
          .enum(['salvo', 'fan', 'wave', 'symmetric_pair', 'rhythm', 'finale'])
          .describe('Padrão coreográfico a gerar'),
        count: z.number().int().optional().describe('Quantidade de fogos (salvo: 2..24, fan: 3..24, wave: 3..36)'),
        timeSec: z.number().optional().describe('Instante da salva (obrigatório em pattern="salvo")'),
        startTime: z.number().optional().describe('Instante inicial em segundos (fan, wave, symmetric_pair, rhythm, finale)'),
        durationSec: z.number().optional().describe('Duração do padrão em segundos (wave: 0.2..60, finale: 4..30)'),
        stepSec: z.number().optional().describe('Intervalo entre passos em segundos (fan: 0..3, symmetric_pair: 0..10)'),
        direction: z
          .enum([
            'outward',
            'inward',
            'simultaneous',
            'left-to-right',
            'right-to-left',
            'center-out',
          ])
          .optional()
          .describe('Direção (fan: outward/inward/simultaneous; wave: left-to-right/right-to-left/center-out)'),
        pairs: z.number().int().optional().describe('Quantidade de pares simétricos (symmetric_pair: 1..16)'),
        spreadX: z.number().optional().describe('Abertura horizontal a partir do centro 0.5 (symmetric_pair: 0.06..0.44)'),
        y: z.number().optional().describe('Altura base Y normalizada (symmetric_pair: 0.06..0.82)'),
        yStep: z.number().optional().describe('Incremento de altura Y por par (symmetric_pair)'),
        beats: z.number().int().optional().describe('Quantidade de batidas (rhythm: 2..64)'),
        bpm: z.number().optional().describe('Batidas por minuto (rhythm: 30..240)'),
        intervalSec: z.number().optional().describe('Intervalo fixo entre batidas (rhythm: 0.15..10)'),
        xPattern: z
          .enum(['alternate', 'sweep', 'center-spread', 'balanced'])
          .optional()
          .describe('Padrão horizontal para rhythm'),
        intensity: z
          .enum(['medium', 'high', 'epic'])
          .optional()
          .describe('Intensidade do gran finale'),
        includeGroundMines: z
          .boolean()
          .optional()
          .describe('Inclui minas de solo no gran finale (padrão true)'),
        types: z.array(z.string()).optional().describe('Lista de 1+ tipos de fogos para rotacionar'),
        colors: z.array(z.string()).describe('Lista de 1+ paletas químicas válidas'),
        xMin: z.number().optional().describe('Limite X mínimo (0.04..0.96)'),
        xMax: z.number().optional().describe('Limite X máximo (0.04..0.96)'),
        yMin: z.number().optional().describe('Limite Y mínimo (0.06..0.82)'),
        yMax: z.number().optional().describe('Limite Y máximo (0.06..0.82)'),
        yCenter: z.number().optional().describe('Altura Y no centro do leque (fan)'),
        yEdge: z.number().optional().describe('Altura Y nas pontas do leque (fan)'),
        yStart: z.number().optional().describe('Altura Y inicial da onda (wave)'),
        yEnd: z.number().optional().describe('Altura Y final da onda (wave)'),
        syncByBurstTime: z
          .boolean()
          .optional()
          .describe('Quando true (suportado em salvo, rhythm, wave, fan, symmetric_pair e finale), alinha o pico de explosão no instante alvo subtraindo o tempo de subida'),
        customAscentSec: z.number().optional().describe('Subida customizada opcional (s)'),
        customAfterglowSec: z.number().optional().describe('Pós-explosão customizada opcional (s)'),
        layerLaunchDepthCm: z
          .number()
          .nullable()
          .optional()
          .describe(
            'Profundidade própria opcional em cm (escala 1:10, 250..100000) aplicada à camada alvo, ou null para herdar do projeto'
          ),
        responseMode: z
          .enum(['summary', 'full'])
          .optional()
          .describe('Modo de resposta: "summary" (padrão) devolve envelope compacto WriteSummary; "full" devolve o payload integral (result, layerLaunchDepth)'),
      },
    },
    async (args) => {
      try {
        // args é validado pelo inputSchema zod antes deste callback; o switch
        // cobre todos os valores do enum (a inferência contextual se perdeu no
        // dispatcher any do registerWrappedTool).
        let spec!: ChoreographyPatternSpec;
        switch (args.pattern) {
          case 'salvo':
            if (args.count === undefined || args.timeSec === undefined || !args.types) {
              throw new McpDomainError(
                'INVALID_INPUT',
                'pattern="salvo" exige count, timeSec, types e colors.'
              );
            }
            spec = {
              pattern: 'salvo',
              count: args.count,
              timeSec: args.timeSec,
              syncByBurstTime: args.syncByBurstTime,
              types: args.types as ChoreographyPatternSpec extends { types: infer T } ? T : never,
              colors: args.colors as ChoreographyPatternSpec['colors'],
              xMin: args.xMin,
              xMax: args.xMax,
              yMin: args.yMin,
              yMax: args.yMax,
              customAscentSec: args.customAscentSec,
              customAfterglowSec: args.customAfterglowSec,
            };
            break;

          case 'fan':
            if (args.count === undefined || args.startTime === undefined || !args.types) {
              throw new McpDomainError(
                'INVALID_INPUT',
                'pattern="fan" exige count, startTime, types e colors.'
              );
            }
            if (
              args.direction !== undefined &&
              args.direction !== 'outward' &&
              args.direction !== 'inward' &&
              args.direction !== 'simultaneous'
            ) {
              throw new McpDomainError(
                'INVALID_INPUT',
                `direction inválida para fan: "${args.direction}". Use outward, inward ou simultaneous.`
              );
            }
            spec = {
              pattern: 'fan',
              count: args.count,
              startTime: args.startTime,
              stepSec: args.stepSec,
              direction: args.direction,
              syncByBurstTime: args.syncByBurstTime,
              types: args.types as never,
              colors: args.colors as never,
              xMin: args.xMin,
              xMax: args.xMax,
              yCenter: args.yCenter,
              yEdge: args.yEdge,
              customAscentSec: args.customAscentSec,
              customAfterglowSec: args.customAfterglowSec,
            };
            break;

          case 'wave':
            if (
              args.count === undefined ||
              args.startTime === undefined ||
              args.durationSec === undefined ||
              !args.types
            ) {
              throw new McpDomainError(
                'INVALID_INPUT',
                'pattern="wave" exige count, startTime, durationSec, types e colors.'
              );
            }
            if (
              args.direction !== undefined &&
              args.direction !== 'left-to-right' &&
              args.direction !== 'right-to-left' &&
              args.direction !== 'center-out'
            ) {
              throw new McpDomainError(
                'INVALID_INPUT',
                `direction inválida para wave: "${args.direction}". Use left-to-right, right-to-left ou center-out.`
              );
            }
            spec = {
              pattern: 'wave',
              count: args.count,
              startTime: args.startTime,
              durationSec: args.durationSec,
              direction: args.direction,
              syncByBurstTime: args.syncByBurstTime,
              types: args.types as never,
              colors: args.colors as never,
              xMin: args.xMin,
              xMax: args.xMax,
              yStart: args.yStart,
              yEnd: args.yEnd,
              customAscentSec: args.customAscentSec,
              customAfterglowSec: args.customAfterglowSec,
            };
            break;

          case 'symmetric_pair':
            if (args.pairs === undefined || args.startTime === undefined || !args.types) {
              throw new McpDomainError(
                'INVALID_INPUT',
                'pattern="symmetric_pair" exige pairs, startTime, types e colors.'
              );
            }
            spec = {
              pattern: 'symmetric_pair',
              pairs: args.pairs,
              startTime: args.startTime,
              stepSec: args.stepSec,
              spreadX: args.spreadX,
              y: args.y,
              yStep: args.yStep,
              syncByBurstTime: args.syncByBurstTime,
              types: args.types as never,
              colors: args.colors as never,
              customAscentSec: args.customAscentSec,
              customAfterglowSec: args.customAfterglowSec,
            };
            break;

          case 'rhythm':
            if (args.beats === undefined || args.startTime === undefined || !args.types) {
              throw new McpDomainError(
                'INVALID_INPUT',
                'pattern="rhythm" exige beats, startTime, types e colors.'
              );
            }
            spec = {
              pattern: 'rhythm',
              beats: args.beats,
              startTime: args.startTime,
              bpm: args.bpm,
              intervalSec: args.intervalSec,
              types: args.types as never,
              colors: args.colors as never,
              xPattern: args.xPattern,
              xMin: args.xMin,
              xMax: args.xMax,
              yMin: args.yMin,
              yMax: args.yMax,
              syncByBurstTime: args.syncByBurstTime,
              customAscentSec: args.customAscentSec,
              customAfterglowSec: args.customAfterglowSec,
            };
            break;

          case 'finale':
            if (args.startTime === undefined || args.durationSec === undefined) {
              throw new McpDomainError(
                'INVALID_INPUT',
                'pattern="finale" exige startTime, durationSec e colors.'
              );
            }
            spec = {
              pattern: 'finale',
              startTime: args.startTime,
              durationSec: args.durationSec,
              intensity: args.intensity,
              colors: args.colors as never,
              includeGroundMines: args.includeGroundMines,
              syncByBurstTime: args.syncByBurstTime,
            };
            break;
        }

        const validatedLayerDepth =
          args.layerLaunchDepthCm !== undefined && args.layerLaunchDepthCm !== null
            ? validateLaunchDepthCmOrThrow(args.layerLaunchDepthCm)
            : args.layerLaunchDepthCm;

        const layer = session.resolveTargetLayer(
          args.layerId,
          args.layerName ?? (args.layerId ? undefined : defaultLayerNameForPattern(args.pattern)),
          true
        );

        if (validatedLayerDepth !== undefined) {
          session.store.setLayerLaunchDepth(layer.id, validatedLayerDepth);
        }

        const result = applyChoreographyToStore(session.store, layer.id, spec);
        const revision = session.bumpRevision('mcp');
        const updatedLayer = session.store.getLayerById(layer.id);
        const fullPayload = {
          revision,
          result,
          layerLaunchDepth: resolveLayerLaunchDepth(
            session.getProject(),
            updatedLayer
          ),
        };
        if (resolveResponseMode(args) === 'full') return fullPayload;
        return summarizeWriteResult('compose_choreography', {
          revision,
          affectedCount: result.cueCount,
          ids: result.createdCueIds,
          context: { layerId: result.layerId },
        });
      
      } catch (err) {
        if (err instanceof ChoreographyValidationError) {
          throw new McpDomainError(err.code, err.message, err.hint);
        }
        throw err;
      }
    }
  );

  // =========================================================================
  // Group F — Inspection & Quality Diagnostics
  // =========================================================================

  registerWrappedTool(
    'inspect_show',
    {
      title: 'Inspecionar Show Atual',
      description:
        'Retorna resumo estruturado e enxuto do show ativo (camadas, faixas, contagem de fogos, janelas temporais e opcionalmente lista detalhada de fogos).',
      inputSchema: {
        bucketSec: z.number().optional().describe('Tamanho das janelas temporais em segundos (padrão automático: 2s ou 5s)'),
        includeCues: z.boolean().optional().describe('Inclui lista detalhada de fogos com tempos resolvidos (padrão false)'),
        layerId: z.string().optional().describe('Filtra cues por ID da camada (quando includeCues=true)'),
        fromSec: z.number().optional().describe('Filtra cues a partir deste instante em segundos'),
        toSec: z.number().optional().describe('Filtra cues até este instante em segundos'),
        limit: z.number().int().optional().describe('Máximo de cues detalhados retornados (padrão 100; máx 500 em "json", máx 2500 em "compact")'),
        format: z
          .enum(['json', 'compact'])
          .optional()
          .describe('Modo de serialização dos cues: "json" (padrão, lista de objetos) ou "compact" (tabela colunar {columns, rows} com teto de limit 2500)'),
        fields: z
          .array(z.string())
          .optional()
          .describe('Projeção de campos dos cues (colunas na ordem pedida em "compact"; propriedades filtradas em "json"); campo fora da lista canônica é recusado'),
      },
    },
    async (args) => {
      // Feature 024 — validação de `fields` ANTES da leitura (nada serializado em erro).
      if (args.fields !== undefined) {
        const unknown = (args.fields as string[]).filter(
          (f: string) => !CUE_DETAIL_CANONICAL_FIELDS.includes(f)
        );
        if (unknown.length > 0) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `Campo(s) desconhecido(s) em fields: ${unknown.join(', ')}.`,
            `Campos válidos: ${CUE_DETAIL_CANONICAL_FIELDS.join(', ')}.`
          );
        }
      }

      const format = args.format === 'compact' ? 'compact' : 'json';
      // Feature 024 — teto de limit por formato (R5): compact 2500, json 500.
      if (format === 'compact' && args.limit !== undefined && args.limit > 2500) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `limit ${args.limit} excede o teto de 2500 cues do format "compact".`,
          'Use limit ≤ 2500 em compact ou 500 em json.'
        );
      }

      const summary = inspectShow(session.getProject(), {
        sourceFilePath: session.lastSavedPath,
        isDirty: session.isDirty(),
        bucketSec: args.bucketSec,
        includeCues: args.includeCues,
        layerId: args.layerId,
        fromSec: args.fromSec,
        toSec: args.toSec,
        limit: args.limit,
        maxLimit: format === 'compact' ? 2500 : 500,
        audioBlobs: session.store.getAudioBlobs(),
      });

      // Feature 024 — projeção/serialização de cues conforme format e fields.
      if (summary.cues !== undefined) {
        if (format === 'compact') {
          const table = compactCueTable(
            summary.cues as unknown as Array<Record<string, unknown>>,
            args.fields
          );
          (summary as { cues?: unknown }).cues = table;
        } else if (args.fields !== undefined) {
          summary.cues = summary.cues.map((cue) => {
            const source = cue as unknown as Record<string, unknown>;
            const projected: Record<string, unknown> = {};
            for (const field of args.fields!) {
              if (source[field] !== undefined) {
                projected[field] = source[field];
              }
            }
            return projected as unknown as (typeof summary.cues)[number];
          });
        }
      }
      return summary;
    }
  );

  registerWrappedTool(
    'diagnose_show',
    {
      title: 'Diagnosticar Qualidade Coreográfica',
      description:
        'Executa análise determinística não bloqueante de qualidade coreográfica (lacunas longas, acúmulo espacial/temporal, desequilíbrio horizontal, camadas ocultas com fogos e excesso de silêncio final). Nunca impede o salvamento.',
      inputSchema: {
        maxGapSec: z.number().optional().describe('Limite de lacuna vazia em segundos (padrão 4.5)'),
        maxTrailingSilenceSec: z.number().optional().describe('Limite de silêncio final após o último fogo em segundos (padrão 8.0)'),
      },
    },
    async (args) => {

        const report = diagnoseShow(session.getProject(), {
          maxGapSec: args.maxGapSec,
          maxTrailingSilenceSec: args.maxTrailingSilenceSec,
        });
        return report;
      
    }
  );

  // =========================================================================
  // Group G — Optional Local Live Sync Bridge (127.0.0.1)
  // =========================================================================

  registerWrappedTool(
    'get_live_bridge_status',
    {
      title: 'Status e Pareamento da Ponte Local',
      description:
        'Garante que a ponte estritamente local (127.0.0.1) esteja ativa e retorna o código curto de pareamento, link pronto de conexão local (connectUrl) e estado da aba conectada (se houver).',
      inputSchema: {},
    },
    async () => {

        const status = await liveBridge.ensureStarted();
        return status;
      
    }
  );

  registerWrappedTool(
    'sync_to_browser',
    {
      title: 'Sincronizar Show com a Aba Conectada',
      description:
        'Envia o rascunho ativo do MCP para a aba conectada do PyroLab (que salva automaticamente um ponto de restauração "Desfazer" antes de aplicar). Nunca interrompe uma apresentação Play Show em andamento.',
      inputSchema: {
        summaryLabel: z
          .string()
          .optional()
          .describe('Rótulo curto exibido no toast de sincronização do navegador (ex.: "Gran finale adicionado")'),
      },
    },
    async ({ summaryLabel }) => {

        const result = await liveBridge.syncToBrowser(summaryLabel);
        return result;
      
    }
  );

  registerWrappedTool(
    'pull_from_browser',
    {
      title: 'Ler Show da Aba Conectada',
      description:
        'Carrega no rascunho ativo do MCP o último snapshot espelhado pela aba conectada do PyroLab e retorna o resumo atualizado.',
      inputSchema: {},
    },
    async () => {

        const result = liveBridge.pullFromBrowser();
        return result;
      
    }
  );

  registerWrappedTool(
    'control_browser_preview',
    {
      title: 'Controlar Pré-visualização (Play Preview)',
      description:
        'Executa ações seguras de pré-visualização exclusivamente no modo planejador (builder): mover cursor (seek), iniciar, pausar ou parar Play Preview. Nunca entra em tela cheia (Play Show) nem interrompe uma apresentação Play Show ativa.',
      inputSchema: {
        action: z
          .enum(['seek', 'play_preview', 'pause_preview', 'stop_preview'])
          .describe('Ação de pré-visualização segura no planejador'),
        timeSec: z
          .number()
          .optional()
          .describe('Instante em segundos (usado em seek e opcionalmente como ponto inicial em play_preview)'),
      },
    },
    async ({ action, timeSec }) => {

        const result = await liveBridge.controlBrowserPreview(action, timeSec);
        return result;
      
    }
  );

  registerWrappedTool(
    'get_heatmap',
    {
      title: 'Mapa de Calor das Explosões',
      description:
        'Calcula o mapa de calor das explosões do show ativo (mesma grade e cálculo bit a bit do app web — paridade SC-002). Escopo global por padrão; restrinja por cueIds explícitos (ignora visibilidade de camada) e/ou por janela temporal filtrada pela DETONAÇÃO (início do bloco + subida resolvida). Camadas de áudio nunca contribuem. Retorna grade esparsa: células [x, y, heat] com heat > 0 ordenadas por (y, x), maxHeat, normMax (piso Q6) e cueCount.',
      inputSchema: {
        view: z
          .enum(['front', 'top'])
          .optional()
          .describe("Plano de projeção: 'front' = largura × altura (padrão); 'top' = largura × profundidade"),
        includeHiddenLayers: z
          .boolean()
          .optional()
          .describe('Inclui cues de camadas ocultas no escopo global (padrão false = somente visíveis)'),
        cueIds: z
          .array(z.string())
          .optional()
          .describe('Restrição explícita por ids de fogos (omitir = global; lista vazia é recusada)'),
        timeRangeSec: z
          .object({
            start: z.number(),
            end: z.number(),
          })
          .optional()
          .describe('Janela temporal [start, end] em segundos filtrada pela detonação de cada fogo'),
      },
    },
    async ({ view, includeHiddenLayers, cueIds, timeRangeSec }) => {

        return session.getHeatmap({ view, includeHiddenLayers, cueIds, timeRangeSec })
        ;
      
    }
  );

  // =========================================================================
  // Feature 024 (US2) — batch_execute: encadeia até 100 operações de
  // domínio/arquivo/catálogo em uma única requisição (contracts/mcp-batch-execute.md).
  // Allowlist estática (research.md R3): ferramentas de ponte e a própria
  // recursão são recusadas ANTES de qualquer mutação.
  // =========================================================================

  const BATCHABLE_TOOLS: ReadonlySet<string> = new Set([
    'create_show',
    'update_show_settings',
    'manage_layer',
    'duplicate_layer',
    'manage_track',
    'manage_audio',
    'add_cues',
    'update_cues',
    'remove_cues',
    'compose_choreography',
    'inspect_show',
    'diagnose_show',
    'get_heatmap',
    'open_fw_show',
    'save_fw_show',
    'get_pyrolab_catalog',
  ]);

  const WRITE_TOOLS_WITH_RESPONSE_MODE: ReadonlySet<string> = new Set([
    'add_cues',
    'update_cues',
    'remove_cues',
    'compose_choreography',
  ]);

  registerWrappedTool(
    'batch_execute',
    {
      title: 'Executar Lote de Operações',
      description:
        'Encadeia até 100 operações (domínio do show, arquivos .fw/.fwc e catálogo) em uma única requisição, executadas sequencialmente na ordem da lista com os mesmos validadores/erros das tools individuais. Ferramentas de ponte (sync_to_browser, pull_from_browser, control_browser_preview, get_live_bridge_status) e batch_execute aninhado são recusadas antes de qualquer mutação. stopOnError padrão true: no primeiro erro as etapas anteriores permanecem aplicadas e as posteriores NÃO executam; false continua marcando falhas. responseMode do lote é o padrão dos passos; um responseMode explícito no passo prevalece.',
      inputSchema: {
        operations: z
          .array(
            z.object({
              tool: z.string().describe('Nome da tool a executar (allowlist de 16 tools)'),
              args: z.record(z.string(), z.unknown()).optional().describe('Argumentos da tool'),
              responseMode: z
                .enum(['summary', 'full'])
                .optional()
                .describe('Modo de resposta deste passo; prevalece sobre o responseMode do lote'),
            })
          )
          .describe('Lista ordenada de 1..100 operações (validada no handler com mensagem citando o limite)'),
        stopOnError: z
          .boolean()
          .optional()
          .describe('Padrão true: para no primeiro erro (anteriores permanecem aplicadas)'),
        responseMode: z
          .enum(['summary', 'full'])
          .optional()
          .describe('Padrão dos passos de escrita do lote ("summary" por padrão)'),
      },
    },
    async (args) => {
      const operations = (args.operations ?? []) as Array<{
        tool: string;
        args?: Record<string, unknown>;
        responseMode?: 'summary' | 'full';
      }>;

      // Validação PRÉ-MUTAÇÃO: tamanho e allowlist estrita.
      if (operations.length === 0) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'batch_execute exige ao menos 1 operação em operations.',
          'Informe operations: [{ tool, args }, …] com 1..100 itens.'
        );
      }
      if (operations.length > 100) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `batch_execute aceita no máximo 100 operações por chamada (recebido: ${operations.length}).`,
          'Divida o lote em até 100 operações por requisição.'
        );
      }
      for (let i = 0; i < operations.length; i++) {
        const op = operations[i];
        if (!BATCHABLE_TOOLS.has(op.tool)) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `Operação #${i}: tool "${op.tool}" não é permitida em batch_execute.`,
            'Use as 16 tools de domínio/arquivo/catálogo permitidas; batch_execute aninhado e ferramentas de ponte (sync_to_browser, pull_from_browser, control_browser_preview, get_live_bridge_status) são recusados.'
          );
        }
      }

      const stopOnError = args.stopOnError !== false;
      const batchMode: 'summary' | 'full' =
        args.responseMode === 'full' ? 'full' : 'summary';
      const results: BatchStepResult[] = [];

      for (let i = 0; i < operations.length; i++) {
        const op = operations[i];
        const invoke = toolInvokers.get(op.tool);
        if (!invoke) {
          // Inalcançável após a allowlist, mas defensivo.
          throw new McpDomainError('INTERNAL_ERROR', `Invocador ausente para "${op.tool}".`);
        }
        const baseArgs = op.args ?? {};
        // Prevalece: responseMode do passo (nível da operação ou dentro de args) > padrão do lote.
        const explicitStepMode =
          op.responseMode ??
          (baseArgs.responseMode === 'full' || baseArgs.responseMode === 'summary'
            ? baseArgs.responseMode
            : undefined);
        const stepMode = explicitStepMode ?? batchMode;
        const stepArgs = WRITE_TOOLS_WITH_RESPONSE_MODE.has(op.tool)
          ? { ...baseArgs, responseMode: stepMode }
          : op.tool === 'inspect_show' &&
              stepMode === 'summary' &&
              baseArgs.format === undefined
            ? { ...baseArgs, format: 'compact' }
            : baseArgs;
        try {
          const data = await invoke(stepArgs);
          results.push({ index: i, ok: true, result: data });
        } catch (err) {
          const payload =
            err instanceof McpDomainError
              ? { code: err.code, message: err.message }
              : {
                  code: 'INTERNAL_ERROR',
                  message: err instanceof Error ? err.message : String(err),
                };
          results.push({ index: i, ok: false, error: payload });
          if (stopOnError) break;
        }
      }

      return batchResultEnvelope(operations.length, results);
    }
  );

  return { server, session, liveBridge };
}
