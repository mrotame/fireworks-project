import {
  GOLD_CHAMPAGNE,
  GOLD_CHARCOAL,
  GOLD_WARM,
  SILVER_BRIGHT,
  jitterRgb,
  mixRgb,
  pickVivid,
  rand,
} from '../presets';
import { BurstContext, BurstParams } from './index';

export function burstPeony(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(240);
  const baseSpeed = rand(27, 32);
  const shiftTips = p.palette === 'authentic' && Math.random() < 0.45;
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
      shiftTips ? 4 : 5,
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

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.065);
    const speed = baseSpeed * rand(0.91, 1.09);
    const tipCol =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);
    const tailCol = mixRgb(GOLD_WARM, tipCol, 0.28);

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
      5,
      rand(0.23, 0.32),
      rand(1.15, 1.45),
      0.95,
      0.068,
      0.075,
      0.42,
      0.85,
      0.55
    );
    ctx.sparks.setTrail(idx, shed, 0.58, 0.14, tailCol.r, tailCol.g, tailCol.b, 1, 0);
  }
}

export function burstWillow(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(155);
  const baseSpeed = rand(21, 26);
  const shed = ctx.scaleShedRate(10); // M4: reduced from 30 with continuous ribbons

  const willowBase =
    p.palette === 'authentic'
      ? GOLD_CHARCOAL
      : p.palette === 'multicolor'
        ? GOLD_WARM
        : mixRgb(GOLD_CHARCOAL, p.primary, 0.55);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.11);
    dir.y = dir.y * 0.92 + 0.16;
    dir.normalize();

    const speed = baseSpeed * rand(0.84, 1.14);
    const headCol =
      p.palette === 'multicolor'
        ? mixRgb(GOLD_WARM, pickVivid(), 0.45)
        : jitterRgb(willowBase, 0.06);
    const emberCol = mixRgb(headCol, { r: 0.95, g: 0.42, b: 0.08 }, 0.45);

    const sx = p.cx + dir.x * 0.4;
    const sy = p.cy + dir.y * 0.4;
    const sz = p.cz + dir.z * 0.4;
    const idx = ctx.sparks.spawn(
      sx, sy, sz,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(3.3, 4.4),
      headCol.r, headCol.g, headCol.b, 1,
      rand(0.21, 0.29), rand(0.95, 1.25), 0.72, 0.085,
      0.056, 0.34, 1.05, 1.1
    );
    ctx.sparks.setTrail(idx, shed, 0.92, 0.13, emberCol.r, emberCol.g, emberCol.b, 1, 0.5);
    if (idx >= 0 && ctx.ribbons) {
      const rId = ctx.ribbons.allocate(sx, sy, sz, headCol.r, headCol.g, headCol.b, 0.22, 1);
      ctx.sparks.setRibbon(idx, rId);
    }
  }
}

export function burstBrocade(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(230);
  const baseSpeed = rand(28, 34);
  const shed = ctx.scaleShedRate(34);

  const brocadeMain =
    p.palette === 'authentic' || p.palette === 'multicolor'
      ? GOLD_CHAMPAGNE
      : mixRgb(GOLD_CHAMPAGNE, p.primary, 0.45);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.09);
    dir.y = dir.y * 0.88 + 0.12;
    dir.normalize();

    const speed = baseSpeed * rand(0.82, 1.12);
    const starCol =
      p.palette === 'multicolor'
        ? mixRgb(GOLD_CHAMPAGNE, pickVivid(), 0.35)
        : jitterRgb(brocadeMain, 0.06);
    const laceCol = mixRgb(GOLD_WARM, starCol, 0.3);

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(2.9, 3.85),
      starCol.r, starCol.g, starCol.b, 3,
      rand(0.22, 0.31), rand(1.15, 1.5), 0.9, 0.08,
      0.086, 0.44, 0.88, 1.35
    );
    ctx.sparks.setFlicker(idx, rand(22, 42), 0.5);
    ctx.sparks.setTrail(idx, shed, 0.88, 0.135, laceCol.r, laceCol.g, laceCol.b, 3, 0.5);
  }
}

export function burstKamuro(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(265);
  const baseSpeed = rand(32, 38);
  const shed = ctx.scaleShedRate(14); // M4: reduced from 40 with continuous ribbons

  const kamuroGold =
    p.palette === 'authentic' || p.palette === 'multicolor'
      ? GOLD_WARM
      : mixRgb(GOLD_WARM, p.primary, 0.42);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.08);
    const speed = baseSpeed * rand(0.84, 1.12);
    const starCol =
      p.palette === 'multicolor'
        ? mixRgb(GOLD_WARM, pickVivid(), 0.32)
        : jitterRgb(kamuroGold, 0.05);
    const hairCol = mixRgb(GOLD_CHAMPAGNE, starCol, 0.35);
    const headCol = mixRgb(starCol, SILVER_BRIGHT, 0.2);

    const sx = p.cx + dir.x * 0.4;
    const sy = p.cy + dir.y * 0.4;
    const sz = p.cz + dir.z * 0.4;
    const idx = ctx.sparks.spawn(
      sx, sy, sz,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(3.5, 4.7),
      headCol.r, headCol.g, headCol.b, 1,
      rand(0.24, 0.34), rand(1.2, 1.55), 0.95, 0.095,
      0.118, 0.52, 0.72, 1.55
    );
    ctx.sparks.setFlicker(idx, rand(24, 46), 0.5);
    ctx.sparks.setTrail(idx, shed, 1.08, 0.145, hairCol.r, hairCol.g, hairCol.b, 3, 0.5);
    if (idx >= 0 && ctx.ribbons) {
      const rId = ctx.ribbons.allocate(sx, sy, sz, headCol.r, headCol.g, headCol.b, 0.22, 3);
      ctx.sparks.setRibbon(idx, rId);
    }
  }
}
