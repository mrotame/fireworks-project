import { RGB } from '../../types';
import { jitterRgb, pick, pickVivid, rand } from '../presets';
import { BurstContext, BurstParams } from './index';

const WARM_LEAF_PALETTE: readonly RGB[] = [
  { r: 1.0, g: 0.42, b: 0.14 }, // Amber orange
  { r: 1.0, g: 0.72, b: 0.24 }, // Warm gold
  { r: 1.0, g: 0.18, b: 0.28 }, // Coral red
  { r: 0.32, g: 1.0, b: 0.42 }, // Lime green
  { r: 1.0, g: 0.28, b: 0.62 }, // Rose pink
];

export function burstFallingLeaves(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(145);
  const baseSpeed = rand(26, 33);
  const shed = ctx.scaleShedRate(12);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.14);
    const speed = baseSpeed * rand(0.75, 1.15);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : p.palette === 'authentic'
          ? jitterRgb(pick(WARM_LEAF_PALETTE), 0.05)
          : jitterRgb(p.primary, 0.06);
    const curveId = p.palette === 'silver' ? 6 : 0;

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed,
      dir.y * speed,
      dir.z * speed,
      rand(3.8, 5.1),
      col.r,
      col.g,
      col.b,
      curveId,
      rand(0.26, 0.36),
      rand(1.45, 1.8),
      0.95,
      0.05,
      0.145,
      0.92,
      0.42,
      2.2
    );
    if (idx >= 0) {
      ctx.sparks.setFlutter(idx, rand(3.5, 7.0), rand(5.5, 9.5));
      ctx.sparks.setTrail(idx, shed, 0.42, 0.1, col.r, col.g, col.b, curveId, 0);
    }
  }
}
