---

description: "Actionable, dependency-ordered task list for feature 004-builder-hud-timeline-ux"
---

# Tasks: Ajustes de HUD, Controle de Tempo, Camadas e Responsividade do Planejador

**Input**: Design documents from `/specs/004-builder-hud-timeline-ux/`  
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/fw-format-v2.md`, `contracts/timeline-interaction-contract.md`, `quickstart.md`

**Tests**: Unit tests in `tests/unit/` are included because PyroLab's pure domain modules (`src/show/*`) and physics invariants (`src/engine/*`) are verified via Vitest per `plan.md` and `AGENTS.md`.

**Organization**: Tasks are grouped by user story (in priority order from `spec.md`) so each story can be implemented, tested, and validated independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Maps to User Stories from `spec.md` (`US1`, `US2`, `US3`, `US4`, `US5`)
- Exact file paths included in every task description

## Path Conventions

- Single project at repository root: `src/` (`src/show/`, `src/engine/`, `src/ui/`), `tests/unit/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Verify baseline test and build health before modifying core domain, physics, and UI modules.

- [X] T001 Verify baseline Vitest test suite passes via `PATH="$HOME/.local/node/bin:$PATH" npm test` across `tests/unit/`
- [X] T002 [P] Verify baseline TypeScript strict compilation and Vite bundle succeed via `PATH="$HOME/.local/node/bin:$PATH" npm run build`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish the shared Layer → Track → Cue data model, custom timing utilities, `.fw` v2/v1 codec, and playback layer filtering required by all user stories.

**⚠️ CRITICAL**: No user story implementation can begin until Phase 2 is complete.

- [X] T003 Update core domain interfaces and limits in `src/show/ShowTypes.ts` and re-exports in `src/types.ts` — define `ShowLayer` (`ShowLayer.id`, `ShowLayer.name`, `ShowLayer.collapsed`, `ShowLayer.visible` per `data-model.md`), extend `ShowTrack` (`ShowTrack.id`, `ShowTrack.layerId`, `ShowTrack.name` per `data-model.md`), extend `ShowCue` (`ShowCue.id`, `ShowCue.trackId`, `ShowCue.type`, `ShowCue.colorPalette`, `ShowCue.startTime`, `ShowCue.x`, `ShowCue.y`, `ShowCue.customAscentSec`, `ShowCue.customAfterglowSec` per `data-model.md`), extend `TimelineViewState` (`TimelineViewState.playheadSec`, `TimelineViewState.zoomPxPerSec`, `TimelineViewState.snapEnabled`, `TimelineViewState.selectedCueId`, `TimelineViewState.timelineHeightPx` per `data-model.md`), and remove the artificial `MAX_TRACKS = 32` cap in `SHOW_LIMITS`
- [X] T004 [P] Extend timing and waveform computation in `src/show/FireworkTiming.ts` — add `getDefaultAfterglowDuration(type)`, `resolveCueTiming(cue)` (enforcing `ShowCue.type`, `ShowCue.y`, `ShowCue.customAscentSec`, and `ShowCue.customAfterglowSec` constraints and derived `particleTimeScale` from `data-model.md`), timing clamp constants (`MIN_ASCENT_SEC`, `MIN_AFTERGLOW_SEC`, `MIN_CUE_DURATION_SEC`, `MAX_CUE_DURATION_SEC`), and custom-timing-aware `generateCueWaveform(...)` with proportionally scaled secondary burst peaks and `isCueMarkerVisible(cue, layerVisible, playheadSec)` helper
- [X] T005 Update `ShowStore` baseline state factory, cloning, and shared interval helpers in `src/show/ShowStore.ts` — update `createDefaultShowProject` to initialize 1 layer (`Camada 1`) and 1 track (`Faixa 1`) (enforcing `ShowProject.title`, `ShowProject.createdAt`, `ShowProject.updatedAt`, `ShowProject.durationSec`, `ShowSettings.waterEnabled`, `ShowSettings.loopShow`, `ShowSettings.muted`, `ShowLayer.id`, `ShowLayer.name`, `ShowLayer.collapsed`, `ShowLayer.visible`, `ShowTrack.id`, `ShowTrack.layerId`, `ShowTrack.name`, and `TimelineViewState.playheadSec`, `TimelineViewState.zoomPxPerSec`, `TimelineViewState.snapEnabled`, `TimelineViewState.selectedCueId`, `TimelineViewState.timelineHeightPx` clamped to `[176, 900]` per `data-model.md`), update `cloneShowProject` and `updateView`, and add shared layer/track lookup and interval helpers (`getCueInterval`, `findNextCueOnTrack`) so US1 and US2 stay decoupled
- [X] T006 Upgrade binary `.fw` codec in `src/show/FwFormat.ts` per `contracts/fw-format-v2.md` — implement `encodeFwFile` at `FORMAT_VERSION = 2` (encoding `ShowProject.title`, `ShowProject.createdAt`, `ShowProject.updatedAt`, `ShowProject.durationSec`, `ShowSettings.waterEnabled`, `ShowSettings.loopShow`, `ShowSettings.muted`, `TimelineViewState.playheadSec`, `TimelineViewState.zoomPxPerSec`, `TimelineViewState.snapEnabled`, `TimelineViewState.selectedCueId`, `TimelineViewState.timelineHeightPx`, `ShowLayer.id`, `ShowLayer.name`, `ShowLayer.collapsed`, `ShowLayer.visible`, `ShowTrack.id`, `ShowTrack.layerId`, `ShowTrack.name`, `ShowCue.id`, `ShowCue.trackId`, `ShowCue.type`, `ShowCue.colorPalette`, `ShowCue.startTime`, `ShowCue.x`, `ShowCue.y`, `ShowCue.customAscentSec`, `ShowCue.customAfterglowSec` per `data-model.md`) and update `decodeFwFile` to support both `version === 2` and legacy `version === 1` (auto-wrapping flat v1 tracks into default visible `Camada 1`)
- [X] T007 [P] Update `ShowPlayback` in `src/show/ShowPlayback.ts` — filter `prepareSortedCues(project)` so cues whose parent layer has `ShowLayer.visible === false` (per `data-model.md`) are excluded from both `Play Preview` and `Play Show`, while cues in collapsed layers (`ShowLayer.collapsed === true`) continue firing normally, and return `false` from `startPreview` / `startPlayShow` when zero active cues exist

**Checkpoint**: Foundation ready — domain types, custom timing math, `.fw` v2/v1 compatibility, and playback visibility filtering are in place; user story implementation can proceed.

---

## Phase 3: User Story 1 - Controle Direto de Tempo de Subida, Explosão e Duração Total na Timeline (Priority: P1) 🎯 MVP

**Goal**: Allow users to drag the explosion peak marker inside any rocket firework block to trade ascent time vs. particle display time, and stretch/compress the right edge of any firework block to scale both rocket ascent and proportional slow-motion particle physics (0.6s–30.0s), persisted in `.fw`.

**Independent Test**: Add a `Chrysanthemum` (or `Heart`) and a `Mine` to the timeline; drag the burst peak handle right/left on `Chrysanthemum` and stretch the right edge of both blocks to ~14s; run `Play Preview` to confirm exact detonation timing and smooth proportional slow-motion silhouettes; save and reopen `.fw` confirming exact restoration.

### Engine Physics & Slow-Motion Implementation (US1)

- [X] T008 [P] [US1] Add zero-GC per-particle `timeScale: Float32Array` and scoped `spawnTimeScale` property (default `1.0`, copied during swap-remove in `remove()`) in `src/engine/pools/SparkPool.ts`
- [X] T009 [P] [US1] Update `Rocket` and `RocketSystem.launch` in `src/engine/systems/RocketSystem.ts` — accept optional `customFlightTime` and `particleTimeScale`, solve exact monotonic analytic parabola (`vApex = Math.min(4.2, (0.35 * height) / flightTime)`, `gRocket = Math.max(0.05, (2 * (height - vApex * flightTime)) / (flightTime * flightTime))`) so rockets reach exact `targetY` monotonically for `0.25s..29.65s`, gently compensate rocket tail shed rate for ultra-slow flights, and forward `particleTimeScale` to `RocketDetonationCallback`
- [X] T010 [P] [US1] Adapt `FireworkAudio.onLaunch` in `src/audio/FireworkAudio.ts` so ascent whistle and propellant hiss cleanly match short (`0.25s`) and long custom `flightTimeSec` (capping slot reservation safely so simultaneous launches never starve the 16-slot panner pool)
- [X] T011 [US1] Update `PhysicsSystem.updateSparks` in `src/engine/systems/PhysicsSystem.ts` — step each particle with `localDt = dt * sp.timeScale[i]` (scaling age, secondary-stage trigger timers, drag, gravity, curl/turbulence, flutter, displacement, ribbon sampling, and shedding), propagate parent `timeScale` via `sp.spawnTimeScale` during `triggerCrossetteSplit` / `triggerCrackleBurst` / `triggerNextMultiBreak` / `triggerTimeRainPop`, and apply exact dimensional transform (`eLife / ts`, `v * ts`, `linDrag * ts`, `gravScale * ts * ts`, `turbulence * ts * ts`) when spawning trail sparks into `gpuSparks` (depends on T008)
- [X] T012 [US1] Update `FireworkEngine` in `src/engine/FireworkEngine.ts` — add optional `CueLaunchTiming` (`ascentSec`, `particleTimeScale`) parameter to `launchAtNormalizedPoint`, scope `sparks.spawnTimeScale` and `currentBurstTimeScale` during `handleDetonate`, apply exact dimensional scaling in `burstCtx.stateless.spawn`, scale flash/light/smoke lifetimes proportionally (`clamp(ts, 0.25, 2.0)`), and scale shutter streak in `writeGpuBuffers` by `clamp(sp.timeScale[i], 0.25, 1.4)` (depends on T008, T009, T011)

### Store, Timeline Handles & Main Wiring (US1)

- [X] T013 [US1] Implement `updateCuePeak(cueId, nextAscentSec)` and `resizeCueDuration(cueId, nextTotalSec)` in `src/show/ShowStore.ts` — enforce `ShowCue.customAscentSec` and `ShowCue.customAfterglowSec` constraints and proportional right-edge scaling per `data-model.md`, clamp right-edge stretch against the next cue on the same track via `findNextCueOnTrack` (`contracts/timeline-interaction-contract.md` §1.3), preserve `mine` as `ascentSec = 0`, guard `updateCue({ y })` on uncustomized cues against right-neighbor overlap, and auto-expand `ShowProject.durationSec` when a stretched block exceeds timeline end
- [X] T014 [US1] Add direct-manipulation timing handles and inspector timing readout in `src/ui/TimelineView.ts` — render draggable `.tl-peak-handle` on rocket clips (omitted for `mine`) and `.tl-resize-right` edge handle on all 17 clip types per `contracts/timeline-interaction-contract.md` §1.2–1.3, redraw clip waveforms live during drag with ascent/afterglow tooltips, and display ascent + total duration in the selected-cue inspector (depends on T013)
- [X] T015 [US1] Wire `onChangeCuePeak` and `onResizeCueDuration` callbacks and pass resolved `{ ascentSec, particleTimeScale }` from `resolveCueTiming(cue)` into `engine.launchAtNormalizedPoint(...)` inside `playback.onFireCue` in `src/main.ts` (depends on T012, T013, T014)

### Unit Tests for User Story 1

- [X] T016 [P] [US1] Expand `tests/unit/firework-timing.test.ts` to verify `resolveCueTiming`, `MIN_ASCENT_SEC`/`MIN_AFTERGLOW_SEC`/`MAX_CUE_DURATION_SEC` clamping, `mine` zero-ascent behavior, proportional slow-motion `particleTimeScale`, and shifted peak + scaled secondary peaks in `generateCueWaveform`
- [X] T017 [P] [US1] Create `tests/unit/slow-motion-physics.test.ts` verifying monotonic `RocketSystem` apex arrival at exact `targetY` for custom ascents (`0.25s`, `1.0s`, `8.0s`, `20.0s`) and exact `SparkPool` + `PhysicsSystem` trajectory equivalence under `timeScale = 0.25` and `timeScale = 2.0`

**Checkpoint**: User Story 1 is fully functional and independently testable — peak drag, right-edge stretch, proportional slow-motion physics & audio across all 17 fireworks, and `.fw` timing persistence work end-to-end.

---

## Phase 4: User Story 2 - Sistema Real de Camadas com Faixas Ilimitadas, Gestão e Redimensionamento da Timeline (Priority: P1)

**Goal**: Provide a real two-level Layer → Track system starting with 1 layer (`Camada 1`) and 1 track (`Faixa 1`), unlimited layers and tracks, exclusive non-overlapping track occupancy, layer rename/collapse/eye-visibility/delete and track add/rename/delete (with confirmation dialogs for populated items), synchronized vertical scrolling, and a desktop-window-style draggable top border to resize timeline height.

**Independent Test**: Start a new show (verify 1 layer + 1 track); rename to `"minas-start-show"` and drop 10 `Mine` fireworks at `2.0s` confirming 10 exclusive tracks under that layer; add `"peony-start-show"` with 4 tracks; verify moving a block against another blocks overlap without spawning tracks; toggle collapse vs. eye visibility; delete an empty track immediately and verify confirmation prompts on populated track & layer deletion; drag the top timeline border up/down and scroll vertically with exact header/lane alignment.

### Store Layer/Track CRUD & Non-Overlap Engine (US2)

- [X] T018 [US2] Implement full Layer & Track management and exclusive-occupancy collision engine in `src/show/ShowStore.ts` — add `addLayer`, `renameLayer`, `toggleLayerCollapsed`, `toggleLayerVisible`, `removeLayer(layerId, force)`, `addTrack(layerId, name?)`, `renameTrack`, `removeTrack(trackId, force)`, `getLayerCueCount`, `getTrackCueCount`, `hasTrackOverlap`, `moveCueNonOverlapping` (clamping flush against neighbor boundaries or reverting on collision per `contracts/timeline-interaction-contract.md` §1.1), `findTrackInLayerForDrop` (allocating free or auto-created track strictly within the target `ShowTrack.layerId`), and same-layer `duplicateCue` (enforcing `ShowLayer.id`, `ShowLayer.name`, `ShowLayer.collapsed`, `ShowLayer.visible`, `ShowTrack.id`, `ShowTrack.layerId`, `ShowTrack.name` per `data-model.md`)

### Timeline Layer/Track UI, Resize Splitter & Confirmation Wiring (US2)

- [X] T019 [US2] Rebuild `TimelineView` rendering and interactions in `src/ui/TimelineView.ts` per `contracts/timeline-interaction-contract.md` §1.4 & §2 — replace `+ Faixa` toolbar button with `+ Camada`, render grouped Layer header rows (`32px`, collapse chevron, eye visibility toggle, inline double-click rename, `+ Faixa` button, delete layer button disabled when only 1 layer remains) and child Track rows (`46px`, inline double-click rename, delete track button disabled when only 1 track in layer) with matching lane layer-divider bands, bidirectional synchronized vertical scrolling (`#tl-track-labels` ↔ `#tl-scroll`), and non-overlapping clip move / same-layer drop ghost mapping (depends on T018)
- [X] T020 [US2] Implement draggable top-edge vertical resize splitter (`#tl-resize-handle`) in `src/ui/TimelineView.ts` per `contracts/timeline-interaction-contract.md` §3 — update `--timeline-height` in real time clamped to `[176px, Math.min(900, Math.max(220, Math.floor(window.innerHeight * 0.65)))]`, persist `TimelineViewState.timelineHeightPx` (per `data-model.md`) to store + `localStorage` on pointer release, and re-clamp on `window.resize` (depends on T019)
- [X] T021 [US2] Wire Layer & Track CRUD callbacks, populated-item deletion confirmations (`toast.confirmAction(...)` displaying exact layer/track name and cue count), active-cue warning when all cues are in hidden layers during `Play Preview` / `Play Show`, and dynamic debug overlay bottom offset sync on timeline resize in `src/main.ts` (depends on T019, T020)

### Unit Tests for User Story 2

- [X] T022 [P] [US2] Update and expand `tests/unit/show-store.test.ts` — verify 1 initial layer + 1 initial track, unlimited layer/track creation & renaming, collapse/visibility toggles, exclusive track occupancy (`moveCueNonOverlapping` clamp/revert, `resizeCueDuration` neighbor cap, same-layer `findTrackInLayerForDrop` & `duplicateCue`), last-layer/last-track deletion guards, and force-delete selection cleanup
- [X] T023 [P] [US2] Update and expand `tests/unit/fw-format.test.ts` — verify `.fw` v2 full round-trip (multiple named layers, `collapsed`/`visible` flags, track `layerId` hierarchy, custom cue timings, `timelineHeightPx`) and verify decoding a handcrafted legacy `version === 1` binary buffer produces a valid `ShowProject` with tracks wrapped in default visible `Camada 1`
- [X] T024 [P] [US2] Update and expand `tests/unit/show-playback.test.ts` — verify cues in layers with `visible: false` are skipped in both `Play Preview` and `Play Show`, cues in layers with `collapsed: true, visible: true` fire normally, and starting playback when all cues are in hidden layers returns `false`

**Checkpoint**: User Stories 1 AND 2 work together seamlessly — full Layer → Track timeline with exclusive occupancy, confirmations, resize splitter, custom timings, and `.fw` v2/v1 persistence.

---

## Phase 5: User Story 3 - Visibilidade Contextual dos Pontos de Explosão no Céu (Priority: P1)

**Goal**: Show explosion point markers on the sky preview strictly when the timeline playhead intersects the cue's active interval and its parent layer is visible, updating live with zero unnecessary DOM churn during scrubbing and `Play Preview`.

**Independent Test**: Place 4 fireworks at `0s`, `6s`, `6.5s`, and `14s`; scrub playhead to `12s` and verify `0` sky dots; scrub to `7s` and verify exactly `2` sky markers appear and can be dragged without changing custom cue timing; click the `14s` block while playhead is at `7s` and verify playhead stays at `7s` and the `14s` marker remains hidden.

- [X] T025 [US3] Update `SkyStageOverlay` in `src/ui/SkyStageOverlay.ts` per `contracts/timeline-interaction-contract.md` §4 — filter rendered markers strictly via `isCueMarkerVisible(cue, layerVisible, playheadSec)`, add `updatePlayhead(timeSec)` with visible-cue-ID signature diffing to avoid DOM churn at 60fps during `Play Preview`, and ensure dragging any visible marker updates `(x, y)` only without modifying `customAscentSec` or `customAfterglowSec`
- [X] T026 [US3] Wire `skyOverlay.updatePlayhead(timeSec)` into `playback.onTimeUpdate`, ruler scrubbing, preview stop/end, and project store updates in `src/main.ts`, ensuring dropping or selecting a cue outside the playhead never auto-moves `playheadSec` (depends on T025)
- [X] T027 [P] [US3] Add unit tests for `isCueMarkerVisible` in `tests/unit/firework-timing.test.ts` covering inclusive start/end boundaries, custom stretched durations, hidden layers (`visible: false`), and collapsed active layers (`collapsed: true, visible: true`)

**Checkpoint**: Sky stage stays 100% clutter-free regardless of show size, showing only active markers intersected by the playhead.

---

## Phase 6: User Story 4 - Paleta Mais Clara, Hierarquia de Superfícies e Refinamento de UI/UX da HUD (Priority: P2)

**Goal**: Upgrade the entire HUD to a stepped lighter dark-neutral palette starting at `#111111` (keeping the sky pure `#000000`) so every panel, layer band, track row, control, and drag handle is immediately distinguishable with WCAG AA contrast while keeping `Play Show` 100% HUD-free.

**Independent Test**: Inspect all HUD regions in builder and sandbox modes (top bar, sidebar, timeline toolbar/inspector, layer headers, track labels, ruler, alternating lanes, blocks, resize handles, modals) confirming distinct tonal levels above `#000000`, legible text contrast, crisp hover/active/danger states, and 100% hidden HUD in `Play Show`.

- [X] T028 [P] [US4] Refactor root surface, border, text, and accent design tokens and apply the 5-level stepped dark-neutral palette (`#000000` sky, `#111111`/`#15151a` lanes, `#18181f` sidebar & track labels, `#202029`/`#242430` top bar, timeline toolbar & layer headers, `#2a2a36`/`#343444` controls/ruler/modals, WCAG AA text & semantic primary/success/danger accents) in `src/style.css` per `contracts/timeline-interaction-contract.md` §5
- [X] T029 [P] [US4] Add polished styling for all new UI elements in `src/style.css` — top timeline splitter handle (`.tl-resize-handle` + center grip pill + `ns-resize` cursor), layer header rows (`.tl-layer-header`, chevron, eye toggle, dimmed hidden-layer state, inline rename input), indented track rows (`.tl-track-label`), clip peak handle (`.tl-peak-handle` diamond + line + hover glow + `ew-resize`), right stretch handle (`.tl-resize-right`), visible thin custom scrollbars, and verify `#app.mode-play-show` hides 100% of HUD elements including resize handles
- [X] T030 [P] [US4] Refine visual hierarchy, accessible labels (`aria-label`, `aria-pressed`, `title`), and primary/secondary button styling hooks across `src/ui/TopBar.ts` and `src/ui/Sidebar.ts`

**Checkpoint**: Every HUD region is clearly separated from `#000000` sky and from neighboring regions with clean direct-manipulation affordances.

---

## Phase 7: User Story 5 - Responsividade para Janela em Metade de Monitor Desktop 16:9 (Priority: P2)

**Goal**: Ensure the builder and sandbox UI adapt cleanly without overlap, clipped buttons, or broken layout when resized to half of a standard 16:9 desktop monitor (`960×1040`, `800×900`, `768×720`).

**Independent Test**: Resize browser window to `960×1040`, `800×900`, and `768×720`; verify every control in the top bar, sidebar, sky stage, timeline toolbar/inspector, and layer/track column remains fully visible, clickable, and non-overlapping in both Builder and Sandbox modes.

- [X] T031 [US5] Add `@media (max-width: 1180px)` and `@media (max-width: 960px)` responsive desktop layout rules in `src/style.css` per `contracts/timeline-interaction-contract.md` §5 — implement clean 2-row compact top bar below `960px`, narrowed `224px` sidebar, 2-row wrapping timeline toolbar + selected-cue inspector, compacted `168px` track-label column, and clean `Modo Teste` return button + sidebar layout down to `768×720`
- [X] T032 [US5] Synchronize dynamic top-bar measured height (`--topbar-height`) on window resize and mode switches so sidebar vertical bounds, toast offset, sky overlay bounds, and timeline max-height clamp remain pixel-accurate across full-screen and half-screen widths in `src/main.ts` and `src/ui/TopBar.ts` (depends on T031)

**Checkpoint**: All 5 user stories are complete and functional at both full-screen and 16:9 half-screen desktop resolutions.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Full automated verification, strict build gate, interactive end-to-end walkthrough, and documentation alignment.

- [X] T033 Run full Vitest suite (`PATH="$HOME/.local/node/bin:$PATH" npm test`) and resolve any test regressions across `tests/unit/`
- [X] T034 Run strict TypeScript check and production bundle (`PATH="$HOME/.local/node/bin:$PATH" npm run build`) ensuring zero errors and zero unused locals/parameters
- [X] T035 Validate all 6 end-to-end scenarios in `specs/004-builder-hud-timeline-ux/quickstart.md` (HUD contrast, 10-track Mine layer + 4-track Peony layer, slow-motion Heart/Chrysanthemum, strict playhead markers, `960×1040`/`800×900`/`768×720` half-screen viewports, and `.fw` v2/v1 round-trip)
- [X] T036 [P] Update `AGENTS.md` repository documentation to reflect the Layer → Track hierarchy, `.fw` v2 binary format (v1 compatible), direct-manipulation timing controls, playhead-gated sky markers, and updated HUD tokens

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — verifies baseline environment.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS** all user stories (`T003` first, then `T004`/`T005`/`T006`/`T007` with `T004` & `T007` parallelizable alongside `T005`, and `T006` depending on `T003`).
- **Phase 3 (US1 — Timing & Slow-Motion Physics, P1)**: Depends on Phase 2. Engine/audio tasks (`T008`–`T012`) can proceed in parallel with Store timing (`T013`).
- **Phase 4 (US2 — Layers, Tracks & Resize, P1)**: Depends on Phase 2 (and coordinates cleanly with `T013`/`T014` in `ShowStore.ts` and `TimelineView.ts`).
- **Phase 5 (US3 — Playhead-Gated Sky Markers, P1)**: Depends on Phase 2 (`T004` `isCueMarkerVisible`) — can run in parallel with Phase 3 & Phase 4 (`SkyStageOverlay.ts` is an independent file).
- **Phase 6 (US4 — HUD Palette & UI/UX, P2)**: Depends on Phase 4 (`T019`–`T020` DOM class names in `TimelineView.ts`) for final handle/layer CSS rules, though base CSS tokens (`T028`) and `TopBar`/`Sidebar` refinements (`T030`) can run in parallel.
- **Phase 7 (US5 — Half-Screen 16:9 Responsiveness, P2)**: Depends on Phase 6 (`src/style.css` tokens & structure).
- **Phase 8 (Polish)**: Depends on all desired user stories being complete.

### User Story Dependency Graph

```text
Phase 1 (Setup)
  └── Phase 2 (Foundational: ShowTypes, FireworkTiming, ShowStore base, FwFormat v2/v1, ShowPlayback)
        ├── Phase 3 (US1: Peak Drag, Stretch & Slow-Motion Physics/Audio) [MVP]
        ├── Phase 4 (US2: Layer → Track Hierarchy, Confirmations & Resize Splitter)
        │     └── Phase 6 (US4: Lighter Stepped HUD Palette & Direct-Manipulation Polish)
        │           └── Phase 7 (US5: Half-Screen 16:9 Desktop Responsiveness)
        └── Phase 5 (US3: Playhead-Gated Sky Markers)
              └── Phase 8 (Polish, Full Tests, Build & Quickstart Validation)
```

### Parallel Opportunities per Story

- **Foundational (Phase 2)**: After `T003`, run `T004`, `T005`, and `T007` in parallel (`FireworkTiming.ts`, `ShowStore.ts`, `ShowPlayback.ts`).
- **US1 (Phase 3)**: Run `T008` (`SparkPool.ts`), `T009` (`RocketSystem.ts`), `T010` (`FireworkAudio.ts`), and `T013` (`ShowStore.ts`) in parallel; run `T016` and `T017` tests in parallel.
- **US2 (Phase 4)**: Run unit test updates `T022`, `T023`, and `T024` in parallel (`show-store.test.ts`, `fw-format.test.ts`, `show-playback.test.ts`).
- **US3 (Phase 5)**: Can run in parallel with US1/US2 because `SkyStageOverlay.ts` does not overlap with `TimelineView.ts` or `src/engine/*`.
- **US4 (Phase 6)**: `T028` + `T029` (`style.css`) can run in parallel with `T030` (`TopBar.ts` + `Sidebar.ts`).

### Parallel Example: User Story 1

```bash
# Run engine/audio updates and store timing mutations in parallel:
Task T008: "Add zero-GC timeScale Float32Array in src/engine/pools/SparkPool.ts"
Task T009: "Update RocketSystem monotonic analytic parabola in src/engine/systems/RocketSystem.ts"
Task T010: "Adapt FireworkAudio.onLaunch duration handling in src/audio/FireworkAudio.ts"
Task T013: "Implement updateCuePeak and resizeCueDuration in src/show/ShowStore.ts"

# Run US1 unit tests in parallel:
Task T016: "Expand timing tests in tests/unit/firework-timing.test.ts"
Task T017: "Create slow-motion physics tests in tests/unit/slow-motion-physics.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1)
1. Complete **Phase 1 (Setup)** + **Phase 2 (Foundational)**.
2. Complete **Phase 3 (US1)** — delivers draggable burst peaks, right-edge total-duration stretching, proportional slow-motion physics across all 17 fireworks, and `.fw` v2 persistence.
3. **STOP and VALIDATE**: Run `npm test` + `npm run build` and test US1 end-to-end.

### Incremental Delivery
1. Foundation (`Phase 2`) → **US1** (Timing & Slow-Motion) → **US2** (Real Layer → Track Hierarchy, Confirmations & Timeline Resize) → **US3** (Strict Playhead-Gated Sky Markers) → **US4** (Lighter Stepped HUD Palette & UI/UX Polish) → **US5** (Half-Screen 16:9 Responsiveness) → **Phase 8** (Final Verification & Docs).
2. Each phase ends at a clean, compilable, testable checkpoint with zero broken tests.

---

## Notes

- `[P]` marks tasks on independent files with no unmet dependencies.
- Every constrained field in `data-model.md` (`ShowLayer.*`, `ShowTrack.*`, `ShowCue.*`, `ShowProject.*`, `ShowSettings.*`, `TimelineViewState.*`) is explicitly cited in its implementing tasks (`T003`–`T007`, `T013`, `T018`, `T020`).
- Always preserve `AGENTS.md` invariants: zero GC allocations inside `PhysicsSystem.updateSparks` / `FireworkEngine.writeGpuBuffers`, `THREE.NoToneMapping` + HDR AgX composer, WebGL2 + `?cpu=1` parity, and 100% HUD hiding in `Play Show`.


---

## Phase 9: Convergence

- [ ] T037 Apply proportional `particleTimeScale` dimensional scaling (`v * ts`, `life / ts`, `linDrag * ts`, `gravScale * ts * ts`, `turbulence * ts * ts`, `streak * clamp(ts, 0.25, 1.4)`) to direct `burstCtx.gpuSparks.queueSpawn` calls in `src/engine/FireworkEngine.ts` (avoiding double-scaling in `src/engine/systems/PhysicsSystem.ts`) so `burstPalm` coconut cores and `burstPistil` inner cores in `src/engine/bursts/structural.ts` run in true slow motion under WebGL2 GPU-TF mode, and add unit coverage in `tests/unit/slow-motion-physics.test.ts` per FR-007 (partial)
- [ ] T038 Preserve the exact drag-start burst-peak ratio during continuous right-edge stretching by capturing `initialPeakRatio` on `.tl-resize-right` `pointerdown` in `src/ui/TimelineView.ts` and supporting an optional `peakRatio` argument in `ShowStore.resizeCueDuration` (`src/show/ShowStore.ts`), preventing incremental rounding drift or proportion loss when compressing to `0.6s` and stretching back out, with unit coverage in `tests/unit/show-store.test.ts` per FR-006 (partial)
- [ ] T039 Guard `TimelineView.resolveTargetTrackFromY` in `src/ui/TimelineView.ts` so dragging an existing clip vertically across a collapsed layer header (`row.kind === 'layer' && row.layer.collapsed`) ignores the collapsed layer instead of moving the clip into a hidden track per contracts/timeline-interaction-contract.md §1.1 (contradicts)
- [ ] T040 Preserve live `Play Preview` playhead synchronization in `src/main.ts`, `src/ui/SkyStageOverlay.ts`, and `src/ui/TimelineView.ts` when store edits occur during active preview playback (passing `playback.getCurrentTime()` rather than stale `project.view.playheadSec`), and reset the `#tl-cue-start` inspector input to `cue.startTime` when `moveCueNonOverlapping` blocks a colliding manual edit per FR-012 / FR-013 (partial)
