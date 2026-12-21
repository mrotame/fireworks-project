# Research & Technical Decisions: Seletor de Cenários, Câmera 3D Livre e Cenário "Praia à Noite"

**Feature**: `009-scenarios-night-beach`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md)

## 1. Stage-Anchored Firework Coordinates vs. Free 360° 3D Camera

- **Decision**: Decouple firework show-coordinate projection from the active viewing camera by introducing a fixed canonical `stageRefCamera` inside `SceneRenderer` (`fov = 48°`, `position = (0, 17, 66)`, `lookAt = (0, 22, 0)`, matching viewport aspect) for `normalizedStageToWorld(nx, ny, planeZ)` and `getStageBottomWorldY(planeZ)`, while the active viewing `camera` drives rendering, 3D raycasting for pointer interactions (`screenToStageNormalized`), and 3D-to-2D overlay projection (`worldToScreen`).
- **Rationale**:
  - Previously, `FireworkEngine.launchAtNormalizedPoint()` called `sceneRenderer.normalizedToWorld(nx, ny, targetZ)` through the viewing `camera`. Moving or rotating the viewing camera would shift every firework's 3D world position (or fail when looking away from `z = 0`), breaking determinism and 3D spatial continuity.
  - With a canonical `stageRefCamera`:
    1. At the default camera pose, `camera === stageRefCamera`, guaranteeing 100% bit-for-bit visual compatibility for all existing shows in `Fundo Preto` and `Praia à Noite`.
    2. When the user moves or rotates the viewing camera in 360°, all show fireworks remain anchored in true 3D world space over the coastline/surf (`z ∈ [-8, +5]`, `y ∈ [-2, ~52]`), allowing cinematic observation from elevated, lateral, close-up, or reverse coastal angles.
    3. `SkyStageOverlay` projects each cue's 3D target, base `launchX`, and sampled quadratic Bézier curve points through the active `camera` (`worldToScreen`), hiding markers behind the camera cleanly. Dragging markers or dropping fireworks from the sidebar raycasts through the active `camera` onto the fixed `z = 0` stage plane and maps back to canonical `(nx, ny)` — returning `{ valid: false }` when pointing off-stage (e.g., looking backward away from the sea), triggering a discrete warning with a 1-click "Redefinir câmera" action (`FR-014`).
    4. In `Modo Teste` (`sandbox`), clicks raycast onto `z = 0` when hitting within `[5..350]` units in front of the camera, and fall back to a scenic point along the ray (`distance = 66`, clamped above ground/water clearance) when looking away from the front plane so free 360° sandbox launching always feels natural.
- **Alternatives Considered**:
  - *Re-projecting show cues relative to the active camera*: Rejected because rotating the camera would drag fireworks around with the screen instead of orbiting a real 3D show.
  - *Storing raw world XYZ in `ShowCue`*: Rejected because existing `.fw` v1–v4 cues, choreography composers, and MCP tools use normalized `(x, y)` coordinates; keeping canonical stage projection preserves 100% compatibility with zero migration risk.

## 2. Camera 3D State Representation, Controls, and Coastal Bounds

- **Decision**: Represent `CameraPose` as `{ x, y, z, yawDeg, pitchDeg }` with Three.js `'YXZ'` Euler rotation (`rotation.set(pitchRad, -yawRad, 0, 'YXZ')`, zero roll), default pose `{ x: 0, y: 17, z: 66, yawDeg: 0, pitchDeg: 4.33 }` (matching `lookAt(0, 22, 0)` within `<0.003°`), and wrap `yawDeg` smoothly across `(-180°, +180°]` while clamping `pitchDeg ∈ [-82°, +82°]`, `x ∈ [-180, +180]`, `z ∈ [-140, +180]`, and `y ∈ [max(0.2, surfaceHeight(x, z) + 1.8), 110]`.
- **Rationale**:
  - `(x, y, z, yawDeg, pitchDeg)` directly supports 360° free-look rotation (left-drag), camera-basis pan (right-drag or `Shift` + left-drag), dolly forward/back (mouse wheel), and continuous 6-DOF flight (`WASD` + `Q/E` or arrow keys) in `CameraController3D`, without gimbal lock or horizon roll tilt.
  - It is immediately human- and AI-readable for MCP (`inspect_show`, `update_show_settings`) and compact in `.fw` v5 (5 × `float64` guarded by a single bitflag).
  - Sharing a pure deterministic terrain-height helper `getNightBeachSurfaceY(x, z)` between `src/show/CameraState.ts` and the beach vertex shader guarantees the camera can never clip below the sloping beach sand or ocean surface (`WATER_Y = -2.0`).
  - While Camera 3D mode is toggled active, `Sidebar` and global firework shortcuts (`Q–U`, `1–0`) are suspended via `isShortcutsDisabled()`, `SkyStageOverlay` hides markers cleanly (`classList.toggle('camera-mode-active')`), and a subtle floating control pill displays controls + 1-click "Redefinir câmera" + "Sair da Câmera (Esc)".
- **Alternatives Considered**:
  - *Three.js `OrbitControls` with `(pos, target)`*: Rejected because `OrbitControls` enforces orbiting a fixed pivot rather than free 360° look + 3-axis flight (`WASD` + `Q/E`) in all dimensions, and couples pitch/yaw awkwardly when flying over the beach.
  - *Quaternion storage*: Rejected because quaternions are opaque in MCP tool inputs and risk introducing accidental roll tilt on the ocean horizon.

## 3. Volumetric Night Clouds & 3D Night Beach Rendering Architecture (WebGL2 + HDR + AgX)

- **Decision**: Implement a modular scenario system (`src/engine/scenarios/`) managed by `SceneRenderer`, starting with `NightBeachScenario` rendered in 2 GPU draw calls strictly ordered behind PyroLab's particle pipeline:
  1. **`renderOrder = -10` (`depthTest: false, depthWrite: false`): 360° Volumetric Cloud Sky Dome** (`SphereGeometry(900, 48, 32)`, `BackSide`, repositioned to `camera.position` each frame). Uses a 16-step world-space raymarch (with adaptive quality step scaling down to 10 steps if sustained frame time exceeds 28ms, plus interleaved gradient noise jitter to remove banding) through a curved nocturnal cloud slab (`y ∈ [48, 108]`), sampling a pre-baked seamless `256×256` RGBA Perlin/Worley cloud noise `DataTexture`. Evaluates Beer-Lambert transmittance, moody slate-indigo/charcoal ambient scatter calibrated to `references/night-beach-reference.jpg`, and underside/forward dynamic illumination from all active `MAX_DYNAMIC_LIGHTS = 10` firework lights (`uLightPos`, `uLightColor`) with soft Reinhard compression capped below the `0.78` Bloom threshold.
  2. **`renderOrder = -6` (`depthTest: true, depthWrite: true`): Unified 3D Coastal Beach & Breaking-Wave Ocean Mesh** (`200 × 180` vertices with non-linear shore/surf vertex density spanning `x ∈ [-650, +650]`, `z ∈ [-650, +420]`). Enabling `depth: true` on `WebGLRenderer` (while preserving `depthTest: false, depthWrite: false` on the sky dome and all firework particle/smoke/flash/ribbon layers) gives true 3D self-occlusion of rolling wave crests and coastal sand contour without altering any firework layer.
     - **Geometry framing calibrated to `night-beach-reference.jpg`**: At default camera `(0, 17, 66)` looking at `(0, 22, 0)` with sea level `WATER_Y = -2.0`, the ocean horizon naturally lands at `ny ≈ 0.585` (top 58.5% volumetric night sky), deep swells occupy `ny ≈ 0.585..0.68`, 3–4 shoaling breaking wave lines with 3D trochoidal/Gerstner vertex crests occupy `ny ≈ 0.68..0.84` (`z ∈ [-130, -22]`), shallow lacy sea-foam swash occupies `ny ≈ 0.84..0.87` (`z ∈ [-22, -12]`), and the gently sloping damp/wet sandy shore occupies `ny ≈ 0.87..1.00` (`z ∈ [-12, +420]`, extending continuously laterally and behind the camera for seamless 360° views).
     - **Procedural Foam, Sand & Dynamic Lighting**: Uses a second pre-baked seamless `256×256` RGBA `DataTexture` (cellular webbed lacy sea-foam filaments, turbulent breaker foam patches, micro-grain sand detail, organic phase warp). Renders wet-sand Fresnel reflections, lacy retreating foam, 3–4 segmented breaking surf ridges, dark deep swells, anisotropic vertical firework reflection columns on ocean waves, colored diffuse bounce on foam & damp sand, and seamless exponential horizon fog matching the sky dome horizon color.
- **Rationale**:
  - Respects every PyroLab architectural invariant: WebGL2 compatible (Chrome/Firefox Linux), zero external assets (100% procedural `DataTexture` + GLSL), `renderer.toneMapping = THREE.NoToneMapping` with HDR `HalfFloatType` → Bloom (`threshold = 0.78`) → AgX, shared `uLightPos`/`uLightColor` dynamic lights (so live playback, Modo Teste, Play Show, and frozen Builder scrubbing all light clouds/waves/sand identically!), and zero residual GPU cost when `scenario === 'black'` (meshes hidden, `visible = false`).
  - Uses a dedicated `uScenarioTime` uniform incremented every RAF frame independently of `FireworkEngine.elapsedTime`, so clouds drift and waves break serenely even when timeline playback is paused/scrubbed, while `FireworkEngine.isIdle()` remains strictly tied to firework sparks/smoke/rockets/flashes (guaranteeing Play Show Loop restarts cleanly after 3s per `FR-011`).
- **Alternatives Considered**:
  - *External HDRI / equirectangular skybox or photo textures*: Rejected — violates PyroLab's zero-external-assets offline invariant and cannot produce genuine 3D parallax or volumetric light scattering inside clouds.
  - *Full-screen raymarched ocean + beach*: Rejected — raymarching both volumetric clouds AND an ocean/terrain surface per pixel would compete heavily for GPU fillrate at 1080p with 55,000 additive sparks; a displaced adaptive 3D coastal mesh + 16-step sky raymarch hits 60fps cleanly on dedicated GPUs and ≥30fps on integrated GPUs.
  - *Keeping `depth: false` on `WebGLRenderer`*: Rejected — from low or rotated 3D camera angles, 3D breaking wave crests and undulating back-beach dunes require hardware depth testing to self-occlude cleanly without back-face overlap artifacts.

## 4. Interaction with Legacy "Reflexo / Horizonte" (`waterEnabled`)

- **Decision**: Split water state in `SceneRenderer` into two explicit concepts:
  - `legacyWaterEnabled` (user's `settings.waterEnabled` preference, persisted intact in `.fw` and `ShowStore`)
  - `effectiveWaterSurface = scenario === 'night-beach' || legacyWaterEnabled`
  - `waterMesh.visible = scenario === 'black' && legacyWaterEnabled`
  - Particle water-clipping uniforms (`uWaterEnabled`) and `mine` launch floor elevation use `effectiveWaterSurface`, while the legacy flat reflection mesh renders ONLY on `Fundo Preto`.
  - In `Sidebar`, when `scenario === 'night-beach'`, the `#water-toggle` button shows an informational active-override state (`"Oceano 3D ativo no cenário"`, `disabled = true`, tooltip explaining it is automatically managed by `Praia à Noite`) without mutating `settings.waterEnabled`. Switching back to `Fundo Preto` restores the exact prior `waterEnabled` state immediately (`FR-010`).
- **Rationale**: Prevents double-rendered water planes while keeping 100% backward compatibility with `Fundo Preto` and legacy `.fw` files.
- **Alternatives Considered**:
  - *Overwriting `settings.waterEnabled = false` on switching to `night-beach`*: Rejected because switching back to `black` would lose the user's original preference, violating `FR-010`.

## 5. Binary `.fw` Format v5 & MCP Parity

- **Decision**: Bump the `.fw` writer to `FORMAT_VERSION_V5 = 5` while retaining 100% decode support for `v1`, `v2`, `v3`, and `v4`.
  - In the Settings & Editor View State payload block (section 2):
    - Allocate `FLAG_CUSTOM_CAMERA = 0x10` in the existing `flags` byte (`uint8`, previously `0x01..0x08`).
    - For `version >= 5`: append `uint8 scenarioCode` (index into `SCENARIO_ORDER = ['black', 'night-beach']`), followed by 5 × `float64` (`camera.x`, `camera.y`, `camera.z`, `camera.yawDeg`, `camera.pitchDeg`) if and only if `(flags & FLAG_CUSTOM_CAMERA) !== 0`.
  - For `v1..v4`: decode defaults `settings.scenario = 'black'` and `settings.camera = undefined` (default frontal framing).
  - Because `McpBridgeClient` and `LiveBridgeServer` already transmit `ShowProject` snapshots encoded via `encodeFwFile` / `decodeFwFile`, `.fw` v5 automatically brings live bidirectional sync of `scenario` and `camera` to the MCP bridge with zero bridge protocol changes!
  - Extend MCP tools (`get_pyrolab_catalog`, `create_show`, `update_show_settings`, `inspect_show`) cleanly without adding unnecessary extra tools (keeping the tight 17-tool surface ergonomic and consistent with features 006 & 008):
    - `get_pyrolab_catalog`: adds `scenarios` array and `limits.camera` (bounds + default pose).
    - `create_show`: `settings` accepts optional `scenario` and `camera`.
    - `update_show_settings`: accepts optional `scenario` and `camera` (`CameraPose | null`, where `null` resets camera to default framing).
    - `inspect_show`: includes `settings.scenario`, `settings.camera` (optional), and resolved `cameraView` (`pose` + `mode: 'default' | 'custom'`).
- **Rationale**: Minimal binary diff (1 byte default, 41 bytes with custom camera), strict CRC-32 + `FWEN` validation, zero breaking changes to cues/layers/tracks, and 100% automatic live-bridge synchronization.
- **Alternatives Considered**:
  - *Separate `set_camera` / `set_scenario` MCP tools*: Rejected — `update_show_settings` already manages all show-level environment settings (`waterEnabled`, `loopShow`, `muted`, `durationSec`, `title`), so adding `scenario` and `camera` there keeps MCP ergonomics unified and atomic.
  - *Storing scenario/camera in `localStorage` only*: Rejected per Clarification Q1=A (`FR-012`).
