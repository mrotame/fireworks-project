---

description: "Actionable dependency-ordered task list for Feature 008: Instant Load, Sky Drop & Rocket Trajectory Controls"
---

# Tasks: Carregamento Instantâneo, Posicionamento no Céu e Controle de Trajetória dos Fogos

**Input**: Design documents from `/specs/008-rocket-trajectory-sky-drop/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/fw-format-v4.md](./contracts/fw-format-v4.md), [contracts/mcp-tools.md](./contracts/mcp-tools.md), [contracts/ui-sky-stage.md](./contracts/ui-sky-stage.md), [quickstart.md](./quickstart.md)

**Tests**: Vitest unit and contract tests are included per `plan.md` and repository invariants (`src/show/*` and `src/mcp/*` covered in `tests/unit/`).

**Organization**: Tasks are grouped by user story in priority order (P1 → P2 → P3) so each story can be implemented, tested, and verified independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`..`[US6]`, omitted in Setup, Foundational, and Polish phases)
- Every task includes exact file path(s) and cites canonical field rules in `data-model.md` where applicable.

## Path Conventions

- **Single project**: `index.html`, `vite.config.ts`, `src/` (`show/`, `engine/`, `ui/`, `mcp/`), `tests/unit/` at repository root.

---

## Phase 1: Setup (Shared Baseline)

**Purpose**: Verify baseline tests and build health before modifying domain, engine, UI, or MCP layers.

- [X] T001 Run baseline Vitest suite and frontend/MCP typechecks (`npm test`, `npm run build`, `npm run typecheck:mcp`) against existing codebase in `package.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core pure-domain types, deterministic trajectory solver, `.fw` v4 persistence, and `ShowStore` state operations shared by UI, 3D engine, and MCP.

**⚠️ CRITICAL**: Complete this phase before implementing US2–US6 (US1 can run in parallel with Phase 2 if desired).

- [X] T002 Extend `ShowCue` and `SHOW_LIMITS` in `src/show/ShowTypes.ts` with optional fields `ShowCue.launchX`, `ShowCue.launchAngleDeg`, and `ShowCue.swayIntensity` and their canonical bounds while preserving all existing fields per `data-model.md` (`ShowCue.id`, `ShowCue.trackId`, `ShowCue.type`, `ShowCue.colorPalette`, `ShowCue.customColorHex`, `ShowCue.seed`, `ShowCue.startTime`, `ShowCue.x`, `ShowCue.y`, `ShowCue.customAscentSec`, `ShowCue.customAfterglowSec`, `ShowCue.launchX`, `ShowCue.launchAngleDeg`, `ShowCue.swayIntensity`)
- [X] T003 [P] (after T002) Create pure deterministic trajectory module in `src/show/RocketTrajectory.ts` implementing `resolveCueTrajectory(cue)` (isolated `mixSeed32` streams for realistic automatic seed bands vs fixed manual overrides), quadratic Bézier evaluation/control-point helpers, inverse midpoint-to-angle solver, and parameter sanitizers per `data-model.md` (`ResolvedCueTrajectory.hasAscent`, `ResolvedCueTrajectory.launchX`, `ResolvedCueTrajectory.launchAngleDeg`, `ResolvedCueTrajectory.swayIntensity`, `ResolvedCueTrajectory.launchXMode`, `ResolvedCueTrajectory.launchAngleMode`, `ResolvedCueTrajectory.swayMode`, `ResolvedCueTrajectory.wobbleFreq`, `ResolvedCueTrajectory.wobblePhase`)
- [X] T004 Update `ShowStore` in `src/show/ShowStore.ts` to support `ShowCue.launchX`, `ShowCue.launchAngleDeg`, and `ShowCue.swayIntensity` in `addCue`, `updateCue` (supporting `null` to reset individual parameters back to automatic seed mode and stripping ascent-only fields when switching `ShowCue.type` to `mine`), `duplicateCue`, and `cloneShowProject`, and add `findTrackForSkyDrop(startTime, durationSec, preferredLayerId?)` returning `SkyDropTrackAllocation` per `data-model.md` (`SkyDropTrackAllocation.layerId`, `SkyDropTrackAllocation.trackId`, `SkyDropTrackAllocation.createdNewTrack`, `SkyDropTrackAllocation.fellBackToHiddenLayer`, `ShowCue.startTime`)
- [X] T005 [P] (after T002) Upgrade binary persistence in `src/show/FwFormat.ts` to `.fw` v4 (`FORMAT_VERSION_V4 = 4`) with cue bitflags `0x08`/`0x10`/`0x20` for `ShowCue.launchX`, `ShowCue.launchAngleDeg`, and `ShowCue.swayIntensity` (distinguishing explicit `0` from `undefined` and rejecting ascent flags on non-ascent types) while preserving full backward-compatible decoding of v1/v2/v3 per `contracts/fw-format-v4.md` and `data-model.md`

**Checkpoint**: Foundation ready — `src/show/*` supports trajectory/sway overrides, sky-drop track allocation, and `.fw` v4 round-trip cleanly.

---

## Phase 3: User Story 1 - Abertura instantânea da interface sem tela branca sem formatação (Priority: P1) 🎯 MVP

**Goal**: Eliminate the 1–3s unstyled white-screen flash on initial load/reload so the dark sky and styled interface render from the very first painted frame.

**Independent Test**: Open or reload the app in a fresh tab (including with DevTools cache disabled and throttled network) in both dev (`./dev.sh`) and preview (`npm run preview`); observe 0 ms of white background or unstyled HTML skeleton.

### Implementation for User Story 1

- [X] T006 [P] [US1] Add `<meta name="color-scheme" content="dark" />`, inline critical dark `<style>` (setting `#000000` background, hiding `#sandbox-return-btn`/`#launch-hint`/`[hidden]`, constraining SVG sizing), synchronous inline `--timeline-height` restore script, and `<link rel="stylesheet" href="/src/style.css" />` in `<head>` of `index.html` per `contracts/ui-sky-stage.md`
- [X] T007 [P] [US1] Configure `optimizeDeps: { include: ['three', 'postprocessing'] }` in `vite.config.ts` to avoid dev cold-start module waterfalls
- [X] T008 [US1] Remove duplicate `import './style.css'` from `src/main.ts` so Vite serves `/src/style.css` directly from `<head>` without waiting for the JS/Three.js module graph

**Checkpoint**: User Story 1 complete — opening/reloading renders styled dark UI immediately with 0 ms white flash.

---

## Phase 4: User Story 2 - Exibir e mover marcador de explosão ao selecionar um fogo na timeline (Priority: P1)

**Goal**: Clicking any firework block in the timeline immediately displays its sky burst marker (and allows dragging it) even when the timeline playhead is at another timestamp, including dimmed display with "Camada oculta" badge if the block belongs to a hidden layer.

**Independent Test**: Place a cue at `10.0s`, keep playhead at `0.0s`, click the cue in the timeline, drag its sky marker to a new `(x, y)` position, click empty sky to deselect (marker hides), then hide its layer and click the cue again to confirm dimmed marker with "Camada oculta" label remains editable without firing in playback.

### Tests for User Story 2

- [X] T009 [P] [US2] Add unit tests in `tests/unit/firework-timing.test.ts` verifying `isCueMarkerVisible(cue, layerVisible, playheadSec, isSelected)` returns `true` when `isSelected === true` (regardless of playhead and layer visibility) and preserves existing playhead/visibility rules when not selected

### Implementation for User Story 2

- [X] T010 [US2] Extend `isCueMarkerVisible` in `src/show/FireworkTiming.ts` with optional `isSelected = false` parameter so selected cues are always visible for sky editing per `contracts/ui-sky-stage.md`
- [X] T011 [US2] Update `SkyStageOverlay` in `src/ui/SkyStageOverlay.ts` to include the selected cue regardless of playhead/layer visibility, pass `layerVisible` per marker, apply `.hidden-layer` dimmed state with `· Camada oculta` label when `!layerVisible`, and keep click-on-empty-sky deselection working cleanly
- [X] T012 [P] [US2] Add `.sky-marker.hidden-layer` dimmed styling and "Camada oculta" badge styling in `src/style.css` per `contracts/ui-sky-stage.md`

**Checkpoint**: User Story 2 complete — selecting any timeline cue immediately reveals and allows dragging its sky marker.

---

## Phase 5: User Story 3 - Arrastar e soltar fogos diretamente no céu com encaixe automático na timeline (Priority: P1)

**Goal**: Dragging a firework from the sidebar directly onto the sky canvas shows a clear drop reticle preview and, on release, inserts the cue starting at the current playhead time with burst position `(x, y)` at the drop point, automatically scanning top-to-bottom inside the first visible layer and creating a new track in that layer if all tracks collide.

**Independent Test**: Set playhead to `2.0s`, drag 3 fireworks from the sidebar onto 3 distinct points in the sky; verify all 3 start at `2.0s`, burst at their drop points, and allocate into Tracks 1, 2, 3 of the first visible layer (never jumping into Layer 2).

### Tests for User Story 3

- [X] T013 [P] [US3] Add unit tests in `tests/unit/show-store.test.ts` covering `findTrackForSkyDrop` (first free track top-to-bottom in first visible layer, auto-creating a new track in that same layer when all tracks collide without jumping to Layer 2, collapsed first layer handling, and fallback to Layer 1 with `fellBackToHiddenLayer: true` when all layers are hidden)

### Implementation for User Story 3

- [X] T014 [P] [US3] Add sky drop preview rendering (`showDropPreview(nx, ny, type, colorPalette, startTime, customColorHex?)`, `hideDropPreview()`) and viewport sky hit-testing helpers in `src/ui/SkyStageOverlay.ts` per `contracts/ui-sky-stage.md`
- [X] T015 [P] [US3] Add `.sky-drop-preview` reticle and coordinate/time label styles in `src/style.css`
- [X] T016 [P] [US3] Update builder-mode sidebar hints/tooltips in `src/ui/Sidebar.ts` and `index.html` to reflect dragging fireworks onto the sky or timeline ("Arraste p/ céu ou timeline")
- [X] T017 [US3] Wire dual-target sidebar drag routing (timeline dock vs open sky vs cancel over HUD panels) in `src/main.ts`, snapping `startTime` to the active playhead (`snapTime(..., altKey)`), allocating via `store.findTrackForSkyDrop`, inserting via `store.addCue` (respecting `ShowCue.x`, `ShowCue.y`, `ShowCue.startTime` per `data-model.md`), showing a discrete toast when falling back to a hidden layer, and refreshing sky preview immediately

**Checkpoint**: User Story 3 complete — both sky drop and timeline drop work smoothly without overlap.

---

## Phase 6: User Story 4 - Controle de ponto de partida, ponto de explosão e ângulo/curvatura da trajetória (Priority: P2)

**Goal**: Rockets follow an exact quadratic Bézier arc coupled to vertical ballistic progress from an independent base launch point (`launchX`) at departure angle (`launchAngleDeg ∈ [-60°, +60°]`) to exact burst target `(x, y)`, derived realistically from `seed` by default and locked to fixed manual mode when edited via the 3 sky handles or block controls (with per-parameter Auto reset).

**Independent Test**: Create a rocket cue, vary `seed` to verify launch origin & angle change deterministically; drag the base launch handle and curve midpoint handle (or edit controls) to set a curved arc, then change `seed` 10 times and verify 0% drift in launch point and angle during scrubbing and preview playback; click Auto reset to restore seed-driven behavior.

### Tests for User Story 4

- [X] T018 [P] [US4] Create unit tests in `tests/unit/rocket-trajectory.test.ts` validating `resolveCueTrajectory` (seed determinism in realistic bands, independent fixed overrides ignoring `seed`, exact initial tangent `dx/dy = tan(launchAngleDeg)` at `u = 0`, exact burst arrival at `u = 1`, inverse midpoint-handle-to-angle round-trip, and `mine` non-ascent behavior)
- [X] T019 [P] [US4] Extend `tests/unit/deterministic-scrub.test.ts` to verify rocket scrub positions follow fixed `launchX` and `launchAngleDeg` identically across seed changes

### Implementation for User Story 4

- [X] T020 [US4] Update `RocketSystem` (`Rocket` struct, `launch`, and `update`) in `src/engine/systems/RocketSystem.ts` to accept resolved `startX` (projected from `launchX`) and `launchAngleDeg`, pre-calculate quadratic Bézier `controlX = startX + 0.5 * height * Math.tan(rad)` at launch, and evaluate `xBase = (1 - u)^2 * startX + 2 * u * (1 - u) * controlX + u^2 * targetX` using vertical progress `u = (y - startY) / height` with zero allocations in `update()`
- [X] T021 [US4] Update `FireworkEngine` (`CueLaunchOptions`, `launchAtNormalizedPoint`, `seekShowToTime`, `previewSingleCue`) in `src/engine/FireworkEngine.ts` to resolve `resolveCueTrajectory(cue)` and pass `launchX` (projected via `renderer.normalizedToWorld(launchX, 1.0, targetZ).x`) and `launchAngleDeg` to `RocketSystem` so 3D launch origin and departure arc align pixel-for-pixel with the 2D sky overlay
- [X] T022 [US4] Render the SVG quadratic Bézier trajectory guide and interactive 3-handle controls (burst reticle, visible base launch-X handle above `#timeline-dock`, and curve midpoint angle handle with degree + Auto/Fixo indicator) for selected rocket cues in `src/ui/SkyStageOverlay.ts`, omitting trajectory handles for `mine`, and exposing `onChangeCueLaunchX` and `onChangeCueLaunchAngle` callbacks per `contracts/ui-sky-stage.md`
- [X] T023 [P] [US4] Add SVG curve, launch-origin handle, angle midpoint handle, and Auto/Fixo badge styles in `src/style.css`
- [X] T024 [US4] Add **Partida X (%)** and **Ângulo (°)** controls with per-field `Auto` (seed reset) buttons and `mine` disabled state to `TimelineView` inspector in `src/ui/TimelineView.ts` and `CueContextMenu` in `src/ui/CueContextMenu.ts` per `contracts/ui-sky-stage.md`
- [X] T025 [US4] Connect `SkyStageOverlay`, `TimelineView`, `CueContextMenu`, and `ShowPlayback` trajectory callbacks in `src/main.ts` to `store.updateCue` (including `null` resets to automatic mode) and live scrub/preview synchronization

**Checkpoint**: User Story 4 complete — 3-handle curved rocket trajectories work live in sky overlay, inspector, context menu, scrubbing, and playback.

---

## Phase 7: User Story 5 - Controle da oscilação (balanço lateral) do foguete durante a subida (Priority: P2)

**Goal**: Users can control lateral sway intensity per rocket from `0%` (completely straight, zero oscillation) to `100%` (pronounced sway), defaulting to realistic seed-driven values on creation and locking independently when edited manually (with Auto reset and full `.fw` v4 persistence).

**Independent Test**: Select a rocket cue, set lateral sway to `0%` (Reto), scrub and play preview to confirm zero lateral wobble even after changing `seed` multiple times; set sway to `100%` to confirm pronounced sway still bursting at exact `(x, y)`; save and reload `.fw` to verify `swayIntensity = 0` remains fixed.

### Tests for User Story 5

- [X] T026 [P] [US5] Add sway-specific unit tests in `tests/unit/rocket-trajectory.test.ts` verifying `swayIntensity = 0` produces `wobbleAmp === 0` across all seeds, automatic mode stays within `0.14..0.38`, and manual `1.0` scales to `MAX_SWAY_AMP_WORLD`
- [X] T027 [P] [US5] Extend `tests/unit/fw-format.test.ts` with `.fw` v4 round-trip tests covering `ShowCue.launchX`, `ShowCue.launchAngleDeg`, and `ShowCue.swayIntensity` (explicit `0` vs `undefined` automatic mode, rejection of ascent flags on `mine`, out-of-range rejection) plus backward-compatible decoding of v1/v2/v3 buffers per `contracts/fw-format-v4.md`

### Implementation for User Story 5

- [X] T028 [US5] Wire `swayIntensity` (and seed-derived `wobbleFreq`/`wobblePhase`) from `FireworkEngine` (`src/engine/FireworkEngine.ts`) into `RocketSystem.launch` and `RocketSystem.update` (`src/engine/systems/RocketSystem.ts`) so `wobbleAmp = swayIntensity * MAX_SWAY_AMP_WORLD` yields exact zero lateral offset (`wobbleX = 0`, `wobbleZ = 0`) when `swayIntensity === 0` while preserving exact burst arrival at `progress = 1`
- [X] T029 [US5] Add **Balanço (%)** slider/numeric control (`0%` Reto .. `100%`) with `Auto` (seed reset) button and `mine` disabled indicator to `TimelineView` inspector in `src/ui/TimelineView.ts` and `CueContextMenu` in `src/ui/CueContextMenu.ts` per `contracts/ui-sky-stage.md`
- [X] T030 [US5] Connect `onChangeCueSway` callbacks (numeric fixed value and `null` reset) from `TimelineView` and `CueContextMenu` to `store.updateCue` and live sky preview refresh in `src/main.ts`, and polish sway control layout in `src/style.css`

**Checkpoint**: User Story 5 complete — straight (`0%`) to expressive (`100%`) lateral sway works independently of seed and persists losslessly in `.fw` v4.

---

## Phase 8: User Story 6 - Suporte completo no MCP para trajetória, balanço e posicionamento automático (Priority: P3)

**Goal**: Provide 100% parity in the local MCP server so AI assistants can discover trajectory/sway limits in the catalog, set or reset `launchX`/`launchAngleDeg`/`swayIntensity` on cues, receive non-blocking warnings when sending ascent parameters for `mine`, auto-allocate free tracks in the first visible layer when track/layer is omitted, inspect effective values and `auto`/`fixed` modes, and sync seamlessly with the live browser bridge.

**Independent Test**: Run the MCP tool test suite (`tests/unit/mcp-server-tools.test.ts`) exercising `get_pyrolab_catalog`, `add_cues` (auto-track placement, fixed trajectory/sway, `mine` warning), `update_cues` (fixed updates + `null` reset to auto), `inspect_show` (effective values + modes), and `.fw` v4 save/reopen + live bridge sync.

### Tests for User Story 6

- [X] T031 [P] [US6] Extend `tests/unit/mcp-server-tools.test.ts` with tests for catalog trajectory limits, `add_cues` with fixed `launchX`/`launchAngleDeg`/`swayIntensity`, auto-track placement in first visible layer without `layerId`/`trackId`, non-blocking `warnings` when ascent params are passed to `mine`, `update_cues` `null` reset back to automatic mode, `inspect_show` resolved values and `auto`/`fixed` modes, and `.fw` v4 save/open round-trip per `contracts/mcp-tools.md`
- [X] T032 [P] [US6] Extend `tests/unit/show-diagnostics.test.ts`, `tests/unit/firework-catalog.test.ts`, and `tests/unit/live-bridge.test.ts` to assert `getPyroLabCatalog().limits` trajectory/sway metadata, `inspectShow()` cue trajectory fields/modes, and live-bridge synchronization round-trip of `launchX`/`launchAngleDeg`/`swayIntensity` (including `0`) per `contracts/mcp-tools.md`

### Implementation for User Story 6

- [X] T033 [P] [US6] Add trajectory and sway limits (`launchX`, `launchAngleDeg`, `swayIntensity`, and automatic seed ranges) to `getPyroLabCatalog()` in `src/show/FireworkCatalog.ts` per `contracts/mcp-tools.md`
- [X] T034 [P] [US6] Extend `InspectedCueDetail` and `inspectShow()` in `src/show/ShowDiagnostics.ts` to output effective `launchX`, `launchAngleDeg`, `swayIntensity`, and explicit `launchXMode`, `launchAngleMode`, `swayMode` (`'auto' | 'fixed'`) via `resolveCueTrajectory` per `contracts/mcp-tools.md`
- [X] T035 [US6] Update `McpShowSession` in `src/mcp/ShowSession.ts` to validate and apply `launchX`, `launchAngleDeg`, and `swayIntensity` in `addCues` and `updateCues` (supporting `null` resets in `updateCues`), ignore ascent fields on `!hasRocketAscent(type)` with structured `warnings[]` (without aborting batches), and route unspecified `layerId`/`layerName`/`trackId` in `addCues` through `store.findTrackForSkyDrop` per `contracts/mcp-tools.md`
- [X] T036 [US6] Update Zod input schemas, tool descriptions, and response formatting for `get_pyrolab_catalog`, `add_cues`, `update_cues`, `inspect_show`, and `save_fw_show`/`open_fw_show` docs in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`

**Checkpoint**: User Story 6 complete — full MCP parity with UI and live bridge synchronization.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Rebuild standalone MCP artifact, update technical docs, and execute complete automated + quickstart verification.

- [X] T037 Rebuild standalone MCP bundle (`npm run typecheck:mcp && npm run build:mcp`) updating `dist-mcp/index.mjs` and `public/mcp/pyrolab-mcp.mjs`
- [X] T038 [P] Update technical documentation in `AGENTS.md` and `README-MCP.md` to document `.fw` v4, sky-drop auto-track allocation, independent trajectory/sway controls (seed vs fixed), and new MCP parameters
- [X] T039 Run full verification suite (`npm test`, `npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`) and verify all scenarios in `specs/008-rocket-trajectory-sky-drop/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Starts immediately (`T001`).
- **Phase 2 (Foundational)**: Depends on Phase 1; `T002` blocks `T003`, `T004`, `T005`; `T003` and `T005` can run in parallel after `T002`, and `T004` runs after `T002`/`T003`.
- **Phase 3 (US1 — Zero-FOUC Load)**: Completely independent of Phase 2 (`T006` and `T007` in parallel, then `T008`).
- **Phase 4 (US2 — Timeline Selection Sky Marker)**: Depends on Phase 2 (`T009`, `T012` parallelizable with `T010` → `T011`).
- **Phase 5 (US3 — Sky Drag & Drop)**: Depends on Phase 2 (`T004`) and Phase 4 (`SkyStageOverlay` updates); `T013`, `T014`, `T015`, `T016` run in parallel before wiring `T017`.
- **Phase 6 (US4 — Trajectory Controls & 3 Handles)**: Depends on Phase 2 (`T003`, `T004`) and Phase 4 (`SkyStageOverlay`); tests `T018`, `T019` and CSS `T023` run in parallel with engine `T020` → `T021` and UI `T022`, `T024` → `T025`.
- **Phase 7 (US5 — Lateral Sway Controls)**: Depends on Phase 6 (`RocketSystem.ts`, `TimelineView.ts`, `CueContextMenu.ts`, `main.ts`); tests `T026`, `T027` run in parallel with `T028`, `T029` → `T030`.
- **Phase 8 (US6 — MCP Support)**: Depends on Phase 2 (`T003`, `T004`, `T005`); can even run in parallel with Phases 6–7! `T031`, `T032`, `T033`, `T034` run in parallel before `T035` → `T036`.
- **Phase 9 (Polish)**: Depends on all user stories (Phases 3–8) completing.

### Parallel Opportunities per Story

```bash
# Phase 3 (US1) parallel tasks:
T006: index.html critical dark CSS + <link rel="stylesheet" href="/src/style.css">
T007: vite.config.ts optimizeDeps.include

# Phase 5 (US3) parallel tasks:
T013: tests/unit/show-store.test.ts (findTrackForSkyDrop)
T014: src/ui/SkyStageOverlay.ts (drop preview reticle)
T015: src/style.css (.sky-drop-preview styles)
T016: src/ui/Sidebar.ts + index.html (drag hints)

# Phase 8 (US6) parallel tasks:
T031: tests/unit/mcp-server-tools.test.ts
T032: tests/unit/show-diagnostics.test.ts + tests/unit/firework-catalog.test.ts
T033: src/show/FireworkCatalog.ts (trajectory/sway limits)
T034: src/show/ShowDiagnostics.ts (inspectShow resolved modes)
```

---

## Implementation Strategy

### MVP First (User Story 1)
1. Complete Phase 1 (`T001`) + Phase 3 (`T006`–`T008`) to immediately eliminate the 1–3s white-screen flash on open.

### Incremental Delivery
1. **Increment 1 (Core Domain + P1 UX)**: Phase 2 (`T002`–`T005`) + Phase 3 (US1) + Phase 4 (US2) + Phase 5 (US3) → Instant load, click-to-move sky marker, and direct sky drag-and-drop with auto-track allocation.
2. **Increment 2 (P2 Trajectory & Sway Authoring)**: Phase 6 (US4) + Phase 7 (US5) → Full 3-handle Bézier arc trajectories, launch origin/angle/sway controls (seed vs fixed + Auto reset), deterministic scrubbing, and `.fw` v4 round-trip.
3. **Increment 3 (P3 MCP Parity + Final Verification)**: Phase 8 (US6) + Phase 9 (`T037`–`T039`) → Complete AI authoring parity, standalone MCP bundle rebuild, and full validation pass.
