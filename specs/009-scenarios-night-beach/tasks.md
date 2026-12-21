# Tasks: Seletor de Cenários, Câmera 3D Livre e Cenário "Praia à Noite"

**Input**: Design documents from `/specs/009-scenarios-night-beach/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Unit and contract test updates are included in Phase 9 to verify pure domain logic, `.fw` v5 backward compatibility, shader contracts, and MCP tool parity per [plan.md](./plan.md) and [quickstart.md](./quickstart.md).

**Organization**: Tasks are grouped by user story (P1 → P2 → P3) so each increment can be built and verified independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`–`[US6]`), used exclusively in User Story phases
- Exact file paths are included in every task

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Create scenario module folder and confirm a clean baseline build/test environment

- [X] T001 Create `src/engine/scenarios/` directory and confirm clean baseline with `npm test` and `npm run build`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core pure domain entities, state management, canonical stage projection, and 3D camera plumbing required by all user stories

**⚠️ CRITICAL**: No user story phase can begin until this phase is complete.

- [X] T002 [P] Create extensible scenario catalog module in `src/show/ScenarioCatalog.ts` implementing `ScenarioId`, `SCENARIO_ORDER`, `DEFAULT_SCENARIO_ID`, `SCENARIO_CATALOG`, `isValidScenarioId`, and `getScenarioDefinition` per `contracts/scenario-camera-domain.md` and `data-model.md` (`ScenarioDefinition.id`, `ScenarioDefinition.name`, `ScenarioDefinition.shortDescription`, `ScenarioDefinition.includesWaterSurface`, `ScenarioDefinition.hasAmbientAnimation`)
- [X] T003 [P] Create pure 3D camera domain module in `src/show/CameraState.ts` implementing `CameraPose`, `ResolvedCameraView`, `CAMERA_LIMITS`, `DEFAULT_CAMERA_POSE`, `wrapYawDeg`, `getNightBeachShoreZ`, `getNightBeachSurfaceY`, `clampCameraPose`, `isDefaultCameraPose`, `areCameraPosesEqual`, `resolveCameraView`, and `validateCameraPoseValues` per `contracts/scenario-camera-domain.md` and `data-model.md` (`CameraPose.x`, `CameraPose.y`, `CameraPose.z`, `CameraPose.yawDeg`, `CameraPose.pitchDeg`, `ResolvedCameraView.pose`, `ResolvedCameraView.mode`)
- [X] T004 Extend `ShowSettings` in `src/show/ShowTypes.ts` with `ShowSettings.scenario` and `ShowSettings.camera` alongside existing `ShowSettings.waterEnabled`, `ShowSettings.loopShow`, and `ShowSettings.muted` per `data-model.md`
- [X] T005 Update `createDefaultShowProject`, `cloneShowProject`, `loadProject`, and `ShowStore.updateSettings` in `src/show/ShowStore.ts` to validate and apply `ShowSettings.scenario` and `ShowSettings.camera` (including `null` reset, coastal floor clearance lift via `getNightBeachSurfaceY` when switching into `'night-beach'`, and preserving `ShowSettings.waterEnabled`) per `contracts/scenario-camera-domain.md` and `data-model.md`
- [X] T006 Refactor `src/engine/SceneRenderer.ts` foundational 3D stage pipeline: enable hardware depth buffer (`depth: true` on `WebGLRenderer`), extend `camera.far` to `1200`, add fixed canonical `stageRefCamera` (`normalizedStageToWorld`, `getStageBottomWorldY`, `worldToNormalizedStage`), add active-camera helpers (`applyCameraPose`, `getCameraPose`, `worldToScreen`, `screenToStageNormalized`, `screenToSandboxTarget`), and separate `legacyWaterEnabled` from `isSurfaceWaterActive()` (`scenario === 'night-beach' || legacyWaterEnabled`) per `contracts/ui-and-renderer.md` and `research.md`
- [X] T007 Update `src/engine/FireworkEngine.ts` to anchor `launchAtNormalizedPoint` to `SceneRenderer.normalizedStageToWorld` and `getStageBottomWorldY`, use `SceneRenderer.screenToSandboxTarget` in `launchAtScreenPoint` for 360° sandbox launches, and query `SceneRenderer.isSurfaceWaterActive()` for water clipping and `mine` floor elevation

**Checkpoint**: Pure domain, store, stage-anchored firework coordinates, and 3D camera renderer primitives are ready — user story work can begin.

---

## Phase 3: User Story 1 - Escolher cenários pelo dropdown da barra superior (Priority: P1) 🎯 MVP

**Goal**: Deliver an accessible, extensible scenario selector dropdown in the top navbar allowing instant switching between **Fundo Preto** and **Praia à Noite** with zero loss of show state.

**Independent Test**: Open the Builder, open the top navbar scenario dropdown, switch between **Fundo Preto** and **Praia à Noite** via mouse and keyboard with cues on the timeline, and verify immediate selection updates with show cues, layers, tracks, and playhead preserved.

- [X] T008 [P] [US1] Add smoked-glass styles for the top navbar scenario dropdown (`#tb-scenario-btn`, `#scenario-menu`, option rows, active check indicator, responsive half-screen layout) in `src/style.css`
- [X] T009 [US1] Implement accessible scenario dropdown (`#tb-scenario-btn`, `#scenario-menu`, `SCENARIO_CATALOG` rendering, `ArrowUp`/`ArrowDown`/`Enter`/`Escape` keyboard support, mutual exclusion with `#mcp-popover`, `onSelectScenario` callback, and `syncScenario` method) in `src/ui/TopBar.ts` per `contracts/ui-and-renderer.md`
- [X] T010 [US1] Wire `onSelectScenario` and project sync between `TopBar`, `ShowStore.updateSettings({ scenario })`, and `SceneRenderer.setScenario` in `src/main.ts` without resetting or altering show cues, layers, tracks, playhead, or active playback

**Checkpoint**: User Story 1 works end-to-end as the scenario selection MVP (with **Fundo Preto** preserved and `'night-beach'` selectable cleanly through the state layer).

---

## Phase 4: User Story 2 - Vivenciar o cenário 3D "Praia à Noite" fiel à referência visual (Priority: P1)

**Goal**: Render a 100% procedural, offline, 360° nocturnal 3D beach environment faithful to [night-beach-reference.jpg](./references/night-beach-reference.jpg) featuring raymarched volumetric night clouds, crisp ocean horizon, animated 3D breaking waves with lacy foam, and damp coastal sand.

**Independent Test**: Select **Praia à Noite** offline with no active fireworks and verify layered drifting volumetric clouds, dark horizon, multiple rolling breaking wave lines with organic lacy foam, wet-to-damp sandy shoreline, 360° continuity, and high contrast for all 17 firework types without external media requests.

- [X] T011 [P] [US2] Create GLSL shaders in `src/engine/scenarios/beachShaders.ts`: `BEACH_SKY_VERTEX_SHADER` / `BEACH_SKY_FRAGMENT_SHADER` (360° curved volumetric cloud slab raymarcher with Beer-Lambert transmittance, interleaved-gradient-noise jitter, moody slate-indigo/charcoal night palette calibrated to `references/night-beach-reference.jpg`, and seamless horizon blend) and `BEACH_OCEAN_VERTEX_SHADER` / `BEACH_OCEAN_FRAGMENT_SHADER` (3D displaced rolling breaking wave trains, lacy cellular sea-foam swash, wet-to-damp coastal sand matching `getNightBeachSurfaceY` from `src/show/CameraState.ts`, 360° lateral/rear sand continuity, and exponential horizon fog)
- [X] T012 [US2] Implement `NightBeachScenario` in `src/engine/scenarios/NightBeachScenario.ts` with procedural seamless `256×256` RGBA `DataTexture` generators (`cloudNoiseTex` Perlin/Worley cloud noise and `oceanFoamTex` webbed lacy foam + sand micro-grain), `SphereGeometry(900)` sky dome (`renderOrder = -10`, `depthTest: false, depthWrite: false`), adaptive non-uniform `200×180` coastal ocean/beach mesh (`renderOrder = -6`, `depthTest: true, depthWrite: true`), monotonic `uScenarioTime`, adaptive cloud raymarch step scaling (`16 → 10` on sustained high frame time), `setVisible`, `update`, and `dispose`
- [X] T013 [US2] Integrate `NightBeachScenario` into `src/engine/SceneRenderer.ts` (`setScenario`, `getScenario`, `updateScenario`, `dispose`, zero draw calls when `'black'`, 2 draw calls when `'night-beach'`) and call `sceneRenderer.updateScenario(dt, emaDtMs)` each RAF frame in `src/main.ts`

**Checkpoint**: User Stories 1 and 2 together deliver the complete, offline 3D **Praia à Noite** visual experience selectable from the navbar.

---

## Phase 5: User Story 3 - Ferramenta de câmera 3D para girar e mover o enquadramento em todas as dimensões (Priority: P1)

**Goal**: Provide a dedicated 3D Camera Tool enabling full 360° rotation and 3-axis movement via mouse (`left-drag`, `right-drag`/`Shift+drag`, `wheel`) and keyboard (`WASD` + `Q/E` / arrows), isolated from sky editing and firework shortcuts (`Q–U`), with coastal floor bounds, 1-click Reset, and 3D-projected sky markers.

**Independent Test**: Toggle **Câmera 3D** in the top navbar, rotate 360° and fly in X/Y/Z over sand and ocean without triggering firework shortcuts or dragging markers, verify floor bounds prevent going underground/underwater, exit **Câmera 3D** and verify sky markers project cleanly onto the 3D stage (and off-stage drops show a warning with 1-click reset), then reset camera back to default framing in 1 click.

- [X] T014 [P] [US3] Add floating Camera 3D HUD pill mount (`#camera-hud-pill`) and discrete Modo Teste camera controls (`#sandbox-camera-btn`, `#sandbox-camera-reset-btn`) in `index.html`, and add smoked-glass styles for `#tb-camera-btn`, `#tb-camera-reset-btn`, `#camera-hud-pill`, `.sandbox-camera-controls`, and `.sky-stage-overlay.camera-mode-active` in `src/style.css`
- [X] T015 [P] [US3] Implement `CameraController3D` in `src/ui/CameraController3D.ts` supporting active-mode 360° look (left-drag), camera-basis pan (right-drag / `Shift`+left-drag), dolly zoom (mouse wheel), continuous 3-axis `WASD` + `Q/E` / arrow flight (`update(dt)`), bounds & coastal clearance enforcement via `clampCameraPose` (`data-model.md`: `CameraPose.x`, `CameraPose.y`, `CameraPose.z`, `CameraPose.yawDeg`, `CameraPose.pitchDeg`), floating HUD pill with gesture legend + 1-click Reset + Exit (`Esc`), and debounced persistence callback per `contracts/ui-and-renderer.md`
- [X] T016 [US3] Add Camera 3D toggle button (`#tb-camera-btn`), conditional 1-click Reset button (`#tb-camera-reset-btn`), `onToggleCameraMode` / `onResetCamera` callbacks, and `syncCameraControls` state updates in `src/ui/TopBar.ts`
- [X] T017 [US3] Upgrade `src/ui/SkyStageOverlay.ts` to accept 3D projection callbacks (`worldToScreen`, `screenToStageNormalized`, `normalizedStageToWorld`), project markers, `launchX` handle, `launchAngleDeg` handle, and sampled 3D quadratic Bézier SVG curves through the active 3D camera, cull markers behind the camera, toggle `.camera-mode-active` cleanly when camera mode is active, and display off-stage drop preview feedback when pointing outside the valid firework stage
- [X] T018 [US3] Wire `CameraController3D`, `TopBar` camera actions, `Sidebar` firework shortcut suspension (`Q–U`, `1–0`) during camera mode, `SkyStageOverlay` 3D projection + off-stage drop rejection toast with 1-click **Redefinir câmera** action, and per-frame `cameraController.update(dt)` in `src/main.ts`

**Checkpoint**: All three P1 stories (scenario dropdown, 3D Night Beach, and 360° 3D Camera Tool) work seamlessly together.

---

## Phase 6: User Story 4 - Iluminação dinâmica e reflexos dos fogos sobre nuvens, mar e areia (Priority: P2)

**Goal**: Dynamically illuminate volumetric night clouds, project rippling vertical firework reflections onto ocean waves, highlight breaking sea foam, and softly light damp/wet beach sand in response to all active rockets, bursts, and flashes — both live and during frozen Builder scrubbing.

**Independent Test**: Fire red, blue, and gold fireworks over **Praia à Noite** (both live and while scrubbing a paused Builder timeline at a mid-burst timestamp) and confirm volumetric clouds, ocean surface, wave foam, and wet sand dynamically reflect each firework's position and color from any 3D camera angle without blowing out into solid white.

- [X] T019 [US4] Enhance `BEACH_SKY_FRAGMENT_SHADER` and `BEACH_OCEAN_FRAGMENT_SHADER` in `src/engine/scenarios/beachShaders.ts` to evaluate `uLightPos[MAX_DYNAMIC_LIGHTS]` and `uLightColor[MAX_DYNAMIC_LIGHTS]`: underside/edge volumetric cloud scattering with soft Reinhard compression capped below the `0.78` Bloom threshold, anisotropic vertical firework reflection columns on ocean swells, colored diffuse illumination on breaking wave crests and lacy foam, and wet-sand Fresnel shimmer + damp-sand ambient bounce
- [X] T020 [US4] Share `SceneRenderer`'s `lightPosUniform` and `lightColorUniform` arrays with `NightBeachScenario` in `src/engine/scenarios/NightBeachScenario.ts` and `src/engine/SceneRenderer.ts`, verifying dynamic lighting remains synchronized across live playback, Modo Teste, Play Show, and frozen `FireworkEngine.seekShowToTime` scrubbing

**Checkpoint**: Fireworks integrate optically with the 3D beach clouds, ocean, foam, and wet sand in real time and while scrubbing.

---

## Phase 7: User Story 5 - Consistência entre Planejador, Modo Teste, Play Show e controle "Reflexo / Horizonte" (Priority: P2)

**Goal**: Ensure seamless consistency of active scenario, 3D camera framing, discrete Modo Teste camera controls, Play Show fullscreen/Loop behavior, and non-conflicting legacy **Reflexo / Horizonte** override across all operating modes.

**Independent Test**: Enable **Reflexo / Horizonte** in **Fundo Preto**, switch to **Praia à Noite** (verifying single 3D ocean surface and informational sidebar state), adjust camera in Modo Teste and launch fireworks freely, run Play Show with Loop enabled (confirming zero HUD and clean restart after fireworks fade + 3s), then return to **Fundo Preto** and confirm **Reflexo / Horizonte** restores automatically.

- [X] T021 [P] [US5] Add `setScenarioWaterOverride(includedByScenario: boolean)` in `src/ui/Sidebar.ts` and `.water-toggle.scenario-included` styling in `src/style.css` so `#water-toggle` displays `"Oceano 3D (no cenário)"` (disabled, explanatory tooltip) on `'night-beach'` without mutating `ShowSettings.waterEnabled` (`data-model.md`)
- [X] T022 [US5] Synchronize `builder` ↔ `sandbox` ↔ `play-show` transitions in `src/main.ts`: auto-deactivate Camera 3D mode on entering `play-show`, preserve active scenario and camera pose across all modes, wire `#sandbox-camera-btn` and `#sandbox-camera-reset-btn` in `sandbox`, guard `canvas` sandbox click-to-launch while Camera 3D mode is active, call `sidebar.setScenarioWaterOverride`, and verify `FireworkEngine.isIdle()` ignores `NightBeachScenario` ambient animation during Play Show Loop

**Checkpoint**: Scenario, 3D camera, legacy water preference, Modo Teste, and Play Show Loop work consistently without conflicts.

---

## Phase 8: User Story 6 - Persistência no arquivo `.fw` e suporte completo no MCP (Priority: P3)

**Goal**: Persist `scenario` and custom `camera` inside `.fw` v5 with 100% backward compatibility for v1–v4 files, and expose full scenario/camera catalog, inspection, settings mutation, and live-bridge synchronization through MCP.

**Independent Test**: Save a show with **Praia à Noite** and custom camera to `.fw`, open a pre-feature `.fw` file (verifying **Fundo Preto** + default camera), reopen the v5 `.fw` file (verifying exact scenario + camera restoration), and exercise MCP `get_pyrolab_catalog`, `create_show`, `update_show_settings` (partial/full/`null` reset), `inspect_show`, and live-bridge sync.

- [X] T023 [P] [US6] Upgrade binary codec in `src/show/FwFormat.ts` to write `FORMAT_VERSION_V5 = 5` encoding `boolFlags` bit `0x10` (`FLAG_CUSTOM_CAMERA`), `scenarioCode` (`< SCENARIO_ORDER.length`), and optional 5 × `float64` camera coordinates per `data-model.md` (`ShowSettings.scenario`, `ShowSettings.camera`, `CameraPose.x`, `CameraPose.y`, `CameraPose.z`, `CameraPose.yawDeg`, `CameraPose.pitchDeg`), while preserving v1–v4 decoding (`scenario: 'black'`, `camera: undefined`) and strictly rejecting invalid `scenarioCode`, unknown flag bits, or out-of-range camera values with `FwFileError('INVALID_DATA')`
- [X] T024 [P] [US6] Extend `getPyroLabCatalog` in `src/show/FireworkCatalog.ts` to expose `scenarios` and `limits.camera`, and extend `inspectShow` in `src/show/ShowDiagnostics.ts` to return `cameraView` (`ResolvedCameraView.mode`, `ResolvedCameraView.pose` per `data-model.md` and `contracts/mcp-tools.md`)
- [X] T025 [US6] Extend `createShow` and `updateSettings` in `src/mcp/ShowSession.ts` to validate and apply `ShowSettings.scenario` and partial/full/`null` `ShowSettings.camera` (merges over current resolved pose, validates against `CAMERA_LIMITS` / `CameraPose.*` in `data-model.md`, raises actionable `McpDomainError('INVALID_SCENARIO' | 'INVALID_INPUT')`, and returns a non-blocking warning when `waterEnabled: true` is paired with `'night-beach'`)
- [X] T026 [US6] Update Zod schemas, descriptions, and responses for `get_pyrolab_catalog`, `create_show`, `update_show_settings`, `open_fw_show`, and `save_fw_show` in `src/mcp/createMcpServer.ts` per `contracts/mcp-tools.md`, and sync loaded/bridged `scenario` and `camera` into `SceneRenderer`, `TopBar`, `Sidebar`, and `CameraController3D` inside `syncEngineAndSidebarFromProject` in `src/main.ts`

**Checkpoint**: Full save/open `.fw` v5 persistence, legacy v1–v4 compatibility, and MCP / live-bridge parity are complete.

---

## Phase 9: Polish, Automated Tests & Cross-Cutting Verification

**Purpose**: Automated regression coverage, shader contracts, documentation sync, production + MCP builds, and end-to-end validation

- [X] T027 [P] Create unit test suite in `tests/unit/scenario-and-camera.test.ts` testing `ScenarioCatalog`, `CameraState` (`wrapYawDeg`, pitch clamp, `getNightBeachSurfaceY`, surface clearance, `resolveCameraView`), and `ShowStore` scenario/camera state transitions (`waterEnabled` preservation, dirty flag, `null` reset, `resetNew`)
- [X] T028 [P] Extend `tests/unit/fw-format.test.ts` with `.fw` v5 round-trip tests (default and custom camera on `'night-beach'`), invalid `scenarioCode` / unknown flags / out-of-range camera error tests, and v1–v4 legacy default regression tests
- [X] T029 [P] Extend `tests/unit/firework-catalog.test.ts`, `tests/unit/show-diagnostics.test.ts`, `tests/unit/mcp-server-tools.test.ts`, `tests/unit/live-bridge.test.ts`, and `tests/unit/shaders-contract.test.ts` to verify MCP scenario/camera tools, `inspect_show` `cameraView`, live-bridge `.fw` v5 sync, and beach shader uniform/light contracts
- [X] T030 Run full verification (`npm test`, `npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`), update `AGENTS.md` with feature 009 summary, and execute manual validation checklist in `specs/009-scenarios-night-beach/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — start immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS** all user stories (`T002`–`T007`).
- **Phase 3 (US1 — P1 MVP)**, **Phase 4 (US2 — P1)**, **Phase 5 (US3 — P1)**: Depend on Phase 2. `US1`, `US2`, and `US3` can proceed sequentially (recommended: `US1 → US2 → US3`) or in parallel on separate files, integrating cleanly in `src/main.ts`.
- **Phase 6 (US4 — P2)**: Depends on Phase 4 (`NightBeachScenario` & `beachShaders.ts`).
- **Phase 7 (US5 — P2)**: Depends on Phases 3, 4, and 5 (`TopBar`, `NightBeachScenario`, `CameraController3D`).
- **Phase 8 (US6 — P3)**: Depends on Phase 2 (`ScenarioCatalog`, `CameraState`, `ShowStore`); `T026` integrates with Phases 3 and 5 in `src/main.ts`.
- **Phase 9 (Polish & Verification)**: Depends on completion of all user stories (`Phases 3–8`).

### Parallel Opportunities per Phase

```bash
# Phase 2 (Foundational) — independent pure domain modules:
Task: "T002 [P] Create src/show/ScenarioCatalog.ts"
Task: "T003 [P] Create src/show/CameraState.ts"

# Phase 5 (US3 — Camera 3D Tool) — independent HTML/CSS and controller:
Task: "T014 [P] [US3] Add Camera 3D HUD & sandbox markup/styles in index.html & src/style.css"
Task: "T015 [P] [US3] Implement CameraController3D in src/ui/CameraController3D.ts"

# Phase 8 (US6 — .fw v5 & MCP) — independent pure format & catalog/diagnostics:
Task: "T023 [P] [US6] Upgrade binary codec to .fw v5 in src/show/FwFormat.ts"
Task: "T024 [P] [US6] Extend FireworkCatalog.ts & ShowDiagnostics.ts"

# Phase 9 (Tests) — independent Vitest suites:
Task: "T027 [P] Create tests/unit/scenario-and-camera.test.ts"
Task: "T028 [P] Extend tests/unit/fw-format.test.ts"
Task: "T029 [P] Extend catalog, diagnostics, MCP, live-bridge & shader contract tests"
```

---

## Implementation Strategy

### MVP First (P1 Core Experience: US1 → US2 → US3)

1. Complete **Phase 1 (Setup)** + **Phase 2 (Foundational)** to establish pure scenario/camera domain, `ShowStore` support, and canonical stage projection.
2. Complete **Phase 3 (US1)** for the navbar scenario dropdown (**Fundo Preto** / **Praia à Noite**).
3. Complete **Phase 4 (US2)** to bring the 3D **Praia à Noite** volumetric clouds, breaking ocean waves, lacy foam, and wet sand to life.
4. Complete **Phase 5 (US3)** for full 360° 3D camera rotation/movement, floor clearance, and 3D-projected sky markers.
5. **Validate P1 Checkpoint** visually against [night-beach-reference.jpg](./references/night-beach-reference.jpg) and verify 360° framing.

### Incremental Delivery (P2 & P3)

6. Complete **Phase 6 (US4)** for dynamic firework illumination across clouds, ocean reflection columns, foam, and wet sand (including frozen scrub).
7. Complete **Phase 7 (US5)** for Modo Teste camera access, Play Show Loop/HUD-less consistency, and non-destructive **Reflexo / Horizonte** override.
8. Complete **Phase 8 (US6)** for `.fw` v5 binary persistence (v1–v4 compatible) and MCP / live-bridge parity.
9. Complete **Phase 9** running all automated Vitest suites, production + MCP builds, and [quickstart.md](./quickstart.md) verification.
