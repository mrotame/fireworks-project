import {
  CAMERA_LIMITS,
  DEFAULT_CAMERA_POSE,
  getNightBeachHorizonDistance,
  getNightBeachSurfaceY,
} from './CameraState';
import {
  DEFAULT_SCENARIO_ID,
  ScenarioId,
  getScenarioDefinition,
} from './ScenarioCatalog';
import type { ShowCue, ShowLayer, ShowProject, ShowSettings } from './ShowTypes';

export const LAUNCH_DEPTH_LIMITS = {
  /** Minimum configurable launch depth in cm (1:10 scale => 25 m ahead of default camera) */
  MIN_CM: 250,
  /** Maximum configurable launch depth in cm (1:10 scale => 10,000 m / 10 km, far beyond sea horizon curvature) */
  MAX_CM: 100_000,
  /** Scale conversion: 1 cm configured = 10 cm (0.1 m) in 3D world units */
  SCALE_WORLD_PER_CM: 0.1,
  /** Classic reference plane (z = 0, 66 m ahead of default camera at z = +66) */
  CLASSIC_REF_CM: 660,
  /** Automatic default for 'black' scenario (preserves 100% classic behavior) */
  DEFAULT_BLACK_CM: 660,
  /** Automatic default for 'night-beach' scenario (z = -84, offshore ocean past surf) */
  DEFAULT_NIGHT_BEACH_CM: 1500,
  /** Exact visual horizon rim distance on 'night-beach' from default camera (~2.47 km) */
  HORIZON_NIGHT_BEACH_CM: 24720,
  /** Default step for numeric UI controls */
  STEP_CM: 10,
  /** Smooth cinematic scale exponent pow(dist / 66, 0.72) */
  SCALE_EXPONENT: 0.72,
  /** Lower clamp for depth visual scale */
  MIN_VISUAL_SCALE: 0.5,
  /** Upper clamp for depth visual scale (supports full range up to 100,000 cm / 10 km) */
  MAX_VISUAL_SCALE: 40.0,
} as const;

export interface LaunchDepthLandmark {
  label: string;
  depthCm: number;
  scenarios?: readonly ScenarioId[];
}

export const LAUNCH_DEPTH_LANDMARKS: readonly LaunchDepthLandmark[] = [
  { label: 'Areia próxima', depthCm: 450, scenarios: ['night-beach'] },
  { label: 'Clássico (Fundo Preto)', depthCm: 660 },
  { label: "Linha d'água", depthCm: 920, scenarios: ['night-beach'] },
  { label: 'Mar próximo (padrão Praia)', depthCm: 1500, scenarios: ['night-beach'] },
  { label: 'Mar aberto', depthCm: 5000 },
  { label: 'Alto-mar', depthCm: 12000, scenarios: ['night-beach'] },
  { label: 'Horizonte', depthCm: 24720, scenarios: ['night-beach'] },
  { label: 'Atrás do horizonte', depthCm: 50000, scenarios: ['night-beach'] },
  { label: 'Curvatura distante', depthCm: 85000 },
];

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

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function round1(v: number): number {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function round3(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

export function sanitizeLaunchDepthCm(value: number): number {
  return round1(
    clamp(value, LAUNCH_DEPTH_LIMITS.MIN_CM, LAUNCH_DEPTH_LIMITS.MAX_CM)
  );
}

export function isValidLaunchDepthCm(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= LAUNCH_DEPTH_LIMITS.MIN_CM &&
    value <= LAUNCH_DEPTH_LIMITS.MAX_CM
  );
}

export function launchDepthCmToWorldZ(depthCm: number): number {
  const safeCm = sanitizeLaunchDepthCm(depthCm);
  return round2(
    DEFAULT_CAMERA_POSE.z - safeCm * LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM
  );
}

export function worldZToLaunchDepthCm(worldZ: number): number {
  if (!Number.isFinite(worldZ)) return LAUNCH_DEPTH_LIMITS.CLASSIC_REF_CM;
  const rawCm =
    (DEFAULT_CAMERA_POSE.z - worldZ) / LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM;
  return sanitizeLaunchDepthCm(rawCm);
}

/**
 * Computes smooth cinematic visual scale compensation for explosions and rockets:
 * - Exact identity 1.0 at CLASSIC_REF_CM (660 cm -> z = 0)
 * - Softly scales up with distance (pow(ratio, 0.72)) so far-offshore bursts
 *   remain grand and readable while still looking genuinely farther away.
 */
export function computeDepthVisualScale(depthCm: number): number {
  const safeCm = sanitizeLaunchDepthCm(depthCm);
  if (Math.abs(safeCm - LAUNCH_DEPTH_LIMITS.CLASSIC_REF_CM) < 1e-6) {
    return 1.0;
  }
  const refDistM =
    LAUNCH_DEPTH_LIMITS.CLASSIC_REF_CM * LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM;
  const distM = safeCm * LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM;
  const ratio = distM / refDistM;
  const raw = Math.pow(ratio, LAUNCH_DEPTH_LIMITS.SCALE_EXPONENT);
  return round3(
    clamp(
      raw,
      LAUNCH_DEPTH_LIMITS.MIN_VISUAL_SCALE,
      LAUNCH_DEPTH_LIMITS.MAX_VISUAL_SCALE
    )
  );
}

export function getScenarioDefaultLaunchDepthCm(scenario: ScenarioId): number {
  return getScenarioDefinition(scenario).defaultLaunchDepthCm;
}

export function getScenarioSurfaceY(
  scenario: ScenarioId,
  x: number,
  z: number
): number {
  if (scenario === 'night-beach') {
    return getNightBeachSurfaceY(x, z);
  }
  return CAMERA_LIMITS.WATER_Y;
}

export function resolveProjectLaunchDepth(
  settings: Pick<ShowSettings, 'scenario' | 'launchDepthCm'>
): ResolvedProjectLaunchDepth {
  const scenario = settings.scenario ?? DEFAULT_SCENARIO_ID;
  const hasFixed =
    settings.launchDepthCm !== undefined &&
    Number.isFinite(settings.launchDepthCm);
  const configuredCm = hasFixed
    ? sanitizeLaunchDepthCm(settings.launchDepthCm!)
    : null;
  const effectiveCm =
    configuredCm ?? getScenarioDefaultLaunchDepthCm(scenario);
  const worldDistanceM = round2(
    effectiveCm * LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM
  );
  const worldZ = round2(DEFAULT_CAMERA_POSE.z - worldDistanceM);
  const visualScale = computeDepthVisualScale(effectiveCm);
  const usesClassicScreenBase =
    !getScenarioDefinition(scenario).hasTerrainSurface && !hasFixed;

  return {
    mode: hasFixed ? 'fixed' : 'auto',
    configuredCm,
    effectiveCm,
    worldZ,
    worldDistanceM,
    visualScale,
    usesClassicScreenBase,
  };
}

export function resolveLayerLaunchDepth(
  project: Pick<ShowProject, 'settings'>,
  layer: Pick<ShowLayer, 'launchDepthCm'> | null | undefined
): ResolvedLayerLaunchDepth {
  const hasLayerFixed =
    layer?.launchDepthCm !== undefined && Number.isFinite(layer.launchDepthCm);

  if (hasLayerFixed) {
    const effectiveCm = sanitizeLaunchDepthCm(layer!.launchDepthCm!);
    const worldDistanceM = round2(
      effectiveCm * LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM
    );
    const worldZ = round2(DEFAULT_CAMERA_POSE.z - worldDistanceM);
    return {
      mode: 'fixed',
      source: 'layer',
      configuredCm: effectiveCm,
      effectiveCm,
      worldZ,
      worldDistanceM,
      visualScale: computeDepthVisualScale(effectiveCm),
      usesClassicScreenBase: false,
    };
  }

  const proj = resolveProjectLaunchDepth(project.settings);
  return {
    mode: 'inherit',
    source: proj.mode === 'fixed' ? 'project' : 'scenario-default',
    configuredCm: null,
    effectiveCm: proj.effectiveCm,
    worldZ: proj.worldZ,
    worldDistanceM: proj.worldDistanceM,
    visualScale: proj.visualScale,
    usesClassicScreenBase: proj.usesClassicScreenBase,
  };
}

export function resolveCueLaunchDepth(
  project: Pick<ShowProject, 'settings' | 'layers' | 'tracks'>,
  cue: Pick<ShowCue, 'trackId'>
): ResolvedLayerLaunchDepth {
  const track = project.tracks.find((t) => t.id === cue.trackId);
  const layer = track
    ? project.layers.find((l) => l.id === track.layerId)
    : project.layers[0];
  return resolveLayerLaunchDepth(project, layer);
}

export function getNightBeachHorizonDepthCm(
  cameraY: number = DEFAULT_CAMERA_POSE.y
): number {
  const rHorMeters = getNightBeachHorizonDistance(cameraY);
  return sanitizeLaunchDepthCm(
    rHorMeters / LAUNCH_DEPTH_LIMITS.SCALE_WORLD_PER_CM
  );
}

export function isLaunchDepthBehindHorizon(
  depthCm: number,
  scenario: ScenarioId,
  cameraY: number = DEFAULT_CAMERA_POSE.y
): boolean {
  if (scenario !== 'night-beach') return false;
  return sanitizeLaunchDepthCm(depthCm) > getNightBeachHorizonDepthCm(cameraY) + 50;
}

export function describeLaunchDepthZone(
  depthCm: number,
  scenario: ScenarioId
): string {
  const safeCm = sanitizeLaunchDepthCm(depthCm);
  if (scenario === 'night-beach') {
    if (safeCm < 860) return 'Areia';
    if (safeCm <= 1020) return 'Beira-mar';
    if (safeCm <= 2500) return 'Mar próximo';
    if (safeCm <= 9000) return 'Mar aberto';
    if (safeCm <= 22500) return 'Alto-mar';
    if (safeCm <= 27000) return 'Horizonte';
    return 'Atrás do horizonte';
  }
  if (safeCm < 540) return 'Próximo';
  if (safeCm <= 780) return 'Padrão';
  if (safeCm <= 4000) return 'Médio';
  if (safeCm <= 25000) return 'Distante';
  return 'Muito distante';
}

export function formatLaunchDepthCm(depthCm: number): string {
  const safe = sanitizeLaunchDepthCm(depthCm);
  return Number.isInteger(safe) ? `${safe} cm` : `${safe.toFixed(1)} cm`;
}
