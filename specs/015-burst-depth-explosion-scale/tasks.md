---

description: "Task list for feature 015 — Profundidade de Explosão Independente e Escala Manual da Explosão"
---

# Tasks: Profundidade de Explosão Independente e Escala Manual da Explosão (feature 015)

**Input**: Design documents from `specs/015-burst-depth-explosion-scale/` (plan.md, spec.md com clarifications Q1–Q5, research.md R1–R12, data-model.md, contracts/, quickstart.md)

**Prerequisites**: plan.md ✅, spec.md ✅, research.md ✅, data-model.md ✅, contracts/ ✅, quickstart.md ✅

**Tests**: INCLUÍDOS — o plan.md (Technical Context) exige cobertura Vitest explícita (`tests/unit/burst-depth.test.ts` e `burst-extent.test.ts` novos; extensões de `fw-format.test.ts`, `show-store.test.ts`, `show-clipboard.test.ts`, `mcp-server-tools.test.ts`, `deterministic-scrub.test.ts`). Tarefas de teste em vermelho (RED) precedem a implementação correspondente.

**Organization**: Tasks agrupadas por user story para implementação e teste independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefas incompletas)
- **[Story]**: User story à qual a tarefa pertence (US1–US3 do spec.md)
- Caminhos exatos de arquivo nas descrições
- Convenções do repo (AGENTS.md + skill `pyrolab-spec-workflow`): UI/docs em pt-BR, código/identificadores em inglês; `PATH="$HOME/.local/node/bin:$PATH"` antes de npm; commit por tarefa (`T0NN: <resumo pt-BR>`) com `[X]` no mesmo lote; `npm run build` + testes afetados verdes antes de marcar cada tarefa; `typecheck:mcp` + `build:mcp` obrigatórios sempre que `src/show/` ou `src/mcp/` mudar (contagem de tools MCP permanece 18); tarefas visuais só `[X]` após gate de browser real (dev server + sessão nomeada, asserções de DOM + screenshots com caminhos reportados)
- **Coordenação `.fw` (resolvida)**: a `014-audio-layer` já mesclou em `main` (v8 gravado em `FwFormat.ts` L627); v9 é o próximo número natural, sem gap — ver nota em contracts/fw-format-v9.md

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Baseline verificado e vendorização do script de smoke MCP antes de qualquer edição.

- [X] T001 Cortar a branch `015-burst-depth-explosion-scale` de `main`, confirmar baseline verde (`PATH="$HOME/.local/node/bin:$PATH" npm run build` e `npm test` — passos 1–2 de specs/015-burst-depth-explosion-scale/quickstart.md) e vendorizar `scripts/mcp-stdio-smoke.py` no repo (cópia de `~/.hermes/skills/software-development/pyrolab-spec-workflow/scripts/mcp-stdio-smoke.py`, ajustando caminhos para o bundle local), commitando-o — o script é referenciado por quickstart/T026/T030/contrato MCP mas está ausente do repo. A coordenação de versão `.fw` já está resolvida (014 mesclada em `main`; v9 natural, sem gap)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Domínio puro (`src/show/`) — cascata de profundidade de explosão, campos de estado e mutators. Pré-requisitos bloqueantes para TODAS as user stories (R1/R2 do research.md). Toda lógica aqui é pura e testável sem DOM.

**⚠️ CRITICAL**: Nenhuma user story começa antes desta fase concluir.

- [X] T002 [P] Criar `tests/unit/burst-depth.test.ts` em VERMELHO (deve FALHAR antes de T004): cascata Camada→Projeto→Plano de Partida para `resolveProjectBurstDepth`/`resolveLayerBurstDepth`/`resolveCueBurstDepth` (override de camada > fixo do projeto > auto; `source` correto `'layer'|'project'|'launch-plane'`); invariante auto ⇒ `effectiveCm`/`worldZ` idênticos ao `resolveLayerLaunchDepth` da mesma camada (FR-003); fallback de camada inexistente à primeira camada (paridade com `resolveCueLaunchDepth`); `sanitizeExplosionScalePct` clamp/inteiro e não-finito ⇒ 100. Restrições citadas: data-model.md §2.1 `ResolvedCueBurstDepth`, §2.2 resolvers, §1.4 `SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT`/`MAX_EXPLOSION_SCALE_PCT`/`DEFAULT_EXPLOSION_SCALE_PCT`
- [X] T003 Estender `src/show/ShowTypes.ts` com os campos de estado novos: `ShowSettings.burstDepthCm?`, `ShowLayer.burstDepthCm?` e `ShowCue.explosionScalePct?` + as três constantes acima em `SHOW_LIMITS`. Restrições citadas: data-model.md §1.1 `ShowSettings.burstDepthCm` (ausente ⇒ auto; faixa 250–100.000 cm escala 1:10), §1.2 `ShowLayer.burstDepthCm` (ausente ⇒ inherit; ignorado em camadas de áudio), §1.3 `ShowCue.explosionScalePct` (ausente ⇒ 100%; sem cascata — Q2; não existe em `AudioCue`)
- [X] T004 Criar `src/show/BurstDepth.ts` (módulo puro — GREEN de T002): tipos `BurstDepthMode`/`LayerBurstDepthMode`/`BurstDepthSource`/`ResolvedCueBurstDepth` e os três resolvers da cascata, reutilizando `LAUNCH_DEPTH_LIMITS`, `sanitizeLaunchDepthCm`, `launchDepthCmToWorldZ` e `isLaunchDepthBehindHorizon` de `src/show/LaunchDepth.ts`; `sanitizeExplosionScalePct`/`isValidExplosionScalePct` no padrão de `isValidLaunchDepthCm`. Restrições citadas: data-model.md §2.1 (shape completo de `ResolvedCueBurstDepth`) e §2.2 (semântica de cada resolver + invariantes 1–3). Depende de T003
- [X] T005 [P] Estender `tests/unit/show-store.test.ts` em VERMELHO (deve FALHAR antes de T006): `updateSettings({ burstDepthCm })` sanitiza e `null` remove o campo; `setLayerBurstDepth(layerId, cm|null)` espelhando `setLayerLaunchDepth` (recusa camada inexistente, no-op quando igual, `null` ⇒ delete/inherit); recusa em camada `kind === 'audio'`; `updateCue({ explosionScalePct })` aplica clamp 25–400 sem rejeitar e `null` remove o campo (⇒ 100%); clone/sanitização do projeto preserva os campos novos (settings e camada). Restrições citadas: data-model.md §1.1 `ShowSettings.burstDepthCm`, §1.2 `ShowLayer.burstDepthCm`, §1.3 `ShowCue.explosionScalePct`, §5.1 (transições de modo), §5.2 (clamp/`null` na escala)
- [X] T006 Implementar em `src/show/ShowStore.ts` (GREEN de T005): `UpdateSettingsPatch.burstDepthCm`, mutator `setLayerBurstDepth` (espelho de `setLayerLaunchDepth` ~L945, com guard de camada de áudio), `UpdateCuePatch.explosionScalePct`/`AddCueInput.explosionScalePct` com clamp via `sanitizeExplosionScalePct`, sanitização dos campos novos nos caminhos de clone (~L335 settings, ~L582+ camadas/cues) e resolvers de conveniência (`getEffectiveProjectBurstDepth`/`getEffectiveLayerBurstDepth`/`getEffectiveCueBurstDepth` espelhando os de launch depth ~L969–L986). Depende de T003, T004

**Checkpoint**: Foundation ready — domínio puro de explosão/escala pronto e testado; user stories podem começar

---

## Phase 3: User Story 1 - Profundidade de explosão independente da profundidade de partida, por projeto e por camada (Priority: P1) 🎯 MVP

**Goal**: Configuração de profundidade de explosão do projeto (padrão) e por camada (override) com a mesma mecânica da feature 010 — números em `cm` + modo visual de arraste com guia no plano de explosão e recolhimento de HUD (Q1) — fazendo o foguete voar em 3D entre os dois planos dentro do tempo de subida já definido (Q3).

**Independent Test**: partida distante (`12000 cm` em Praia à Noite) + explosão do projeto em `660 cm` → fogos nascem atrás/do horizonte, viajam em direção à câmera e detonam no plano próximo sob qualquer ângulo da câmera 3D; override em uma camada muda só ela; sem configuração, comportamento 100% idêntico ao atual; "Usar padrão"/"Herdar do projeto" restauram a cascata com preview imediato; modo de arraste recolhe a HUD e Cancelar não deixa entrada no undo (quickstart.md §Cenário US1).

### Implementation for User Story 1

- [X] T007 [US1] Voo em 3D entre os dois planos no engine: `src/engine/FireworkEngine.ts` — `CueLaunchOptions` ganha `burstDepthCm?`; `launchAtNormalizedPoint`/`launchAtScreenPoint` computam `targetZ` a partir do plano de explosão (modo fixo ⇒ `worldZ` exato SEM jitter por seed; modo auto ⇒ jitter natural atual preservado, ~L349–L364/L437–L450) e origem na superfície do plano de partida (`bottomY`/`startX` via `stageNormalizedXOnSurface` no worldZ de launch); `launchDist3D`/`visibleFloorY` computados no ponto de detonação (FR-004, R3). `src/engine/systems/RocketSystem.ts` — `RocketTrajectoryOptions.launchPlaneZ?`; quando presente e com subida, `startZ` vem do plano de partida (jitter natural só no auto), mantendo `vz0 = (targetZ - startZ) / flightTime` (tempo de subida inalterado — Q3); `Mine` (`ascentStyle === 'none'`, ~L177–L199) ignora `burstDepthCm` mantendo jato na base (FR-010). Restrições citadas: data-model.md §5.3 (regras de engine: fixo vs auto, Mine, Multi-Break no mesmo plano)
- [X] T008 [US1] Determinismo/scrub com os novos campos: `src/engine/FireworkEngine.ts` — estender `buildCuesSignature` (~L833–L850) incluindo por cue o par efetivo de explosão (`effectiveCm:configured?`) e `explosionScalePct ?? ''`, e `fireCueDeterministic` (~L812–L831) repassando `burstDepthCm`/`explosionScalePct` via `CueLaunchOptions` (R9; FR-016). O campo de escala entra na assinatura desde já (campo existe desde T003); o efeito visual chega com T017
- [X] T009 [US1] Wiring de reprodução/preview: `src/main.ts` — `onFireCue` (~L513) resolve a profundidade de explosão efetiva do cue (novo callback espelhando `resolveCueDepthForProject` ~L425 via `resolveCueBurstDepth`) e passa `burstDepthCm`/`usesClassicScreenBase` ao `engine.launchAtNormalizedPoint`; o caminho de preview isolado (`previewSingleCue`) herda pelo mesmo resolver. Depende de T006, T007
- [X] T010 [P] [US1] Projeção no plano de explosão nos guias do céu: `src/ui/SkyStageOverlay.ts` — `getCueDepth` (~L233) passa a usar callback novo `resolveCueBurstDepth` (wiring em `src/main.ts` junto aos callbacks ~L1054–L1062); marcadores, alvo, arraste de posição e guia de trajetória projetam no `worldZ` de explosão (~L131/L540), com a curva-guia conectando origem (plano de partida) → alvo (plano de explosão) em 3D; preview de drop no céu resolve o plano de explosão da camada de destino (`resolveSkyDropDepth`, FR-011/Edge Case final). Restrições citadas: data-model.md §2.2 `ResolvedCueBurstDepth.worldZ`
- [X] T011 [P] [US1] Seção "Profundidade de explosão" em `src/ui/SettingsModal.ts`: espelhando a seção de partida (~L69–L140) — input numérico em `cm` (faixa 250–100.000, step 10, ajuda com escala 1:10), botões Aplicar e "Usar padrão" (`burstDepthCm = null`; desabilitado em auto), landmarks de referência reutilizados, status pill com modo/zona, e botão "Arrastar no palco" que inicia a sessão de arraste com alvo `{ kind: 'project', plane: 'burst' }` (T013). Wiring do onChange em `src/main.ts` (~L1064 espelhando `onChangeProjectDepth`). Restrições citadas: data-model.md §5.1 (`null` ⇒ remove campo ⇒ cascata); contrato: contracts/ui-burst-depth-scale.md §1
- [X] T012 [P] [US1] Chip + popover de explosão por camada em `src/ui/TimelineView.ts`: na barra da camada ativa, novo chip (espelho de `.tl-layer-depth-btn` ~L1654–L1700) exibindo `Ncm` (override próprio, `is-fixed`) ou herança; popover espelhando `openLayerDepthPopover` (~L335+) com input `cm`, badge "Própria/Herdando", zona, botões "Herdar do projeto" (`burstDepthCm = null`) e "Arrastar no palco" (alvo `{ kind: 'layer', plane: 'burst' }`); camadas `kind === 'audio'` não renderizam o chip (mesmo gate L1673–L1681). Wiring dos mutators em `src/main.ts`. Restrições citadas: data-model.md §1.2 `ShowLayer.burstDepthCm` (herdar/ignorar áudio), §5.1; contrato: contracts/ui-burst-depth-scale.md §2
- [X] T013 [US1] Generalizar o modo visual de arraste para o plano de explosão: `src/ui/LaunchDepthOverlay.ts` — `DepthDragTarget` ganha `plane: 'launch' | 'burst'` (~L12); no plano `'burst'`, a guia tracejada é projetada no plano do ar (worldZ da explosão) via projeção de stage em vez de superfície, e o cartão flutuante mostra alvo + distância ao vivo em `cm` + zona + `Cancelar`/`Esc` + `Concluir`/`Enter`; modo `'launch'` existente inalterado. `src/main.ts` — sessão de arraste de burst espelhando o padrão `depthSession*` (~L1084–L1130): captura única por sessão, descarte net-zero, recolhimento de HUD via `#app.depth-drag-active`, exclusividade com Modo Câmera 3D. Restrições citadas: data-model.md §4 (`burstDragSession` — sessão única por arraste, descarte net-zero). Depende de T011, T012. Contrato: contracts/ui-burst-depth-scale.md §3
- [X] T014 [US1] Gate de browser do US1 (dev server + sessão nomeada): validar quickstart.md §Cenário US1 itens 1–7 — partida distante + explosão próxima com deslocamento visível na subida; câmeras 3D; duas camadas em planos distintos; restauração "Usar padrão"/"Herdar do projeto"; oclusão atrás do horizonte (`50000 cm`); modo de arraste (HUD recolhe, Cancelar sem entrada no undo, Concluir confirma); show sem configuração idêntico ao atual. Asserções de DOM programáticas como ground truth + screenshots salvos com caminhos absolutos reportados; só marcar `[X]` após verificação real. Depende de T007–T013

**Checkpoint**: US1 totalmente funcional e testável sozinha — MVP da feature (lançamento distante + explosão próxima)

---

## Phase 4: User Story 2 - Ajuste manual do tamanho da explosão por fogo, com ícone de escala no alvo selecionado (Priority: P1)

**Goal**: Fator de escala de explosão por fogo (padrão 100%, faixa 25–400%) ajustado por ícone `↗↙` na região superior direita do alvo selecionado, com círculo-guia (~90% da extensão das partículas com padding) e arraste radial ao vivo; o fator compõe multiplicativamente com a compensação automática por profundidade e afeta somente a detonação (Q4: áudio intocado).

**Independent Test**: selecionar fogo → ícone visível junto ao alvo → clicar e segurar exibe círculo-guia + pill de % → arraste radial cresce/reduz com clamp nas bordas → soltar confirma (vale em preview, Play Show e scrub) e Desfazer restaura; dois fogos idênticos 100% vs 200% têm subidas indistinguíveis e explosões proporcionais; duplo clique restaura 100%; Play Show/Modo Teste limpos (quickstart.md §Cenário US2).

### Tests for User Story 2 (RED first) ⚠️

- [X] T015 [P] [US2] Criar `tests/unit/burst-extent.test.ts` em VERMELHO (deve FALHAR antes de T016): `estimateBurstExtentM` finito > 0 para os 17 tipos (snapshot numérico com tolerância, incluindo `mine` — extensão do jato); `BURST_GUIDE_RATIO === 0.9`. Restrições citadas: data-model.md §3 (tabela pura + ratio)

### Implementation for User Story 2

- [X] T016 [US2] Criar `src/show/BurstExtent.ts` (módulo puro — GREEN de T015): `estimateBurstExtentM(type)` com tabela de 17 entradas calibrada a partir das velocidades-base dos geradores em `src/engine/bursts/*` (peony 27–32, chrysanthemum 30–35, willow 21–26, brocade 28–34, kamuro 33–40, ring 26–30 m/s etc.) × tempo de vida típico das estrelas × `BURST_GUIDE_RATIO = 0.9`; uso exclusivo de UI transitória (nunca simulação/`.fw`/undo/MCP). Restrições citadas: data-model.md §3. Depende de T015
- [X] T017 [US2] Fator de escala aplicado somente na detonação no engine: `src/engine/systems/RocketSystem.ts` — `Rocket` guarda `explosionScaleFactor?` (default 1.0) lado a lado com `visualScale` (que segue descrevendo subida/rastro/tremor) e o repassa apenas no `onDetonate` de detonação (~L543) e no caminho instantâneo do `Mine`; `RocketDetonationCallback` (~L98–L114) ganha o parâmetro opcional final. `src/engine/FireworkEngine.ts` — `CueLaunchOptions.explosionScalePct?` → factor; em `handleDetonate` (~L592–L700) compor `computeDepthVisualScale(plano de explosão) × (explosionScalePct ?? 100)/100` aplicado SOMENTE a spawns de detonação (`sparks.beginBurstScale`, flash, luz `areaRadius`, puffs de fumaça, grupo do `ParticleLightAggregator`, geradores via `BurstContext`); áudio (`onBurst`) intocado (Q4); subida/rastro/clarão de boca usam o escala do plano de partida sem o fator (FR-009/SC-004, R4). Restrições citadas: data-model.md §5.3 (composição de escala)
- [X] T018 [US2] Alça de escala no alvo selecionado: `src/ui/SkyStageOverlay.ts` — `DragHandleKind` ganha `'scale'` (~L53); ícone seta diagonal dupla `↗↙` (SVG inline, região superior direita do `.sky-marker.selected`, cursor `nesw-resize`, área clicável ~24–28 px, cor via `--marker-color` com realce no hover) renderizado só em `builder`; `pointerdown` inicia arraste transitório — círculo-guia (raio = `estimateBurstExtentM(type) × BURST_GUIDE_RATIO × escala atual` projetado no plano de explosão) + pill `%` ao vivo; mapeamento radial clamp 25–400 (mais longe ⇒ maior); store NÃO tocado durante o move; `pointerup` ⇒ commit único `store.updateCue(cueId, { explosionScalePct })` dentro de `captureGestureEdit` (net-zero ⇒ descarte); duplo clique ⇒ 100%; múltipla seleção ⇒ só o fogo manipulado/primário; suprimido em modo câmera/play-show/sandbox. `src/main.ts` — callback novo `onChangeExplosionScale` (~L1040 espelhando `onMoveCueTarget`). `src/style.css` — estilos do ícone/círculo-guia/pill (minimalista, translúcido). Restrições citadas: data-model.md §4 (`scaleDragPct` transitório), §5.2; contrato: contracts/ui-burst-depth-scale.md §4
- [X] T019 [P] [US2] Inspetor de cue com escala em `src/ui/TimelineView.ts`: `renderInspector` (~L1298+) mostra "Explosão: N%" do fogo em foco + botão de restauro em 1 clique para 100% (FR-008). Depende de T006
- [X] T020 [US2] Gate de browser do US2 (dev server + sessão nomeada): validar quickstart.md §Cenário US2 itens 1–5 — ícone no alvo (~24–28 px, `nesw-resize`), círculo-guia + % ao vivo durante o arraste, clamp nas bordas sem travar UI, commit + Desfazer, comparativo determinístico 100% vs 200% (subidas idênticas — SC-004 — e explosões proporcionais em scrub), duplo clique ⇒ 100%, Play Show/Modo Teste sem elementos de edição. Screenshots com caminhos reportados; só marcar `[X]` após verificação real. Depende de T016–T019

**Checkpoint**: US1 e US2 ambas funcionais e testáveis independentemente

---

## Phase 5: User Story 3 - Persistência em `.fw`, paridade MCP, Modo Teste e determinismo (Priority: P2)

**Goal**: Salvamento/restauração fiel em `.fw` v9 com retrocompatibilidade integral v1–v8, paridade total das tools MCP existentes (contagem 18), Modo Teste respeitando as profundidades efetivas do projeto e reconstrução determinística por scrub.

**Independent Test**: configurar explosão (projeto+camada) e escalas → salvar/reabrir `.fw` restaura exatamente (modos inclusos); `.fw` antigo abre em auto/100% com aparência idêntica; MCP lê/altera os mesmos valores com efetivos refletidos e sync ao vivo; Modo Teste usa partida+explosão efetivas do projeto com escala 100%; duplicação/cola preservam escala e override de camada (quickstart.md §Cenário US3).

### Tests for User Story 3 (RED first) ⚠️

- [X] T021 [P] [US3] Estender `tests/unit/fw-format.test.ts` em VERMELHO (deve FALHAR antes de T024): roundtrip v9 com settings+camada+cue configurados (modos auto/fixed/inherit e percentuais exatos); show limpo ≈ bytes do v8 exceto versão; matriz legada v1–v8 verde SEM edições nos casos existentes; recusa atômica de `burstDepthCm`/`explosionScalePct` fora de faixa; bit de burst depth em camada de áudio ignorado tolerantemente. Contrato: contracts/fw-format-v9.md §4–§6
- [X] T022 [P] [US3] Estender `tests/unit/show-clipboard.test.ts` + `tests/unit/show-store.test.ts` em VERMELHO (deve FALHAR antes de T025): envelope `'cues'` carrega `explosionScalePct` opcional com validação atômica entry-a-entry (fora da faixa ⇒ recusa com mensagem acionável); colar/duplicar (`duplicateCue`, `duplicateCues`) preserva a escala do original; mover para outra camada não toca escala (FR-018/Q5 — herança por resolução, sem campo novo no cue); `duplicateLayer` preserva `burstDepthCm`. Restrições citadas: data-model.md §5.2
- [X] T023 [P] [US3] Estender `tests/unit/mcp-server-tools.test.ts` em VERMELHO (deve FALHAR antes de T026): catálogo expõe `burstDepthRange`/`explosionScaleRange`; `create_show`/`update_show_settings` aceitam `burstDepthCm` (`null` ⇒ automático); `manage_layer` action `set_burst_depth` (+ campo em `create`) recusa camada de áudio com erro pt-BR; `add_cues`/`update_cues` aceitam `explosionScalePct` (fora da faixa ⇒ erro acionável citando o range — sem clamp silencioso na borda MCP); `inspect_show` reporta `burstDepth` efetivo por projeto/camada e `explosionScalePct` por cue. Contrato: contracts/mcp-burst-parity.md §1–§6

### Implementation for User Story 3

- [X] T024 [US3] Implementar `.fw` v9 em `src/show/FwFormat.ts` (GREEN de T021): `FORMAT_VERSION_V9 = 9` (~L32–L39, writer ~L627), bits `FLAG_CUSTOM_BURST_DEPTH = 0x40` (settings, float64 condicional após o bloco câmera/launch-depth ~L446–L456), `LAYER_FLAG_CUSTOM_BURST_DEPTH = 0x10` (camada, nunca para áudio — paridade com a regra do launch depth ~L473–L479), `CUE_FLAG_EXPLOSION_SCALE = 0x40` (cue, float64 após os condicionais de trajetória); gate `hasV9Fields` (~L787–L792); validações de decode e expansão do estimador de capacidade do `BinaryWriter`. Depende de T021. Contrato: contracts/fw-format-v9.md §2–§4
- [X] T025 [US3] Preservação em clipboard/duplicação/clone (GREEN de T022): `src/show/ShowClipboard.ts` — campo opcional `explosionScalePct` no envelope `'cues'` (serialização ~L344–L351 e validação atômica ~L768+ no padrão dos campos trajectory); `src/show/ShowStore.ts` — `duplicateCue` (~L2459–L2487) e `duplicateCues` carregam a escala do original; clone/sanitização de camada preserva `burstDepthCm` (~L592–L595); `duplicate_layer` (MCP/store) preserva o override. Depende de T022, T006
- [X] T026 [US3] Paridade MCP completa (GREEN de T023): `src/mcp/createMcpServer.ts` — schemas `burstDepthCm` em `create_show`/`update_show_settings` (~L206/L326 espelhando `launchDepthCm`), action `set_burst_depth` + campo em `create` no `manage_layer` (~L379–L496), `explosionScalePct` em `add_cues`/`update_cues` (~L682/L742), limites no mirror de catálogo (`src/show/FireworkCatalog.ts`) e atualização das descrições das tools (pt-BR — grep do texto antigo repo-wide por drift); `src/mcp/ShowSession.ts` — validações + guard de áudio espelhando ~L854–L860; `src/show/ShowDiagnostics.ts` — `inspectShow` reporta `burstDepth` (projeto ~L300, camadas ~L222) e escala por cue. Depois: `typecheck:mcp` + `build:mcp` (contagem 18 inalterada em `tests/unit/mcp-standalone.test.ts`) + smoke stdio (`scripts/mcp-stdio-smoke.py`). Depende de T023, T004–T006. Contrato: contracts/mcp-burst-parity.md
- [X] T027 [US3] Modo Teste e ponte ao vivo: `src/main.ts` — `triggerSandboxLaunch` (~L2255–L2274) resolve a profundidade de explosão efetiva do PROJETO (espelho de `resolveSkyDropDepthForProject` ~L428–L433) e passa via `CueLaunchOptions.burstDepthCm`; disparos livres com escala 100% (FR-015). Verificar que a ponte local (`src/ui/McpBridgeClient.ts`/`src/mcp/LiveBridgeServer.ts`) sincroniza os campos novos sem mudança de protocolo e que o "Desfazer" rápido cobre as novas mutações (pilha global do store)
- [X] T028 [US3] Validação de determinismo: estender `tests/unit/deterministic-scrub.test.ts` com reconstrução idêntica em dois planos de explosão e escalas variadas (mesma seed + mesmas configurações ⇒ frame bit a bit em scrub/pausa/retomada — FR-016); incluir caso Multi-Break (todos os estágios detonam no mesmo plano efetivo da camada — FR-010) e rodar o alvo estrito isolado: `npm test -- tests/unit/deterministic-scrub.test.ts` (< 100 ms; o guard in-suite é tolerante a carga por decisão de `main@6fc3683`). Depende de T008, T017

**Checkpoint**: US1–US3 independentemente funcionais — persistência, MCP, sandbox e determinismo completos

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Drift de documentação, verificação final ponta a ponta.

- [X] T029 [P] Grep de drift de documentação repo-wide pelas strings antigas (contagens de tools, versões `.fw`, descrições): `AGENTS.md`, `README-MCP.md` e descrições de tools/resources/prompts em `src/mcp/createMcpServer.ts` — corrigir o que a feature invalida (nova seção da feature 015 no AGENTS.md: profundidade de explosão + escala; `.fw` v9; ranges do catálogo) e regenerar o bundle MCP se descrições mudaram
- [ ] T030 Rodar a validação completa de `specs/015-burst-depth-explosion-scale/quickstart.md`: build, suite inteira, scrub estrito isolado, `typecheck:mcp` + `build:mcp`, smoke stdio e cenários US1–US3 (reuso dos gates de browser T014/T020); incluir verificação explícita de SC-007: reproduzir show com 2+ camadas em planos de explosão distintos e escalas variadas com `?debug=1` (EngineStats) durante o gate de browser, registrando ausência de degradação de framerate percebida vs baseline pré-feature; registrar pendências honestas (cenário manual não exercitado fica `[ ]` com nota datada do que foi verificado e por qual mecanismo)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências — cortar branch + baseline verde + vendorizar `scripts/mcp-stdio-smoke.py`
- **Foundational (Phase 2)**: depende do Setup — BLOQUEIA todas as user stories
- **US1 (Phase 3)** e **US2 (Phase 4)**: após Foundational; independentes entre si (US2 consome os campos/mutators de T003/T006, não código de US1), mas a ordem de prioridade sugerida é US1 → US2 (MVP primeiro)
- **US3 (Phase 5)**: após Foundational; T026/T028 dependem de tarefas de US1/US2 que tocam os mesmos arquivos (`FireworkEngine.ts`, `main.ts`)
- **Polish (Phase 6)**: após as stories desejadas concluídas

### Within Each User Story

- Testes RED primeiro e falhando antes da implementação correspondente
- Domínio puro (`src/show/`) → engine (`src/engine/`) → UI (`src/ui/` + `src/main.ts`) → gate de browser
- `src/show/` ou `src/mcp/` alterados ⇒ `typecheck:mcp` + `build:mcp` no mesmo lote do commit

### Parallel Opportunities

- Phase 2: T002 e T005 paralelos (arquivos de teste distintos); T003 é pré-requisito de T004/T006
- Em US1: T010, T011 e T012 são paralelos entre si no componente principal (SkyStageOverlay / SettingsModal / TimelineView) — atenção: os wittings em `src/main.ts` de T010–T012 devem ser serializados ou coordenados
- Em US2: após o RED T015, T016 (impl. BurstExtent) e T019 (inspetor, depende só de T006) são paralelos; T017 (engine) e T018 (overlay/UI) tocam arquivos distintos e podem paralelizar após o domínio pronto
- Em US3: T021, T022 e T023 (REDs) paralelos (arquivos de teste distintos)

---

## Parallel Example: User Story 3

```bash
# REDs paralelos (arquivos de teste distintos):
Task: "Estender tests/unit/fw-format.test.ts (v9 roundtrip + matriz legada)"
Task: "Estender tests/unit/show-clipboard.test.ts + show-store.test.ts (preservação de escala/override)"
Task: "Estender tests/unit/mcp-server-tools.test.ts (schemas + guards + efetivos)"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 Setup + Phase 2 Foundational (CRITICAL — bloqueia tudo)
2. Phase 3 US1: profundidade de explosão por projeto/camada com voo 3D, guias e modo de arraste
3. **STOP and VALIDATE**: quickstart §Cenário US1 + gate de browser (T014)

### Incremental Delivery

1. Setup + Foundational → domínio puro testado
2. + US1 → lançamento distante + explosão próxima (MVP!)
3. + US2 → escala manual por fogo com alça no alvo
4. + US3 → `.fw` v9, MCP, sandbox e determinismo (trabalho autoral persistido)
5. Polish → docs/quickstart finais

### Commits

Um commit por tarefa (ou grupo fechado) com padrão `T0NN: <resumo pt-BR>`, marcando `[X]` no mesmo lote; árvore limpa entre tarefas (convenção do repo).

---

## Notes

- [P] = arquivos diferentes, sem dependência de tarefas incompletas
- Tarefas visuais (T014, T020 e qualquer UI com feedback ao vivo) só `[X]` após gate de browser real com screenshots reportados — convenção da skill `pyrolab-spec-workflow`/`references/browser-visual-gate.md`
- Verificação MCP end-to-end sem cliente: `scripts/mcp-stdio-smoke.py` (handshake + contagem 18 + live call)
- Evitar: conflitos no mesmo arquivo entre tarefas paralelas (`src/main.ts` é tocado por várias — serializar wittings), clamp silencioso na borda MCP (clamp é comportamento de UI/arraste, API recusa com erro acionável), fator de escala vazando para subida/áudio (SC-004/Q4)