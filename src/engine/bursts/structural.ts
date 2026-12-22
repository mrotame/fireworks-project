import {
  GOLD_WARM,
  SILVER_BRIGHT,
  getComplementary,
  jitterRgb,
  mixRgb,
  pickVivid,
  rand,
} from '../presets';
import { BurstContext, BurstParams } from './index';

export function burstPalm(ctx: BurstContext, p: BurstParams): void {
  const frondCount = 10;
  const baseAngle = rand(0, Math.PI * 2);

  const isMetallicGold = p.palette === 'authentic' || p.palette === 'gold';
  const frondCurve = isMetallicGold ? 1 : p.palette === 'silver' ? 6 : 0;
  const frondBaseColor =
    p.palette === 'authentic'
      ? GOLD_WARM
      : p.palette === 'gold'
        ? mixRgb(GOLD_WARM, p.primary, 0.52)
        : mixRgb(p.primary, GOLD_WARM, 0.08);

  const prevLobeHint = ctx.sparks.spawnLobeHint;
  ctx.sparks.setSpawnLobeHint(1); // Outer golden fronds -> lobe 1
  try {
    for (let f = 0; f < frondCount; f++) {
      const azimuth =
        baseAngle + (f / frondCount) * Math.PI * 2 + rand(-0.14, 0.14);
      const isUpper = f % 2 === 0;
      const elev = isUpper ? rand(0.32, 0.88) : rand(-0.08, 0.35);

      const dirX = Math.cos(elev) * Math.cos(azimuth);
      const dirY = Math.sin(elev) + 0.18;
      const dirZ = Math.cos(elev) * Math.sin(azimuth) * 0.72;
      const len = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ);
      const nx = dirX / len;
      const ny = dirY / len;
      const nz = dirZ / len;

      const frondSpeed = rand(23, 28);
      const col =
        p.palette === 'multicolor'
          ? jitterRgb(pickVivid(), 0.05)
          : jitterRgb(frondBaseColor, 0.05);

      const bundleSize = 6;
      for (let b = 0; b < bundleSize; b++) {
        const isLeader = b === 0;
        const speedMul = isLeader ? 1.0 : rand(0.84, 0.97);
        const coneJitter = isLeader ? 0.01 : 0.048;
        const headCol = isLeader
          ? mixRgb(col, SILVER_BRIGHT, isMetallicGold ? 0.25 : 0.12)
          : col;
        const shedRate = ctx.scaleShedRate(isLeader ? 58 : 30); // Q1=A: dense granular frond trail (no ribbons)

        const sx = p.cx + nx * 0.5;
        const sy = p.cy + ny * 0.5;
        const sz = p.cz + nz * 0.5;
        const idx = ctx.sparks.spawn(
          sx, sy, sz,
          (nx + rand(-coneJitter, coneJitter)) * frondSpeed * speedMul,
          (ny + rand(-coneJitter, coneJitter)) * frondSpeed * speedMul,
          (nz + rand(-coneJitter, coneJitter)) * frondSpeed * speedMul,
          rand(2.15, 2.75),
          headCol.r, headCol.g, headCol.b, frondCurve,
          isLeader ? 0.42 : rand(0.24, 0.34),
          isLeader ? 1.65 : 1.15,
          isLeader ? 1.0 : 0.8,
          0.088,
          0.062, 0.32, 1.18, 0.9
        );
        ctx.sparks.setFlicker(idx, rand(18, 32), 0.5);
        ctx.sparks.setTrail(
          idx,
          shedRate,
          rand(0.75, 1.15),
          isLeader ? 0.2 : 0.14,
          col.r, col.g, col.b, frondCurve, 0.5
        );
      }
    }

    // Small glowing "coconut" crackling center cluster (kept in SparkPool even under GPU-TF
    // for 100% bicolor lighting parity between sandbox and builder — Feature 011, T031)
    ctx.sparks.setSpawnLobeHint(0); // Inner core -> lobe 0
    const coreColor =
      p.palette === 'authentic'
        ? { r: 0.22, g: 1.0, b: 0.5 }
        : p.palette === 'random'
          ? p.secondary
          : getComplementary(p.primary);
    const coreCount = ctx.scaleCount(40);
    for (let c = 0; c < coreCount; c++) {
      const a1 = rand(0, Math.PI * 2);
      const a2 = Math.acos(rand(-1, 1));
      const spd = rand(7.5, 13.5);
      const col = jitterRgb(coreColor, 0.07);
      const mvx = Math.sin(a2) * Math.cos(a1) * spd;
      const mvy = Math.cos(a2) * spd;
      const mvz = Math.sin(a2) * Math.sin(a1) * spd;
      const mLife = rand(1.4, 1.9);
      const mSize = rand(0.22, 0.32);
      const fFreq = rand(30, 52);
      const idx = ctx.sparks.spawn(
        p.cx, p.cy, p.cz, mvx, mvy, mvz, mLife,
        col.r, col.g, col.b, 0, mSize, 1.55, 0.95, 0.045,
        0.14, 0.8, 0.62, 1.5
      );
      ctx.sparks.setFlicker(idx, fFreq, 1.0);
    }
  } finally {
    ctx.sparks.setSpawnLobeHint(prevLobeHint);
  }
}

export function burstPistil(ctx: BurstContext, p: BurstParams): void {
  const quatOuter = ctx.randomOrientation();
  const outerCount = ctx.scaleCount(195);
  const outerSpeed = rand(30, 35);
  const outerShed = ctx.scaleShedRate(24);
  const isClassic = p.palette === 'authentic' || p.palette === 'gold';
  const outerCurve = isClassic ? 5 : p.palette === 'silver' ? 6 : 0;

  const prevLobeHint = ctx.sparks.spawnLobeHint;
  ctx.sparks.setSpawnLobeHint(1); // Outer shell -> lobe 1
  try {
    for (let i = 0; i < outerCount; i++) {
      const dir = ctx.fibonacciDirection(i, outerCount, quatOuter, 0.07);
      const speed = outerSpeed * rand(0.93, 1.07);
      const col =
        p.palette === 'multicolor'
          ? jitterRgb(pickVivid(), 0.05)
          : jitterRgb(p.primary, 0.06);
      const tailCol = isClassic
        ? mixRgb(col, GOLD_WARM, 0.35)
        : mixRgb(col, GOLD_WARM, 0.12);

      const idx = ctx.sparks.spawn(
        p.cx + dir.x * 0.4,
        p.cy + dir.y * 0.4,
        p.cz + dir.z * 0.4,
        dir.x * speed, dir.y * speed, dir.z * speed,
        rand(1.9, 2.35),
        col.r, col.g, col.b, outerCurve,
        rand(0.24, 0.32), rand(1.15, 1.45), 0.95, 0.058,
        0.082, 0.42, 0.78, 0.45
      );
      ctx.sparks.setTrail(idx, outerShed, 0.42, 0.12, tailCol.r, tailCol.g, tailCol.b, outerCurve, 0);
    }

    // Inner complementary pistil core kept in SparkPool even under GPU-TF (115 stars = 0.2% cap)
    // so sandbox and builder share identical bicolor core illumination (Feature 011, T031)
    ctx.sparks.setSpawnLobeHint(0); // Inner core -> lobe 0
    const quatInner = ctx.randomOrientation();
    const innerCount = ctx.scaleCount(115);
    const innerSpeed = rand(13.5, 16.5);

    for (let i = 0; i < innerCount; i++) {
      const dir = ctx.fibonacciDirection(i, innerCount, quatInner, 0.08);
      const speed = innerSpeed * rand(0.9, 1.1);
      const col = jitterRgb(p.secondary, 0.05);
      const ivx = dir.x * speed;
      const ivy = dir.y * speed;
      const ivz = dir.z * speed;
      const iLife = rand(1.5, 1.9);
      const iSize = rand(0.23, 0.31);
      const iBright = rand(1.3, 1.6);

      ctx.sparks.spawn(
        p.cx + dir.x * 0.25, p.cy + dir.y * 0.25, p.cz + dir.z * 0.25,
        ivx, ivy, ivz, iLife,
        col.r, col.g, col.b, 0,
        iSize, iBright, 1.0, 0.042,
        0.11, 0.55, 0.68, 0.5
      );
    }
  } finally {
    ctx.sparks.setSpawnLobeHint(prevLobeHint);
  }
}

export function burstStrobe(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(265);
  const baseSpeed = rand(23, 29);
  const shed = ctx.scaleShedRate(5);

  const silverTint = p.palette === 'authentic' ? 0.25 : 0.08;
  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.15);
    const speed = baseSpeed * rand(0.65, 1.12);
    const starCol =
      p.palette === 'multicolor'
        ? mixRgb(pickVivid(), SILVER_BRIGHT, 0.14)
        : mixRgb(jitterRgb(p.primary, 0.05), SILVER_BRIGHT, silverTint);

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(3.1, 4.35),
      starCol.r, starCol.g, starCol.b, 0,
      rand(0.24, 0.35), rand(1.2, 1.65), 0.95, 0.025,
      0.135, 0.75, 0.48, 1.9
    );
    ctx.sparks.setFlicker(idx, rand(26, 56), 1.0);
    ctx.sparks.setTrail(
      idx, shed, 0.24, 0.08,
      SILVER_BRIGHT.r, SILVER_BRIGHT.g, SILVER_BRIGHT.b, 6, 0
    );
  }
}
