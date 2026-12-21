# Phase 0 Research: Integração MCP para Criação Assistida de Shows Pirotécnicos

**Feature**: `005-show-creator-mcp` | **Date**: 2026-12-20

Este documento registra as decisões técnicas, investigações de compatibilidade e alternativas avaliadas antes do design detalhado da Fase 1.

---

## R1. Arquitetura do Servidor MCP mantendo o App Web 100% Client-Side

- **Decision**: Implementar o servidor MCP como um módulo Node.js/TypeScript local em `src/mcp/` (compilado separadamente para `dist-mcp/index.mjs` via `esbuild`, com executável CLI `./mcp.sh` e entrada `bin` em `package.json`), usando o SDK oficial `@modelcontextprotocol/sdk` sobre transporte `stdio` (`StdioServerTransport`) e validação de esquemas com `zod`. O build web do Vite (`dist/`) nunca importa código de `src/mcp/`.
- **Rationale**:
  - Clientes MCP populares em desktop/IDE (Claude Desktop, Cursor, Antigravity, Windsurf, VS Code, Claude Code) conectam-se nativamente a servidores MCP locais via `stdio`.
  - Mantém o aplicativo web PyroLab (`dist/`) 100% estático, offline e client-side, sem qualquer dependência de servidor remoto.
  - Compartilha o mesmo repositório e diretamente a camada de domínio `src/show/*` sem exigir monorepo complexo.
- **Alternatives considered**:
  - *Servidor MCP hospedado na nuvem (HTTP/SSE remoto)*: Rejeitado porque quebraria o requisito de operação local/100% client-side, impediria gravar/ler arquivos `.fw` na máquina do usuário e exigiria infraestrutura de backend.
  - *WebMCP puramente dentro do navegador*: Rejeitado por adoção ainda experimental nos clientes de IA atuais e impossibilidade de oferecer leitura/escrita direta de `.fw` no sistema de arquivos a partir de assistentes de desktop/terminal.
  - *Implementação manual de JSON-RPC sem SDK*: Rejeitada por risco de desvios de protocolo MCP e manutenção desnecessária frente ao `@modelcontextprotocol/sdk` oficial.

---

## R2. Desacoplamento de `src/show/*` em relação ao Three.js

- **Decision**: Extrair os metadados puros de catálogo (`FIREWORK_PRESETS`, `COLOR_OPTIONS`, paleta química RGB e a fórmula analítica pura `estimateRocketFlightTime`) para um módulo livre de Three.js em `src/show/FireworkCatalog.ts`, mantendo `src/engine/presets.ts` e `src/engine/systems/RocketSystem.ts` re-exportando esses mesmos símbolos como fonte única de verdade.
- **Rationale**:
  - Inspeção do código atual revelou que `src/show/FireworkTiming.ts` importa `FIREWORK_PRESETS`/`COLOR_OPTIONS` de `src/engine/presets.ts` (que importa `three` apenas para `buildThermalGradientLUT()`) e `estimateRocketFlightTime` de `src/engine/systems/RocketSystem.ts` (que usa apenas `THREE.MathUtils.clamp`).
  - Extrair esses dados puros para `src/show/FireworkCatalog.ts` garante que **toda** a camada `src/show/*` e o servidor `src/mcp/*` rodem em Node.js puro com **zero dependência de `three` ou DOM**, inicialização instantânea (<50ms) e bundle MCP enxuto.
  - Zero duplicação: tanto o simulador 3D quanto o MCP consomem exatamente as mesmas definições dos 17 fogos, 9 paletas, tempos padrão e formato `.fw` v2.
- **Alternatives considered**:
  - *Importar `three` no bundle do MCP*: Rejeitado porque infla o bundle do servidor MCP desnecessariamente com centenas de KB de código 3D inutilizado.
  - *Duplicar constantes de fogos e tempos dentro de `src/mcp/`*: Rejeitado por violar a fonte única de verdade e criar risco de divergência entre simulador e MCP.

---

## R3. Protocolo da Ponte Local Opcional de Sincronização ao Vivo

- **Decision**: Implementar a ponte local opcional no processo do MCP usando exclusivamente módulos nativos do Node.js (`node:http` + `node:crypto`), vinculada estritamente a `127.0.0.1` (porta padrão `47821`, configurável via `PYROLAB_BRIDGE_PORT` com fallback automático para porta efêmera livre), usando **Server-Sent Events (`GET /events`)** para push servidor→navegador e **`POST /state` / `POST /ack`** para sincronização navegador→servidor, transportando o estado do show como payload binário `.fw` v2 codificado em Base64 (`fwBase64`).
- **Rationale**:
  - **Zero dependências extras** no servidor e no navegador (usa `node:http`, `EventSource` e `fetch` nativos).
  - **100% fidelidade de dados**: trafegar o show no formato nativo `.fw` v2 (`encodeFwFile` / `decodeFwFile`) garante validação automática por CRC-32 e invariantes de domínio em cada sincronização, eliminando qualquer divergência de serialização.
  - **Segurança estrita em loopback**: código curto de pareamento criptográfico (6 caracteres alfanuméricos sem ambiguidade visual, ex.: sem `0/O/1/I`, gerado via `crypto.randomBytes`) obrigatório em todas as rotas. Requisições de outros sites/abas sem o código recebem `401 Unauthorized`.
  - **Detecção instantânea de desconexão**: fechamento da aba ou `eventSource.close()` dispara `req.on('close')` no servidor; heartbeat SSE a cada 15s detecta quedas silenciosas; o navegador preserva 100% do show local ao desconectar.
  - **Compatibilidade com app hospedado**: navegadores modernos (Chrome, Firefox, Edge) tratam `http://127.0.0.1` como origem confiável (*Potentially Trustworthy Context*) mesmo a partir de páginas `https://`; em navegadores mais restritivos (ex.: Safari em HTTPS), o fluxo principal por arquivo `.fw` (abrir/arrastar) continua universal.
- **Alternatives considered**:
  - *WebSocket (`ws`)*: Rejeitado por introduzir dependência extra sem ganho prático real, já que os eventos de sincronização de show ocorrem em escala humana (dezenas de eventos/minuto) onde SSE + POST entrega latência <20ms com simplicidade superior e reconexão nativa.
  - *BroadcastChannel / File System Access API*: Rejeitados porque `BroadcastChannel` só funciona entre abas do mesmo navegador (não alcança um processo MCP externo) e `File System Access API` tem suporte limitado no Firefox/Linux.

---

## R4. Sincronização Bidirecional, Prevenção de Loops e "Desfazer" Rápido

- **Decision**: Adotar controle de revisão monotônica (`revision`) + identificador de origem (`source: 'mcp' | 'browser'`) no protocolo da ponte local:
  1. Ao conectar, o navegador envia imediatamente seu snapshot atual (`POST /state`) junto com `mode`, `playbackState`, `playheadSec` e `isDirty`.
  2. Edições manuais do usuário no navegador disparam um envio com debounce de `150ms` para `POST /state` (ignorado quando a mutação na `ShowStore` foi causada pela aplicação de um `show_update` vindo do MCP, evitando qualquer eco/loop).
  3. Quando o MCP atualiza o rascunho ativo com a aba conectada e chama `sync_to_browser` (ou envia atualização), o navegador verifica `appMode`:
     - Se `appMode === 'play-show'`: **rejeita sem interromper** a apresentação e responde `POST /ack` com `{ status: 'rejected', reason: 'play-show-active' }`.
     - Caso contrário: clona o `ShowProject` atual em `lastAiUndoSnapshot` (pilha de desfazer rápido no cliente), aplica o novo projeto na `ShowStore` via flag `applyingRemoteUpdate`, atualiza motor/sidebar/timeline/skyOverlay e exibe um toast discreto com botão inline **"Desfazer"** (também acessível no popover do MCP).
  4. Clicar em **"Desfazer"** restaura `lastAiUndoSnapshot` na `ShowStore`, o que automaticamente espelha de volta para o MCP via sincronização bidirecional.
- **Rationale**:
  - Elimina conflitos silenciosos durante cocriação humana + IA.
  - Evita popups bloqueantes a cada ajuste da IA, mantendo segurança total com reversão em 1 clique.
  - Protege integralmente apresentações `Play Show` em tela cheia.
- **Alternatives considered**:
  - *CRDT / merge por campo*: Complexidade desproporcional para um editor single-user + 1 IA local; sincronização por snapshot `.fw` completo com revisão monotônica + desfazer rápido é determinística, livre de estados parciais corrompidos e leva <1ms para shows de até 2000 fogos.

---

## R5. Política de Segurança para Arquivos `.fw` e Link de Pareamento

- **Decision**:
  - **Arquivos `.fw`**:
    - `open_fw_show` e `save_fw_show` aceitam qualquer caminho absoluto ou relativo resolvido no computador do usuário, mas **validam estritamente** que o caminho termina em `.fw` (case-insensitive) e não é um diretório nem symlink quebrado.
    - `save_fw_show` exige o parâmetro obrigatório `filePath` (sem valor padrão) e inclui na descrição da ferramenta a orientação explícita: *"Pergunte ao usuário onde salvar o arquivo .fw antes de chamar esta ferramenta, a menos que o usuário já tenha informado o caminho"*.
    - `save_fw_show` possui `overwrite: boolean` com padrão `false`: se o arquivo já existir no disco e `overwrite !== true`, retorna erro estruturado `FILE_ALREADY_EXISTS` sem alterar o arquivo, pedindo confirmação explícita.
    - Gravação atômica via arquivo temporário no mesmo diretório + `rename` (fallback seguro se cross-device) para nunca deixar um `.fw` truncado no disco.
  - **Link de pareamento (`?mcpPort=...&mcpToken=...`)**:
    - O MCP gera `connectUrl` configurável via `PYROLAB_APP_URL` (padrão `http://localhost:5173`).
    - Ao detectar `mcpToken` na URL de abertura do PyroLab, o cliente web **remove imediatamente** os parâmetros da barra de endereços via `window.history.replaceState` (evitando vazamento em histórico/prints), pré-preenche o popover discreto de conexão MCP e abre o popover pronto para confirmação explícita em 1 clique no botão **"Conectar"** (respeitando rigorosamente `FR-014`: desligada por padrão até ativação explícita).
- **Rationale**: Atende integralmente `FR-002` e `FR-014` com ergonomia máxima e zero risco de gravação indesejada ou auto-conexão silenciosa.

---

## R6. Compositores Coreográficos e Diagnóstico Determinístico de Qualidade

- **Decision**: Implementar dois módulos puros em `src/show/` (compartilháveis e 100% testáveis em Vitest sem DOM):
  1. `src/show/ShowChoreography.ts`: expande 6 padrões de alto nível (`salvo`, `fan`, `wave`, `symmetric_pair`, `rhythm`, `finale`) em listas de `AddCueInput` com coordenadas clamped em `[0.04, 0.96] × [0.06, 0.82]`, suporte a sincronização por `burstTime` (calculando `startTime = max(0, burstTime - ascentSec)`), rotação de tipos/paletas e alocação automática livre de sobreposição em faixas da camada alvo via `ShowStore.findTrackInLayerForDrop()`.
  2. `src/show/ShowDiagnostics.ts`: analisa um `ShowProject` usando `resolveCueTiming()` e gera um relatório estruturado não bloqueante com:
     - Métricas globais (`totalCues`, `visibleCues`, `hiddenCues`, `effectiveEndSec`, `configuredDurationSec`, `peakSimultaneousCues`, `peakSimultaneousBursts`, `skyBalanceX`).
     - Alertas acionáveis (`long_gap`, `spatial_overcrowding`, `launch_overload`, `spatial_imbalance`, `hidden_layer_cues`, `trailing_silence`, `empty_show`), cada um com `severity`, `category`, `timeRangeSec`, `region`, `message` e `suggestion`.
- **Rationale**: Reutiliza exatamente os mesmos cálculos de tempo de subida e duração (`resolveCueTiming`) usados pelo simulador 3D, mantendo latência de diagnóstico <5ms mesmo para 2000 fogos e 100% cobertura de testes unitários.
- **Alternatives considered**:
  - *Simular física completa de partículas para diagnosticar*: Desnecessário e lento; métricas analíticas sobre intervalos de vida e pontos de detonação entregam diagnósticos precisos, explicáveis e instantâneos.

---

## R7. Estratégia de Build e Empacotamento do Servidor MCP

- **Decision**:
  - Adicionar `@modelcontextprotocol/sdk` e `zod` em `dependencies` de `package.json`.
  - Criar `tsconfig.mcp.json` para checagem estrita de tipos (`tsc -p tsconfig.mcp.json --noEmit`) cobrindo `src/mcp/**` e `src/show/**` com `@types/node` (adicionado em `devDependencies`).
  - Adicionar script `build:mcp` usando `esbuild` (já instalado via Vite) para empacotar `src/mcp/index.ts` em um **único bundle autossuficiente** (`--bundle --platform=node --format=esm --target=node20`, com todas as dependências embutidas — zero `npm install` para o usuário final!) gravado em `dist-mcp/index.mjs` **e** copiado para `public/mcp/pyrolab-mcp.mjs` (servido automaticamente como arquivo estático pelo Vite em dev e no build `dist/mcp/pyrolab-mcp.mjs`).
  - Publicar também o guia estático `public/mcp/install.md` (servido em `/mcp/install.md`), otimizado para que agentes de IA com acesso local baixem `pyrolab-mcp.mjs`, configurem o MCP automaticamente em `stdio` ou `--http` local (`http://127.0.0.1:47821/mcp`) e validem via `get_pyrolab_catalog`, além de trazer fallback manual curto.
  - Criar wrapper `./mcp.sh` (análogo a `./dev.sh`) que configura `PATH="$HOME/.local/node/bin:$PATH"` e executa `node dist-mcp/index.mjs` para uso direto no repositório local.
  - Garantir que `npm run build` continue construindo o app web puro (`dist/`) sem importar nada de `src/mcp/` no bundle do navegador (os arquivos em `dist/mcp/` são apenas downloads/documentação estáticos!).

---

## R8. Transporte Dual (`stdio` + `--http` local) e Auto-Instalação por Prompt

- **Decision**:
  - `src/mcp/index.ts` suporta **dois modos de transporte MCP** no mesmo bundle único `pyrolab-mcp.mjs`:
    1. **Padrão (`stdio`)**: `StdioServerTransport` — compatível com Claude Desktop, Claude Code, Cursor, Antigravity, Windsurf, VS Code e Hermes (modo comando local).
    2. **Opcional (`--http`, ex.: `node pyrolab-mcp.mjs --http`)**: expõe o endpoint padrão MCP Streamable HTTP (`StreamableHTTPServerTransport` do `@modelcontextprotocol/sdk`) em `http://127.0.0.1:<port>/mcp` (porta configurável via `--port` ou `PYROLAB_MCP_PORT`, padrão `47822`, restrito exclusivamente a `127.0.0.1`), para agentes locais que preferem conectar via URL HTTP local.
  - No popover `MCP` do `TopBar`, adicionar aba/seção **"Instalar via IA"** com:
    - Botão de 1 clique **"Copiar prompt para IA"** que gera o prompt usando `window.location.origin` (apontando para `${origin}/mcp/install.md` e `${origin}/mcp/pyrolab-mcp.mjs`);
    - Link clicável para `/mcp/install.md` e link de download direto para `/mcp/pyrolab-mcp.mjs`.
- **Rationale**: Combina a facilidade de "colar um prompt para o agente instalar sozinho" com manutenção 100% client-side estática (zero backend, zero `git clone`, zero `npm install` na máquina do usuário final) e compatibilidade máxima tanto com clientes MCP `stdio` quanto clientes MCP HTTP locais.
- **Rationale**: Zero conflito com a configuração Vite/DOM do frontend, startup imediato do servidor MCP, e compatibilidade 100% preservada com `npm run build` e `npm test`.
