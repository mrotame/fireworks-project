---
description: "Task list for implementing PyroLab Show Builder (003-show-builder)"
---

# Tasks: Construtor de Shows Pirotécnicos (Show Builder)

**Input**: Design documents from `specs/003-show-builder/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/fw-file-format.md`, `contracts/ui-interactions.md`, `quickstart.md`

**Tests**: Unit tests for pure domain logic in `src/show/` are included per `plan.md` (`tests/unit/*.test.ts` via Vitest) to validate `.fw` integrity, timing/waveforms, playback precision, store invariants, and Double-`ESC` state transitions.

**Organization**: Tasks are grouped by user story in priority order (`US1`–`US5`) so each story is an independently testable increment.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`–`[US5]`), used only in user story phases
- Exact repository-relative file paths are included in every task

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish directory structure and base HTML/CSS shell for the 3-mode Show Builder layout without altering existing WebGL2/HDR invariants.

- [X] T001 Create pure show-domain directory `src/show/` and verify existing test suite passes (`tests/unit/`)
- [X] T002 Update application shell markup in `index.html` with containers for `#top-bar`, `#sky-stage-overlay`, `#timeline-dock`, `#sandbox-return-btn`, `#esc-confirm-pill`, and `#toast-container` per `specs/003-show-builder/contracts/ui-interactions.md`
- [X] T003 [P] Add base dark glassmorphic layout variables and mode visibility rules (`.mode-builder`, `.mode-sandbox`, `.mode-play-show`) in `src/style.css`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core engine extensions (`launchAtNormalizedPoint`, `isIdle`, `reset`), canonical domain types, reactive `ShowStore`, and shared toast/confirmation UI required by all user stories.

**⚠️ CRITICAL**: No user story phase can start until this phase is complete.

- [X] T004 [P] Define Show Builder domain interfaces and enum code maps in `src/show/ShowTypes.ts` covering `ShowProject` (`title`, `createdAt`, `updatedAt`, `durationSec`, `settings`, `tracks`, `cues`, `view`), `ShowSettings` (`waterEnabled`, `loopShow`, `muted`), `ShowTrack` (`id`, `name`), `ShowCue` (`id`, `trackId`, `type`, `colorPalette`, `startTime`, `x`, `y`), `TimelineViewState` (`playheadSec`, `zoomPxPerSec`, `snapEnabled`, `selectedCueId`), `CueTimingProfile` (`ascentSec`, `totalDurationSec`, `burstPeaks`, `waveform`), `AppMode`, and `PlaybackState` per `specs/003-show-builder/data-model.md`, and re-export shared types from `src/types.ts`
- [X] T005 [P] Add `clear()` reset methods to CPU particle pools in `src/engine/pools/SparkPool.ts`, `src/engine/pools/SmokePool.ts`, and `src/engine/pools/FlashPool.ts`
- [X] T006 [P] Add `clear()` methods to `src/engine/systems/RocketSystem.ts` and `src/engine/systems/LightManager.ts`, and export shared rocket ascent duration helper `estimateRocketFlightTime()` in `src/engine/systems/RocketSystem.ts`
- [X] T007 [P] Add `maxEndTime` tracking, `isIdle(elapsedTime)`, and buffer-zeroing `reset()` to `src/engine/GpuSparkSystem.ts`
- [X] T008 Add `resetStateless()`, `resetAllDynamicLights()`, and normalized-coordinate helper `normalizedToWorld(nx, ny, planeZ)` to `src/engine/SceneRenderer.ts`
- [X] T009 Add `launchAtNormalizedPoint(nx, ny, type, colorPalette)`, `isIdle()`, and `reset()` to `src/engine/FireworkEngine.ts` (depends on T005, T006, T007, T008)
- [X] T010 Implement `ShowStore` state manager in `src/show/ShowStore.ts` enforcing all canonical field constraints from `specs/003-show-builder/data-model.md` (`ShowProject.title`, `ShowProject.createdAt`, `ShowProject.updatedAt`, `ShowProject.durationSec`, `ShowProject.settings`, `ShowProject.tracks`, `ShowProject.cues`, `ShowProject.view`, `ShowSettings.waterEnabled`, `ShowSettings.loopShow`, `ShowSettings.muted`, `ShowTrack.id`, `ShowTrack.name`, `ShowCue.id`, `ShowCue.trackId`, `ShowCue.type`, `ShowCue.colorPalette`, `ShowCue.startTime`, `ShowCue.x`, `ShowCue.y`, `TimelineViewState.playheadSec`, `TimelineViewState.zoomPxPerSec`, `TimelineViewState.snapEnabled`, `TimelineViewState.selectedCueId`), CRUD for tracks/cues (accepting optional `cueDurationSec` with conservative `6.0s` default so `ShowStore` stays decoupled from `FireworkTiming`), snap helper, automatic duration expansion clamped to `3600s`, and `isDirty` tracking (depends on T004)
- [X] T011 [P] Write unit tests for `ShowStore` constraints, CRUD, snap alignment, auto-expansion, and dirty tracking in `tests/unit/show-store.test.ts` (depends on T010)
- [X] T012 [P] Implement `ToastOverlay` component in `src/ui/ToastOverlay.ts` for discreet pt-BR status/error toasts, `Play Show` double-`ESC` confirmation pill, and unsaved-changes confirmation dialog per `specs/003-show-builder/contracts/ui-interactions.md`

**Checkpoint**: Foundation complete — engine supports normalized launches, idle detection, and clean resets; `ShowStore` and `ToastOverlay` are ready for all user stories.

---

## Phase 3: User Story 1 - Construção de Show na Timeline por Arrastar e Soltar + Modo Teste (Priority: P1) 🎯 MVP

**Goal**: Enable dragging any of the 17 fireworks from the sidebar onto a multi-track bottom timeline as proportional colored clips with internal explosion waveforms, editing cue time (with toggleable magnetic snap + `Alt` free override), track, color, duplication, deletion, and 2D normalized sky target position (disabling manual sky clicks in builder mode), plus switching to `Modo Teste` (identical to the MVP) and back without losing the show.

**Independent Test**: Open the app in `Planejador` mode; verify clicking empty sky does not launch fireworks; drag 3+ different fireworks from the sidebar onto distinct and simultaneous timestamps on the timeline; verify proportional clip lengths, internal burst waveforms, palette colors, and type icons/labels; drag a selected cue's 2D marker on the sky; adjust time with Snap on/off/`Alt`, change color, duplicate, and delete a cue; switch to `Modo Teste`, fire manual barrages like the MVP, and return to `Planejador` with all timeline cues intact.

### Tests for User Story 1

- [X] T013 [P] [US1] Write unit tests for all 17 firework types' ascent duration, total on-screen lifespan, burst peak offsets, and deterministic waveform envelopes in `tests/unit/firework-timing.test.ts`

### Implementation for User Story 1

- [X] T014 [P] [US1] Implement `FireworkTiming` module in `src/show/FireworkTiming.ts` producing `CueTimingProfile` (`CueTimingProfile.ascentSec`, `CueTimingProfile.totalDurationSec`, `CueTimingProfile.burstPeaks`, `CueTimingProfile.waveform` per `specs/003-show-builder/data-model.md`) grounded in `RocketSystem` flight time and `src/engine/bursts/` lifetimes for all 17 `FireworkTypeId` values, plus color resolution helpers
- [X] T015 [P] [US1] Extend `src/ui/Sidebar.ts` with Pointer Events drag initiation (`> 6 px` threshold with floating drag ghost) for all 17 firework buttons, preserving click selection, and add programmatic sync methods (`setWaterEnabled`, `setMuted`)
- [X] T016 [P] [US1] Implement `SkyStageOverlay` in `src/ui/SkyStageOverlay.ts` rendering a draggable 2D reticle for the selected cue (`ShowCue.x`, `ShowCue.y` per `specs/003-show-builder/data-model.md`), subtle dimmed reference dots for non-selected cues, and empty-sky click deselection without launching fireworks
- [X] T017 [US1] Implement `TimelineView` core in `src/ui/TimelineView.ts` rendering the multi-track grid, drop target highlighting & ghost preview on drag-from-sidebar, proportional full-lifespan colored clips (`CueTimingProfile.totalDurationSec * TimelineViewState.zoomPxPerSec`) with SVG type icon + name + canvas/SVG waveform bars (`CueTimingProfile.waveform`), horizontal/vertical clip dragging with toggleable Snap (`TimelineViewState.snapEnabled`) + `Alt` free override, and selected cue inspector (color palette selector, numeric startTime input, Duplicate, Delete) (depends on T010, T014)
- [X] T018 [US1] Implement `TopBar` base shell in `src/ui/TopBar.ts` with the `Modo Teste` button and placeholder slots for preview, show, and file actions, plus the floating `← Voltar ao Planejador` button handler per `specs/003-show-builder/contracts/ui-interactions.md`
- [X] T019 [US1] Add CSS styles for `#top-bar`, `#sky-stage-overlay` reticles, `#timeline-dock`, multi-track rows, proportional waveform clips, drag ghost, cue inspector, and `#sandbox-return-btn` in `src/style.css`
- [X] T020 [US1] Integrate `ShowStore`, `TopBar`, `TimelineView`, `SkyStageOverlay`, `Sidebar` drag-to-timeline, and `builder` ↔ `sandbox` (`Modo Teste`) mode switching (blocking manual sky clicks in `builder`, enabling MVP click/hold barrages in `sandbox`, clearing test effects on return, wiring `Delete`/`Ctrl+D`/`Escape`) in `src/main.ts` (depends on T015, T016, T017, T018, T019)

**Checkpoint**: User Story 1 (MVP) is fully functional and independently testable — users can build multi-track shows visually with waveform clips, position targets in 2D sky space, and switch freely to `Modo Teste` and back.

---

## Phase 4: User Story 2 - Pré-visualização da Cena no Editor (`Play Preview`) (Priority: P1)

**Goal**: Allow clicking `Play Preview` in the top bar to play the choreographed show in real time inside the editor HUD from the current playhead position, advancing the playhead smoothly while firing each firework with ≤50 ms precision, with Pause, Resume, Stop, ruler scrubbing, and empty-timeline warning.

**Independent Test**: Place 3+ cues (including simultaneous cues), scrub the playhead on the timeline ruler, click `Play Preview`, verify accurate visual + audio playback with the playhead advancing in sync, test Pause/Resume/Stop, and verify clicking `Play Preview` on an empty timeline displays a clear pt-BR notice.

### Tests for User Story 2

- [X] T021 [P] [US2] Write unit tests for `ShowPlayback` covering cue scheduling accuracy (`<= 50 ms`), simultaneous cues at identical timestamps, starting from arbitrary playhead positions, Pause/Resume/Stop state transitions, automatic stop & playhead reset when `Play Preview` reaches `durationSec`, and empty-show guard in `tests/unit/show-playback.test.ts`

### Implementation for User Story 2

- [X] T022 [US2] Implement `ShowPlayback` scheduler in `src/show/ShowPlayback.ts` handling `Play Preview` (`stopped` / `playing` / `paused` transitions plus automatic stop returning playhead to preview start when reaching `durationSec` per `specs/003-show-builder/data-model.md`), monotonic RAF time accumulation, sorted cue cursor dispatching `(prevTime, currentTime]` (including `startTime === 0`), and `onFireCue` callback (depends on T010)
- [X] T023 [US2] Add interactive time ruler rendering, click/drag playhead scrubbing (`TimelineViewState.playheadSec` per `specs/003-show-builder/data-model.md`), and high-frequency playhead line updates in `src/ui/TimelineView.ts` (depends on T017)
- [X] T024 [US2] Wire `Play Preview` / `Pausar` toggle, `Parar` button, and live `MM:SS.d / MM:SS.d` time readout in `src/ui/TopBar.ts`
- [X] T025 [US2] Connect `ShowPlayback` to the `requestAnimationFrame` loop in `src/main.ts`, unlocking `FireworkAudio` on Play, dispatching `engine.launchAtNormalizedPoint(...)`, stopping/resetting cleanly on `Parar`, binding `Space` shortcut (outside `<input>`), and showing `ToastOverlay` warning when timeline has 0 cues (depends on T020, T022, T023, T024)

**Checkpoint**: User Stories 1 and 2 work together end-to-end — users can author and preview shows interactively inside the editor.

---

## Phase 5: User Story 3 - Salvar e Carregar Shows no Formato Proprietário `.fw` (Priority: P1)

**Goal**: Provide a compact binary proprietary `.fw` file format (`PYFW` magic, v1, CRC-32, `FWEN` sentinel) with `Salvar .fw`, `Abrir .fw`, and `Novo` actions in the top bar that save and restore 100% of the scene state (metadata, duration, water/horizon, loop, mute, tracks, cues with normalized positions, zoom, snap, playhead, selection), prompt before discarding unsaved edits, and safely reject corrupted/invalid files.

**Independent Test**: Build a complete show with custom title, multiple tracks/cues/colors/positions, *Reflexo / Horizonte* ON, and *Loop* ON; click `Salvar .fw`; reload the page; click `Abrir .fw` with the saved file and confirm 100% exact restoration; verify unsaved-changes confirmation before overwriting; attempt to open a corrupted or renamed non-`.fw` file and verify a clear pt-BR error while the current show stays intact.

### Tests for User Story 3

- [X] T026 [P] [US3] Write unit tests for `FwFormat` in `tests/unit/fw-format.test.ts` validating binary magic `"PYFW"`, EOF sentinel `"FWEN"`, exact round-trip fidelity of all `ShowProject` fields, and `FwFileError` rejection on truncated buffers, invalid magic, unsupported version, flipped-byte CRC-32 mismatch, and out-of-range enum/numeric payload values per `specs/003-show-builder/contracts/fw-file-format.md`

### Implementation for User Story 3

- [X] T027 [US3] Implement proprietary binary `.fw` v1 encoder/decoder, IEEE 802.3 CRC-32 helper, and typed `FwFileError` in `src/show/FwFormat.ts` strictly matching `specs/003-show-builder/contracts/fw-file-format.md` and validating all canonical field constraints from `specs/003-show-builder/data-model.md` (`ShowProject.title`, `ShowProject.createdAt`, `ShowProject.updatedAt`, `ShowProject.durationSec`, `ShowSettings.waterEnabled`, `ShowSettings.loopShow`, `ShowSettings.muted`, `ShowTrack.id`, `ShowTrack.name`, `ShowCue.id`, `ShowCue.trackId`, `ShowCue.type`, `ShowCue.colorPalette`, `ShowCue.startTime`, `ShowCue.x`, `ShowCue.y`, `TimelineViewState.playheadSec`, `TimelineViewState.zoomPxPerSec`, `TimelineViewState.snapEnabled`, `TimelineViewState.selectedCueId`) (depends on T004)
- [X] T028 [US3] Add `Novo`, `Abrir .fw` (hidden `<input type="file" accept=".fw">`), `Salvar .fw` buttons, and unsaved-changes indicator (`•`) to `src/ui/TopBar.ts`
- [X] T029 [US3] Wire local `.fw` file download (sanitized filename from `ShowProject.title` + `.fw`), file upload/decode with `FwFileError` toast handling, unsaved-changes confirmation before `Novo` or `Abrir .fw`, `Ctrl+S`/`Cmd+S` shortcut, and full state restoration (`ShowStore`, `SceneRenderer.setWaterEnabled`, `FireworkAudio.setMuted`, `Sidebar` sync, `TimelineView` zoom/snap/playhead/selection) in `src/main.ts` (depends on T025, T027, T028)

**Checkpoint**: User Stories 1, 2, and 3 are complete — shows can be authored, previewed, saved locally in `.fw`, and reloaded with 100% fidelity.

---

## Phase 6: User Story 4 - Apresentação em Tela Cheia (`Play Show`) com Saída Protegida por Duplo ESC e Loop (Priority: P2)

**Goal**: Provide a `Play Show` button that launches fullscreen presentation from `0.0s` with 0 HUD elements visible, protected by a 3-second Double-`ESC` confirmation guard (resilient to browser fullscreen `ESC` interception), plus a selectable `Loop` toggle persisted in `.fw` that waits until the last spark and smoke fade completely (`engine.isIdle()`) + 3 seconds in the dark sky before restarting at `0.0s`.

**Independent Test**: Click `Play Show` on a non-empty show with `Loop` OFF; confirm fullscreen with 0 HUD elements; press `ESC` once and verify confirmation message appears while show keeps running; wait >3s and confirm message vanishes; let show end and confirm sky stays dark without HUD; press `ESC` twice within 3s and verify immediate exit back to the builder HUD in <500 ms. Enable `Loop`, run `Play Show`, verify 3s dark pause after the last spark and smoke fade followed by automatic restart at `0.0s`.

### Tests for User Story 4

- [X] T030 [P] [US4] Write unit tests for `DoubleEscGuard` in `tests/unit/double-esc-guard.test.ts` verifying 1st ESC starts 3000ms confirmation without exiting, expiry clears confirmation, 2nd ESC within 3000ms triggers `exit-show`, and 150ms deduplication between `keydown` and `fullscreenchange`
- [X] T031 [P] [US4] Extend `tests/unit/show-playback.test.ts` with `Play Show` test cases for default stay-dark ending (`loopShow: false`) and loop mode (`loopShow: true`) waiting for `isEngineIdle() === true` plus exactly 3.0s dark delay before restarting at `0.0s`

### Implementation for User Story 4

- [X] T032 [P] [US4] Implement pure `DoubleEscGuard` state machine in `src/show/DoubleEscGuard.ts` per `specs/003-show-builder/data-model.md` (`idle` / `confirming(expiresAtMs)`, 3000ms window, 150ms event deduplication)
- [X] T033 [US4] Extend `ShowPlayback` in `src/show/ShowPlayback.ts` with `startPlayShow(project)` mode, `waiting-clear` / `finished-dark` / `waiting-loop-delay` state transitions checking `isEngineIdle()` and 3.0s post-clear countdown when `ShowSettings.loopShow` is enabled (depends on T022)
- [X] T034 [US4] Add `Play Show` button and `Loop` toggle (`ShowSettings.loopShow` per `specs/003-show-builder/data-model.md`) to `src/ui/TopBar.ts` and style the 100% HUD-less `.mode-play-show` state (including cursor hiding and `#esc-confirm-pill`) in `src/style.css`
- [X] T035 [US4] Wire `Play Show` entry/exit lifecycle in `src/main.ts`: validate non-empty timeline, save pre-show builder view snapshot, enter `.mode-play-show` + `requestFullscreen()`, lock out all editor shortcuts (`1`–`0`, `Q`–`U`, `Tab`, `M`, `Space`, `Delete`) and canvas clicks, connect `keydown('Escape')` + non-programmatic `fullscreenchange` to `DoubleEscGuard` and `ToastOverlay` confirmation pill, and restore full builder HUD + exit fullscreen on 2nd ESC (depends on T029, T032, T033, T034)

**Checkpoint**: User Story 4 is complete — full presentation mode with Double-`ESC` protection and selectable post-clear 3s loop works cleanly in Chrome and Firefox.

---

## Phase 7: User Story 5 - Ergonomia de Edição e Navegação em Shows Longos (Priority: P3)

**Goal**: Deliver smooth authoring ergonomics for long multi-minute shows: editable show title reflected in `.fw` filename & metadata, zoom in/out and horizontal timeline scrolling, adding/removing tracks, manual duration adjustment with safe playhead clamping, auto-expanding duration on drop beyond end, and strict keyboard shortcut isolation when typing in inputs.

**Independent Test**: Edit the show title in the top bar (confirming shortcuts like `1`, `M`, `Tab` do not trigger while typing); create a 2-minute show using `+ Faixa`, zoom in/out, horizontal scroll, and drag a cue past the current end to verify automatic duration expansion; shorten duration and confirm playhead clamps safely; save `.fw` and verify suggested filename reflects the custom title.

### Implementation for User Story 5

- [X] T036 [US5] Add editable show title input (`ShowProject.title` per `specs/003-show-builder/data-model.md`) to `src/ui/TopBar.ts` with commit-on-blur/Enter and shortcut isolation in `src/ui/Sidebar.ts` and `src/main.ts` when any `<input>` / `<textarea>` / `<select>` is focused (`FR-021`)
- [X] T037 [US5] Add zoom in/out controls (`TimelineViewState.zoomPxPerSec` per `specs/003-show-builder/data-model.md`, including `Ctrl + Wheel` support), `+ Faixa` / remove empty track actions, editable show duration control (`ShowProject.durationSec`) with safe playhead clamping (`TimelineViewState.playheadSec`), and horizontal auto-scroll while dragging near timeline edges in `src/ui/TimelineView.ts` (depends on T023)
- [X] T038 [US5] Verify and refine automatic timeline duration expansion when dropping or dragging a cue beyond current `ShowProject.durationSec` and performance smoothness with 100+ cues (cached waveform canvases / minimal DOM updates on playhead tick) in `src/ui/TimelineView.ts` and `src/show/ShowStore.ts` (depends on T037)

**Checkpoint**: All 5 user stories (P1–P3) are complete and independently testable.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Final cross-cutting verification, responsiveness across window resolutions, compatibility with existing URL flags, documentation update, and full test/build validation.

- [X] T039 [P] Verify responsive sky marker projection and canvas resize handling across aspect ratios (`FR-019`) and ensure `?cpu=1` fallback and `?debug=1` telemetry overlay (hidden in `.mode-play-show`) remain fully compatible in `src/main.ts` and `src/ui/SkyStageOverlay.ts`
- [X] T040 [P] Update `AGENTS.md` with the evolved Show Builder architecture (`src/show/`, `src/ui/`, `.fw` binary format v1, 3 app modes, and new unit test coverage)
- [X] T041 Run full automated validation (`PATH="$HOME/.local/node/bin:$PATH" npm test` and `PATH="$HOME/.local/node/bin:$PATH" npm run build`) and execute end-to-end checks from `specs/003-show-builder/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — starts immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS** all user stories (`US1`–`US5`).
- **Phase 3 (US1 — Timeline Drag & Drop + Modo Teste)**: Depends on Phase 2. Delivers the core Show Builder MVP.
- **Phase 4 (US2 — Play Preview)**: Depends on Phase 2 (and integrates with `TimelineView`/`TopBar` from US1).
- **Phase 5 (US3 — Save/Load `.fw`)**: `FwFormat` (`T026`, `T027`) can be implemented in parallel right after Phase 2; UI wiring (`T028`, `T029`) integrates after `TopBar`/`main.ts` setup.
- **Phase 6 (US4 — Play Show + Double ESC + Loop)**: `DoubleEscGuard` (`T030`, `T032`) can be implemented in parallel right after Phase 2; `ShowPlayback` loop (`T031`, `T033`) depends on `T022`; UI/fullscreen wiring (`T034`, `T035`) integrates after `T029`.
- **Phase 7 (US5 — Long Show Ergonomics)**: Depends on `TopBar` and `TimelineView` from US1–US2.
- **Phase 8 (Polish)**: Depends on completion of Phases 3–7.

### Parallel Opportunities

- **Within Phase 2**: `T004`, `T005`, `T006`, `T007`, and `T012` touch separate files and can run in parallel.
- **Within Phase 3 (US1)**: `T013`, `T014`, `T015`, and `T016` touch completely independent files and can run in parallel.
- **Cross-Story Pure Modules**: Once Phase 2 finishes, pure domain modules & tests (`T014` `FireworkTiming`, `T022` `ShowPlayback`, `T027` `FwFormat`, `T032` `DoubleEscGuard`) can all be developed and unit-tested in parallel!

---

## Parallel Example: User Story 1

```bash
# Run independent US1 modules in parallel:
Task: "T013 [P] [US1] Write unit tests for FireworkTiming in tests/unit/firework-timing.test.ts"
Task: "T014 [P] [US1] Implement FireworkTiming in src/show/FireworkTiming.ts"
Task: "T015 [P] [US1] Extend Sidebar drag-to-timeline in src/ui/Sidebar.ts"
Task: "T016 [P] [US1] Implement SkyStageOverlay in src/ui/SkyStageOverlay.ts"
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + User Story 1)
1. Complete Phase 1 (Setup) and Phase 2 (Foundational engine & store).
2. Complete Phase 3 (User Story 1) → validate timeline drag-and-drop, proportional waveform clips, 2D sky markers, and `Modo Teste`.

### Incremental Delivery (Recommended Execution Order)
1. **Increment 1**: Phase 1 + Phase 2 + US1 (`T001`–`T020`) — Core Show Builder UI + `Modo Teste`.
2. **Increment 2**: US2 (`T021`–`T025`) — `Play Preview` synchronized playback & ruler scrubbing.
3. **Increment 3**: US3 (`T026`–`T029`) — Binary `.fw` format save/load & integrity protection.
4. **Increment 4**: US4 (`T030`–`T035`) — `Play Show` fullscreen, Double-`ESC` guard & post-clear 3s loop.
5. **Increment 5**: US5 + Polish (`T036`–`T041`) — Long-show ergonomics, responsive verification, full `npm test` + `npm run build`.

---

## Notes

- Zero git commits until explicitly requested by the user.
- Every task includes exact repository file paths and references canonical constraints in `specs/003-show-builder/data-model.md` and `specs/003-show-builder/contracts/`.
- Always run `PATH="$HOME/.local/node/bin:$PATH" npm test` and `PATH="$HOME/.local/node/bin:$PATH" npm run build` to verify strict TypeScript compilation and unit test health after changes.
