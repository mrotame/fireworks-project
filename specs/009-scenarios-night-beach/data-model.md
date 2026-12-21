# Data Model: Seletor de Cenários, Câmera 3D Livre e Cenário "Praia à Noite"

**Feature**: `009-scenarios-night-beach`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md)

All domain types reside in the pure, DOM-free, Three.js-free `src/show/` layer so they are shared directly between the web app (`src/main.ts`, `src/engine/`, `src/ui/`), the `.fw` binary serializer (`src/show/FwFormat.ts`), and the local MCP server (`src/mcp/`).

---

## 1. Entities

### 1.1 `ScenarioId` & `ScenarioDefinition` (`src/show/ScenarioCatalog.ts`)

Extensible catalog entry representing a selectable 3D stage environment.

| Field | Type | Validation / Rules |
| :--- | :--- | :--- |
| `id` | `ScenarioId` (`'black' \| 'night-beach'`) | Unique stable identifier; indexed by `SCENARIO_ORDER` for `.fw` binary encoding. |
| `name` | `string` | Display label in pt-BR (`'Fundo Preto'`, `'Praia à Noite'`). |
| `shortDescription` | `string` | Concise pt-BR description shown in dropdown/catalog. |
| `includesWaterSurface` | `boolean` | `false` for `'black'`, `true` for `'night-beach'`. When `true`, suppresses legacy flat water plane (`waterMesh`) while keeping particle clipping active at `WATER_Y`. |
| `hasAmbientAnimation` | `boolean` | `false` for `'black'`, `true` for `'night-beach'`. Signals continuous ambient sky/ocean animation driven by `uScenarioTime` (never blocking `isIdle()`). |

**Canonical Binary Order (`SCENARIO_ORDER`)**:
- `0` → `'black'` (**Fundo Preto**, default)
- `1` → `'night-beach'` (**Praia à Noite**)

---

### 1.2 `CameraPose` & `ResolvedCameraView` (`src/show/CameraState.ts`)

Spatial pose of the 3D viewing camera (zero-roll right-handed world space: `+X` right, `+Y` up, `-Z` seaward toward ocean horizon).

| Field | Type | Default | Allowed Range | Validation / Rules |
| :--- | :--- | :---: | :---: | :--- |
| `x` | `number` | `0` | `[-180, 180]` | Finite float; lateral displacement along coastline. |
| `y` | `number` | `17` | `[0.2, 110]` | Finite float; altitude above world `0`. At runtime in `'night-beach'`, additionally clamped to `>= getNightBeachSurfaceY(x, z) + 1.8`. |
| `z` | `number` | `66` | `[-140, 180]` | Finite float; depth perpendicular to shoreline (`-Z` over ocean, `+Z` up sandy shore). |
| `yawDeg` | `number` | `0` | `[-180, 180]` | Finite float; wrapped continuously into `(-180, 180]`. `0°` = facing `-Z` (ocean/stage), `+90°` = right (`+X`), `-90°` = left (`-X`), `±180°` = behind beach (`+Z`). |
| `pitchDeg` | `number` | `4.33` | `[-82, 82]` | Finite float; clamped vertical look angle (`atan2(5, 66)` ≈ `+4.33°` reproduces legacy `lookAt(0, 22, 0)` from `(0, 17, 66)`). |

**`ResolvedCameraView`**:
- `pose: CameraPose` (effective active pose — either custom or `DEFAULT_CAMERA_POSE`)
- `mode: 'default' | 'custom'` (`'default'` when `settings.camera === undefined`, `'custom'` otherwise)

**Shared Pure Terrain Clearance Helper**:
- `getNightBeachSurfaceY(x: number, z: number): number` — pure TypeScript formula matching the `NightBeachScenario` vertex shader's coastal sand slope & sea floor (`WATER_Y = -2.0` seaward, rising gently landward from the shoreline contour `zShore(x)`), ensuring camera floor protection (`y >= surfaceY + 1.8`) is 100% consistent in unit tests, MCP validation, and live 3D navigation.

---

### 1.3 Extended `ShowSettings` (`src/show/ShowTypes.ts`)

| Field | Type | Default | Notes |
| :--- | :--- | :--- | :--- |
| `waterEnabled` | `boolean` | `false` | Existing legacy flat water reflection preference (preserved even when `'night-beach'` overrides rendering). |
| `loopShow` | `boolean` | `false` | Existing Play Show loop toggle. |
| `muted` | `boolean` | `false` | Existing global audio mute flag. |
| `scenario` | `ScenarioId` | `'black'` | **New**: active visual scenario (`'black'` or `'night-beach'`). |
| `camera` | `CameraPose \| undefined` | `undefined` | **New**: optional custom 3D camera pose; `undefined` uses `DEFAULT_CAMERA_POSE`. |

---

## 2. Binary `.fw` Format v5 Layout (`src/show/FwFormat.ts`)

Container invariant preserved:
`[Magic "PYFW" (4B)] [Version uint16=5 (2B)] [Reserved uint16=0 (2B)] [PayloadLen uint32 (4B)] [CRC32 uint32 (4B)] [Payload (N bytes)] [Sentinel "FWEN" (4B)]`

Changes strictly scoped to **Section 2 — Settings & Editor View State** inside Payload:

| Byte Offset (relative to Section 2) | Field | Type | Version | Notes |
| :--- | :--- | :--- | :---: | :--- |
| `+0` | `boolFlags` | `uint8` | v2–v5 | Bits: `0x01` water, `0x02` loop, `0x04` muted, `0x08` snap, **`0x10` customCamera (v5+)**; unused bits must be `0`. |
| `+1` | `playheadSec` | `float64` | v2–v5 | Unchanged. |
| `+9` | `zoomPxPerSec` | `float64` | v2–v5 | Unchanged. |
| `+17` | `timelineHeightPx` | `uint16` | v2–v5 | Unchanged. |
| `+19` | `selectedCueId` | `string` | v2–v5 | Unchanged. |
| *(after `selectedCueId`)* | `scenarioCode` | `uint8` | **v5+** | Must satisfy `scenarioCode < SCENARIO_ORDER.length`. |
| *(if `boolFlags & 0x10`)* | `camera.x` | `float64` | **v5+** | Validated finite within `[-180, 180]`. |
| *(if `boolFlags & 0x10`)* | `camera.y` | `float64` | **v5+** | Validated finite within `[0.2, 110]`. |
| *(if `boolFlags & 0x10`)* | `camera.z` | `float64` | **v5+** | Validated finite within `[-140, 180]`. |
| *(if `boolFlags & 0x10`)* | `camera.yawDeg` | `float64` | **v5+** | Validated finite within `[-180, 180]`. |
| *(if `boolFlags & 0x10`)* | `camera.pitchDeg` | `float64` | **v5+** | Validated finite within `[-82, 82]`. |

**Backward Compatibility Rules**:
- Decoding `.fw` **v1, v2, v3, or v4** sets `settings.scenario = 'black'` and `settings.camera = undefined` with zero error.
- Decoding `.fw` **v5** rejects invalid `scenarioCode`, non-zero unknown flag bits (`boolFlags & ~0x1f`), or out-of-range/NaN camera coordinates with `FwFileError('INVALID_DATA')`.

---

## 3. State Transitions & Invariants

1. **Scenario Switch (`black` ↔ `night-beach`)**:
   - Updates `project.settings.scenario`, marks project `dirty = true`, preserves `settings.camera` (FR-003), preserves `settings.waterEnabled`, preserves all cues/layers/tracks/playhead/playback state.
   - `SceneRenderer` toggles `NightBeachScenario.visible` and updates `waterMesh.visible = (scenario === 'black' && waterEnabled)` and `uWaterEnabled = (scenario === 'night-beach' || waterEnabled)`.
   - If camera `y` is below `getNightBeachSurfaceY(x, z) + 1.8` upon switching into `'night-beach'`, lifts `y` smoothly to safe surface clearance.
2. **Camera Edit & Reset**:
   - Moving/rotating via Camera 3D Tool updates the active `THREE.PerspectiveCamera` every frame at 60fps and commits sanitized `CameraPose` into `ShowStore.updateSettings({ camera })` (marking project dirty when pose differs from prior committed value, debounced on drag/flight end or periodic commit so `ShowStore` listeners and MCP live bridge never churn on every pointermove pixel!).
   - Clicking **Redefinir câmera** (or MCP `camera: null`) sets `settings.camera = undefined`, snapping camera back to `DEFAULT_CAMERA_POSE`.
3. **New Show (`store.resetNew()`)**:
   - Resets `settings.scenario = 'black'`, `settings.camera = undefined`, `dirty = false`.
4. **Mode Transitions (`builder` ↔ `sandbox` ↔ `play-show`)**:
   - `scenario` and `camera` remain identical across all three modes.
   - Entering `play-show` automatically exits Camera 3D mode (if active) and hides all HUD controls.
   - Entering `sandbox` disables Builder sky markers while keeping the discrete Camera 3D toggle button beside `← Voltar ao Planejador`.
