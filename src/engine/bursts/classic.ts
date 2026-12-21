import {
  GOLD_CHAMPAGNE,
  GOLD_CHARCOAL,
  GOLD_WARM,
  SILVER_BRIGHT,
  jitterRgb,
  mixRgb,
  pickVivid,
  rand,
  rngNext,
} from '../presets';
import { BurstContext, BurstParams } from './index';

export function burstPeony(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(240);
  const baseSpeed = rand(27, 32);
  const shiftTips = p.palette === 'authentic' && rngNext() < 0.45;
  const shed = ctx.scaleShedRate(4);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.07);
    const speed = baseSpeed * rand(0.92, 1.08);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed,
      dir.y * speed,
      dir.z * speed,
      rand(1.45, 1.95),
      col.r,
      col.g,
      col.b,
      shiftTips ? 4 : 0,
      rand(0.24, 0.34),
      rand(1.1, 1.45),
      0.95,
      0.044,
      0.095,
      0.48,
      0.72,
      0.45
    );
    ctx.sparks.setTrail(idx, shed, 0.16, 0.08, col.r, col.g, col.b, 0, 0);
  }
}

export function burstChrysanthemum(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(195);
  const baseSpeed = rand(30, 35);
  const shed = ctx.scaleShedRate(36);
  const isClassicWarm = p.palette === 'authentic' || p.palette === 'gold';
  const headCurve = isClassicWarm ? 5 : p.palette === 'silver' ? 6 : 0;
  const tailCurve = isClassicWarm ? 1 : p.palette === 'silver' ? 6 : 0;

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.065);
    const speed = baseSpeed * rand(0.91, 1.09);
    const tipCol =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);
    const tailCol = isClassicWarm
      ? mixRgb(GOLD_WARM, tipCol, 0.28)
      : mixRgb(tipCol, GOLD_WARM, 0.22);

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed,
      dir.y * speed,
      dir.z * speed,
      rand(1.85, 2.35),
      tipCol.r,
      tipCol.g,
      tipCol.b,
      headCurve,
      rand(0.23, 0.32),
      rand(1.15, 1.45),
      0.95,
      0.068,
      0.075,
      0.42,
      0.85,
      0.55
    );
    ctx.sparks.setTrail(idx, shed, 0.58, 0.14, tailCol.r, tailCol.g, tailCol.b, tailCurve, 0);
  }
}

export function burstWillow(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(155);
  const baseSpeed = rand(21, 26);
  const shed = ctx.scaleShedRate(30); // Q1=A: dense granular charcoal trail (no ribbons)

  const isMetallicGold = p.palette === 'authentic' || p.palette === 'gold';
  const curveId = isMetallicGold ? 1 : p.palette === 'silver' ? 6 : 0;
  const willowBase =
    p.palette === 'authentic'
      ? GOLD_CHARCOAL
      : p.palette === 'gold'
        ? mixRgb(GOLD_CHARCOAL, p.primary, 0.55)
        : mixRgb(p.primary, GOLD_CHARCOAL, 0.08);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.11);
    dir.y = dir.y * 0.92 + 0.16;
    dir.normalize();

    const speed = baseSpeed * rand(0.84, 1.14);
    const headCol =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(willowBase, 0.05);
    const emberCol = isMetallicGold
      ? mixRgb(headCol, { r: 0.95, g: 0.42, b: 0.08 }, 0.45)
      : mixRgb(headCol, GOLD_CHARCOAL, 0.12);

    const sx = p.cx + dir.x * 0.4;
    const sy = p.cy + dir.y * 0.4;
    const sz = p.cz + dir.z * 0.4;
    const idx = ctx.sparks.spawn(
      sx, sy, sz,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(3.5, 4.6),
      headCol.r, headCol.g, headCol.b, curveId,
      rand(0.21, 0.29), rand(0.95, 1.25), 0.65, 0.085,
      0.056, 0.34, 1.05, 1.1
    );
    // Q2=A: Willow is dark amber charcoal without crystalline glitter (distinct from Kamuro)
    ctx.sparks.setTrail(idx, shed, 0.92, 0.13, emberCol.r, emberCol.g, emberCol.b, curveId, 0);
  }
}

export function burstBrocade(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(230);
  const baseSpeed = rand(28, 34);
  const shed = ctx.scaleShedRate(34);

  const isMetallicGold = p.palette === 'authentic' || p.palette === 'gold';
  const curveId = isMetallicGold ? 3 : p.palette === 'silver' ? 6 : 0;
  const brocadeMain =
    p.palette === 'authentic'
      ? GOLD_CHAMPAGNE
      : p.palette === 'gold'
        ? mixRgb(GOLD_CHAMPAGNE, p.primary, 0.45)
        : mixRgb(p.primary, GOLD_CHAMPAGNE, 0.08);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.09);
    dir.y = dir.y * 0.88 + 0.12;
    dir.normalize();

    const speed = baseSpeed * rand(0.82, 1.12);
    const starCol =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(brocadeMain, 0.05);
    const laceCol = isMetallicGold
      ? mixRgb(GOLD_WARM, starCol, 0.3)
      : mixRgb(starCol, GOLD_CHAMPAGNE, 0.12);

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(2.9, 3.85),
      starCol.r, starCol.g, starCol.b, curveId,
      rand(0.22, 0.31), rand(1.15, 1.5), 0.9, 0.08,
      0.086, 0.44, 0.88, 1.35
    );
    ctx.sparks.setFlicker(idx, rand(22, 42), 0.5);
    ctx.sparks.setTrail(idx, shed, 0.88, 0.135, laceCol.r, laceCol.g, laceCol.b, curveId, 0.5);
  }
}

export function burstKamuro(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(280);
  const baseSpeed = rand(33, 40);
  const shed = ctx.scaleShedRate(40); // Q1=A: dense molten champagne-silver trail (no ribbons)

  const isMetallicGold = p.palette === 'authentic' || p.palette === 'gold';
  const curveId = isMetallicGold ? 3 : p.palette === 'silver' ? 6 : 0;
  const kamuroBase =
    p.palette === 'authentic'
      ? GOLD_CHAMPAGNE
      : p.palette === 'gold'
        ? mixRgb(GOLD_CHAMPAGNE, p.primary, 0.42)
        : mixRgb(p.primary, GOLD_CHAMPAGNE, 0.08);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.08);
    const speed = baseSpeed * rand(0.84, 1.12);
    const starCol =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(kamuroBase, 0.05);
    const hairCol = isMetallicGold
      ? mixRgb(SILVER_BRIGHT, starCol, 0.55)
      : mixRgb(starCol, SILVER_BRIGHT, 0.12);
    const headCol = isMetallicGold
      ? mixRgb(starCol, SILVER_BRIGHT, 0.35)
      : mixRgb(starCol, SILVER_BRIGHT, 0.1);

    const sx = p.cx + dir.x * 0.4;
    const sy = p.cy + dir.y * 0.4;
    const sz = p.cz + dir.z * 0.4;
    const idx = ctx.sparks.spawn(
      sx, sy, sz,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(3.5, 4.7),
      headCol.r, headCol.g, headCol.b, curveId,
      rand(0.24, 0.34), rand(1.25, 1.6), 0.98, 0.095,
      0.125, 0.54, 0.72, 1.55
    );
    ctx.sparks.setFlicker(idx, rand(24, 46), 0.5);
    ctx.sparks.setTrail(idx, shed, 1.08, 0.145, hairCol.r, hairCol.g, hairCol.b, curveId, 0.5);
  }
}
