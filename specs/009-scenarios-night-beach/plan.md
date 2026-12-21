# Implementation Plan: Seletor de Cenários, Câmera 3D Livre e Cenário "Praia à Noite"

**Branch**: `009-scenarios-night-beach` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)  
**Visual Reference**: [night-beach-reference.jpg](./references/night-beach-reference.jpg)

## Summary

Add an extensible 3D scenario system to PyroLab with a top navbar scenario selector (**Fundo Preto** default + **Praia à Noite** 3D coastal environment), a dedicated free-roam 3D Camera Tool (360° look + 3-axis movement via mouse & `WASD`/`Q/E` with coastal floor collision and 1-click reset, accessible in both Planejador and Modo Teste), full dynamic firework illumination/reflections across procedural raymarched volumetric night clouds, animated 3D breaking waves/lacy foam, and wet coastal sand, plus `.fw` v5 persistence (100% backward compatible with v1–v4) and full MCP parity. Ambient beach audio is intentionally deferred to a future iteration.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`, ES2022 target) + GLSL (WebGL2)  
**Primary Dependencies**: Three.js (`WebGLRenderer` / WebGL2), `postprocessing` v6 (`HalfFloatType`, `BloomEffect`, `ToneMappingEffect(AGX)`), Vite 6, `@modelcontextprotocol/sdk` + `zod` (local MCP server)  
**Storage**: Client-side binary `.fw` show container (bumping writer to v5 with IEEE 802.3 CRC-32 + `FWEN` sentinel; backward-compatible reader for v1–v5); zero external CDN/media assets  
**Testing**: Vitest (`npm test`) for pure domain (`src/show/*`), `.fw` binary codec, and MCP server (`src/mcp/*`); TypeScript strict compile + Vite production build (`npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`); manual browser visual/3D/performance verification via [quickstart.md](./quickstart.md)  
**Target Platform**: Modern desktop browsers (Chrome/Firefox on Linux/macOS/Windows with WebGL2) + local Node.js LTS (`v26.15.1` at `~/.local/node/bin`) for optional MCP server  
**Project Type**: Client-side interactive 3D web application (Vite + Three.js) + shared pure domain library (`src/show/`) + optional bundled local MCP CLI (`src/mcp/`)  
**Performance Goals**: Scenario switch `< 300ms`; ≥ 30 fps (target 60 fps) at 1080p during dense 10+ simultaneous firework bursts over **Praia à Noite** (adaptive cloud raymarch step scaling `16 → 10`); zero residual GPU overhead on **Fundo Preto**  
**Constraints**: 100% offline / zero external textures or media assets; WebGL2 (no WebGPU requirement); preserve HDR `HalfFloatType` → Bloom (`0.78`) → AgX pipeline (`renderer.toneMapping = NoToneMapping`); preserve zero-FOUC dark load; preserve Play Show Loop `isIdle()` detection; no ambient beach audio in this release  
**Scale/Scope**: Initial 2-scenario extensible catalog (`black`, `night-beach`), 2 extra GPU draw calls on `night-beach`, 360° coastal world (`1300 × 1070` adaptive mesh + `900`-radius volumetric sky dome), `.fw` v5 settings extension (+1B default / +41B custom camera), 4 extended MCP tools/resources

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **Project Constitution File (`.specify/memory/constitution.md`)**: Currently contains only unratified template placeholders (no project-specific ratified gates).
- **Active Repository Invariants (`AGENTS.md`) — Checked Pre-Phase 0 & Re-Checked Post-Phase 1**:
  - [x] **WebGL2 compatibility**: Sky dome and 3D beach/ocean shaders target standard WebGL2 / Three.js `ShaderMaterial` — PASS.
  - [x] **HDR + AgX Pipeline**: `renderer.toneMapping` remains `THREE.NoToneMapping`; volumetric clouds and night beach luminance calibrated strictly below Bloom threshold (`0.78`) so only firework cores/halos bloom while clouds/water glow cleanly through AgX — PASS.
  - [x] **Zero external assets / 100% offline**: Procedural tiled `256×256` RGBA `DataTexture`s (`cloudNoiseTex`, `oceanFoamTex`) generated once at startup (~6ms) — PASS.
  - [x] **Zero per-frame allocations & strict `renderOrder`**: Pre-allocated geometry/uniforms; sky (`-10`) → 3D beach/ocean (`-6`, `depthTest/depthWrite: true`) → legacy water (`-1`, only on `black`) → smoke (`0`) → flashes (`1`) → ribbons (`2`) → sparks (`3`) + `gpuSparkPass` — PASS.
  - [x] **Pure `src/show/` boundary**: `ScenarioCatalog.ts`, `CameraState.ts`, `ShowTypes.ts`, `ShowStore.ts`, `FwFormat.ts`, `ShowDiagnostics.ts`, `FireworkCatalog.ts` remain 100% DOM-free and Three.js-free so `tsconfig.mcp.json` and Vitest compile cleanly — PASS.
  - [x] **Zero FOUC & Play Show `isIdle()`**: No render-blocking assets added; `uScenarioTime` animates ambient waves/clouds independently of `FireworkEngine.isIdle()` — PASS.
  - [x] **Backward compatibility**: `.fw` v1–v4 decode cleanly to `scenario: 'black'`, `camera: undefined`; legacy `waterEnabled` preference preserved untouched across scenario switches — PASS.

## Project Structure

### Documentation (this feature)

```text
specs/009-scenarios-night-beach/
├── spec.md                              # Feature specification (clarified & validated)
├── plan.md                              # This file (/speckit-plan output)
├── research.md                          # Phase 0 technical & visual decisions
├── data-model.md                        # Phase 1 entities, .fw v5 binary layout, state transitions
├── quickstart.md                        # Phase 1 automated & manual validation guide
├── references/
│   └── night-beach-reference.jpg        # User-supplied visual reference photo
├── checklists/
│   └── requirements.md                  # Spec quality checklist (16/16 passing)
├── contracts/
│   ├── scenario-camera-domain.md        # Pure src/show/* & .fw v5 contracts
│   ├── mcp-tools.md                     # Extended MCP tool/resource schemas
│   └── ui-and-renderer.md               # TopBar, CameraController3D, SkyStageOverlay, SceneRenderer contracts
└── tasks.md                             # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
index.html                               # Add discrete Sandbox Camera 3D controls & floating camera HUD pill mount
src/
├── main.ts                              # Wire scenario switch, CameraController3D, 3D SkyStageOverlay projection, sandbox camera, RAF uScenarioTime
├── style.css                            # Smoked-glass styles for scenario dropdown, camera mode button/pill, sandbox camera pill, water-override state
├── show/                                # Pure domain layer (zero DOM / zero Three.js; shared by Web, Vitest, MCP)
│   ├── ScenarioCatalog.ts               # [NEW] Extensible ScenarioId, SCENARIO_ORDER, SCENARIO_CATALOG, validators
│   ├── CameraState.ts                   # [NEW] CameraPose, CAMERA_LIMITS, DEFAULT_CAMERA_POSE, getNightBeachSurfaceY(), clamp/wrap/resolve helpers
│   ├── ShowTypes.ts                     # Extend ShowSettings with scenario + optional camera
│   ├── ShowStore.ts                     # Support scenario & camera (including null reset + beach floor clearance) in updateSettings/clone/default
│   ├── FwFormat.ts                      # Bump encoder to .fw v5 (scenarioCode + FLAG_CUSTOM_CAMERA + 5×float64); keep v1–v4 backward decoding
│   ├── FireworkCatalog.ts               # Expose scenarios & limits.camera in getPyroLabCatalog()
│   ├── ShowDiagnostics.ts               # Expose cameraView (mode + pose) alongside settings in inspectShow()
│   └── __tests__/
│       ├── ScenarioAndCamera.test.ts    # [NEW] Unit tests for ScenarioCatalog, CameraState, ShowStore scenario/camera rules
│       └── FwFormat.test.ts             # Extend with .fw v5 round-trip, validation errors, and v1–v4 legacy default checks
├── engine/
│   ├── SceneRenderer.ts                 # Enable depth buffer for 3D terrain, add stageRefCamera, scenario manager, applyCameraPose, worldToScreen/screenToStageNormalized
│   ├── FireworkEngine.ts                # Anchor normalized show launches to stageRefCamera; 360° sandbox target helper; use isSurfaceWaterActive()
│   └── scenarios/
│       ├── beachShaders.ts              # [NEW] GLSL shaders: 360° raymarched volumetric night clouds + displaced 3D breaking waves/foam/wet-sand ocean
│       └── NightBeachScenario.ts        # [NEW] Procedural seamless noise textures, adaptive 3D coastal mesh, sky dome, dynamic firework lighting & adaptive raymarch steps
├── ui/
│   ├── TopBar.ts                        # Add accessible scenario dropdown (#tb-scenario-btn/#scenario-menu) + Camera 3D toggle & reset
│   ├── CameraController3D.ts            # [NEW] Free 360° mouse look/pan/zoom + WASD/QE flight, coastal bounds, floating HUD pill, debounced store sync
│   ├── Sidebar.ts                       # Add setScenarioWaterOverride() for "Oceano 3D (no cenário)" without losing waterEnabled preference
│   └── SkyStageOverlay.ts               # Project markers/launch/angle/Bézier guides through active 3D camera; hide in camera mode; off-stage drop guard + reset action
└── mcp/
    ├── ShowSession.ts                   # Validate & apply scenario + camera (partial/full/null) in createShow & updateSettings
    ├── createMcpServer.ts               # Extend get_pyrolab_catalog, create_show, update_show_settings, open_fw_show/save_fw_show docs & Zod schemas
    └── __tests__/
        └── McpServer.test.ts            # Extend with scenario & camera catalog/create/update/inspect/save-open/live-bridge tests
```

**Structure Decision**: Retain PyroLab's proven single-repository modular architecture (`src/show/` pure shared domain, `src/engine/` WebGL2 Three.js renderer with new `src/engine/scenarios/` subfolder for extensibility, `src/ui/` minimal smoked-glass DOM controllers, `src/mcp/` local Node/ESM MCP server). Introducing `src/engine/scenarios/` cleanly isolates volumetric cloud & ocean GLSL/geometry so future scenarios (cityscape, mountains, lake) plug into `SceneRenderer` with zero coupling to existing particle systems.

## Complexity Tracking

No constitution or invariant violations — table not required.
