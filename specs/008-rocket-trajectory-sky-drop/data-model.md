# Phase 1 Data Model: Carregamento Instantâneo, Posicionamento no Céu e Controle de Trajetória dos Fogos

**Feature**: `008-rocket-trajectory-sky-drop` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## 1. Extended Entity: `ShowCue` (`src/show/ShowTypes.ts`)

Extends the existing `ShowCue` entity with three independent optional ascent-trajectory override fields.

| Field | Type | Range / Constraint | Meaning when `undefined` | Meaning when defined (`number`) |
|-------|------|--------------------|--------------------------|----------------------------------|
| `id` | `string` | Unique within project | — | Existing cue identifier |
| `trackId` | `string` | Must reference an existing `ShowTrack` | — | Parent track |
| `type` | `FireworkTypeId` | One of 17 catalog IDs | — | Firework preset |
| `colorPalette` | `ColorPaletteId` | One of 11 palette IDs | — | Color mode |
| `customColorHex` | `string \| undefined` | `#rrggbb` lowercase when `custom` | Omitted for non-custom | Custom RGB color |
| `seed` | `number` | Integer `1..999999` | — | Deterministic PRNG seed |
| `startTime` | `number` | `0..3600` (seconds) | — | Launch/start time |
| `x` | `number` | `0.04..0.96` (normalized sky X) | — | Burst horizontal position |
| `y` | `number` | `0.06..0.82` (normalized sky Y) | — | Burst vertical position |
| `customAscentSec` | `number \| undefined` | `0.25..29.65` (rockets), `0`/omitted (`mine`) | Default height-based ascent | Custom ascent duration |
| `customAfterglowSec` | `number \| undefined` | `0.35..30.0` (total `0.6..30.0`) | Default preset afterglow | Custom afterglow duration |
| `launchX` *(new)* | `number \| undefined` | `0.04..0.96` (normalized base X); omitted for `mine` | Automatic from `seed` (realistic band around `x`) | Fixed manual launch origin X on ground line (ignores `seed`) |
| `launchAngleDeg` *(new)* | `number \| undefined` | `-60..60` (degrees from vertical; `0` = straight up); omitted for `mine` | Automatic from `seed` (realistic moderate tilt) | Fixed manual launch departure angle in degrees (ignores `seed`) |
| `swayIntensity` *(new)* | `number \| undefined` | `0..1` (`0` = 0% completely straight, `1` = 100% pronounced sway); omitted for `mine` | Automatic from `seed` (realistic moderate sway `0.14..0.38`) | Fixed manual lateral sway intensity (ignores `seed`) |

### New Constants in `SHOW_LIMITS` (`src/show/ShowTypes.ts`)

- `MIN_LAUNCH_X = 0.04`, `MAX_LAUNCH_X = 0.96`
- `MIN_LAUNCH_ANGLE_DEG = -60`, `MAX_LAUNCH_ANGLE_DEG = 60`
- `MIN_SWAY_INTENSITY = 0`, `MAX_SWAY_INTENSITY = 1`
- Automatic seed realistic bands (used in `src/show/RocketTrajectory.ts`):
  - `AUTO_LAUNCH_X_SPREAD = 0.06` (normalized X around `cue.x`, clamped to `[0.04, 0.96]`)
  - `AUTO_LAUNCH_ANGLE_JITTER_DEG = 8`, `AUTO_LAUNCH_ANGLE_MAX_DEG = 18`
  - `AUTO_SWAY_MIN = 0.14`, `AUTO_SWAY_MAX = 0.38`
  - `MAX_SWAY_AMP_WORLD = 1.15` (world units at `swayIntensity = 1.0`)

## 2. Derived Value Object: `ResolvedCueTrajectory` (`src/show/RocketTrajectory.ts`)

Computed deterministically by `resolveCueTrajectory(cue)` for every consumer (3D `RocketSystem`, 2D `SkyStageOverlay`, `TimelineView` inspector, `CueContextMenu`, `ShowDiagnostics` / MCP `inspect_show`).

```ts
export type TrajectoryParamMode = 'auto' | 'fixed';

export interface ResolvedCueTrajectory {
  hasAscent: boolean;
  /** Effective launch X on the base line in [0.04, 0.96] */
  launchX: number;
  /** Effective departure angle from vertical in [-60, +60] degrees */
  launchAngleDeg: number;
  /** Effective lateral sway intensity in [0, 1] */
  swayIntensity: number;
  /** Mode per independent parameter */
  launchXMode: TrajectoryParamMode;
  launchAngleMode: TrajectoryParamMode;
  swayMode: TrajectoryParamMode;
  /** Seed-derived deterministic frequency & phase used whenever swayIntensity > 0 */
  wobbleFreq: number;
  wobblePhase: number;
}
```

### State Transitions per Parameter (`launchX`, `launchAngleDeg`, `swayIntensity`)

1. **Creation (Sky drop, Timeline drop, MCP without explicit value)**:
   - Field is `undefined` → mode is `'auto'`.
   - Changing `cue.seed` recalculates the effective resolved value deterministically.
2. **Manual edit (Sky handle drag, Inspector/ContextMenu change, MCP explicit number)**:
   - Field is set to clamped finite `number` → mode transitions `'auto' → 'fixed'`.
   - Subsequent changes to `cue.seed` have **zero effect** on this fixed parameter.
   - Moving burst `(x, y)` keeps fixed `launchX` and `launchAngleDeg` unchanged; any parameter still in `'auto'` continues to derive deterministically.
3. **Reset to Automatic (UI reset button or MCP `null`)**:
   - Field is cleared back to `undefined` → mode transitions `'fixed' → 'auto'`.
   - Effective value immediately resumes deterministic derivation from `cue.seed`.
4. **Type switch to ground-only effect (`mine`)**:
   - Changing a cue's type to `mine` clears `launchX`, `launchAngleDeg`, `swayIntensity` (since `hasRocketAscent('mine') === false`).

## 3. Trajectory Curve Sampling (`src/show/RocketTrajectory.ts`)

Given start `(x0, y0)`, target `(x1, y1)` with vertical span `H = y1 - y0` (positive upward in world space; in screen pixels `H_px = y0_px - y1_px > 0`), and `launchAngleDeg = θ`:

- Quadratic Bézier control point:
  - World space (Y up): `xc = x0 + 0.5 * H * Math.tan(θ_rad)`, `yc = 0.5 * (y0 + y1)`
  - Screen pixel space (Y down): `xc_px = x0_px + 0.5 * H_px * Math.tan(θ_rad)`, `yc_px = 0.5 * (y0_px + y1_px)`
- Curve point at vertical progress `u ∈ [0, 1]`:
  - `x(u) = (1 - u)^2 * x0 + 2 * u * (1 - u) * xc + u^2 * x1`
  - `y(u) = y0 + u * (y1 - y0)` (exactly equals the ballistic `y(t)` when `u = (y(t) - y0) / H`)
- Curve midpoint handle (`u = 0.5`) for direct angle manipulation in `SkyStageOverlay`:
  - `midX = 0.25 * x0 + 0.5 * xc + 0.25 * x1`
  - `midY = 0.5 * (y0 + y1)`
  - Inverse from dragged `midX`: `xc = 2 * midX - 0.5 * (x0 + x1)`, `θ = clamp(atan2(xc - x0, 0.5 * H) * 180 / PI, -60, 60)`

## 4. Sky Drop Track Allocation Result (`src/show/ShowStore.ts`)

```ts
export interface SkyDropTrackAllocation {
  layerId: string;
  trackId: string;
  createdNewTrack: boolean;
  fellBackToHiddenLayer: boolean;
}
```

### Allocation Rules (`findTrackForSkyDrop`)

1. Target layer selection:
   - If `preferredLayerId` is given and exists in `project.layers`, use it.
   - Otherwise, select the **first visible layer** (`project.layers.find((l) => l.visible)`).
   - If all layers are hidden, fall back to `project.layers[0]` and mark `fellBackToHiddenLayer = true`.
2. Track scan inside target layer only (never jumps across layers):
   - Iterate `getTracksInLayer(targetLayer.id)` top-to-bottom.
   - Pick the first track where `!hasTrackOverlap(track.id, startTime, durationSec)`.
3. Auto-expand if full:
   - If all existing tracks in `targetLayer.id` collide with `[startTime, startTime + durationSec]`, call `addTrack(targetLayer.id)` and return the newly created track with `createdNewTrack = true`.

## 5. Binary Persistence Extensions (`.fw` v4 — `src/show/FwFormat.ts`)

See full byte-level specification in [contracts/fw-format-v4.md](./contracts/fw-format-v4.md).

- Version field in header: `4` (backward-compatible reader accepts `1`, `2`, `3`, `4`).
- New cue bitflags:
  - `0x08` (`CUE_FLAG_CUSTOM_LAUNCH_X`) → `Float64` `launchX` (`[0.04, 0.96]`)
  - `0x10` (`CUE_FLAG_CUSTOM_LAUNCH_ANGLE`) → `Float64` `launchAngleDeg` (`[-60, 60]`)
  - `0x20` (`CUE_FLAG_CUSTOM_SWAY`) → `Float64` `swayIntensity` (`[0, 1]`)
- Validation rule: for non-ascent types (`mine`), none of `0x08 | 0x10 | 0x20` may be set when encoding; out-of-range values fail decoding with `FwFileError('INVALID_DATA')`.
