import { getComplementary, jitterRgb, pickVivid, rand } from '../presets';
import { BurstContext, BurstParams } from './index';

const HEART_NORM = 17.0;
const TILT_MAX_RAD = 0.55;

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
    const t = (i / count) * Math.PI * 2;
    const hx = 16.0 * Math.pow(Math.sin(t), 3);
    const hy =
      13.0 * Math.cos(t) -
      5.0 * Math.cos(2 * t) -
      2.0 * Math.cos(3 * t) -
      Math.cos(4 * t);

    ctx.tmpVec
      .set(hx / HEART_NORM, hy / HEART_NORM, rand(-0.025, 0.025))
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
  const ringQuat = frontBiasedOrientation(ctx, 0.48, 0.45);
  const ringCount = ctx.scaleCount(120);
  const ringSpeed = 28.0;

  for (let i = 0; i < ringCount; i++) {
    const t = (i / ringCount) * Math.PI * 2;
    ctx.tmpVec
      .set(Math.cos(t), rand(-0.02, 0.02), Math.sin(t))
      .applyQuaternion(ringQuat);
    const speed = ringSpeed * rand(0.96, 1.04);
    const col = jitterRgb(p.primary, 0.05);
    const rvx = ctx.tmpVec.x * speed;
    const rvy = ctx.tmpVec.y * speed;
    const rvz = ctx.tmpVec.z * speed;
    const rLife = rand(1.75, 2.15);
    const rSize = rand(0.24, 0.31);
    const rBright = rand(1.25, 1.5);
    if (
      !ctx.gpuSparks?.queueSpawn(
        p.cx, p.cy, p.cz, rvx, rvy, rvz, rLife,
        col.r, col.g, col.b, 0, rSize, rBright, 0.95, 0.048,
        0.095, 0.48, 0.62, 0.25, 0, 0
      )
    ) {
      ctx.sparks.spawn(
        p.cx, p.cy, p.cz, rvx, rvy, rvz, rLife,
        col.r, col.g, col.b, 0, rSize, rBright, 0.95, 0.048,
        0.095, 0.48, 0.62, 0.25
      );
    }
  }

  const coreQuat = ctx.randomOrientation();
  const coreCount = ctx.scaleCount(110);
  const coreBase =
    p.palette === 'authentic' ? getComplementary(p.primary) : p.secondary;
  for (let i = 0; i < coreCount; i++) {
    const dir = ctx.fibonacciDirection(i, coreCount, coreQuat, 0.06);
    const speed = 15.0 * rand(0.92, 1.08);
    const col = jitterRgb(coreBase, 0.05);
    const cvx = dir.x * speed;
    const cvy = dir.y * speed;
    const cvz = dir.z * speed;
    const cLife = rand(1.55, 1.95);
    const cSize = rand(0.23, 0.3);
    const cBright = rand(1.3, 1.55);
    if (
      !ctx.gpuSparks?.queueSpawn(
        p.cx, p.cy, p.cz, cvx, cvy, cvz, cLife,
        col.r, col.g, col.b, 0, cSize, cBright, 1.0, 0.042,
        0.11, 0.55, 0.65, 0.3, 0, 0
      )
    ) {
      ctx.sparks.spawn(
        p.cx, p.cy, p.cz, cvx, cvy, cvz, cLife,
        col.r, col.g, col.b, 0, cSize, cBright, 1.0, 0.042,
        0.11, 0.55, 0.65, 0.3
      );
    }
  }
}
