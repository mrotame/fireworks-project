import { jitterRgb, pickVivid, rand, rngNext } from '../presets';
import { BurstContext, BurstParams } from './index';

export function burstMine(ctx: BurstContext, p: BurstParams): void {
  const count = ctx.scaleCount(90);
  const thetaMax = 0.38; // ~22 deg half-angle cone
  const dist3D = ctx.computeDist3D(p.cx, p.cy, p.cz);
  const s = ctx.sparks.spawnSpatialScale;
  const falloffDiv = s !== 1.0 ? Math.min(Math.pow(s, 1.4), 22.0) : 1.0;

  ctx.flashes.spawn(
    p.cx,
    p.cy + 1.0 * s,
    p.cz,
    p.primary.r,
    p.primary.g,
    p.primary.b,
    1.8 * s,
    12.0 * s,
    0.2,
    1.2
  );
  ctx.burstLighting?.markGroundEffect(ctx.sparks.spawnBurstGroupId);

  // Surface ground effect: intense low water/foam/sand/smoke light, strictly zero high-cloud bleed (FR-005, FR-007)
  ctx.lights.add(
    p.cx,
    p.cy + 2.0 * s,
    p.cz,
    p.primary.r,
    p.primary.g,
    p.primary.b,
    0.009 / falloffDiv,
    1.68,
    0.45,
    {
      cloudGain: 0.0,
      areaRadius: 3.5 * s,
      hazeGain: 0.35,
      priority: 2,
    }
  );
  if (ctx.audio?.onMineLaunch) {
    ctx.audio.onMineLaunch(p.pan, dist3D, 1.0);
  } else {
    ctx.audio?.onSalute(p.pan, dist3D, 0.95);
  }

  const shed = ctx.scaleShedRate(26);
  for (let i = 0; i < count; i++) {
    const phi = rand(0, Math.PI * 2);
    const theta = Math.sqrt(rngNext()) * thetaMax;
    const sinT = Math.sin(theta);
    const dx = sinT * Math.cos(phi);
    const dy = Math.cos(theta);
    const dz = sinT * Math.sin(phi) * 0.6;
    const speed = rand(40, 58);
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
      rand(1.85, 2.75),
      col.r,
      col.g,
      col.b,
      5,
      rand(0.24, 0.34),
      rand(1.25, 1.65),
      0.95,
      0.068,
      0.062,
      0.28,
      0.78,
      0.8
    );
    ctx.sparks.setFlicker(idx, rand(24, 42), 0.5);
    ctx.sparks.setTrail(idx, shed, 0.55, 0.13, col.r, col.g, col.b, 1, 0.5);
  }
}
