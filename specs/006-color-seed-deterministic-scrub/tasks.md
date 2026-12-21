---

description: "Actionable, dependency-ordered task list for feature 006-color-seed-deterministic-scrub"
---

# Tasks: Cores Variadas com Seletor Livre, Pausa e Retrocesso Determinísticos e Menu Contextual de Seed na Timeline

**Input**: Design documents from `/specs/006-color-seed-deterministic-scrub/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/fw-v3-binary-format.md](./contracts/fw-v3-binary-format.md), [contracts/deterministic-engine-and-ui.md](./contracts/deterministic-engine-and-ui.md), [quickstart.md](./quickstart.md)

**Tests**: Incluídos — o repositório PyroLab mantém cobertura unitária obrigatória em Vitest (`tests/unit/*.test.ts`) para a camada pura `src/show/*`, física/cores da engine e MCP.

**Organization**: Tasks agrupadas por User Story (ordem de prioridade P1 → P2) para entrega incremental e testabilidade independente.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode executar em paralelo (arquivos distintos, sem dependência de task incompleta)
- **[Story]**: User Story correspondente (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — omitido em Setup, Foundational e Polish
- Todos os caminhos são relativos à raiz do repositório (`src/`, `tests/`)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Validar baseline atual do projeto e criar o módulo puro de PRNG semeado e utilitários hex/RGB compartilhados por engine, store, `.fw` e MCP.

- [X] T001 Verify baseline test suite and production builds pass (`npm test`, `npm run build`, `npm run typecheck:mcp`) before making changes in `package.json`
- [X] T002 Create pure seeded PRNG, seed sanitization, legacy seed derivation, custom hex/RGB normalization, and anti-repeat `RandomColorDeck` in `src/show/SeededRandom.ts` honoring `SHOW_LIMITS.MIN_SEED`, `SHOW_LIMITS.MAX_SEED`, `SHOW_LIMITS.DEFAULT_CUSTOM_COLOR_HEX`, and `ShowCue.customColorHex` constraints from `data-model.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Estender tipos de domínio, catálogo de cores, `ShowStore`, persistência binária `.fw` v3 (retrocompatível v1/v2) e pools flat SoA para suportar `seed`, `'random'` e `'custom'` em todas as User Stories.

**⚠️ CRITICAL**: Nenhuma User Story deve começar antes desta fase estar concluída.

- [X] T003 Extend `ColorPaletteId` (`'random' | 'custom'`) in `src/types.ts` and extend `ShowCue`, `COLOR_PALETTE_ORDER`, and `SHOW_LIMITS` in `src/show/ShowTypes.ts` per `data-model.md` (`ColorPaletteId`, `ShowCue.id`, `ShowCue.trackId`, `ShowCue.type`, `ShowCue.colorPalette`, `ShowCue.customColorHex`, `ShowCue.seed`, `ShowCue.startTime`, `ShowCue.x`, `ShowCue.y`, `ShowCue.customAscentSec`, `ShowCue.customAfterglowSec`, `SHOW_LIMITS.MIN_SEED`, `SHOW_LIMITS.MAX_SEED`, `SHOW_LIMITS.DEFAULT_CUSTOM_COLOR_HEX`)
- [X] T004 [P] Add `'random'` (white circle with red `?`) and `'custom'` entries plus seed limits to `src/show/FireworkCatalog.ts` and extend `resolveCueColorHex` / `resolveCueSwatchCss` for `'random'` and `ShowCue.customColorHex` (`data-model.md`) in `src/show/FireworkTiming.ts`
- [X] T005 [P] Update `ShowStore` in `src/show/ShowStore.ts` to auto-generate and sanitize `ShowCue.seed` (`data-model.md`), normalize/clear `ShowCue.customColorHex` (`data-model.md`), enforce track non-overlap and `mine` ascent rules on `ShowCue.type` changes (`data-model.md` `ShowCue.customAscentSec`, `ShowCue.customAfterglowSec`), and assign a fresh distinct `ShowCue.seed` on `duplicateCue`
- [X] T006 [P] Upgrade binary encoder/decoder in `src/show/FwFormat.ts` to `.fw` v3 (`seed: uint32`, `colorCode` `0..10`, `CUE_FLAG_CUSTOM_COLOR` + RGB bytes) with deterministic `deriveLegacyCueSeed` for v1/v2 backward compatibility per `contracts/fw-v3-binary-format.md` and `data-model.md` (`ShowCue.seed`, `ShowCue.colorPalette`, `ShowCue.customColorHex`)
- [X] T007 [P] Add zero-GC per-particle `rngState: Uint32Array` (synced in `remove()` swap-remove) and expanded `PALETTE_ORDER` (`'random'`, `'custom'`) in `src/engine/pools/SparkPool.ts`, and switch `SmokePool.spawn` to use scoped deterministic RNG in `src/engine/pools/SmokePool.ts`

**Checkpoint**: Fundação pronta — `ShowCue` possui `seed` e `customColorHex`, `.fw` v3 persiste/lê com retrocompatibilidade v1/v2 e os pools flat SoA suportam PRNG isolado por partícula.

---

## Phase 3: User Story 1 - Pausar no Meio da Explosão, Avançar e Voltar no Tempo de Forma Determinística (Priority: P1) 🎯 MVP

**Goal**: Garantir simulação 100% determinística guiada pela `seed` de cada elemento da timeline, congelamento completo ao pausar o `Play Preview` (sem foguetes continuarem subindo/explodindo) e sincronização permanente em `< 100ms` ao mover o cursor na timeline (pausado ou parado em edição), mantendo `Play Show` idêntico ao preview.

**Independent Test**: Adicionar 3 fogos sobrepostos na timeline, iniciar `Play Preview`, pausar durante subida + explosão e confirmar congelamento total (0 movimento); arrastar o cursor para trás até a subida e para frente até o apagamento (tanto pausado quanto parado em edição), confirmando reconstrução imediata e reprodutibilidade visual idêntica ao repetir o mesmo instante.

### Implementation for User Story 1

- [X] T008 [US1] Add scoped deterministic RNG helpers (`withSeededRng`, `rngNext`, `rand`, `pick`, `jitterRgb`) replacing global `Math.random()` calls in `src/engine/presets.ts`
- [X] T009 [P] [US1] Update `Rocket` and `RocketSystem` (`launch`, `update`) in `src/engine/systems/RocketSystem.ts` to carry per-rocket `rngState`, `seed`, `customColorHex`, and `silent` flag with zero `Math.random()` calls during ascent trail/smoke emission
- [X] T010 [P] [US1] Update `PhysicsSystem.updateSparks` in `src/engine/systems/PhysicsSystem.ts` to drive trail shedding and secondary burst triggers exclusively from per-particle `SparkPool.rngState`
- [X] T011 [P] [US1] Thread deterministic scoped RNG and `customColorHex` through `BurstParams` / `BurstContext` and eliminate remaining direct `Math.random()` calls across all 17 burst generators in `src/engine/bursts/index.ts`, `src/engine/bursts/classic.ts`, `src/engine/bursts/structural.ts`, `src/engine/bursts/leaves.ts`, `src/engine/bursts/patterns.ts`, `src/engine/bursts/secondary.ts`, and `src/engine/bursts/ground.ts`
- [X] T012 [US1] Implement deterministic CPU-pool mode (`setDeterministicMode`, `lodScale = 1.0`, `FIXED_SIM_DT = 1/60`), `stepSimulation`, `commitToRenderer`, active-window `seekShowToTime` (with incremental forward fast-path), and `previewSingleCue` in `src/engine/FireworkEngine.ts` per `contracts/deterministic-engine-and-ui.md`
- [X] T013 [US1] Align `ShowPlayback` seek/step synchronization in `src/show/ShowPlayback.ts` and refactor `src/main.ts` animation loop to use fixed-timestep lockstep in `builder`/`play-show`, freeze engine & `uTime` when paused or stopped, trigger live deterministic `seekShowToTime` on every playhead move or cue edit (always-live scrubbing), and silence audio during pause/scrub
- [X] T014 [P] [US1] Add unit tests validating bit-for-bit deterministic replay by `ShowCue.seed`, cross-cue isolation, pause freeze, backward/forward scrub reconstruction, and `< 100ms` latency for 20 simultaneous cues in `tests/unit/deterministic-scrub.test.ts`

**Checkpoint**: User Story 1 (MVP) completa e testável de forma independente — pausar congela toda a cena, arrastar o cursor (pausado ou parado) reconstrói o instante exato deterministicamente e `Play Show` reproduz fielmente as `seed`s.

---

## Phase 4: User Story 2 - Modo de Cor Aleatório com Espectro Completo em Todos os Tipos de Fogos (Priority: P1)

**Goal**: Manter **Autêntica** como padrão tradicional por tipo e oferecer o botão dedicado **Aleatório** (bolinha com fundo branco e interrogação vermelha `?`) gerando cores variadas ao longo de uma roda cromática completa de 12 matizes em todos os 17 tipos de fogos, sem travamento em 1 cor nem limitação a 3–4 tons, e com proteção anti-repetição no modo Teste.

**Independent Test**: No modo Teste, confirmar **Autêntica** selecionada por padrão e botão **Aleatório** (bolinha branca com `?` vermelho) visível ao lado; selecionar **Aleatório** e disparar 12 vezes seguidas em *Willow*, *Brocade*, *Kamuro*, *Palm*, *Heart*, *Ring*, *Saturn*, *Time Rain*, *Strobe*, *Falling Leaves* e *Pistil*, confirmando `>= 6` cores distintas do espectro completo sem repetição consecutiva.

### Implementation for User Story 2

- [X] T015 [US2] Implement 12-hue `FULL_SPECTRUM_COLORS` wheel and update `resolveShellColors` in `src/engine/presets.ts` so `'random'` covers all 12 hues with contrasting secondaries for all 17 firework types (accepting `forcedSpectrumIndex` for Test Mode anti-repeat), `'multicolor'` draws from all 12 hues, and `'authentic'` preserves classic per-type colors
- [X] T016 [US2] Update metallic and composite burst generators (`willow`, `brocade`, `kamuro`, `palm`, `pistil`, `strobe`, `falling-leaves`, `saturn`, `multibreak`, `timerain`) in `src/engine/bursts/classic.ts`, `src/engine/bursts/structural.ts`, `src/engine/bursts/leaves.ts`, `src/engine/bursts/patterns.ts`, and `src/engine/bursts/secondary.ts` so `'random'` and non-authentic colors preserve vivid chosen hues (using non-amber-overriding `curveId = 0`/`6` and >=85% primary weight) while keeping `'authentic'` visuals untouched
- [X] T017 [P] [US2] Render the **Aleatório** swatch (white circle `#ffffff` with red `?` `#e6233b`) immediately after **Autêntica** in `src/ui/Sidebar.ts`, `src/ui/TimelineView.ts`, and `src/style.css`
- [X] T018 [US2] Wire `RandomColorDeck` anti-repeat hue selection for consecutive Test Mode clicks when `'random'` is active in `src/main.ts`
- [X] T019 [P] [US2] Add unit tests verifying full-spectrum diversity (`>= 6` distinct hues in 12 launches, 0 single-color locks, 0 3–4 color caps, no consecutive repeats in Test Mode, and `'authentic'` preserved) across all 17 types in `tests/unit/seeded-random-and-colors.test.ts` and extend color-fidelity assertions in `tests/unit/bursts-realism.test.ts`

**Checkpoint**: User Stories 1 e 2 completas e verificáveis independentemente — **Autêntica** preservada como padrão e **Aleatório** (bolinha branca com `?` vermelho) gera cores ricas em todos os 17 tipos.

---

## Phase 5: User Story 3 - Seletor de Cor Livre (Color Picker) no Modo de Teste e no Modo Planejamento (Priority: P2)

**Goal**: Permitir escolher qualquer cor hexadecimal livre via *Color Picker* na barra lateral (modo Teste e criação no modo Planejamento) e na edição de elementos existentes da timeline (inspetor e marcadores no céu), com visibilidade garantida para cores muito escuras e persistência completa no arquivo `.fw` v3.

**Independent Test**: Selecionar `#00f5d4` no Color Picker no modo Teste e disparar *Peony*, *Willow*, *Kamuro* e *Heart*; alternar para o modo Planejamento, arrastar um fogo com cor livre para a timeline, editar a cor livre de um bloco existente no inspetor, salvar `.fw`, reabrir e confirmar restauração exata da cor.

### Implementation for User Story 3

- [X] T020 [US3] Add interactive Color Picker swatch (`<input type="color">` + active hex indicator + caption) to the sidebar color palette and propagate `customColorHex` (`data-model.md` `ShowCue.customColorHex`) on selection and drag-to-timeline in `src/ui/Sidebar.ts` and `src/style.css`
- [X] T021 [P] [US3] Add Color Picker editing to the timeline cue inspector and reflect `ShowCue.customColorHex` and `'random'` visual badges on timeline clips in `src/ui/TimelineView.ts` and on sky target markers in `src/ui/SkyStageOverlay.ts`
- [X] T022 [US3] Wire `activeCustomColorHex` for Test Mode clicks, Planning Mode drops, inspector edits, and instant deterministic sky refresh in `src/main.ts` (relying on `normalizeCustomFireworkRgb` luminance floor from `src/show/SeededRandom.ts` via `resolveShellColors`)
- [X] T023 [P] [US3] Extend `.fw` v3 round-trip unit tests (`seed`, `'random'`, `'custom'` + `customColorHex`, dark color normalization, and v1/v2 legacy deterministic seed migration) in `tests/unit/fw-format.test.ts`

**Checkpoint**: User Story 3 completa — Color Picker funciona no modo Teste, na criação e edição da timeline, e sobrevive intacto ao salvar/abrir `.fw`.

---

## Phase 6: User Story 4 - Menu Contextual (Botão Direito) em Elementos da Timeline com Troca de Tipo e Controle Ao Vivo de Seed (Priority: P2)

**Goal**: Permitir clicar com o botão direito em qualquer bloco da timeline para abrir um menu contextual compacto (suprimindo o menu nativo e respeitando as bordas da janela) com troca entre os 17 tipos de fogos, controle ao vivo de `seed` (barra deslizante + campo numérico manual + botão sortear), paleta rápida com *Color Picker*, Duplicar e Excluir — salvando na hora sem mover o cursor da timeline (exibindo prévia isolada imediata quando o cursor estiver fora do bloco e restaurando a cena do cursor ao fechar).

**Independent Test**: Clicar com o botão direito em um bloco da timeline com o cursor sobre a explosão e deslizar a barra de `seed` observando a explosão mudar na hora sem mover o cursor; digitar uma `seed` exata manualmente e confirmar reprodutibilidade; clicar com o cursor fora do bloco (`0,0s`), deslizar a `seed` observando prévia isolada imediata sem mover o cursor e restauração da cena ao fechar; trocar o tipo de fogo (incluindo para/de *Mine* e próximo a outro bloco na mesma faixa).

### Implementation for User Story 4

- [X] T024 [US4] Create compact complete `CueContextMenu` component (17-type `<select>`, live seed range slider `1..999999` + sanitized numeric input + randomize button, compact color palette with Autêntica/Aleatório/Color Picker, Duplicate, Delete, viewport edge clamping, outside-click & `Escape` close) in `src/ui/CueContextMenu.ts` per `contracts/deterministic-engine-and-ui.md` and `data-model.md` (`ShowCue.type`, `ShowCue.seed`, `ShowCue.colorPalette`, `ShowCue.customColorHex`)
- [X] T025 [P] [US4] Add dark-neutral minimalist styles for `.cue-context-menu`, seed slider/input row, type selector, and compact color picker row in `src/style.css`
- [X] T026 [US4] Add `contextmenu` listener on `.tl-clip` elements in `src/ui/TimelineView.ts` suppressing native browser context menu, selecting the clicked cue, and invoking `onOpenCueContextMenu(cueId, clientX, clientY)`
- [X] T027 [US4] Wire `CueContextMenu` in `src/main.ts` with instant `ShowStore` commits without moving `playheadSec`, live in-place redraw when playhead intersects the cue, isolated `engine.previewSingleCue()` when playhead is outside the cue (restoring `playheadSec` scene on menu close), and clear toast feedback if type switch cannot fit available track gap
- [X] T028 [P] [US4] Add unit tests covering `ShowStore.updateCue` type switching (Mine↔rocket ascent transitions, automatic track-gap clamping, rejection when gap `< MIN_CUE_DURATION_SEC`), seed sanitization, `customColorHex` updates, and `duplicateCue` fresh seed generation in `tests/unit/show-store.test.ts`

**Checkpoint**: Todas as 4 User Stories (US1–US4) estão completas e verificáveis de forma independente.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Garantir compatibilidade integral com o servidor MCP local, atualizar documentação técnica do repositório e validar todos os critérios de sucesso e comandos de build/teste.

- [X] T029 [P] Extend MCP domain session (`src/mcp/ShowSession.ts`) and Zod tool schemas (`src/mcp/createMcpServer.ts`) to accept optional `ShowCue.seed` and `ShowCue.customColorHex` plus `'random'`/`'custom'` palettes (`data-model.md`) while keeping existing MCP calls 100% backward compatible
- [X] T030 [P] Update MCP & catalog unit tests for 11 color options (`random`, `custom`), seed limits, and optional `seed`/`customColorHex` tool parameters in `tests/unit/firework-catalog.test.ts` and `tests/unit/mcp-server-tools.test.ts`
- [X] T031 [P] Update architectural summary for `.fw` v3, 11 color modes (including Aleatório & Color Picker), deterministic seed/scrub engine, and `CueContextMenu` in `AGENTS.md`
- [X] T032 Run full verification suite (`npm test`, `npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`) and walk through all validation scenarios in `specs/006-color-seed-deterministic-scrub/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Sem dependências — iniciar imediatamente (`T001` → `T002`).
- **Phase 2 (Foundational)**: Depende de `T002` — `T003` desbloqueia `T004`, `T005`, `T006`, `T007` em paralelo. **BLOQUEIA** todas as User Stories.
- **Phase 3 (US1 — P1 MVP)**: Depende de Phase 2 — `T008` desbloqueia `T009`, `T010`, `T011` em paralelo → `T012` → `T013` → `T014`.
- **Phase 4 (US2 — P1)**: Depende de Phase 2 e `T008`/`T011` (US1 RNG nos geradores) — `T015` → `T016`; `T017` em paralelo → `T018` → `T019`.
- **Phase 5 (US3 — P2)**: Depende de Phase 2 + `T015`/`T016` (resolução `custom` nos bursts) e `T017` (paleta na Sidebar) — `T020`, `T021`, `T023` paralelizáveis → `T022`.
- **Phase 6 (US4 — P2)**: Depende de `T012`/`T013` (prévia determinística e `previewSingleCue`) e `T020`/`T021` (Color Picker/swatch CSS) — `T024`, `T025`, `T026`, `T028` paralelizáveis → `T027`.
- **Phase 7 (Polish)**: Depende de todas as User Stories concluídas — `T029`, `T030`, `T031` paralelizáveis → `T032`.

### Parallel Opportunities

- **Foundational**: `T004`, `T005`, `T006`, `T007` operam em arquivos independentes após `T003`.
- **US1**: `T009` (`RocketSystem`), `T010` (`PhysicsSystem`) e `T011` (`bursts/*`) rodam em paralelo após `T008`.
- **US2**: `T017` (UI swatch Aleatório) e `T019` (testes de diversidade) podem avançar em paralelo ao trabalho de motor.
- **US3**: `T020` (`Sidebar`), `T021` (`TimelineView`/`SkyStageOverlay`) e `T023` (`fw-format.test.ts`) rodam em paralelo.
- **US4**: `T024` (`CueContextMenu`), `T025` (`style.css`), `T026` (`TimelineView` contextmenu hook) e `T028` (`show-store.test.ts`) rodam em paralelo antes da integração em `T027`.

### Parallel Example: User Story 1

```bash
# Após T008 (presets.ts scoped RNG):
Task T009: "Update Rocket and RocketSystem in src/engine/systems/RocketSystem.ts"
Task T010: "Update PhysicsSystem.updateSparks in src/engine/systems/PhysicsSystem.ts"
Task T011: "Thread deterministic scoped RNG across src/engine/bursts/*.ts"
```

### Parallel Example: User Story 4

```bash
# Componentes independentes antes da integração final em main.ts (T027):
Task T024: "Create CueContextMenu in src/ui/CueContextMenu.ts"
Task T025: "Add CueContextMenu styles in src/style.css"
Task T026: "Add contextmenu trigger on .tl-clip in src/ui/TimelineView.ts"
Task T028: "Add ShowStore type-switch & seed unit tests in tests/unit/show-store.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 + User Story 2 — ambos P1)

1. Concluir **Phase 1 (Setup)** + **Phase 2 (Foundational)** (`T001`–`T007`).
2. Concluir **Phase 3 (US1 — Pausa real, scrub determinístico e seed por cue)** (`T008`–`T014`) → **Checkpoint MVP**: pausar congela a cena e voltar no tempo reconstrói exatamente o instante determinístico.
3. Concluir **Phase 4 (US2 — Modo Aleatório com bolinha branca `?` vermelha e espectro completo)** (`T015`–`T019`) → ambos os itens P1 entregues e validados.

### Incremental Delivery (P2 + Polish)

4. Concluir **Phase 5 (US3 — Color Picker nos dois modos + persistência `.fw` v3)** (`T020`–`T023`).
5. Concluir **Phase 6 (US4 — Menu contextual com botão direito, troca de tipo e barra deslizante de seed ao vivo)** (`T024`–`T028`).
6. Concluir **Phase 7 (Polish — MCP, `AGENTS.md` e validação completa `quickstart.md`)** (`T029`–`T032`).
