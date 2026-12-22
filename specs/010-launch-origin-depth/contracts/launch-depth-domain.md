# Contract: Pure Launch Depth Domain & Persistence (`src/show/*`)

**Feature**: `010-launch-origin-depth`  
**Scope**: Camada pura compartilhada entre Frontend Web e Servidor MCP Node.js (zero DOM, zero Three.js).

## 1. Módulo `src/show/LaunchDepth.ts`

```ts
export const LAUNCH_DEPTH_LIMITS = {
  MIN_CM: 250,
  MAX_CM: 5000,
  SCALE_WORLD_PER_CM: 0.1,
  CLASSIC_REF_CM: 660,
  DEFAULT_BLACK_CM: 660,
  DEFAULT_NIGHT_BEACH_CM: 1500,
  STEP_CM: 10,
  SCALE_EXPONENT: 0.72,
  MIN_VISUAL_SCALE: 0.5,
  MAX_VISUAL_SCALE: 4.35,
} as const;

export type ProjectLaunchDepthMode = 'auto' | 'fixed';
export type LayerLaunchDepthMode = 'inherit' | 'fixed';
export type LaunchDepthSource = 'layer' | 'project' | 'scenario-default';

export interface ResolvedProjectLaunchDepth {
  mode: ProjectLaunchDepthMode;
  configuredCm: number | null;
  effectiveCm: number;
  worldZ: number;
  worldDistanceM: number;
  visualScale: number;
  usesClassicScreenBase: boolean;
}

export interface ResolvedLayerLaunchDepth {
  mode: LayerLaunchDepthMode;
  source: LaunchDepthSource;
  configuredCm: number | null;
  effectiveCm: number;
  worldZ: number;
  worldDistanceM: number;
  visualScale: number;
  usesClassicScreenBase: boolean;
}

export function sanitizeLaunchDepthCm(value: number): number;
export function isValidLaunchDepthCm(value: unknown): value is number;
export function launchDepthCmToWorldZ(depthCm: number): number;
export function worldZToLaunchDepthCm(worldZ: number): number;
export function computeDepthVisualScale(depthCm: number): number;
export function getScenarioDefaultLaunchDepthCm(scenario: ScenarioId): number;
export function getScenarioSurfaceY(scenario: ScenarioId, x: number, z: number): number;
export function resolveProjectLaunchDepth(
  settings: Pick<ShowSettings, 'scenario' | 'launchDepthCm'>
): ResolvedProjectLaunchDepth;
export function resolveLayerLaunchDepth(
  project: Pick<ShowProject, 'settings'>,
  layer: Pick<ShowLayer, 'launchDepthCm'> | null | undefined
): ResolvedLayerLaunchDepth;
export function resolveCueLaunchDepth(
  project: Pick<ShowProject, 'settings' | 'layers' | 'tracks'>,
  cue: Pick<ShowCue, 'trackId'>
): ResolvedLayerLaunchDepth;
export function describeLaunchDepthZone(
  depthCm: number,
  scenario: ScenarioId
): string;
```

### Invariantes de Contrato
- `sanitizeLaunchDepthCm(v)` arredonda para 1 casa decimal (ou inteiro quando inteiro) e limita estritamente a `[250, 5000]`.
- `launchDepthCmToWorldZ(660) === 0`, `launchDepthCmToWorldZ(920) === -26`, `launchDepthCmToWorldZ(1500) === -84`, `launchDepthCmToWorldZ(5000) === -434`.
- `worldZToLaunchDepthCm(launchDepthCmToWorldZ(d)) === sanitizeLaunchDepthCm(d)` para todo `d ∈ [250, 5000]`.
- `computeDepthVisualScale(660) === 1.0`, monotonicamente crescente em `[250, 5000]`, sempre dentro de `[0.50, 4.35]`.
- `getScenarioSurfaceY('night-beach', x, z)` delega exatamente a `getNightBeachSurfaceY(x, z)`; para `'black'`, retorna `CAMERA_LIMITS.WATER_Y` (`-2.0`).

---

## 2. Extensões em `src/show/ShowStore.ts`

```ts
export interface UpdateSettingsPatch {
  waterEnabled?: boolean;
  loopShow?: boolean;
  muted?: boolean;
  scenario?: ScenarioId;
  camera?: CameraPose | null;
  /** Profundidade padrão do projeto em cm (escala 1:10, 250..5000), ou null para automático */
  launchDepthCm?: number | null;
}

// Novos métodos em ShowStore:
public setLayerLaunchDepth(layerId: string, launchDepthCm: number | null): boolean;
public getEffectiveProjectLaunchDepth(): ResolvedProjectLaunchDepth;
public getEffectiveLayerLaunchDepth(layerId: string): ResolvedLayerLaunchDepth;
public getEffectiveCueLaunchDepth(cueId: string): ResolvedLayerLaunchDepth | null;
```

### Regras de Mutação
- `updateSettings({ launchDepthCm: value })`: sanitiza `value` para `[250, 5000]`; só marca `dirty` e emite se o valor efetivamente mudar. `null` remove `project.settings.launchDepthCm`.
- `setLayerLaunchDepth(layerId, value)`: retorna `false` se `layerId` não existir ou não houver alteração real; `null` remove `layer.launchDepthCm` (volta a herdar do projeto).
- `addLayer(name?, options?)`: pode aceitar `launchDepthCm?: number` opcional para suportar criação via MCP.
- `cloneShowProject(project)`: preserva `settings.launchDepthCm` e `layer.launchDepthCm` quando definidos.

---

## 3. Extensões em `src/show/FwFormat.ts`

- `encodeFwFile(project)` sempre grava versão `6` (`FORMAT_VERSION_V6 = 6`).
- `decodeFwFile(buffer)` aceita versões `1..6`:
  - v1..v5: `settings.launchDepthCm = undefined`, `layer.launchDepthCm = undefined`.
  - v6: lê `settings.launchDepthCm` quando `flags & 0x20` e `layer.launchDepthCm` quando `layerFlags & 0x04`, rejeitando valores fora de `[250, 5000]` ou `NaN/Infinity` com `FwFileError('INVALID_DATA')`.
