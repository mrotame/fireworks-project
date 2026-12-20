import { jitterRgb, pickVivid, rand } from '../presets';
import { BurstContext, BurstParams } from './index';

export function burstMine(ctx: BurstContext, p: BurstParams): void {
  const count = ctx.scaleCount(90);
  const thetaMax = 0.38; // ~22 deg half-angle cone
  const dist3D = ctx.computeDist3D(p.cx, p.cy, p.cz);

  ctx.flashes.spawn(
    p.cx,
    p.cy + 1.0,
    p.cz,
    p.primary.r,
    p.primary.g,
    p.primary.b,
    1.8,
    12.0,
    0.2,
    1.2
  );
  ctx.lights.add(
    p.cx,
    p.cy + 2.0,
    p.cz,
    p.primary.r,
    p.primary.g,
    p.primary.b,
    0.009,
    2.4,
    0.45
  );
  ctx.audio?.onSalute(p.pan, dist3D, 0.95);

  const shed = ctx.scaleShedRate(24);
  for (let i = 0; i < count; i++) {
    const phi = rand(0, Math.PI * 2);
    const theta = Math.sqrt(Math.random()) * thetaMax;
    const sinT = Math.sin(theta);
    const dx = sinT * Math.cos(phi);
    const dy = Math.cos(theta);
    const dz = sinT * Math.sin(phi) * 0.6;
    const speed = rand(28, 42);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);

    const idx = ctx.sparks.spawn(
      p.cx + rand(-0.6, 0.6),
      p.cy + 0.3,
      p.cz + rand(-0.4, 0.4),
      dx * speed,
      dy * speed,
      dz * speed,
      rand(1.6, 2.5),
      col.r,
      col.g,
      col.b,
      5,
      rand(0.22, 0.32),
      rand(1.15, 1.55),
      0.95,
      0.062,
      0.075,
      0.38,
      0.95,
      0.8
    );
    ctx.sparks.setFlicker(idx, rand(24, 42), 0.5);
    ctx.sparks.setTrail(idx, shed, 0.55, 0.13, col.r, col.g, col.b, 1, 0.5);
  }
}
