import { jitterRgb, pickVivid, rand, rngNext } from '../presets';
import { BurstContext, BurstParams } from './index';

const HEART_NORM = 17.0;
const HEART_SAMPLES = 256;
const TILT_MAX_RAD = 0.55;

// Precomputed arc-length resampled Heart contour (B14 — zero per-frame allocation)
const HEART_ARC_TABLE_X = new Float32Array(HEART_SAMPLES);
const HEART_ARC_TABLE_Y = new Float32Array(HEART_SAMPLES);

(function buildHeartArcTable() {
  const rawX = new Float32Array(HEART_SAMPLES + 1);
  const rawY = new Float32Array(HEART_SAMPLES + 1);
  const cumLen = new Float32Array(HEART_SAMPLES + 1);

  for (let i = 0; i <= HEART_SAMPLES; i++) {
    const t = (i / HEART_SAMPLES) * Math.PI * 2;
    const x = (16.0 * Math.pow(Math.sin(t), 3)) / HEART_NORM;
    const y =
      (13.0 * Math.cos(t) -
        5.0 * Math.cos(2 * t) -
        2.0 * Math.cos(3 * t) -
        Math.cos(4 * t)) /
      HEART_NORM;
    rawX[i] = x;
    rawY[i] = y;
    if (i > 0) {
      const dx = x - rawX[i - 1];
      const dy = y - rawY[i - 1];
      cumLen[i] = cumLen[i - 1] + Math.sqrt(dx * dx + dy * dy);
    }
  }

  const totalLen = cumLen[HEART_SAMPLES];
  let seg = 0;
  for (let i = 0; i < HEART_SAMPLES; i++) {
    const target = (i / HEART_SAMPLES) * totalLen;
    while (seg < HEART_SAMPLES - 1 && cumLen[seg + 1] < target) seg++;
    const segLen = Math.max(cumLen[seg + 1] - cumLen[seg], 1e-6);
    const alpha = (target - cumLen[seg]) / segLen;
    HEART_ARC_TABLE_X[i] = rawX[seg] + (rawX[seg + 1] - rawX[seg]) * alpha;
    HEART_ARC_TABLE_Y[i] = rawY[seg] + (rawY[seg + 1] - rawY[seg]) * alpha;
  }
})();

export function frontBiasedOrientation(
  ctx: BurstContext,
  maxTiltRad = TILT_MAX_RAD,
  maxRollRad = Math.PI
) {
  ctx.tmpEuler.set(
    rand(-maxTiltRad, maxTiltRad),
    rand(-maxTiltRad, maxTiltRad),
    rand(-maxRollRad, maxRollRad)
  );
  return ctx.tmpQuat.setFromEuler(ctx.tmpEuler);
}

export function burstRing(ctx: BurstContext, p: BurstParams): void {
  const quat = frontBiasedOrientation(ctx, TILT_MAX_RAD, Math.PI);
  const count = ctx.scaleCount(135);
  const baseSpeed = rand(26, 30);
  const shed = ctx.scaleShedRate(8);

  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    ctx.tmpVec
      .set(Math.cos(t), Math.sin(t), rand(-0.02, 0.02))
      .applyQuaternion(quat);
    const speed = baseSpeed * rand(0.96, 1.04);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.05);

    const idx = ctx.sparks.spawn(
      p.cx + ctx.tmpVec.x * 0.35,
      p.cy + ctx.tmpVec.y * 0.35,
      p.cz + ctx.tmpVec.z * 0.35,
      ctx.tmpVec.x * speed,
      ctx.tmpVec.y * speed,
      ctx.tmpVec.z * speed,
      rand(1.6, 2.05),
      col.r,
      col.g,
      col.b,
      0,
      rand(0.25, 0.33),
      rand(1.25, 1.5),
      0.95,
      0.048,
      0.095,
      0.48,
      0.65,
      0.25
    );
    ctx.sparks.setTrail(idx, shed, 0.26, 0.09, col.r, col.g, col.b, 0, 0);
  }
}

export function burstHeart(ctx: BurstContext, p: BurstParams): void {
  const quat = frontBiasedOrientation(ctx, TILT_MAX_RAD, 0.22);
  const count = ctx.scaleCount(110);
  const baseSpeed = rand(26, 31);
  const shed = ctx.scaleShedRate(8);

  for (let i = 0; i < count; i++) {
    const fIdx = (i / count) * HEART_SAMPLES;
    const i0 = Math.floor(fIdx) % HEART_SAMPLES;
    const i1 = (i0 + 1) % HEART_SAMPLES;
    const frac = fIdx - Math.floor(fIdx);
    const hx = HEART_ARC_TABLE_X[i0] + (HEART_ARC_TABLE_X[i1] - HEART_ARC_TABLE_X[i0]) * frac;
    const hy = HEART_ARC_TABLE_Y[i0] + (HEART_ARC_TABLE_Y[i1] - HEART_ARC_TABLE_Y[i0]) * frac;

    ctx.tmpVec
      .set(hx, hy, rand(-0.025, 0.025))
      .applyQuaternion(quat);
    const speed = baseSpeed * rand(0.965, 1.035);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.04);

    const idx = ctx.sparks.spawn(
      p.cx + ctx.tmpVec.x * 0.35,
      p.cy + ctx.tmpVec.y * 0.35,
      p.cz + ctx.tmpVec.z * 0.35,
      ctx.tmpVec.x * speed,
      ctx.tmpVec.y * speed,
      ctx.tmpVec.z * speed,
      rand(1.65, 2.15),
      col.r,
      col.g,
      col.b,
      0,
      rand(0.26, 0.34),
      rand(1.25, 1.55),
      0.95,
      0.046,
      0.095,
      0.48,
      0.58,
      0.25
    );
    ctx.sparks.setTrail(idx, shed, 0.26, 0.09, col.r, col.g, col.b, 0, 0);
  }
}

export function burstSaturn(ctx: BurstContext, p: BurstParams): void {
  // Guarantee readable ring tilt (>= 0.28 rad so ring never appears edge-on — B17)
  const tiltSign = rngNext() < 0.5 ? -1 : 1;
  ctx.tmpEuler.set(
    tiltSign * rand(0.28, 0.54),
    rand(-0.42, 0.42),
    rand(-0.45, 0.45)
  );
  const ringQuat = ctx.tmpQuat.setFromEuler(ctx.tmpEuler);
  const ringCount = ctx.scaleCount(120);
  const ringSpeed = 28.0;
  const ringShed = ctx.scaleShedRate(10);

  const prevLobeHint = ctx.sparks.spawnLobeHint;
  ctx.sparks.setSpawnLobeHint(1); // Tilted Saturn ring -> lobe 1
  try {
    for (let i = 0; i < ringCount; i++) {
      const t = (i / ringCount) * Math.PI * 2;
      ctx.tmpVec
        .set(Math.cos(t), rand(-0.02, 0.02), Math.sin(t))
        .applyQuaternion(ringQuat);
      const speed = ringSpeed * rand(0.96, 1.04);
      const col =
        p.palette === 'multicolor'
          ? jitterRgb(pickVivid(), 0.05)
          : jitterRgb(p.primary, 0.05);
      const idx = ctx.sparks.spawn(
        p.cx, p.cy, p.cz,
        ctx.tmpVec.x * speed, ctx.tmpVec.y * speed, ctx.tmpVec.z * speed,
        rand(1.75, 2.15),
        col.r, col.g, col.b, 0,
        rand(0.24, 0.31), rand(1.25, 1.5), 0.95, 0.048,
        0.095, 0.48, 0.62, 0.25
      );
      ctx.sparks.setTrail(idx, ringShed, 0.26, 0.085, col.r, col.g, col.b, 0, 0);
    }

    ctx.sparks.setSpawnLobeHint(0); // Sapphire inner sphere -> lobe 0
    const coreQuat = ctx.randomOrientation();
    const coreCount = ctx.scaleCount(110);
    const coreShed = ctx.scaleShedRate(8);
    // Use p.secondary directly so authentic Saturn keeps its sapphire blue core (B3)
    const coreBase = p.secondary;
    for (let i = 0; i < coreCount; i++) {
      const dir = ctx.fibonacciDirection(i, coreCount, coreQuat, 0.06);
      const speed = 15.0 * rand(0.92, 1.08);
      const col = jitterRgb(coreBase, 0.05);
      const idx = ctx.sparks.spawn(
        p.cx, p.cy, p.cz,
        dir.x * speed, dir.y * speed, dir.z * speed,
        rand(1.55, 1.95),
        col.r, col.g, col.b, 0,
        rand(0.23, 0.3), rand(1.3, 1.55), 1.0, 0.042,
        0.11, 0.55, 0.65, 0.3
      );
      ctx.sparks.setTrail(idx, coreShed, 0.22, 0.08, col.r, col.g, col.b, 0, 0);
    }
  } finally {
    ctx.sparks.setSpawnLobeHint(prevLobeHint);
  }
}
