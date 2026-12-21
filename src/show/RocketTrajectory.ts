import { hasRocketAscent } from './FireworkTiming';
import { mixSeed32, nextMulberry32 } from './SeededRandom';
import { SHOW_LIMITS, ShowCue } from './ShowTypes';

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

export const TRAJECTORY_CONSTANTS = {
  AUTO_LAUNCH_X_SPREAD: SHOW_LIMITS.AUTO_LAUNCH_X_SPREAD,
  AUTO_LAUNCH_ANGLE_JITTER_DEG: SHOW_LIMITS.AUTO_LAUNCH_ANGLE_JITTER_DEG,
  AUTO_LAUNCH_ANGLE_MAX_DEG: SHOW_LIMITS.AUTO_LAUNCH_ANGLE_MAX_DEG,
  AUTO_SWAY_MIN: SHOW_LIMITS.AUTO_SWAY_MIN,
  AUTO_SWAY_MAX: SHOW_LIMITS.AUTO_SWAY_MAX,
  MAX_SWAY_AMP_WORLD: 1.15,
  WOBBLE_FREQ_MIN: 14,
  WOBBLE_FREQ_MAX: 22,
} as const;

const SALT_LAUNCH_X = 0x9e3779b1;
const SALT_LAUNCH_ANGLE = 0x85ebca77;
const SALT_SWAY = 0xc2b2ae3d;
const SALT_WOBBLE_MOTION = 0x27d4eb2f;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function sanitizeLaunchX(value: number): number {
  return round3(clamp(value, SHOW_LIMITS.MIN_LAUNCH_X, SHOW_LIMITS.MAX_LAUNCH_X));
}

export function sanitizeLaunchAngleDeg(value: number): number {
  return round1(
    clamp(value, SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG, SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG)
  );
}

export function sanitizeSwayIntensity(value: number): number {
  return round3(
    clamp(value, SHOW_LIMITS.MIN_SWAY_INTENSITY, SHOW_LIMITS.MAX_SWAY_INTENSITY)
  );
}

/**
 * Computes the quadratic Bézier horizontal control point x_c so the curve from
 * (x0, y0) to (x1, y1) with vertical span `verticalSpan > 0` leaves (x0, y0)
 * at exact tangent angle `launchAngleDeg` relative to vertical (dx/dy = tan(theta)).
 */
export function computeQuadraticControlX(
  x0: number,
  verticalSpan: number,
  launchAngleDeg: number
): number {
  const safeH = Math.max(Math.abs(verticalSpan), 1e-4);
  const clampedDeg = clamp(
    launchAngleDeg,
    SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG,
    SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG
  );
  return x0 + 0.5 * safeH * Math.tan(clampedDeg * DEG_TO_RAD);
}

/** Evaluates quadratic Bézier x(u) for u in [0, 1] */
export function evaluateQuadraticBezierX(
  x0: number,
  xc: number,
  x1: number,
  u: number
): number {
  const t = clamp(u, 0, 1);
  const inv = 1 - t;
  return inv * inv * x0 + 2 * inv * t * xc + t * t * x1;
}

/** Evaluates midpoint x (u = 0.5) of the quadratic Bézier arc */
export function computeQuadraticMidpointX(
  x0: number,
  xc: number,
  x1: number
): number {
  return 0.25 * x0 + 0.5 * xc + 0.25 * x1;
}

/**
 * Inverse mapping from dragged midpoint X back to clamped launchAngleDeg in [-60, +60].
 * Works identically in world space (Y up) or screen pixels (Y down) as long as
 * `verticalSpan = |y1 - y0| > 0`.
 */
export function solveLaunchAngleFromMidpointX(
  x0: number,
  x1: number,
  verticalSpan: number,
  midX: number
): number {
  const safeH = Math.max(Math.abs(verticalSpan), 1e-4);
  const xc = 2 * midX - 0.5 * (x0 + x1);
  const rawDeg = Math.atan2(xc - x0, 0.5 * safeH) * RAD_TO_DEG;
  return sanitizeLaunchAngleDeg(rawDeg);
}

/** Maps normalized swayIntensity [0, 1] to world-space wobble amplitude */
export function swayIntensityToWorldAmp(swayIntensity: number): number {
  const clamped = clamp(
    swayIntensity,
    SHOW_LIMITS.MIN_SWAY_INTENSITY,
    SHOW_LIMITS.MAX_SWAY_INTENSITY
  );
  if (clamped <= 0) return 0;
  return clamped * TRAJECTORY_CONSTANTS.MAX_SWAY_AMP_WORLD;
}

/**
 * Resolves effective rocket trajectory & sway parameters deterministically from a ShowCue.
 * Each parameter (launchX, launchAngleDeg, swayIntensity) is independently either:
 * - 'auto': derived from cue.seed via an isolated Mulberry32 stream inside realistic bands
 * - 'fixed': exact sanitized manual value, completely ignoring cue.seed
 */
export function resolveCueTrajectory(
  cue: Pick<
    ShowCue,
    'type' | 'x' | 'y' | 'seed' | 'launchX' | 'launchAngleDeg' | 'swayIntensity'
  >
): ResolvedCueTrajectory {
  const hasAscent = hasRocketAscent(cue.type);
  const clampedX = clamp(cue.x, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X);
  const clampedY = clamp(cue.y, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y);

  if (!hasAscent) {
    return {
      hasAscent: false,
      launchX: round3(clampedX),
      launchAngleDeg: 0,
      swayIntensity: 0,
      launchXMode: 'auto',
      launchAngleMode: 'auto',
      swayMode: 'auto',
      wobbleFreq: 0,
      wobblePhase: 0,
    };
  }

  const seed = Number.isFinite(cue.seed) ? (cue.seed >>> 0) : 1;

  // 1. launchX (independent stream)
  const hasFixedLaunchX =
    cue.launchX !== undefined && Number.isFinite(cue.launchX);
  let launchX: number;
  if (hasFixedLaunchX) {
    launchX = sanitizeLaunchX(cue.launchX!);
  } else {
    const rX = nextMulberry32(mixSeed32((seed ^ SALT_LAUNCH_X) >>> 0)).value;
    const offset = (rX * 2 - 1) * TRAJECTORY_CONSTANTS.AUTO_LAUNCH_X_SPREAD;
    launchX = sanitizeLaunchX(clampedX + offset);
  }

  // 2. launchAngleDeg (independent stream)
  const hasFixedAngle =
    cue.launchAngleDeg !== undefined && Number.isFinite(cue.launchAngleDeg);
  let launchAngleDeg: number;
  if (hasFixedAngle) {
    launchAngleDeg = sanitizeLaunchAngleDeg(cue.launchAngleDeg!);
  } else {
    const rAngle = nextMulberry32(mixSeed32((seed ^ SALT_LAUNCH_ANGLE) >>> 0)).value;
    // Approximate natural screen-aspect (~16:9) direct tilt from base to burst + subtle natural jitter
    const dxApprox = (clampedX - launchX) * 1.6;
    const dyApprox = Math.max(0.15, 1.0 - clampedY);
    const naturalDeg = Math.atan2(dxApprox, dyApprox) * RAD_TO_DEG;
    const jitterDeg =
      (rAngle * 2 - 1) * TRAJECTORY_CONSTANTS.AUTO_LAUNCH_ANGLE_JITTER_DEG;
    launchAngleDeg = round1(
      clamp(
        naturalDeg + jitterDeg,
        -TRAJECTORY_CONSTANTS.AUTO_LAUNCH_ANGLE_MAX_DEG,
        TRAJECTORY_CONSTANTS.AUTO_LAUNCH_ANGLE_MAX_DEG
      )
    );
  }

  // 3. swayIntensity (independent stream)
  const hasFixedSway =
    cue.swayIntensity !== undefined && Number.isFinite(cue.swayIntensity);
  let swayIntensity: number;
  if (hasFixedSway) {
    swayIntensity = sanitizeSwayIntensity(cue.swayIntensity!);
  } else {
    const rSway = nextMulberry32(mixSeed32((seed ^ SALT_SWAY) >>> 0)).value;
    const span =
      TRAJECTORY_CONSTANTS.AUTO_SWAY_MAX - TRAJECTORY_CONSTANTS.AUTO_SWAY_MIN;
    swayIntensity = round3(TRAJECTORY_CONSTANTS.AUTO_SWAY_MIN + rSway * span);
  }

  // 4. Deterministic wobble frequency & phase (isolated from fixed overrides)
  const m1 = nextMulberry32(mixSeed32((seed ^ SALT_WOBBLE_MOTION) >>> 0));
  const m2 = nextMulberry32(m1.state);
  const wobbleFreq =
    TRAJECTORY_CONSTANTS.WOBBLE_FREQ_MIN +
    m1.value *
      (TRAJECTORY_CONSTANTS.WOBBLE_FREQ_MAX - TRAJECTORY_CONSTANTS.WOBBLE_FREQ_MIN);
  const wobblePhase = m2.value * Math.PI * 2;

  return {
    hasAscent: true,
    launchX,
    launchAngleDeg,
    swayIntensity,
    launchXMode: hasFixedLaunchX ? 'fixed' : 'auto',
    launchAngleMode: hasFixedAngle ? 'fixed' : 'auto',
    swayMode: hasFixedSway ? 'fixed' : 'auto',
    wobbleFreq,
    wobblePhase,
  };
}
