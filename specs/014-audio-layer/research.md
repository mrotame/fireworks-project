# Research: Camada de Áudio — Música no Show (feature 014)

Phase 0 do `/speckit-plan`. Todas as âncoras de código abaixo foram verificadas por leitura direta no branch `014-audio-layer` (2026-12-23). Decisões R1–R12 resolvem todos os pontos que exigiam investigação técnica; clarifications Q1–Q11 da spec já estavam respondidas e são tratadoas como entradas normativas.

---

## R1 — Representação do tipo de camada no domínio puro

**Decision**: adicionar `kind?: 'fireworks' | 'audio'` a `ShowLayer` (`src/show/ShowTypes.ts:38`), com `'fireworks'` como valor efetivo padrão quando ausente. O campo é definido na criação e **imutável** (FR-002): nenhum mutator do store o altera após a criação; `addLayer(name, options)` (`ShowStore.ts:745`) ganha `options.kind` opcional (default `'fireworks'`).

**Rationale**: campo opcional com default presponde retrocompatibilidade total — decodificação de `.fw` v1–v7 e projetos legados simplesmente não têm o campo; todo código existente que ignora `kind` continua tratando a camada como fogos. Um tipo discriminado explícito (`type LayerKind`) mantém a verificação estrita do TS útil nos sítios que precisam ramificar (timeline, painel lateral, clipboard, MCP).

**Alternatives considered**: (a) campo obrigatório `kind: LayerKind` — exigiria migração de todo construtor de `ShowLayer` e dos decoders legados, sem ganho real; (b) camada de áudio como tipo separado de projeto (`ShowProject.audioLayers`) — duplicaria toda a máquina de camadas/faixas/undo/`.fw`, violando "idêntica a camada de fogos" (US2).

## R2 — Conteúdo binário das músicas: onde vive e como o undo sobrevive a ele

**Decision**: `AudioAsset` (metadata: `id`, `name`, `format`, `durationSec`, `blobId`) vive no estado do projeto (`ShowProject.audioAssets`), mas o conteúdo binário (`Uint8Array`) mora num **registro paralelo não-undo** (`Map<blobId, Uint8Array>`) gerido junto ao store; `UndoSnapshot` (`src/show/UndoHistory.ts:13`) captura apenas a metadata dos assets (incluindo `blobId`) e os `AudioCue`s. Substituir conteúdo (FR-017 "Substituir") é **copy-on-write por `blobId`**: gera-se um novo `blobId` para os novos bytes e atualiza-se `AudioAsset.blobId` + `durationSec` sem mutar nem apagar os bytes anteriores enquanto referenciados pelo projeto ou por algum snapshot na pilha de undo. Assim, `Undo`/`Redo` de `Substituir` restaura metadados, trims e bytes de forma atômica, sem copiar binários no snapshot.

**Rationale**: músicas têm MBs cada; `structuredClone` do snapshot atual copiaria binários a cada ação (o piso de 50 entradas + orçamento de 256 MB em `UndoHistory.ts:31-34` estourariam em minutos). Mantendo bytes imutáveis-por-id fora do snapshot, o undo permanece barato e a deleção em cascata (FR-014) é reversível com uma única entrada porque restore-references só metadata.

**Alternatives considered**: (a) binário dentro de `ShowProject.audioAssets` com `structuredClone` — inviável em memória; (b) excluir stash do undo — viola a Assunção "Desfundo global" da spec (todas as operações de stash entram na pilha); (c) bytes imutáveis por versão de asset (id estável + `contentVersion`) — desnecessário: o map id→bytes com swap atômico já cobre Substituir.

## R3 — Importação, validação de formato e obtenção de duração

**Decision**: pipeline em duas camadas. (1) **Pura** (`src/show/AudioStash.ts`, novo): allowlist de extensões/MIMEs (`mp3, wav, ogg/opus, m4a/aac, flac` — Q10), identidade por nome original (Q9), geração de nome "cópia N", regras de clamp de trim. (2) **Browser** (`src/audio/MusicPlayer.ts`, novo): `AudioContext.decodeAudioData` no buffer bruto como verificação de integridade + fonte de `durationSec` e de picos para render; decode falho ⇒ item **não** entra no stash e emite toast pt-BR (FR-006 / edge case "corrompido ou sem duração legível"). A store recebe apenas metadata já validada.

**Rationale**: mantém `src/show/` 100% puro e testável (Vitest exercita allowlist/dedupe/clamp sem DOM); a verificação real de integridade só existe no navegador, então é confinada ao `MusicPlayer`. Suporte de decode varia por navegador (M4A/AAC/FLAC nem sempre decodificam) — recusar com aviso discreto quando o decoder falha é exatamente o comportamento que FR-006 pede, em vez de fingir suporte.

**Alternatives considered**: (a) validar só extensão — aceita arquivo corrompido (viola edge case); (b) `<audio>` element + `loadedmetadata` para duração — não fornece amostras para reprodução determinística com offset; (c) Web Worker de decode — otimização prematura na v1 (sem limite artificial de tamanho, mas importações são esporádicas).

## R4 — Arquitetura de reprodução sincronizada (ShowPlayback puro + MusicPlayer executor)

**Decision**: estender `ShowPlayback` (`src/show/ShowPlayback.ts`) com um **plano de áudio puro**: blocos visíveis ordenados por início (espelho de `getVisibleShowCues`, linha 15), callbacks novos `onAudioBlockStart(block, offsetSec)` / `onAudioBlockStop(blockId)` e consulta `getActiveAudioPlan(timeSec)`. O `MusicPlayer` (DOM/Web Audio) é o executor: para cada bloco inicia um `AudioBufferSourceNode` em `ctx.currentTime + lookahead` com `start(when, trimStart + elapsed)`. Pausa/seek (`pause()`/`resume()`/`seekPreview()`, linhas 115–152) recalculam o plano e reposicionam cada bloco no offset exato (Q6) — determinístico como os fogos.

**Rationale**: separa agenda (pura, testável em Vitest: qual bloco toca em que tempo, com qual offset de trim) de execução (Web Audio, sem harness de teste no repo — verificada pelo gate de browser). O desvio alvo é 0,1 s (SC-004); `start()` agendado no relógio do `AudioContext` com lookahead de ~50–100 ms supera isso folgado, enquanto `setInterval`/RAF puro acumula jitter.

**Alternatives considered**: (a) tocar tudo com um único `<audio>` por asset e controlar `currentTime` — impossível polifonia do MESMO asset em blocos simultâneos sem nós separados; (b) agendar no RAF sem lookahead — jitter de frame (~16 ms por tick, acumulativo) ameaça o critério de sincronia "sem dropout audível" (Q8); (c) reproduzir dentro de `FireworkAudio.ts` — mistura domínios (síntese de eventos vs. playback de streams longos) e infla um arquivo já com 684 linhas.

## R5 — Mudo, bloqueio de áudio e Modo Teste

**Decision**: o `MusicPlayer` respeita `ShowSettings.muted` (o botão mudo existente passa a silenciar música junto com os fogos) e reutiliza o padrão de `unlock()` no primeiro gesto do usuário (precedente: `FireworkAudio.unlock()`, `src/audio/FireworkAudio.ts:70`). O Modo Teste (`sandbox`) nunca agenda blocos de áudio — o plano de reprodução só existe nos modos guiados por timeline (`preview`/`play-show`), como `ShowPlayback` já isola.

**Rationale**: consistência de produto (um único botão de mudo global) e compliance com a edge case "áudio bloqueado pelo navegador até interação: vale o mecanismo de desbloqueio já existente". Nada na spec pede mute independente por camada.

**Alternatives considered**: volume/ganho por bloco — fora de escopo (Assunção da spec: edição limitada a posição + trim).

## R6 — Duração efetiva do show e gate de Loop com áudio (Q4)

**Decision**: dois pontos puros. (1) `ShowStore`: ao posicionar um bloco de áudio, estender `project.durationSec` via a mesma rotina usada por cues (`ensureDurationFits`, `ShowStore.ts:361`) usando `startTime + trechoUsado`. (2) `ShowPlayback.step()`: a condição de "show terminou" passa a ser `allFired && currentTime >= effectiveEnd`, onde `effectiveEnd = max(durationSec, fim do último bloco de áudio)`; no Loop, o estado `waiting-clear` só transiciona quando engine idle **e** nenhum bloco de áudio remains ativos (`onAudioBlockStop`/consulta ao plano), preservando a regra fumaça+3 s (`LOOP_CLEAR_DELAY_SEC`, linha 13) depois.

**Rationale**: é literalmente o Q4 ("o show espera a música acabar") e mantém toda a decisão em lógica pura testável; o machine de estados existente (`PlaybackState`) não muda de forma — só ganha um predicado a mais no gate.

**Alternatives considered**: truncar música no fim de `durationSec` — contradiz Q4/edge case (bloco que termina depois do último fogo).

## R7 — `.fw` v8: layout appended, retrocompatível

**Decision**: novo `FORMAT_VERSION_V8 = 8` em `src/show/FwFormat.ts` (constantes nas linhas 29–35; gate de leitura na linha ~1012). Seções **appended após as cues** do payload atual: (a) tabela de assets — `uint32 count`, por item: `id`, `name`, código de formato (`uint8`), `durationSec` (`float64`), `byteLength` (`uint32`) + bytes crus; (b) tabela de `audioCues` — `uint32 count`, por bloco: `id`, `trackId`, `assetId`, `startTime` (`float64`), `trimStartSec`/`trimEndSec` (`float64`). Decoders v1–v7 simplesmente nunca leem essas seções; o writer estima capacidade somando os bytes de áudio (o estimador atual está em ~linhas 365/455). Flags de camada ganham bit novo `LAYER_FLAG_KIND_AUDIO = 0x08` (os bits 0x01–0x04 existentes em `ShowTypes/FwFormat:51-55` permanecem). CRC-32 e sentinel `FWEN` inalterados — cobrem o payload inteiro automaticamente.

**Rationale**: o formato é sequencial com version gate explícito (`hasV3Fields`…`hasV7Fields`, linhas 698–702); appended + gate `hasV8Fields = version >= 8` é a extensão de menor risco já demonstrada seis vezes (v1→v7). Shows sem áudio gravam as tabelas com count 0 ou omitem bytes idênticos aos de v7 quando não há áudio — na dúvida, gravar v8 sempre é aceitável porque todo reader v8 lê v8; a invariante que importa (US4/SC-003) é do lado LEITOR.

**Alternatives considered**: (a) contêiner paralelo de chunks TLV — reescreveria o codec inteiro; (b) manter v7 e "esconder" áudio em cue fake — corromperia a semântica binária e as validações existentes.

## R8 — Dropdown no botão `+` da barra de camadas (FR-001)

**Decision**: o clique em `.ltb-add` (`src/ui/LayerTabsBar.ts:90`, handler nas linhas 112–117 chamando `callbacks.onAddLayer()`) passa a abrir um menu popup de duas opções ("Camada de Fogos" / "Camada de Áudio") reutilizando o padrão de menu contextual já implementado no mesmo arquivo (construção/abertura com viewport-clamp, Esc/clique-fora fechando — mesmo mecanismo do menu `⋯`/botão direito, ~linha 520). A escolha chama `onAddLayer(kind)`. O botão "+ Camada" do timeline (`src/ui/TimelineView.ts:227`, callback `onAddLayer` em `TimelineView.ts:502` → `main.ts:573/726`) recebe o mesmo tratamento para não criar um segundo caminho com comportamento divergente.

**Rationale**: a spec (Assunção de convergência, verificada no código) exige que o controle `+` da 013 passe a abrir o dropdown mantendo "criar e ativar a camada escolhida". Reuso do menu existente minimiza CSS/estado novo e mantém o estilo discreto.

**Alternatives considered**: dropdown nativo `<select>` — estilo fora da linguagem visual do app e difícil de posicionar; dois botões separados — polui a barra e contradiz FR-001 (dropdown único).

## R9 — Painel-stash na sidebar + drop zone exclusiva

**Decision**: quando a camada ativa tem `kind === 'audio'`, `src/ui/Sidebar.ts` oculta `#firework-list`/cabeçalho de fogos e monta o novo `src/ui/AudioStashPanel.ts` no mesmo contêiner (`#sidebar`, `index.html:124`): lista de itens do stash (nome, duração, botão deletar), zona de drop aceita SOMENTE nesse modo (FR-005/US1-caso-7: em camada de fogos o drop é ignorado), botão "Abrir arquivos…" com `<input type="file" multiple accept="...">` (FR-007) e texto de orientação pt-BR enquanto vazio (FR-004/SC-006). A troca é reagida a mudança de `activeLayerId`/`kind` no `main.ts`. O `FileDropOverlay` existente (drops de `.fw` sobre a janela) não é tocado — o drop de áudio só é capturado pela zona do painel.

**Rationale**: FR-003 pede substituição da biblioteca pela barra escura; reaproveitar o contêiner `#sidebar` mantém toggle/recolhimento (`Tab`) e o estilo dark existentes. Captura de drop restrita ao elemento do painel garante "em qualquer outro contexto o drop MUST ser ignorado".

**Alternatives considered**: painel lateral direito novo — duplicaria layout/toggle; modal para importar — não é stash visível contínuo como a spec descreve ("barrá será onde vamos arrastar arquivos").

## R10 — Blocos de áudio na timeline: alças de trim, sem esticar

**Decision**: `TimelineView.ts` ganha ramo de render para `AudioCue`: bloco proporcional à duração do trecho (`trimEnd - trimStart`) com waveform simplificado derivado dos picos do asset (gerados no decode, R3) e **alças de trim nas duas bordas** — arraste move a borda dentro de `[0, durationSec]` do arquivo, com clamp que impede cruzamento/zero (FR-009/edge case). O arraste de esticamento com câmera lenta e a alça de pico de explosão (estado `peakDrag`/`stretchDrag`, `TimelineView.ts:170-175`) NÃO se aplicam a áudio; mover entre faixas/tempos reusa o machinery de clip drag (`handleClipDragMove`, linha 852) e as regras de ocupação do store.

**Rationale**: Q2 é explícito (trim sim, esticar não); reaproveitar o drag existente mantém paridade de UX (US2) com custo mínimo.

**Alternatives considered**: trim em editor modal separado — quebra a fluidez "exatamente igual aos fogos" exigida pela spec.

## R11 — Clipboard do sistema: envelope só-metadados + reimportação

**Decision**: estender o envelope v1 (`src/show/ShowClipboard.ts`, formatos `'cues'` e `'layer'` nas linhas 67/99) com `format: 'audio-cues'`: por bloco, apenas `{ assetName, startTime, trimStartSec, trimEndSec, trackRef }` — nunca bytes (Q5). Na colagem, a correspondência é por **nome original do asset** no stash destino (Q9); sem correspondência, a colagem é recusada com instrução de reimportar o arquivo antes (FR-011/edge case). Camada de áudio também pode ser copiada/colada como envelope de camada com seus blocos (mesma regra de correspondência por nome). Recíproca de FR-012: colar/drag de conteúdo fogos em camada de áudio (ou vice-versa) é recusado na validação do store/UI.

**Rationale**: o envelope atual já é "tolerante a evolução" (campos extras ignorados, validação atômica); adicionar um terceiro formato fechado mantém a validação estrita e o contrato v1 documentado em `specs/012-clipboard-layer-tabs/contracts/clipboard-envelope-v1.md` continua válido para os formatos antigos.

**Alternatives considered**: embutir base64 do arquivo — proibido por Q5; envelope v2 separado — fratura a serialização existente sem necessidade.

## R12 — Paridade MCP (Q7) e audição isolada (FR-018/Q11)

**Decision (MCP)**: `manage_layer` action `create` ganha parâmetro opcional `kind: 'fireworks' | 'audio'` (default `'fireworks'`) em `src/mcp/createMcpServer.ts:367-416`; `duplicate_layer`, remoção, reordenação e o ciclo de vida `.fw` (`open_fw_show`/`save_fw_show` lendo/gravando v8) funcionam simetricamente sem mudança de assinatura. `add_cues`/coreografias passam a **recusar** camada de áudio com erro acionável (conteúdo só pela UI web). `inspect_show` passa a reportar contagem de camadas de áudio/assets/blocos. Contagem de tools permanece **18** (nenhuma tool nova — Q7); como `src/show/` muda, `typecheck:mcp` + `build:mcp` são obrigatórios e `tests/unit/mcp-standalone.test.ts` exercita o bundle estático.

**Decision (audição isolada)**: item "Ouvir" no menu contextual do bloco de áudio (`src/ui/CueContextMenu.ts`/ramo de áudio do timeline) chama `MusicPlayer.playPreview(assetId, trimStart, trimEnd)`; acionar de novo ou clique em qualquer outro lugar para (listener global de `pointerdown`, padrão já usado nos menus de `LayerTabsBar.ts:225`); iniciar Play Preview/Play Show interrompe preview em curso (FR-018).

**Rationale**: Q7 é normativo; manter 18 tools evita tocar a asserção de contagem do standalone test. A audição espelha `engine.previewSingleCue` dos fogos no domínio sonoro.

**Alternatives considered**: tool MCP `import_audio` — exigiria transferir binário pelo protocolo MCP, fora do escopo da v1 e não pedido (Q7).