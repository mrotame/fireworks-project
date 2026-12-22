# Tasks: Ponto de Disparo Fixo e Profundidade em Cenários 3D

**Input**: Design documents from `/specs/010-launch-origin-depth/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Unit and MCP contract tests are included in Phase 8 to validate pure 1:10 launch-depth logic, `.fw` v6 backward compatibility (v1–v5), deterministic scrub parity, audio distance behavior, and full MCP parity per [plan.md](./plan.md) and [quickstart.md](./quickstart.md).

**Organization**: Tasks are grouped by user story in priority order (P1 → P2) so each increment is independently implementable and testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`–`[US5]`), used exclusively in User Story phases
- Exact file paths are included in every task

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Verify clean build/test baseline across web and MCP targets before editing source files

- [X] T001 Verify clean baseline across Vitest, frontend build, and MCP typecheck (`npm test`, `npm run build`, `npm run typecheck:mcp`) and inspect HUD containers in `index.html`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Pure shared launch-depth domain (`1:10` cm scale, cascade resolution, scenario defaults, store mutations) required by all user stories and MCP tools

**⚠️ CRITICAL**: No user story phase can begin until this phase is complete.

- [X] T002 [P] Extend `ScenarioDefinition` and `SCENARIO_CATALOG` in `src/show/ScenarioCatalog.ts` with `ScenarioDefinition.defaultLaunchDepthCm` and `ScenarioDefinition.hasTerrainSurface` per `data-model.md` (`black`: `660` / `false`; `night-beach`: `1500` / `true`)
- [X] T003 [P] Create pure shared launch-depth domain module in `src/show/LaunchDepth.ts` implementing `LAUNCH_DEPTH_LIMITS` (`LAUNCH_DEPTH_LIMITS.MIN_CM`, `LAUNCH_DEPTH_LIMITS.MAX_CM`, `LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM`, `LAUNCH_DEPTH_LIMITS.CLASSIC_REF_CM`, `LAUNCH_DEPTH_LIMITS.DEFAULT_BLACK_CM`, `LAUNCH_DEPTH_LIMITS.DEFAULT_NIGHT_BEACH_CM`, `LAUNCH_DEPTH_LIMITS.STEP_CM`, `LAUNCH_DEPTH_LIMITS.SCALE_EXPONENT`, `LAUNCH_DEPTH_LIMITS.MIN_VISUAL_SCALE`, `LAUNCH_DEPTH_LIMITS.MAX_VISUAL_SCALE`), `ResolvedProjectLaunchDepth` (`ResolvedProjectLaunchDepth.mode`, `ResolvedProjectLaunchDepth.configuredCm`, `ResolvedProjectLaunchDepth.effectiveCm`, `ResolvedProjectLaunchDepth.worldZ`, `ResolvedProjectLaunchDepth.worldDistanceM`, `ResolvedProjectLaunchDepth.visualScale`, `ResolvedProjectLaunchDepth.usesClassicScreenBase`), `ResolvedLayerLaunchDepth` (`ResolvedLayerLaunchDepth.mode`, `ResolvedLayerLaunchDepth.source`, `ResolvedLayerLaunchDepth.configuredCm`, `ResolvedLayerLaunchDepth.effectiveCm`, `ResolvedLayerLaunchDepth.worldZ`, `ResolvedLayerLaunchDepth.worldDistanceM`, `ResolvedLayerLaunchDepth.visualScale`, `ResolvedLayerLaunchDepth.usesClassicScreenBase`), `sanitizeLaunchDepthCm`, `isValidLaunchDepthCm`, `launchDepthCmToWorldZ`, `worldZToLaunchDepthCm`, `computeDepthVisualScale`, `getScenarioDefaultLaunchDepthCm`, `getScenarioSurfaceY`, `resolveProjectLaunchDepth`, `resolveLayerLaunchDepth`, `resolveCueLaunchDepth`, and `describeLaunchDepthZone` per `data-model.md` and `contracts/launch-depth-domain.md`
- [X] T004 Extend `ShowSettings` (`ShowSettings.launchDepthCm`) and `ShowLayer` (`ShowLayer.launchDepthCm`) in `src/show/ShowTypes.ts` per `data-model.md`, and re-export launch-depth types/constants plus optional `dist3D` parameter on `FireworkAudioEvents.onLaunch` in `src/types.ts`
- [X] T005 Update `src/show/ShowStore.ts` to support `ShowSettings.launchDepthCm` (`UpdateSettingsPatch.launchDepthCm` including `null` reset to auto), `ShowLayer.launchDepthCm` (`setLayerLaunchDepth(layerId, cm | null)` and optional `launchDepthCm` in `addLayer`), preservation in `cloneShowProject`, and effective cascade lookup helpers (`getEffectiveProjectLaunchDepth`, `getEffectiveLayerLaunchDepth`, `getEffectiveCueLaunchDepth`) per `data-model.md` and `contracts/launch-depth-domain.md`

**Checkpoint**: Pure launch-depth domain, 1:10 scale math, scenario surface elevation, and store mutations are ready — user story work can begin.

---

## Phase 3: User Story 1 - Fogos emergindo da superfície real do cenário 3D em profundidade realista (Priority: P1) 🎯 MVP

**Goal**: Anchor all rocket ascents and ground effects (`Mine`) to the real 3D scenario surface (ocean or sloped coastal sand) at the resolved firing depth on **Praia à Noite** (defaulting to offshore ocean `1500 cm`), while preserving 100% classic bottom-edge launch behavior on **Fundo Preto** (`660 cm` auto).

**Independent Test**: Open a show on **Praia à Noite** without manual depth adjustments, fire rockets (`Peony`, `Palm`, `Kamuro`) and `Mine`, inspect from default and lateral 3D camera angles to confirm 100% emerge cleanly from the real ocean surface at `1500 cm` and burst vertically above it, then switch to **Fundo Preto** and confirm unchanged classic appearance.

- [X] T006 [US1] Add surface-anchored projection and raycast primitives in `src/engine/SceneRenderer.ts`: `stageNormalizedXOnSurface(nx, planeZ)` (iteratively resolving real sand/water height along the `stageRefCamera` horizontal meridian), `projectSurfacePointToScreen(nx, planeZ)`, `screenToLaunchDepthCm(clientX, clientY, fallbackDepthCm)`, and dynamic `planeZ` support on `screenToStageNormalized` and `screenToSandboxTarget` per `contracts/ui-and-renderer.md`
- [X] T007 [US1] Update `src/engine/systems/RocketSystem.ts` and `src/engine/systems/LightManager.ts` so rockets and `mine` launch directly from the real 3D surface when `!usesClassicScreenBase` (with safe `minBurstY` clearance above surface, subtle mortar launch flash on surface, and rocket dynamic light emergence measured relative to actual launch floor `startY` instead of hardcoded `-2.0`) while keeping exact legacy behavior when `usesClassicScreenBase === true`
- [X] T008 [US1] Update `src/engine/FireworkEngine.ts` (`CueLaunchOptions` with `launchDepthCm` and `usesClassicScreenBase`, per-cue effective depth resolution in `launchAtNormalizedPoint`, `seekShowToTime`, `previewSingleCue`, and deterministic `buildCuesSignature` including active scenario and resolved depth) and wire per-layer depth resolution into playback, scrubbing, and preview callbacks in `src/main.ts`

**Checkpoint**: User Story 1 works end-to-end as the core 3D realism MVP — fireworks emerge naturally from the ocean on **Praia à Noite** while **Fundo Preto** stays pixel-identical.

---

## Phase 4: User Story 2 - Menu clássico de arquivo/configurações e ajuste de profundidade do projeto e das camadas (em cm ou arrastando no palco) (Priority: P1)

**Goal**: Provide a classic **`Arquivo ▾`** editor dropdown (`Novo`, `Abrir existente…`, `Salvar`, `Salvar como…`, `Configurações…`), Project Settings modal (`cm` 1:10 input + visual dashed bar button), equivalent per-Layer depth controls in the timeline, and an unobstructed interactive **dashed bar (`- - - - - - - -`)** drag mode with full HUD collapse.

**Independent Test**: Open `Arquivo ▾` in the top bar and test all 5 actions; open `Configurações…`, type a depth in `cm` (1:10 scale) and verify live preview update; trigger visual positioning to drag the dashed bar `- - - - - - - -` across the unobstructed ocean/beach with mouse (testing Cancel/Esc and Done/Enter); then configure a distinct depth on Layer 1 via its timeline chip/dashed bar while Layer 2 inherits project depth, and verify simultaneous dual-depth launches in 3D.

- [X] T009 [P] [US2] Add mount nodes (`#launch-depth-overlay`, `#settings-modal-root`) in `index.html` and smoked-glass styles for the `Arquivo ▾` dropdown menu, `SettingsModal`, timeline layer depth chip/popover, full-viewport dashed bar `- - - - - - - -` SVG/floating pill, and full HUD collapse (`#app.depth-drag-active`) in `src/style.css`
- [X] T010 [P] [US2] Refactor file actions in `src/ui/TopBar.ts` into the classic **`Arquivo ▾`** dropdown menu (`Novo`, `Abrir existente…`, `Salvar`, `Salvar como…`, separator, `Configurações…`) with keyboard accessibility (`ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Escape`), `onSaveFileAs` and `onOpenSettings` callbacks, and mutual exclusion with Scenario and MCP popovers per `contracts/ui-and-renderer.md`
- [X] T011 [P] [US2] Create `src/ui/SettingsModal.ts` implementing the Project Settings modal with 1:10 `cm` numeric input (`data-model.md`: `ShowSettings.launchDepthCm`, `LAUNCH_DEPTH_LIMITS.MIN_CM` to `LAUNCH_DEPTH_LIMITS.MAX_CM`, `LAUNCH_DEPTH_LIMITS.STEP_CM`), active mode/zone readout, quick landmark buttons, 1-click **Usar padrão automático**, and **"Posicionar no palco (barra tracejada)"** action per `contracts/ui-and-renderer.md`
- [X] T012 [P] [US2] Create `src/ui/LaunchDepthOverlay.ts` implementing full-viewport interactive dashed-bar (`- - - - - - - -`) positioning for both `{ kind: 'project' }` and `{ kind: 'layer', layerId, layerName }` targets: hides 100% of HUD via `#app.depth-drag-active`, projects 24 surface segments (plus faint project reference line when editing a layer), supports pointer drag + mouse wheel + `ArrowUp`/`ArrowDown` fine steps clamped to `LAUNCH_DEPTH_LIMITS.MIN_CM`–`LAUNCH_DEPTH_LIMITS.MAX_CM` (`data-model.md`), displays compact floating pill with live `cm` readout, `Usar padrão`/`Herdar`, `Cancelar (Esc)` revert, and `Concluir (Enter)` commit per `contracts/ui-and-renderer.md`
- [X] T013 [US2] Add compact depth chip (`Proj.` / `{cm} cm`) and anchored layer-depth popover (1:10 `cm` numeric input per `data-model.md`: `ShowLayer.launchDepthCm`, **"Posicionar no palco (barra tracejada)"**, and **"Herdar do projeto"**) to layer headers in `src/ui/TimelineView.ts` per `contracts/ui-and-renderer.md`
- [X] T014 [US2] Wire `Arquivo ▾` actions (`handleSaveFile` reusing `FileSystemFileHandle` when supported, clearing/updating `currentFileHandle` on `Novo` and `Abrir existente`, plus `handleSaveFileAs` via `showSaveFilePicker` or filename-prompt `.fw` download fallback), `SettingsModal`, `TimelineView` layer-depth callbacks, and `LaunchDepthOverlay` (auto-closing any open dropdowns/popovers on entry, live deterministic sky sync, Play Show / Modo Teste exit guards, and mutual exclusion with `CameraController3D`) in `src/main.ts`

**Checkpoint**: User Story 2 delivers complete Project + Layer depth authoring via both numeric `cm` (1:10) entry and interactive mouse-dragged dashed bar with full HUD collapse.

---

## Phase 5: User Story 3 - Editar ponto de partida horizontal sobre a linha tracejada no Planejador, Modo Câmera 3D sem HUD e Play Show limpo (Priority: P1)

**Goal**: Project individual cue markers, quadratic Bézier guides, horizontal `Base X%` handles (`4%`–`96%` aligned to default camera width), and subtle surface dashed guides at each cue's layer depth in the Planner; hide 100% of HUD in **Modo Câmera 3D**; and keep **Play Show** 100% free of guide overlays.

**Independent Test**: Select cues across two layers at different depths on **Praia à Noite**, verify the subtle dashed guide line and `Base X%` handle rest directly on each layer's real 3D ocean/sand line and span the full screen width (`4%`–`96%`), drag `Base X%` horizontally without changing depth, toggle **Modo Câmera 3D** (in Builder and Modo Teste) to verify full HUD collapse and intact restoration on `Esc`, and run **Play Show** to confirm zero guides appear.

- [X] T015 [P] [US3] Expand `#app.camera-mode-active` rules in `src/style.css` and `index.html` critical CSS to collapse 100% of Planner and Modo Teste HUD (`#top-bar`, `#sidebar`, `#sidebar-toggle`, `#timeline-dock`, `#sky-stage-overlay`, `#sandbox-controls`, `#launch-hint`) leaving only `#camera-hud-pill` visible, auto-close any open dropdowns/popovers (`Arquivo ▾`, `Cenários`, `MCP`, layer depth popover) on entry, and enforce mutual exclusion and clean HUD restoration in `src/ui/CameraController3D.ts` and `src/main.ts` (`FR-017`)
- [X] T016 [US3] Upgrade `src/ui/SkyStageOverlay.ts` to resolve effective depth per cue (`resolveCueDepth`) and for sky-drops (`resolveSkyDropDepth`), project markers, sky-drop reticles, sampled 3D quadratic Bézier curves, `Base X%` handles (`4%`–`96%` screen-aligned width, preserving the `sky-launch-stem` vertical connector when an expanded timeline occludes the projected launch depth line), and a subtle Planner-only surface dashed guide line (`- - - - - - - -`) at the selected cue's effective layer depth (0 guides in Play Show, Camera 3D, or Depth Drag mode), and connect callbacks in `src/main.ts`

**Checkpoint**: All three P1 stories work together seamlessly — intuitive horizontal cue editing on real 3D depth lines, unobstructed HUD-free 3D Camera & depth-drag modes, and clean Play Show playback.

---

## Phase 6: User Story 4 - Escala cinematográfica equilibrada, reflexos e áudio coerentes à distância (Priority: P2)

**Goal**: Apply smooth cinematic depth visual scaling (`computeDepthVisualScale`) zero-GC across all 17 firework types, rockets, flashes, smoke, and dynamic lights (preserving ocean/cloud reflections at far distances), and align launch/burst audio delay and air absorption with true 3D distance.

**Independent Test**: Launch the same firework (identical seed) at `920 cm`, `1500 cm`, and `4500 cm` on **Praia à Noite** (live and paused scrub) and verify clearly receding surface emergence, coherent water reflections and cloud lighting, natural acoustic delay/softening on both mortar launch and burst, and grand readable burst scale even at `4500`–`5000 cm`.

- [X] T017 [P] [US4] Add pre-allocated `spatialScale: Float32Array` and zero-GC scoped burst-scaling helpers (`beginBurstScale` / `endBurstScale`) in `src/engine/pools/SparkPool.ts` scaling initial offset, initial velocity, `quadDrag / s`, `gravScale * s`, `turbulence * s`, `flutterAmp * s`, and spark/trail sizes `pow(s, 0.85)` while guaranteeing exact identity (`1.0`) at `660 cm` per `research.md`
- [X] T018 [US4] Propagate `spatialScale` through `src/engine/systems/PhysicsSystem.ts` (trail shedding and secondary stages `Crossette`, `Crackling`, `TimeRain`, `MultiBreak`), `src/engine/systems/RocketSystem.ts` (rocket head/tail/wobble scale and surface mortar flash), and `src/engine/FireworkEngine.ts` (flashes, smoke puffs, dynamic light `falloff / pow(s, 1.55)` for ocean/cloud reflections, stateless micro-sparks, GPU sparks, and ribbons)
- [X] T019 [P] [US4] Update `FireworkAudio.onLaunch` in `src/audio/FireworkAudio.ts` to honor real `dist3D` (smooth distance delay, attenuation, and `computeAirAbsorptionHz`) and pass real 3D launch distance from `src/engine/systems/RocketSystem.ts` and `src/engine/FireworkEngine.ts`

**Checkpoint**: User Story 4 delivers balanced cinematic scale, bright distant ocean/cloud reflections, and distance-accurate acoustics across all 17 firework types with zero GC overhead.

---

## Phase 7: User Story 5 - Consistência no Modo Teste, persistência `.fw` v6 e suporte completo no MCP (Priority: P2)

**Goal**: Respect active project depth on **Modo Teste**, persist optional project and per-layer `launchDepthCm` in `.fw` v6 with 100% v1–v5 backward compatibility, and deliver full MCP parity (catalog, create/update show, manage layers, compose choreography, inspect, file save/open, live bridge sync).

**Independent Test**: Test free firing in **Modo Teste** on **Praia à Noite** at custom project depth; save/reopen `.fw` v6 verifying exact project + layer depth round-trip; open legacy v1–v5 `.fw` files verifying zero errors and auto/inherit defaults; and exercise all updated MCP tools and live bridge sync.

- [X] T020 [P] [US5] Update Modo Teste launch path in `src/engine/FireworkEngine.ts` (`launchAtScreenPoint`) and `src/main.ts` to use `resolveProjectLaunchDepth(project.settings)` for `planeZ`, surface origin, and `visualScale` on **Praia à Noite** (with clean 360° surface fallback when looking sideways/behind the stage)
- [X] T021 [P] [US5] Upgrade binary codec in `src/show/FwFormat.ts` to `FORMAT_VERSION_V6 = 6` with `FLAG_CUSTOM_LAUNCH_DEPTH (0x20)` encoding `ShowSettings.launchDepthCm` and `LAYER_FLAG_CUSTOM_LAUNCH_DEPTH (0x04)` encoding `ShowLayer.launchDepthCm` per `data-model.md` (`LAUNCH_DEPTH_LIMITS.MIN_CM` to `LAUNCH_DEPTH_LIMITS.MAX_CM`), preserving full v1–v5 decoding (`undefined` auto/inherit) and rejecting invalid bits or out-of-range depths with `FwFileError('INVALID_DATA')`
- [X] T022 [P] [US5] Expose `limits.launchDepthCm` (1:10 scale, range, defaults by scenario, landmarks) and updated `compositionGuidelines` in `src/show/FireworkCatalog.ts`, and expose resolved `launchDepth` on project root (`ResolvedProjectLaunchDepth`) and every layer (`ResolvedLayerLaunchDepth`) in `src/show/ShowDiagnostics.ts` per `data-model.md` and `contracts/mcp-tools.md`
- [X] T023 [US5] Update `src/mcp/ShowSession.ts` and `src/mcp/createMcpServer.ts` to support `launchDepthCm` in `create_show`, `update_show_settings` (`number | null`), `manage_layer` (`create` + new `action: "set_launch_depth"` with `number | null`), `compose_choreography` (`layerLaunchDepthCm`), `inspect_show`, `open_fw_show`/`save_fw_show` v6, `create_custom_fireworks_show` prompt, and live bridge `.fw` v6 sync per `contracts/mcp-tools.md`

**Checkpoint**: User Story 5 closes end-to-end parity across Modo Teste, `.fw` v6 files, MCP tools, and the live browser bridge.

---

## Phase 8: Polish, Tests & Cross-Cutting Verification

**Purpose**: Automated unit/contract tests, documentation updates, and final build verification across Web and MCP bundles

- [X] T024 [P] Create unit test suite `tests/unit/launch-depth.test.ts` validating 1:10 conversions (`250`–`5000 cm`), 3-level cascade (`Layer → Project → Scenario Auto`), `getScenarioSurfaceY`, `computeDepthVisualScale`, and zone labels
- [X] T025 [P] Add test cases in `tests/unit/show-store.test.ts`, `tests/unit/fw-format.test.ts`, `tests/unit/firework-catalog.test.ts`, `tests/unit/show-diagnostics.test.ts`, and `tests/unit/audio-acoustics.test.ts` covering project/layer depth mutations, `.fw` v6 round-trip + v1–v5 backward compatibility + corruption guards, catalog/inspection schemas, and distant launch acoustics
- [X] T026 [P] Add test cases in `tests/unit/mcp-server-tools.test.ts`, `tests/unit/live-bridge.test.ts`, and `tests/unit/deterministic-scrub.test.ts` covering MCP depth tools (`create_show`, `update_show_settings`, `manage_layer set_launch_depth`, `compose_choreography`, `inspect_show`, `save_fw_show`/`open_fw_show` v6), live bridge `.fw` v6 sync, and deterministic scrub rebuild on depth changes
- [X] T027 Update technical documentation in `AGENTS.md` and `README-MCP.md` for feature 010 (1:10 `cm` launch depth cascade, `.fw` v6, classic `Arquivo ▾` menu, HUD collapse in depth/camera modes, MCP depth tools), then run full build and test validation (`npm test`, `npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`) and verify `quickstart.md` scenarios

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — starts immediately (`T001`).
- **Phase 2 (Foundational)**: Depends on Phase 1 (`T002`, `T003` in parallel → `T004` → `T005`) — **BLOCKS** all user stories.
- **Phase 3 (US1 — P1 MVP)**: Depends on Phase 2 (`T006` → `T007` → `T008`).
- **Phase 4 (US2 — P1)**: Depends on Phase 2 + `T006` (`T009`, `T010`, `T011`, `T012` in parallel → `T013` → `T014`).
- **Phase 5 (US3 — P1)**: Depends on Phase 3 + `T012` (`T015` parallel with `T016`).
- **Phase 6 (US4 — P2)**: Depends on Phase 3 (`T017`, `T019` in parallel → `T018`).
- **Phase 7 (US5 — P2)**: Depends on Phase 2 + Phase 3 (`T020`, `T021`, `T022` in parallel → `T023`).
- **Phase 8 (Polish & Verification)**: Depends on Phases 3–7 (`T024`, `T025`, `T026` in parallel → `T027`).

### User Story Dependencies

- **US1 (P1 — MVP)**: Independent after Phase 2; immediately fixes surface-anchored launching on **Praia à Noite** while keeping **Fundo Preto** untouched.
- **US2 (P1)**: Builds UI authoring (`Arquivo ▾`, `SettingsModal`, layer depth chip/popover, `LaunchDepthOverlay` with HUD collapse) on top of Phase 2 and `SceneRenderer` projection (`T006`).
- **US3 (P1)**: Connects `SkyStageOverlay` surface-projected horizontal editing (`4%`–`96%`), Planner dashed guide, clean Play Show, and full HUD collapse in **Modo Câmera 3D** (`FR-017`).
- **US4 (P2)**: Independent engine/audio quality upgrade after US1 (smooth compensated scale + distant reflections + launch acoustics).
- **US5 (P2)**: Independent persistence/sandbox/MCP parity slice after Phase 2 + US1 (`.fw` v6 + Modo Teste + MCP tools & live bridge).

### Parallel Execution Examples

```bash
# Phase 2 Foundational (parallel):
Task T002: Extend ScenarioCatalog.ts with defaultLaunchDepthCm & hasTerrainSurface
Task T003: Create pure LaunchDepth.ts (1:10 scale, cascade, surfaceY, visualScale)

# Phase 4 User Story 2 UI components (parallel):
Task T009: Add DOM mounts in index.html and styles in src/style.css
Task T010: Implement classic Arquivo dropdown in src/ui/TopBar.ts
Task T011: Create SettingsModal.ts (cm input + dashed bar launcher)
Task T012: Create LaunchDepthOverlay.ts (full-screen dashed bar drag + HUD collapse)

# Phase 7 User Story 5 Persistence & MCP Foundation (parallel):
Task T020: Update Modo Teste launch path in FireworkEngine.ts & main.ts
Task T021: Upgrade FwFormat.ts to v6 (v1-v5 backward compatible)
Task T022: Update FireworkCatalog.ts & ShowDiagnostics.ts

# Phase 8 Automated Tests (parallel):
Task T024: Create tests/unit/launch-depth.test.ts
Task T025: Update store, fw-format, catalog, diagnostics, audio tests
Task T026: Update MCP tools, live bridge, deterministic scrub tests
```

## Implementation Strategy

### MVP First (User Story 1)
1. Complete Phase 1 (Setup) + Phase 2 (Foundational pure `LaunchDepth` domain & `ShowStore`).
2. Complete Phase 3 (US1): surface-anchored launching on **Praia à Noite** (`1500 cm` auto) + preserved classic **Fundo Preto** (`660 cm` auto).
3. Validate US1 independently before layering UI controls.

### Incremental Delivery
1. **Setup + Foundational** → pure domain & store ready (`T001`–`T005`).
2. **US1 (P1 MVP)** → realistic ocean/sand surface launching (`T006`–`T008`).
3. **US2 (P1)** → classic `Arquivo ▾` menu, `SettingsModal`, layer depth controls, interactive dashed bar with full HUD collapse (`T009`–`T014`).
4. **US3 (P1)** → surface-aligned `SkyStageOverlay` guides/handles, clean Play Show, full HUD collapse in 3D Camera Mode (`T015`–`T016`).
5. **US4 (P2)** → smooth cinematic scale across all 17 fireworks + ocean/cloud lighting + distant acoustics (`T017`–`T019`).
6. **US5 (P2)** → Modo Teste depth parity + `.fw` v6 persistence + full MCP & live bridge parity (`T020`–`T023`).
7. **Phase 8** → comprehensive Vitest coverage, docs, and dual Web + MCP builds (`T024`–`T027`).
