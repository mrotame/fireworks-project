# Contract: Pure Domain & Binary Persistence (`src/show/*`)

**Feature**: `009-scenarios-night-beach`  
**Scope**: Pure TypeScript modules shared by Web UI, Renderer, `.fw` persistence, and MCP Server (zero DOM / zero Three.js dependencies).

---

## 1. `src/show/ScenarioCatalog.ts`

```ts
export type ScenarioId = 'black' | 'night-beach';

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortDescription: string;
  includesWaterSurface: boolean;
  hasAmbientAnimation: boolean;
}

export const DEFAULT_SCENARIO_ID: ScenarioId = 'black';
export const SCENARIO_ORDER: readonly ScenarioId[] = ['black', 'night-beach'];
export const SCENARIO_CATALOG: readonly ScenarioDefinition[];

export function isValidScenarioId(value: string): value is ScenarioId;
export function getScenarioDefinition(id: ScenarioId): ScenarioDefinition;
```

## 2. `src/show/CameraState.ts`

```ts
export interface CameraPose {
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  pitchDeg: number;
}

export type CameraViewMode = 'default' | 'custom';

export interface ResolvedCameraView {
  pose: CameraPose;
  mode: CameraViewMode;
}

export const CAMERA_LIMITS = {
  MIN_X: -180,
  MAX_X: 180,
  MIN_Y: 0.2,
  MAX_Y: 110,
  MIN_Z: -140,
  MAX_Z: 180,
  MIN_YAW_DEG: -180,
  MAX_YAW_DEG: 180,
  MIN_PITCH_DEG: -82,
  MAX_PITCH_DEG: 82,
  SURFACE_CLEARANCE: 1.8,
  WATER_Y: -2.0,
} as const;

export const DEFAULT_CAMERA_POSE: Readonly<CameraPose> = {
  x: 0,
  y: 17,
  z: 66,
  yawDeg: 0,
  pitchDeg: 4.33,
};

export function wrapYawDeg(deg: number): number;
export function getNightBeachShoreZ(x: number): number;
export function getNightBeachSurfaceY(x: number, z: number): number;
export function clampCameraPose(
  pose: Partial<CameraPose>,
  scenario?: ScenarioId
): CameraPose;
export function isDefaultCameraPose(pose: CameraPose, eps?: number): boolean;
export function areCameraPosesEqual(a?: CameraPose, b?: CameraPose, eps?: number): boolean;
export function resolveCameraView(
  camera: CameraPose | undefined,
  scenario?: ScenarioId
): ResolvedCameraView;
export function validateCameraPoseValues(pose: CameraPose): boolean;
```

## 3. `ShowStore` Extensions (`src/show/ShowStore.ts`)

```ts
export interface UpdateSettingsPatch {
  waterEnabled?: boolean;
  loopShow?: boolean;
  muted?: boolean;
  scenario?: ScenarioId;
  /** Pass CameraPose to set custom framing, or null to reset to default framing */
  camera?: CameraPose | null;
}
```

**Contract Guarantees**:
- `updateSettings({ scenario })` validates `isValidScenarioId(scenario)`, lifts `camera.y` above `getNightBeachSurfaceY + SURFACE_CLEARANCE` if a custom camera is active and switching to `'night-beach'`, marks project dirty, and emits listeners without mutating `waterEnabled`, cues, layers, tracks, or playhead.
- `updateSettings({ camera: pose })` clamps/normalizes `pose`; if `isDefaultCameraPose(clamped)`, stores `undefined` (default mode); otherwise stores rounded `CameraPose` and marks dirty only if changed.
- `updateSettings({ camera: null })` clears `project.settings.camera = undefined` and marks dirty if previously custom.
- `cloneShowProject()` deep-clones `settings.camera` when present so external callers never mutate store internals.
- `createDefaultShowProject()` initializes `settings.scenario = 'black'` and `settings.camera = undefined`.

## 4. `FwFormat` v5 Contract (`src/show/FwFormat.ts`)

- `encodeFwFile(project)` writes `FORMAT_VERSION_V5 = 5` including `scenarioCode` and optional `FLAG_CUSTOM_CAMERA` + 5 × `float64`.
- `decodeFwFile(buffer)` accepts versions `1 | 2 | 3 | 4 | 5`:
  - `v1..v4` decode with `settings.scenario = 'black'`, `settings.camera = undefined`.
  - `v5` validates `scenarioCode` and camera bounds (rejecting out-of-range / NaN / invalid flag bits with `FwFileError('INVALID_DATA')`).
  - Round-trip `decodeFwFile(encodeFwFile(project))` preserves `scenario` and `camera` identically.
