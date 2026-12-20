import { jitterRgb, pickVivid, rand } from '../presets';
import { BurstContext, BurstParams } from './index';

export function burstFallingLeaves(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(145);
  const baseSpeed = rand(18, 24);
  const shed = ctx.scaleShedRate(10);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.14);
    const speed = baseSpeed * rand(0.72, 1.15);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);
    const curveId = p.palette === 'silver' ? 6 : 0;

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed,
      dir.y * speed,
      dir.z * speed,
      rand(3.6, 4.9),
      col.r,
      col.g,
      col.b,
      curveId,
      rand(0.24, 0.34),
      rand(1.15, 1.45),
      0.9,
      0.048,
      0.24,
      1.45,
      0.28,
      2.2
    );
    if (idx >= 0) {
      ctx.sparks.setFlutter(idx, rand(2.5, 5.5), rand(6.0, 12.0));
      ctx.sparks.setTrail(idx, shed, 0.36, 0.09, col.r, col.g, col.b, curveId, 0);
    }
  }
}
