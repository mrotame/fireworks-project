import { ScenarioId } from './ScenarioCatalog';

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

/**
 * Scenic spherical Earth curvature constants for Praia à Noite (shared identically with beachShaders.ts).
 * Zero drop inside the 180 m foreground camera/beach zone (C1 smooth transition), curving smoothly
 * downward beyond 180 m so the ocean forms a true 360° horizon at ~2.47 km (24,720 cm) from default
 * camera height (19 m above sea) and distant rockets emerge naturally from behind Earth's curvature.
 */
export const NIGHT_BEACH_CURVATURE_RADIUS = 160_000;
export const NIGHT_BEACH_CURVE_START_DIST = 180;
export const NIGHT_BEACH_MAX_OCEAN_RADIUS = 10_000;

/**
 * Default camera framing:
 * position (0, 17, 66) pitched +21° upward at 75° vertical FOV so only a slim strip (~7-8%)
 * of nocturnal sandy shore and ~17% of ocean sit at the bottom, dedicating 75% of the frame to the night sky.
 */
export const DEFAULT_CAMERA_POSE: Readonly<CameraPose> = {
  x: 0,
  y: 17,
  z: 66,
  yawDeg: 0,
  pitchDeg: 21,
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Wraps yaw smoothly into (-180, 180], where:
 *   0°   = facing -Z (ocean / stage)
 *  +90°  = facing +X (right along coastline)
 *  -90°  = facing -X (left along coastline)
 *  ±180° = facing +Z (behind beach)
 */
export function wrapYawDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
  if (wrapped <= -180) wrapped += 360;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

/**
 * Organic shoreline Z contour matching BEACH_OCEAN_VERTEX_SHADER.
 * At x = 0: shoreZ === -26.0 (positions sandy shore + 3 breaking wave lines cleanly in frame).
 */
export function getNightBeachShoreZ(x: number): number {
  return -29.0 + Math.sin(x * 0.018) * 2.2 + Math.cos(x * 0.007) * 3.0;
}

/**
 * Spherical Earth curvature vertical drop at world (x, z), matching BEACH_OCEAN_VERTEX_SHADER.
 * Exact 0 within NIGHT_BEACH_CURVE_START_DIST (180 m) of default camera origin (0, 66).
 */
export function getNightBeachEarthDrop(x: number, z: number): number {
  const dx = x - DEFAULT_CAMERA_POSE.x;
  const dz = z - DEFAULT_CAMERA_POSE.z;
  const r = Math.hypot(dx, dz);
  const rCurve = r > NIGHT_BEACH_CURVE_START_DIST ? r - NIGHT_BEACH_CURVE_START_DIST : 0;
  return (rCurve * rCurve) / (2 * NIGHT_BEACH_CURVATURE_RADIUS);
}

/**
 * Exact horizontal distance (meters) from camera to the visual curved-ocean horizon rim.
 * Matches BEACH_SKY_FRAGMENT_SHADER's horizonDirY formula identically.
 */
export function getNightBeachHorizonDistance(
  cameraY: number = DEFAULT_CAMERA_POSE.y
): number {
  const camH = Math.max(cameraY - CAMERA_LIMITS.WATER_Y, 0.5);
  const startSq = NIGHT_BEACH_CURVE_START_DIST * NIGHT_BEACH_CURVE_START_DIST;
  const rHor = Math.sqrt(2 * NIGHT_BEACH_CURVATURE_RADIUS * camH + startSq);
  return Math.min(rHor, NIGHT_BEACH_MAX_OCEAN_RADIUS);
}

/** Exact tangent slope dy/dr (negative) of the curved-ocean horizon from cameraY */
export function getNightBeachHorizonSlope(
  cameraY: number = DEFAULT_CAMERA_POSE.y
): number {
  const camH = Math.max(cameraY - CAMERA_LIMITS.WATER_Y, 0.5);
  const rHor = getNightBeachHorizonDistance(cameraY);
  const rCurve = Math.max(rHor - NIGHT_BEACH_CURVE_START_DIST, 0);
  const drop = (rCurve * rCurve) / (2 * NIGHT_BEACH_CURVATURE_RADIUS);
  return -(camH + drop) / Math.max(rHor, 1);
}

/**
 * Pure deterministic ground/ocean elevation matching BEACH_OCEAN_VERTEX_SHADER.
 * Includes spherical Earth curvature drop beyond 180 m so distant offshore barges sit behind the horizon.
 */
export function getNightBeachSurfaceY(x: number, z: number): number {
  const earthDrop = getNightBeachEarthDrop(x, z);
  const shoreZ = getNightBeachShoreZ(x);
  const landDist = z - shoreZ;
  if (landDist <= 0) {
    return CAMERA_LIMITS.WATER_Y - earthDrop;
  }
  const slope = Math.min(landDist * 0.032, 3.8);
  const duneT = clamp((landDist - 60) / 140, 0, 1);
  const dunes =
    duneT *
    duneT *
    (1.6 +
      0.9 * Math.sin(x * 0.022 + z * 0.014) +
      0.55 * Math.cos(x * 0.041 - z * 0.019));
  return CAMERA_LIMITS.WATER_Y + slope + dunes - earthDrop;
}

export function getMinSafeCameraY(
  x: number,
  z: number,
  scenario: ScenarioId = 'black'
): number {
  if (scenario !== 'night-beach') {
    return CAMERA_LIMITS.MIN_Y;
  }
  const surfaceY = getNightBeachSurfaceY(x, z);
  return Math.max(CAMERA_LIMITS.MIN_Y, surfaceY + CAMERA_LIMITS.SURFACE_CLEARANCE);
}

export function clampCameraPose(
  pose: Partial<CameraPose>,
  scenario: ScenarioId = 'black'
): CameraPose {
  const x = round2(
    clamp(
      pose.x ?? DEFAULT_CAMERA_POSE.x,
      CAMERA_LIMITS.MIN_X,
      CAMERA_LIMITS.MAX_X
    )
  );
  const z = round2(
    clamp(
      pose.z ?? DEFAULT_CAMERA_POSE.z,
      CAMERA_LIMITS.MIN_Z,
      CAMERA_LIMITS.MAX_Z
    )
  );
  const minY = getMinSafeCameraY(x, z, scenario);
  const y = round2(
    clamp(pose.y ?? DEFAULT_CAMERA_POSE.y, minY, CAMERA_LIMITS.MAX_Y)
  );
  const yawDeg = round2(wrapYawDeg(pose.yawDeg ?? DEFAULT_CAMERA_POSE.yawDeg));
  const pitchDeg = round2(
    clamp(
      pose.pitchDeg ?? DEFAULT_CAMERA_POSE.pitchDeg,
      CAMERA_LIMITS.MIN_PITCH_DEG,
      CAMERA_LIMITS.MAX_PITCH_DEG
    )
  );
  return { x, y, z, yawDeg, pitchDeg };
}

export function validateCameraPoseValues(pose: CameraPose): boolean {
  return (
    Number.isFinite(pose.x) &&
    pose.x >= CAMERA_LIMITS.MIN_X &&
    pose.x <= CAMERA_LIMITS.MAX_X &&
    Number.isFinite(pose.y) &&
    pose.y >= CAMERA_LIMITS.MIN_Y &&
    pose.y <= CAMERA_LIMITS.MAX_Y &&
    Number.isFinite(pose.z) &&
    pose.z >= CAMERA_LIMITS.MIN_Z &&
    pose.z <= CAMERA_LIMITS.MAX_Z &&
    Number.isFinite(pose.yawDeg) &&
    pose.yawDeg >= CAMERA_LIMITS.MIN_YAW_DEG &&
    pose.yawDeg <= CAMERA_LIMITS.MAX_YAW_DEG &&
    Number.isFinite(pose.pitchDeg) &&
    pose.pitchDeg >= CAMERA_LIMITS.MIN_PITCH_DEG &&
    pose.pitchDeg <= CAMERA_LIMITS.MAX_PITCH_DEG
  );
}

export function isDefaultCameraPose(pose: CameraPose, eps = 0.02): boolean {
  const dyaw = Math.abs(wrapYawDeg(pose.yawDeg - DEFAULT_CAMERA_POSE.yawDeg));
  return (
    Math.abs(pose.x - DEFAULT_CAMERA_POSE.x) <= eps &&
    Math.abs(pose.y - DEFAULT_CAMERA_POSE.y) <= eps &&
    Math.abs(pose.z - DEFAULT_CAMERA_POSE.z) <= eps &&
    dyaw <= eps &&
    Math.abs(pose.pitchDeg - DEFAULT_CAMERA_POSE.pitchDeg) <= eps
  );
}

export function areCameraPosesEqual(
  a?: CameraPose,
  b?: CameraPose,
  eps = 0.01
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const dyaw = Math.abs(wrapYawDeg(a.yawDeg - b.yawDeg));
  return (
    Math.abs(a.x - b.x) <= eps &&
    Math.abs(a.y - b.y) <= eps &&
    Math.abs(a.z - b.z) <= eps &&
    dyaw <= eps &&
    Math.abs(a.pitchDeg - b.pitchDeg) <= eps
  );
}

export function resolveCameraView(
  camera: CameraPose | undefined,
  scenario: ScenarioId = 'black'
): ResolvedCameraView {
  if (!camera) {
    return {
      pose: clampCameraPose(DEFAULT_CAMERA_POSE, scenario),
      mode: 'default',
    };
  }
  const clamped = clampCameraPose(camera, scenario);
  if (isDefaultCameraPose(clamped)) {
    return {
      pose: { ...DEFAULT_CAMERA_POSE },
      mode: 'default',
    };
  }
  return {
    pose: clamped,
    mode: 'custom',
  };
}
