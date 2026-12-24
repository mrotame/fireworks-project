import {
  LAUNCH_DEPTH_LIMITS,
  isLaunchDepthBehindHorizon,
  launchDepthCmToWorldZ,
  resolveLayerLaunchDepth,
  sanitizeLaunchDepthCm,
} from './LaunchDepth';
import { DEFAULT_SCENARIO_ID, ScenarioId } from './ScenarioCatalog';
import type { ShowCue, ShowLayer, ShowProject, ShowSettings } from './ShowTypes';
import { SHOW_LIMITS } from './ShowTypes';

/**
 * Feature 015 — burst (detonation) depth cascade: Layer override -> Project default -> automatic launch plane.
 * Pure domain module mirroring `LaunchDepth.ts`; reuses its limits/sanitization/world-Z conversion so both planes
 * stay identical by construction (FR-003 retro-compatibility invariant).
 */

/** Project-level burst depth mode; absent `burstDepthCm` = 'auto' (burst on the effective launch plane). */
export type BurstDepthMode = 'auto' | 'fixed';
/** Layer-level burst depth mode; absent `burstDepthCm` = 'inherit' (follow the project effective depth). */
export type LayerBurstDepthMode = 'inherit' | 'fixed';
/** Where the effective burst depth value came from. */
export type BurstDepthSource = 'layer' | 'project' | 'launch-plane';

export interface ResolvedProjectBurstDepth {
  mode: BurstDepthMode;
  configuredCm: number | null;
  /** Only present in 'fixed' mode; in 'auto' the effective value exists per layer/scenario (launch plane). */
  effectiveCm?: number;
  worldZ?: number;
}

export interface ResolvedLayerBurstDepth {
  mode: 'auto' | 'fixed';
  source: BurstDepthSource;
  /** Layer's own override when present, otherwise the project configured value when inherited. */
  configuredCm: number | null;
  /** Effective burst depth in cm; in 'auto' equals the layer's effective launch depth (FR-003). */
  effectiveCm: number;
  worldZ: number;
  isBehindHorizon: boolean;
}

/** Cue-level resolution shape (alias kept per data-model §2.1 naming). */
export type ResolvedCueBurstDepth = ResolvedLayerBurstDepth;

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function sanitizeExplosionScalePct(value: number): number {
  if (!Number.isFinite(value)) return SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT;
  const clamped = Math.min(
    Math.max(value, SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT),
    SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT
  );
  return Math.round(clamped);
}

export function isValidExplosionScalePct(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT &&
    value <= SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT
  );
}

export function resolveProjectBurstDepth(
  settings: Pick<ShowSettings, 'scenario' | 'launchDepthCm' | 'burstDepthCm'>
): ResolvedProjectBurstDepth {
  const hasFixed =
    settings.burstDepthCm !== undefined && Number.isFinite(settings.burstDepthCm);
  if (!hasFixed) {
    return { mode: 'auto', configuredCm: null };
  }
  const configuredCm = sanitizeLaunchDepthCm(settings.burstDepthCm!);
  return {
    mode: 'fixed',
    configuredCm,
    effectiveCm: configuredCm,
    worldZ: round2(launchDepthCmToWorldZ(configuredCm)),
  };
}

export function resolveLayerBurstDepth(
  project: Pick<ShowProject, 'settings'>,
  layer: Pick<ShowLayer, 'burstDepthCm' | 'launchDepthCm'> | null | undefined
): ResolvedLayerBurstDepth {
  const scenario: ScenarioId = project.settings.scenario ?? DEFAULT_SCENARIO_ID;

  const hasLayerFixed =
    layer?.burstDepthCm !== undefined && Number.isFinite(layer.burstDepthCm);
  if (hasLayerFixed) {
    const effectiveCm = sanitizeLaunchDepthCm(layer!.burstDepthCm!);
    return {
      mode: 'fixed',
      source: 'layer',
      configuredCm: effectiveCm,
      effectiveCm,
      worldZ: round2(launchDepthCmToWorldZ(effectiveCm)),
      isBehindHorizon: isLaunchDepthBehindHorizon(effectiveCm, scenario),
    };
  }

  const proj = resolveProjectBurstDepth(project.settings);
  if (proj.mode === 'fixed' && proj.effectiveCm !== undefined) {
    return {
      mode: 'fixed',
      source: 'project',
      configuredCm: proj.configuredCm,
      effectiveCm: proj.effectiveCm,
      worldZ: round2(launchDepthCmToWorldZ(proj.effectiveCm)),
      isBehindHorizon: isLaunchDepthBehindHorizon(proj.effectiveCm, scenario),
    };
  }

  // Auto: burst plane = the layer's effective launch plane (FR-003 structural invariant).
  const launch = resolveLayerLaunchDepth(project, layer);
  return {
    mode: 'auto',
    source: 'launch-plane',
    configuredCm: null,
    effectiveCm: launch.effectiveCm,
    worldZ: launch.worldZ,
    isBehindHorizon: isLaunchDepthBehindHorizon(launch.effectiveCm, scenario),
  };
}

export function resolveCueBurstDepth(
  project: Pick<ShowProject, 'settings' | 'layers' | 'tracks'>,
  cue: Pick<ShowCue, 'trackId'>
): ResolvedLayerBurstDepth {
  const track = project.tracks.find((t) => t.id === cue.trackId);
  const layer = track
    ? project.layers.find((l) => l.id === track.layerId)
    : project.layers[0];
  return resolveLayerBurstDepth(project, layer);
}

/** Convenience re-export so callers of the burst plane can reuse launch-depth limits without a second import. */
export const BURST_DEPTH_LIMITS = {
  MIN_CM: LAUNCH_DEPTH_LIMITS.MIN_CM,
  MAX_CM: LAUNCH_DEPTH_LIMITS.MAX_CM,
  STEP_CM: LAUNCH_DEPTH_LIMITS.STEP_CM,
} as const;