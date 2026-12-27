---

description: "Task list for Desempenho e Fluidez da Interface do Planejador"
---

# Tasks: Desempenho e Fluidez da Interface do Planejador

**Input**: Design documents from `/specs/022-ui-responsiveness-perf/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/ui-perf-contracts.md](contracts/ui-perf-contracts.md), [quickstart.md](quickstart.md)

**Tests**: Testes unitários incluídos para a lógica pura nova (`ShowChangeFlags` e `TimelineWindow`) seguindo o padrão Vitest do repositório (`src/show/__tests__/`).

**Organization**: Tarefas agrupadas por user story para permitir implementação e validação independentes, com paridade funcional absoluta (FR-011).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependências incompletas)
- **[Story]**: User story correspondente (`US1`..`US5`)
- Caminhos exatos relativos à raiz do repositório

---

## Phase 1: Setup (Baseline & Verification)

**Purpose**: Confirmar baseline limpo antes das otimizações internas.

- [X] T001 Executar suíte base e build de referência (`npm test` e `npm run build`) para registrar o estado inicial sem regressões em `package.json`
- [X] T002 [P] Conferir todos os pontos de `emit()` e `updateView()` em `src/show/ShowStore.ts` e pontos de medição `window.innerWidth/innerHeight` em `src/engine/SceneRenderer.ts` e `src/ui/SkyStageOverlay.ts`

---

## Phase 2: Foundational (Notificações Segmentadas no Store)

**Purpose**: Infraestrutura compartilhada de `ShowChangeFlags` (conforme `data-model.md` §1) que destrava o ganho de performance da US1 e US2 sem quebrar compatibilidade com listeners existentes.

**⚠️ CRITICAL**: Concluir antes de iniciar US1 e US2.

- [X] T003 [P] Definir `ShowChangeFlags`, `ALL_SHOW_CHANGES`, `NO_SHOW_CHANGES` e `mergeShowChangeFlags()` em `src/show/ShowTypes.ts` conforme `data-model.md` (`ShowChangeFlags`: `authorial`, `structure`, `settings`, `audio`, `selection`, `playhead`, `zoomOrSnap`, `activeLayer`, `timelineHeight`, `heatmap`)
- [X] T004 Atualizar `ShowStoreListener`, `emit(flags?)`, `updateView()` e combinação OR em `batch()` em `src/show/ShowStore.ts` (mantendo retrocompatibilidade para listeners com 2 parâmetros e usando `ALL_SHOW_CHANGES` como fallback seguro em `loadProject`/`resetNew`/mutações estruturais)
- [X] T005 [P] Criar testes unitários para flags segmentadas, `updateView()` granular e merge em `batch()` em `src/show/__tests__/show-change-flags.test.ts`

**Checkpoint**: Fundação pronta — `ShowStore` emite flags precisas sem quebrar nenhum teste existente.

---

## Phase 3: User Story 1 - Cliques e seleções instantâneos sem travamentos (Priority: P1) 🎯 MVP

**Goal**: Eliminar rebuilds completos da timeline, do `SettingsModal` e do céu 3D em cliques de seleção e outras mudanças puramente visuais.

**Independent Test**: Abrir um show com 2.000 fogos; clicar para trocar seleção e verificar atualização visual imediata (`< 16 ms`) sem reconstruir régua, lista completa de blocos, modal de configurações ou céu 3D.

### Implementation for User Story 1

- [X] T006 [US1] Implementar `updateSelectionFast(project)` em `src/ui/TimelineView.ts` (atualizando apenas `.selected`/`.primary-selected` nos blocos já montados e `renderInspector(project)`, sem tocar `rulerEl`, `lanesEl.innerHTML` ou `trackLabelsEl`) conforme `contracts/ui-perf-contracts.md` §3
- [X] T007 [P] [US1] Adicionar guarda em `SettingsModal.syncProject()` em `src/ui/SettingsModal.ts` para não reconstruir o modal quando fechado ou quando os dados exibidos (`settings`/estrutura relevante) não mudaram
- [X] T008 [US1] Atualizar o subscriber de `store.subscribe((project, isDirty, changes) => ...)` em `src/main.ts` para seguir a matriz mínima de `contracts/ui-perf-contracts.md` §1 (seleção → `updateSelectionFast` + `skyOverlay.render`; playhead → fast path; `settingsModal.syncProject` e `mcpBridge.notifyManualEdit` apenas quando aplicável; evitar `syncBuilderSkyToPlayhead(false)` em seleção pura)
- [X] T009 [US1] Validar que mutações de seleção múltipla, banner de seleção fora da camada ativa, `undo/redo` e `SettingsModal` continuam íntegros sem rebuilds redundantes (`src/main.ts`, `src/ui/TimelineView.ts`, `src/ui/SettingsModal.ts`)

**Checkpoint**: US1 completa e testável isoladamente (MVP imediato para eliminar `< 0.5 FPS` em cliques).

---

## Phase 4: User Story 2 - Gestos contínuos suaves na timeline (Priority: P2)

**Goal**: Agrupar todos os eventos contínuos de `pointermove` na timeline em no máximo 1 atualização visual por quadro (`requestAnimationFrame`), com flush síncrono garantido ao soltar o ponteiro.

**Independent Test**: Em show de ≥ 700s com zoom alto, arrastar o playhead (scrub) e mover blocos continuamente; confirmar máximo de 1 atualização por quadro e posição final exata ao soltar.

### Implementation for User Story 2

- [X] T010 [US2] Adicionar agendador `rAF` único para `pointermove` (`scrub`, `clipDrag`, `groupDrag`, `peakDrag`, `stretchDrag`, `audioTrimDrag`, `audioClipDrag`, `marqueeDrag`, `dockResizeDrag`) com cancelamento e flush síncrono em `pointerup`/`pointercancel` em `src/ui/TimelineView.ts`
- [X] T011 [US2] Garantir que `onScrubPlayhead` em `src/main.ts` atualize apenas o playhead via caminho rápido (`setPlayheadFast` + `skyOverlay.updatePlayhead` + `engine.seekShowToTime` no máximo 1×/frame) sem disparar rebuild completo da timeline ou do modal
- [X] T012 [US2] Verificar término de gestos contínuos (snap, colisão e entrada única de undo ao soltar o ponteiro) e confirmar ausência de atraso entre posição final do ponteiro e estado gravado em `src/ui/TimelineView.ts` e `src/main.ts`

**Checkpoint**: US1 e US2 funcionam de forma independente; arrasto e scrub rodam alinhados ao vsync.

---

## Phase 5: User Story 3 - Timeline escalável para shows longos e densos (Priority: P3)

**Goal**: Virtualizar horizontalmente a régua e os blocos da timeline para que o custo de DOM seja proporcional à janela visível e não à duração total do show.

**Independent Test**: Em show de 700+ segundos com zoom alto, confirmar redução ≥ 75% de elementos `.tl-tick` no DOM e rolagem horizontal suave sem áreas vazias ou blocos perdidos.

### Tests & Pure Helper for User Story 3

- [X] T013 [P] [US3] Criar helper puro `src/show/TimelineWindow.ts` implementando cálculo de `TimelineViewportWindow` (`data-model.md` §2: `scrollLeftPx`, `clientWidthPx`, `overscanPx`, `visibleStartPx`, `visibleEndPx`, `visibleStartSec`, `visibleEndSec`) e predicados de interseção de tick/clip
- [X] T014 [P] [US3] Criar testes unitários para cálculo de janela visível, overscan e casos de borda (`scroll=0`, zoom mínimo/máximo, largura pequena) em `src/show/__tests__/timeline-window.test.ts`

### Implementation for User Story 3

- [X] T015 [US3] Atualizar `renderRuler()` e `renderLanesAndClips()` em `src/ui/TimelineView.ts` para usar `TimelineWindow.ts` (overscan `150px` na régua e `300px` nos clips, preservando bloco sob drag ativo ou foco durante arrasto)
- [X] T016 [US3] Adicionar listener `scroll` passivo coalescido por `rAF` no `scrollEl` em `src/ui/TimelineView.ts` para reconciliar ticks e clips visíveis ao rolar horizontalmente, redimensionar a janela ou alterar duração/zoom

**Checkpoint**: US3 independente — shows de 700s+ com 2.000 fogos mantêm DOM compacto e rolagem leve.

---

## Phase 6: User Story 4 - Salvamento automático sem travar o clique (Priority: P4)

**Goal**: Manter o gatilho imediato após 2s de inatividade (feature 017) executando codificação `.fw` v11 e gravação no IndexedDB fora da thread principal da UI em Web Worker dedicado, com fallback transparente.

**Independent Test**: Carregar show com áudio embutido de 10–30 MB, aguardar > 2s e editar; confirmar resposta imediata ao clique (`< 20 ms`) e restauração correta após F5.

### Implementation for User Story 4

- [X] T017 [P] [US4] Criar `src/show/autosaveWorker.ts` reutilizando `encodeFwFile` (`src/show/FwFormat.ts`) e `writeSessionCache` (`src/show/SessionCacheStore.ts`) com protocolo `AutosaveWorkerRequest`/`AutosaveWorkerResponse` (`data-model.md` §3: `write`, `reset-audio-cache`, `write-result`, cache incremental `assetId -> Uint8Array` via `upsertAudioBlobs`/`deleteAudioIds`)
- [X] T018 [US4] Substituir a chamada síncrona de `encodeFwFile` em `runAutosaveWrite()` em `src/main.ts` por cliente do `AutosaveWorker` (mantendo `AUTOSAVE_LEADING_IDLE_MS = 2000`, verificação `revisionAtStart`, tratamento de `QuotaExceededError`, `reset-audio-cache` em `loadProject`/`resetNew`, consistência de `flushAndMarkSaved()` e fallback transparente para `setTimeout(0)` se `Worker` indisponível)
- [X] T019 [US4] Validar que o build Vite (`npm run build`) empacota `src/show/autosaveWorker.ts` corretamente e que `npm run typecheck:mcp` continua sem erros (garantindo que o worker nunca entre no bundle MCP em `tsconfig.mcp.json`)

**Checkpoint**: US4 independente — primeiro clique após inatividade não congela mesmo com áudios grandes.

---

## Phase 7: User Story 5 - Palco 3D separado da interface no modo planejador (Priority: P5)

**Goal**: Reestruturar o layout no modo `builder` em regiões independentes (`#top-bar`, `#sidebar`, `#stage-viewport`, `#timeline-dock`) para que o canvas WebGL ocupe exclusivamente o espaço restante livre, sem ficar atrás da UI; manter `100vw × 100vh` em `play-show` e `sandbox`.

**Independent Test**: No planejador, verificar que o canvas não fica atrás de `#top-bar`, `#sidebar` ou `#timeline-dock`, que drag-and-drop/marcadores alinham perfeitamente ao palco, que redimensionar a timeline/sidebar reajusta o canvas e que `Play Show` expande para 100% da janela.

### Implementation for User Story 5

- [X] T020 [US5] Adicionar o container `#stage-viewport` em `index.html` envolvendo `#fireworks-canvas`, `#sky-stage-overlay` e overlays do palco (`#launch-depth-overlay`), preservando critical CSS escuro sem FOUC
- [X] T021 [US5] Atualizar `src/style.css` para posicionar `#app.mode-builder` em CSS Grid de regiões independentes (`#sidebar`, `#top-bar`, `#stage-viewport` ocupando o espaço restante livre sem barras pretas fixas, `#timeline-dock`) e expandir `#stage-viewport` para `100vw × 100vh` em `#app.mode-play-show` e `#app.mode-sandbox`, ajustando posicionamento de `#sidebar-toggle` e `#heatmap-overlay`
- [X] T022 [P] [US5] Atualizar todas as medições de dimensões/projeção em `src/engine/SceneRenderer.ts` (linhas ~1147, 1283–1284, 1388–1389, 1497–1498, 1525, 1560–1561, 1609–1610) para usar `rect.width`/`rect.height` do próprio canvas (fallback para `window.innerWidth/Height` apenas quando `rect` for `0`) e coordenadas locais `clientX - rect.left`/`clientY - rect.top`
- [X] T023 [P] [US5] Atualizar `src/ui/SkyStageOverlay.ts` (linhas ~156–157, 313 e conversões de drag/pointer) para usar o retângulo do próprio `#stage-viewport` / overlay em vez de `window.innerWidth/Height`
- [X] T024 [US5] Conectar `ResizeObserver` em `#stage-viewport` em `src/main.ts` para chamar `sceneRenderer.resize(width, height)` e `skyOverlay.render(store.getProject())` ao redimensionar timeline, recolher/expandir sidebar, alternar modo ou redimensionar janela

**Checkpoint**: US5 completa — canvas separado dos painéis no modo planejador e tela cheia preservada em `Play Show` / `sandbox`.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Limpeza final, redução de custos residuais de CSS e validação completa contra todos os critérios da spec.

- [X] T025 [P] Revisar e simplificar declarações `backdrop-filter` redundantes em `src/style.css` nos painéis que deixaram de se sobrepor ao canvas animado no modo `builder`, preservando integralmente a estética escura atual (FR-009, FR-011)
- [X] T026 Executar validação automatizada completa: `npm test`, `npm run build` e `npm run typecheck:mcp` (SC-006)
- [X] T027 Executar verificação manual/browser dos cenários V1–V6 de [quickstart.md](quickstart.md) (seleção, scrub, contagem de `.tl-tick`, autosave com áudio, layout de 3 regiões, drag-and-drop no céu, `Play Show` e cenário "Praia à Noite")

---

## Phase 9: Convergence

- [X] T028 Guard `syncBuilderSkyToPlayhead(false)` inside the `pureView` branch of `store.subscribe` in `src/main.ts` so it only executes when `changes.playhead` is true (never on pure `selection`, `zoomOrSnap`, or `activeLayer` changes) per FR-002 (contradicts)
- [X] T029 Remove the duplicate `skyOverlay.updatePlayhead(timeSec)` and `engine.seekShowToTime(...)` calls in `onScrubPlayhead` in `src/main.ts` (already triggered once via `store.updateView({ playheadSec: timeSec })`) so continuous scrub performs at most one update per frame per FR-004 (partial)
- [X] T030 Settle all in-flight promises in `pendingWorkerWrites` inside `autosaveWorker.onerror` in `src/main.ts` so `flushAndMarkSaved()` cannot hang when the worker errors mid-write per FR-007 (partial)
- [X] T031 Track only the `upsertAudioBlobs` keys actually sent in each worker request (minus `deleteAudioIds`) when updating `sentAudioBlobIds` in `runAutosaveWrite` in `src/main.ts`, avoiding skipped blobs imported while a write is in flight per FR-007 (partial)
- [X] T032 Gate `settings`-dependent side effects (`sceneRenderer.setScenario`, `syncAscentPresentationToEngine`, `sidebar.setScenarioWaterOverride`, `topBar.syncProject`, `musicPlayer`/`audio` volume/mute, `topBar.syncCameraControls`, `syncSandboxCameraButtons`, `syncAudioStashMode`) in `store.subscribe` in `src/main.ts` behind `!pureView` or `changes.settings`/`changes.audio`/`changes.structure` so purely visual emits skip them per FR-001 (partial)
- [X] T033 Emit scoped non-authorial flags (instead of defaulting to `ALL_SHOW_CHANGES`) in `toggleLayerCollapsed` in `src/show/ShowStore.ts` per FR-001 (partial)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: sem dependências.
- **Phase 2 (Foundational)**: depende de Phase 1 — bloqueia US1 e US2.
- **Phase 3 (US1 - P1 🎯 MVP)**: depende de Phase 2.
- **Phase 4 (US2 - P2)**: depende de Phase 2 (e idealmente após US1 por compartilhar `src/ui/TimelineView.ts` e `src/main.ts`).
- **Phase 5 (US3 - P3)**: helper `TimelineWindow.ts` + testes podem rodar em paralelo a qualquer hora; integração em `TimelineView.ts` após US2.
- **Phase 6 (US4 - P4)**: `autosaveWorker.ts` pode ser criado em paralelo a US1–US3; integração em `src/main.ts` sem conflito lógico.
- **Phase 7 (US5 - P5)**: independente das fases de timeline/autosave (`index.html`, `src/style.css`, `SceneRenderer.ts`, `SkyStageOverlay.ts`), apenas sincronizar o trecho de `ResizeObserver` em `src/main.ts`.
- **Phase 8 (Polish)**: depende da conclusão das user stories desejadas.

### Parallel Opportunities

- **Phase 2**: T003 e T005 em paralelo antes de finalizar T004.
- **Phase 3**: T007 (`SettingsModal.ts`) em paralelo com T006 (`TimelineView.ts`).
- **Phase 5**: T013 (`TimelineWindow.ts`) e T014 (`timeline-window.test.ts`) em paralelo com fases anteriores.
- **Phase 6**: T017 (`autosaveWorker.ts`) em paralelo com US1–US3.
- **Phase 7**: T022 (`SceneRenderer.ts`) e T023 (`SkyStageOverlay.ts`) em paralelo após T020/T021.

---

## Implementation Strategy

### MVP First (Phase 1 → Phase 2 → Phase 3)
Entregar `ShowChangeFlags` + `updateSelectionFast` + guarda do `SettingsModal` + subscriber segmentado em `src/main.ts` resolve imediatamente os piores congelamentos ao clicar em botões e blocos (`< 0.5 FPS`).

### Incremental Delivery
1. **MVP (US1)**: cliques e seleções instantâneos.
2. **US2**: gestos contínuos (scrub/arrasto) suaves em 1×/frame.
3. **US3**: timeline virtualizada para shows longos e densos.
4. **US4**: autosave fora da thread principal com áudios grandes.
5. **US5**: separação do palco 3D em regiões independentes de layout.
6. **Polish**: limpeza de CSS residual + validação completa (`quickstart.md`).

---

## Phase 10: Convergence

- [X] T034 Decouple `timeline.setPlayheadFast` and `topBar.updateTimeReadout` inside the `pureView` branch of `store.subscribe` in `src/main.ts` so they run whenever `changes.playhead` is true (even when batched with `changes.selection`, avoiding a stale playhead/time readout while keeping `skyOverlay.render` for non-playhead-only updates) per FR-001 (partial)
- [X] T035 Prune confirmed `deleteAudioIds` from `sentAudioBlobIds` in `runAutosaveWrite` / `runAutosaveWriteViaWorker` in `src/main.ts` after a successful worker response so deleted blob IDs are not resent on every subsequent autosave per FR-007 (partial)
- [X] T036 Read initial `canvas.getBoundingClientRect()` (with `window.innerWidth`/`innerHeight` fallback when zero) in the `SceneRenderer` constructor (`src/engine/SceneRenderer.ts`) so the first frame in `builder` mode matches `#stage-viewport` before the `ResizeObserver` fires per FR-009 (partial)
