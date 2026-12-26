# Research: Controles de Reprodução do Show em Tela Cheia (Play Bar)

Phase 0 do `/speckit-plan` — decisões técnicas que alimentam plan/data-model/contracts.
Âncoras de código verificadas por leitura direta nesta sessão (arquivos citados com file:line reais).

## R1 — Onde vive o transporte do Play Show (pause/resume/seek)

**Decision**: Estender `src/show/ShowPlayback.ts` (classe pura, já testada em
`tests/unit/show-playback.test.ts`) para permitir `pause()`/`resume()`/novo
`seekShow(timeSec)` também quando `mode === 'play-show'`. Hoje os guards são
estritos em preview: `pause()` (`ShowPlayback.ts:278-282`) e `resume()`
(`:284-302`) retornam se `this.mode !== 'preview'`, e o seek existente é
`seekPreview()` (`:304-327`). A extensão torna os guards mode-aware sem
mudar a máquina de estados (`playing | paused | waiting-clear |
waiting-loop-delay | finished-dark | stopped`) nem o comportamento de preview.

**Rationale**: o loop RAF do `main.ts` (bloco `appMode === 'play-show'`,
~L3749-3770) já chama `playback.step(FIXED_SIM_DT, ...)` por passo fixo e
`playback.syncToWallTime(now)` — pausar o playback já congela o avanço do
tempo; falta só (a) liberar os guards de modo e (b) congelar também
`engine.stepSimulation` no RAF quando `playback.getState() === 'paused'`
(fiação de 3 linhas em `main.ts`). Camada pura + Vitest conforme convenção.

**Alternatives considered**: (a) estado de pause fora do playback, num
wrapper de UI — rejeitado: duplicaria a máquina de estados e quebraria o
contrato de um único dono do tempo; (b) `ctx.suspend()` do AudioContext como
mecanismo de pause — rejeitado como mecanismo PRINCIPAL (ver R3), mas
complementar para engolir caudas já agendadas.

## R2 — Duração total da barra (Q9): fórmula determinística reaproveitada

**Decision**: Nova função pura `computeTotalShowDurationSec(project)` em
`ShowPlayback.ts`: máximo entre `project.durationSec`, o fim de cada bloco de
áudio visível (`audioCueEndSec`, já existente em `:59-61`) e, para cada fogo
visível, `cue.startTime + max(resolveCueTiming(cue).totalDurationSec + 2.0,
resolveCueTiming(cue).ascentSec + 7.2)` — exatamente a fórmula de cauda
visual que o próprio motor usa para decidir quais cues overlapam um instante
de seek (`src/engine/FireworkEngine.ts:1008`, dentro de `seekShowToTime`).

**Rationale**: Q9 exige "duração total da timeline incluindo o período de
espera até a última faísca/fumaça apagar". A fórmula de `:1008` é a
definição canônica no código do que "a cauda visual de um cue" significa —
reaproveitá-la garante que a barra, o clamp do scrubbing e o rebuild
determinístico concordem entre si (SC-002). `resolveCueTiming` já é importado
na camada pura (`FireworkTiming.ts:79`). A espera do loop (`LOOP_CLEAR_DELAY_SEC
= 3.0`, `:23`) NÃO entra na duração exibida: é intervalo pós-fim, não tempo de
show — o limite direito da barra é o fim da cauda, coerente com "ir para o
finale".

**Alternatives considered**: (a) medir o tempo real até `engine.isIdle()` —
rejeitado: não determinístico, depende de frame rate e não pode ser usado em
função pura testável; (b) somar `LOOP_CLEAR_DELAY_SEC` à duração — rejeitado:
inflaria a barra com tempo que não é do show e contradiz o texto "0:12 / 1:30".

## R3 — Congelamento de áudio no pause/scrubbing

**Decision**: Pause = (1) `playback.pause()` congela tempo/cues; (2) fiação em
`main.ts` chama `musicPlayer.stopAllBlocks()` e aplica ganho zero temporário
nos masters (`FireworkAudio.setMuted-like`, sem tocar a curva pura
`computeDelay` — invariantes pinadas); resume = retoma blocos ativos via
`syncAudioBlocks` (já existe no playback) + restaura ganho. Scrubbing
contínuo (Q7) = mesma trilha: ao iniciar o arrasto, silencia (ganho 0 + para
blocos de música), pausa o avanço automático; a cada `pointermove` na linha,
`engine.seekShowToTime(getVisibleShowCues(project), t, ...)` reconstrói o céu
silenciosamente (`seekShowToTime` já é "always silent" por contrato,
`FireworkEngine.ts:985-990`); ao soltar, restaura o estado anterior de
reprodução (tocando ou pausado) e o ganho.

**Rationale**: `seekShowToTime` é o caminho determinístico já validado pelo
autosave/preview (reconstrói < 100 ms) e por natureza não emite áudio —
casa exatamente com Q7 ("silencia o áudio e pausa o avanço automático
enquanto arrasta, atualizando o céu visualmente"). O `MusicPlayer` não tem
pause interno (só `stopBlock`/`stopAllBlocks`, `MusicPlayer.ts:295-310`);
parar blocos no scrub e re-sincronizá-los no release via offset exato
(`activeAudioPlanAt`, `ShowPlayback.ts:67-93`) mantém a música na posição
certa sem novo scheduler.

**Alternatives considered**: (a) `AudioContext.suspend()` como pause global —
rejeitado como único mecanismo: congelaria o relógio do Web Audio junto com o
hardware e complicaria o resume (lookahead já agendado); manter ganho-0 +
stop/restart de blocos é suficiente e reversível; (b) editar `computeDelay`
para pausar eventos — proibido pela convenção do repositório (matriz de
monotonicidade pinada em `audio-acoustics.test.ts`).

## R4 — Persistência de volume: `.fw` v11 com apêndice appended (não reutilizar bits do v10)

**Decision**: `ShowSettings.volumePct?: number` (inteiro 0–100; ausente =
100 = comportamento clássico). Codec: bump `FORMAT_VERSION_V11 = 11`; o
apêndice de presentation flags do v10 (`FwFormat.ts:672-679` encode,
`:1258-1263` decode) permanece intocado; para v11+ grava-se UM `uint8` extra
APÓS ele (`volumePct`, sempre presente em v11 — 0..100 cabe em uint8), lido
com gate `hasV11Fields`. CRC-32/sentinela/estrutura legada untouched.
Autosave (feature 017) herda de graça: `CacheRecord.fw` é o payload de
`encodeFwFile` (`SessionAutosavePolicy.ts:14-21`) — sem mudança de schema do
cache.

**Rationale**: convenção do repositório para novo estado persistido (skill
pyrolab-spec-workflow): apêndice appended + gate de versão, nunca
reestruturar o codec. Os bits 3–7 do byte de presentation flags do v10 são
"reserved, tolerated on decode" — mas guardá-los ali implicaria que arquivos
v10 gravados por builds ANTIGAS (sem volume) teriam o bit lido por builds
novas e vice-versa, ambiguidade indesejável; um byte próprio com gate de
versão é inequívoco. `muted` já persiste via `FLAG_MUTED` (0x04, boolFlags)
desde sempre — só o volume é novo. Writer bump exige atualizar as 14
asserções `toBe(10)` em `tests/unit/fw-format.test.ts` no mesmo lote (matriz
de decode legada intocada — é o que "matrix green sem edições" significa).

**Alternatives considered**: (a) reutilizar bits reservados do byte v10 —
rejeitado pela ambiguidade cross-version acima; (b) tabela appended dedicada
(como assets de áudio do v8) — overkill para 1 uint8; (c) sem bump, sempre
gravar o byte — quebraria a leitura estrita versionada (mesmo argumento da
research da feature 019).

## R5 — Aplicação do volume nos dois consumidores de áudio

**Decision**: `FireworkAudio.setVolume(pct: number)` escala o alvo do
`masterGain` existente (`0.85` hoje, `FireworkAudio.ts:84/119`) para
`0.85 * clamp(pct,0,100)/100`; idem `MusicPlayer.setVolume(pct)` escala o
seu master (`1.0`, `MusicPlayer.ts:51/70`). Mudo continua sendo gate
independente (`muted ? 0 : alvo`) — mudo não sobrescreve o nível salvo (edge
case da spec). Q8 (desmutar ao aumentar acima de 0%) é lógica da fiação em
`main.ts`: quando `volumePct` passa de 0 partindo de mutado, chama o toggle
de unmute junto com `store.updateSettings({ volumePct, muted: false })`.

**Rationale**: ambos os consumidores já centralizam saída num único GainNode;
escalar o alvo preserva compressor/reverb/atenuação por distância intactos
(invariante da feature 014). Sem novo nó global: um master único compartilhado
entre fogos e música criaria acoplamento indevido entre as duas classes que
hoje têm contexts próprios.

**Alternatives considered**: (a) GainNode global entre os dois — rejeitado:
as classes são instanciadas separadamente em `main.ts:112/115` com contexts
independentes e o mudo já é espelhado por convenção; (b) volume por cue —
fora de escopo (Assumptions: "sem mixing por camada/elemento").

## R6 — Dirty/undo das alterações de volume/mudo (Q6)

**Decision**: Alterações de `volumePct`/`muted` passam por
`store.updateSettings(...)` (que já marca dirty e avança a revisão autoral —
`ShowStore.ts:748+`, `if (!changed) return;` no fim) com o mesmo padrão de
gesto do toggle de mudo existente (`main.ts:1547-1554`: `captureGestureEdit`
+ `store.updateSettings({ muted })`). Arrasto contínuo no dropdown/Play Show
colapsa em UMA entrada de undo via a flag de gesto (mesmo mecanismo do
arraste de cue). Play Show também marca dirty (Q6): o store é o mesmo objeto
independentemente do modo.

**Rationale**: reuso literal do caminho já existente para `muted` — zero
conceito novo; autosave (gate de revisão autoral da feature 017) e "Salvar"
passam a cobrir volume sem nenhum trabalho extra.

**Alternatives considered**: campo fora do `ShowSettings` com persistência
própria — rejeitado: Q3 exige que seja configuração do projeto, e todo o
pipeline dirty/undo/cache já é keyed em `ShowSettings`.

## R7 — UI: barra flutuante (PlayShowBar) + dropdown da TopBar

**Decision**: Novo `src/ui/PlayShowBar.ts` (convenção de overlays
existentes: construtor com callbacks, método `update(...)` chamado pelo RAF
ou por `onTimeUpdate`, visibilidade governed por classe CSS sob
`#app.mode-play-show`). Revelação: listener `pointermove` global ativo só em
play-show; zona de revelação = 96 px da borda inferior; atraso de ocultação
= 1200 ms sem ponteiro na zona (valores finos são decisão de planejamento
conforme Assumptions). Edge case "mouse já na zona no início": a barra nasce
visível se o ponteiro estiver na zona no frame inicial. Scrubbing: pointer
events na linha de progresso com `setPointerCapture`; durante o arrasto,
`main.ts` entra em modo scrub (R3). Teclado: o handler global de keydown já
tem branch early-return para play-show (`main.ts:3356-3363`) — estender ali
com espaço/←/→/↑/↓ (ESCAPE intocado, duplo-ESC preservado). Dropdown da
TopBar: novo popover vertical no botão `tb-mute-btn` (`TopBar.ts:209/599`),
aberto por `mouseenter`/fechado por `mouseleave` com pequeno delay de
grace, integrado ao `closeAllPopovers()` existente (`TopBar.ts:882`) para
exclusão mútua; clique do botão mantém o toggle de mudo.

**Rationale**: segue o padrão de overlay discreto do repositório (z-index
escalado em `style.css`, HUD 100% recolhida fora do play-show já resolvido
pela lista `#app.mode-play-show ... { display: none }` em `style.css:156-170`
— a PlayShowBar fica FORA dessa lista por construção). Barra de volume
arrastável reusa convenção de drag do repositório (pointer capture + ghost
não necessário para slider inline; cursor `grab`).

**Alternatives considered**: (a) estender `ToastOverlay`/`TopBar` com a barra
— rejeitado: sobreposição de responsabilidades e acoplamento de ciclo de
vida; (b) dropdown por clique — rejeitado por Q2 (hover), clique fica para
mudo.

## R8 — Paridade MCP (sem tool nova; contagem 20 preservada)

**Decision**: `create_show` e `update_show_settings` ganham o campo opcional
`volumePct` (`z.number().int().min(0).max(100).optional()`, refused com erro
acionável fora do intervalo — validador estrito como os campos booleanos da
feature 019); `inspect_show` reporta `volumePct` EFETIVO (`undefined ⇒ 100`,
nunca ausente — convenção dos settings efetivos). `ShowSession.updateSettings`
propaga para o patch do store. Live-bridge herda via codec `.fw` (payload do
snapshot é `encodeFwFile`) — nenhum endpoint novo; provar com round-trip
encode/decode no teste de bridge existente.

**Rationale**: settings de projeto seguem o template da feature 019
(`createMcpServer.ts:343+` schema + `ShowSession.ts:724+` validação). Contagem
de tools permanece 20 ⇒ as asserções `toHaveLength(20)`/`toBe(20)`/títulos
"(20 tools)" NÃO mudam; mesmo assim o gate MCP (`typecheck:mcp` +
`build:mcp` + smoke `--expect-tools 20`) roda porque `src/mcp/` e `src/show/`
são tocados.

**Alternatives considered**: tool dedicated de transporte (pause/seek remoto)
— fora de escopo da spec (Q1: controles são locais do Play Show; a ponte já
recusa comandos durante play-show, `main.ts:2538-2543`).