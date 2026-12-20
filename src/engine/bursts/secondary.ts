import {
  GOLD_CHAMPAGNE,
  GOLD_WARM,
  getComplementary,
  jitterRgb,
  mixRgb,
  pickVivid,
  rand,
} from '../presets';
import {
  BEHAVIOR_CRACKLE,
  BEHAVIOR_CROSSETTE,
  BEHAVIOR_MULTIBREAK,
  BEHAVIOR_TIMERAIN,
} from '../pools/SparkPool';
import { BurstContext, BurstParams } from './index';

export function burstCrossette(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const parentCount = 16;
  const baseSpeed = rand(24, 28);
  const shed = ctx.scaleShedRate(42);

  for (let i = 0; i < parentCount; i++) {
    const dir = ctx.fibonacciDirection(i, parentCount, quat, 0.08);
    const speed = baseSpeed * rand(0.92, 1.08);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);
    const tailCol = mixRgb(col, GOLD_WARM, 0.35);

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(0.56, 0.68),
      col.r, col.g, col.b, 0,
      0.38, 1.55, 1.0, 0.07,
      0.068, 0.35, 0.72, 0.25
    );
    ctx.sparks.setTrail(idx, shed, 0.42, 0.15, tailCol.r, tailCol.g, tailCol.b, 5, 0);
    ctx.sparks.setBehavior(idx, BEHAVIOR_CROSSETTE, rand(0.46, 0.56));
    ctx.sparks.setPan(idx, p.pan);
  }
}

/** Zero-GC crossette split using BurstContext scratch vectors (resolves D12) */
export function triggerCrossetteSplit(ctx: BurstContext, index: number): void {
  const sp = ctx.sparks;
  const x = sp.px[index];
  const y = sp.py[index];
  const z = sp.pz[index];
  const pvx = sp.vx[index];
  const pvy = sp.vy[index];
  const pvz = sp.vz[index];
  const cr = sp.cr[index];
  const cg = sp.cg[index];
  const cb = sp.cb[index];
  const pan = sp.panAttr[index];

  ctx.flashes.spawn(x, y, z, cr, cg, cb, 0.8, 5.2, 0.14, 0.72);
  ctx.audio?.onCrossetteSnap(pan, ctx.computeDist3D(x, y, z));

  const roll = rand(0, Math.PI * 0.5);
  const tiltX = rand(-0.38, 0.38);
  const tiltY = rand(-0.38, 0.38);

  const ax1 = ctx.tmpAx1;
  const ax2 = ctx.tmpAx2;
  ax1.set(Math.cos(roll), Math.sin(roll), tiltX).normalize();
  ax2.set(-Math.sin(roll), Math.cos(roll), tiltY);
  ax2.addScaledVector(ax1, -ax2.dot(ax1)).normalize();

  const splitSpeed = rand(14.5, 18.0);
  const shed = ctx.scaleShedRate(30);

  for (let d = 0; d < 4; d++) {
    const sign = d % 2 === 0 ? 1 : -1;
    const baseAxis = d < 2 ? ax1 : ax2;
    const dx = baseAxis.x * sign;
    const dy = baseAxis.y * sign;
    const dz = baseAxis.z * sign;

    const jR = Math.min(1, Math.max(0.03, cr + rand(-0.05, 0.05)));
    const jG = Math.min(1, Math.max(0.03, cg + rand(-0.05, 0.05)));
    const jB = Math.min(1, Math.max(0.03, cb + rand(-0.05, 0.05)));
    const tR = jR + (GOLD_CHAMPAGNE.r - jR) * 0.3;
    const tG = jG + (GOLD_CHAMPAGNE.g - jG) * 0.3;
    const tB = jB + (GOLD_CHAMPAGNE.b - jB) * 0.3;

    const idx = sp.spawn(
      x, y, z,
      pvx * 0.38 + dx * splitSpeed,
      pvy * 0.38 + dy * splitSpeed,
      pvz * 0.38 + dz * splitSpeed,
      rand(1.15, 1.55),
      jR, jG, jB, 5,
      rand(0.24, 0.31), 1.35, 0.95, 0.068,
      0.09, 0.45, 0.8, 0.4
    );
    sp.setTrail(idx, shed, 0.42, 0.12, tR, tG, tB, 3, 0);
  }
}

export function burstCrackling(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(105);
  const baseSpeed = rand(25, 31);
  const shed = ctx.scaleShedRate(24);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.1);
    const speed = baseSpeed * rand(0.86, 1.14);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);
    const tailCol = mixRgb(GOLD_WARM, col, 0.4);
    const trigger = rand(0.75, 1.3);

    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      trigger + 0.08,
      col.r, col.g, col.b, 3,
      rand(0.24, 0.32), 1.3, 0.9, 0.06,
      0.088, 0.45, 0.8, 0.7
    );
    ctx.sparks.setTrail(idx, shed, 0.38, 0.12, tailCol.r, tailCol.g, tailCol.b, 5, 0);
    ctx.sparks.setBehavior(idx, BEHAVIOR_CRACKLE, trigger);
    ctx.sparks.setPan(idx, p.pan);
  }
}

export function triggerCrackleBurst(ctx: BurstContext, index: number): void {
  const sp = ctx.sparks;
  const x = sp.px[index];
  const y = sp.py[index];
  const z = sp.pz[index];
  const pvx = sp.vx[index];
  const pvy = sp.vy[index];
  const pvz = sp.vz[index];
  const pan = sp.panAttr[index];

  ctx.audio?.onCracklePop(pan, ctx.computeDist3D(x, y, z));

  // Blazing white-gold micro-pop core flash
  sp.spawn(
    x, y, z,
    pvx * 0.1, pvy * 0.1, pvz * 0.1,
    0.08,
    1.0, 0.94, 0.75, 7,
    0.52, 1.9, 1.0, 0.01,
    0.2, 2.0, 0.1, 0
  );

  // 7-9 chaotic darting titanium dragon-egg micro-sparks
  const microCount = 7 + Math.floor(Math.random() * 3);
  for (let m = 0; m < microCount; m++) {
    const a1 = rand(0, Math.PI * 2);
    const a2 = Math.acos(rand(-1, 1));
    const spd = rand(8.5, 16.5);
    const mvx = pvx * 0.22 + Math.sin(a2) * Math.cos(a1) * spd;
    const mvy = pvy * 0.22 + Math.cos(a2) * spd;
    const mvz = pvz * 0.22 + Math.sin(a2) * Math.sin(a1) * spd;
    const mLife = rand(0.18, 0.36);
    const mSize = rand(0.13, 0.2);
    const mBright = rand(1.3, 1.85);

    if (ctx.stateless) {
      ctx.stateless.spawn(
        x, y, z, mvx, mvy, mvz,
        mLife, 2.4, 0.5, mSize, mBright, 0.042, 7,
        1.0, 0.91, 0.64
      );
    } else {
      const idx = sp.spawn(
        x, y, z, mvx, mvy, mvz,
        mLife,
        1.0, 0.91, 0.64, 7,
        mSize, mBright, 1.0, 0.042,
        0.22, 1.8, 0.5, 4.5
      );
      sp.setFlicker(idx, rand(45, 75), 0.5);
    }
  }
}

export function burstMultiBreak(ctx: BurstContext, p: BurstParams): void {
  const remaining = p.breaksRemaining ?? (Math.random() < 0.5 ? 2 : 3);
  const count = ctx.scaleCount(remaining === 1 ? 190 : 145);
  const baseSpeed = remaining === 1 ? rand(28, 33) : rand(21, 26);
  const quat = ctx.randomOrientation();
  const colBase = remaining === 1 ? p.secondary : p.primary;
  const shed = ctx.scaleShedRate(remaining === 1 ? 28 : 16);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.08);
    const speed = baseSpeed * rand(0.92, 1.08);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(colBase, 0.06);
    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.35,
      p.cy + dir.y * 0.35,
      p.cz + dir.z * 0.35,
      dir.x * speed,
      dir.y * speed,
      dir.z * speed,
      remaining === 1 ? rand(1.8, 2.2) : rand(1.25, 1.65),
      col.r, col.g, col.b,
      remaining === 1 ? 2 : 5,
      rand(0.24, 0.33),
      remaining === 1 ? 1.55 : 1.3,
      0.95,
      0.052,
      0.088, 0.44, 0.78, 0.5
    );
    ctx.sparks.setTrail(idx, shed, 0.45, 0.12, col.r, col.g, col.b, 1, 0);
  }

  if (remaining > 1) {
    const carrier = ctx.sparks.spawn(
      p.cx, p.cy, p.cz,
      rand(-1.8, 1.8), 10.5, rand(-1.0, 1.0),
      0.60,
      1.0, 0.85, 0.55, 2,
      0.34, 1.5, 1.0, 0.055,
      0.02, 0.15, 0.35, 0.2
    );
    ctx.sparks.setTrail(carrier, 60, 0.28, 0.14, 1.0, 0.8, 0.45, 1, 0.5);
    ctx.sparks.setBehavior(carrier, BEHAVIOR_MULTIBREAK, 0.52, remaining - 1);
    ctx.sparks.setPan(carrier, p.pan);
  } else {
    const dist3D = ctx.computeDist3D(p.cx, p.cy, p.cz);
    ctx.flashes.spawn(p.cx, p.cy, p.cz, 1.0, 0.95, 0.88, 2.8, 22.0, 0.24, 1.5);
    ctx.audio?.onSalute(p.pan, dist3D, p.boomWeight);
  }
}

export function triggerNextMultiBreak(ctx: BurstContext, i: number): void {
  const sp = ctx.sparks;
  const x = sp.px[i];
  const y = sp.py[i];
  const z = sp.pz[i];
  const nextRem = sp.popsRemaining[i];
  const pan = sp.panAttr[i];
  const dist3D = ctx.computeDist3D(x, y, z);
  const prim = pickVivid();
  const sec = nextRem === 1 ? { r: 0.96, g: 0.96, b: 1.0 } : getComplementary(prim);

  ctx.flashes.spawn(x, y, z, prim.r, prim.g, prim.b, 2.0, 15.0, 0.2, 1.15);
  ctx.lights.add(x, y, z, prim.r, prim.g, prim.b, 0.007, 2.2, 0.35);
  if (nextRem > 1) ctx.audio?.onBurst(pan, dist3D, 0.95, 'multibreak');

  burstMultiBreak(ctx, {
    cx: x, cy: y, cz: z,
    primary: prim, secondary: sec,
    palette: 'authentic', pan, boomWeight: 1.15,
    breaksRemaining: nextRem,
  });
}

export function burstTimeRain(ctx: BurstContext, p: BurstParams): void {
  const quat = ctx.randomOrientation();
  const count = ctx.scaleCount(95);
  const baseSpeed = rand(23, 29);
  const shed = ctx.scaleShedRate(22);

  for (let i = 0; i < count; i++) {
    const dir = ctx.fibonacciDirection(i, count, quat, 0.1);
    const speed = baseSpeed * rand(0.85, 1.12);
    const col =
      p.palette === 'multicolor'
        ? jitterRgb(pickVivid(), 0.05)
        : jitterRgb(p.primary, 0.06);
    const idx = ctx.sparks.spawn(
      p.cx + dir.x * 0.4,
      p.cy + dir.y * 0.4,
      p.cz + dir.z * 0.4,
      dir.x * speed, dir.y * speed, dir.z * speed,
      rand(2.6, 3.4),
      col.r, col.g, col.b, 1,
      rand(0.22, 0.30), 1.25, 0.9, 0.062,
      0.08, 0.42, 0.88, 0.65
    );
    ctx.sparks.setTrail(idx, shed, 0.42, 0.12, col.r, col.g, col.b, 1, 0);
    ctx.sparks.setBehavior(
      idx,
      BEHAVIOR_TIMERAIN,
      rand(0.65, 1.05),
      Math.random() < 0.5 ? 3 : 4
    );
    ctx.sparks.setPan(idx, p.pan);
  }
}

export function triggerTimeRainPop(ctx: BurstContext, i: number): void {
  const sp = ctx.sparks;
  const x = sp.px[i];
  const y = sp.py[i];
  const z = sp.pz[i];
  ctx.audio?.onCracklePop(sp.panAttr[i], ctx.computeDist3D(x, y, z));

  for (let m = 0; m < 6; m++) {
    const a1 = rand(0, Math.PI * 2);
    const a2 = Math.acos(rand(-1, 1));
    const spd = rand(7.5, 14.0);
    const vx = Math.sin(a2) * Math.cos(a1) * spd;
    const vy = Math.cos(a2) * spd;
    const vz = Math.sin(a2) * Math.sin(a1) * spd;
    if (ctx.stateless) {
      ctx.stateless.spawn(
        x, y, z, vx, vy, vz,
        0.28, 2.4, 0.48, 0.16, 1.6, 0.04, 7,
        1.0, 0.92, 0.66
      );
    } else {
      ctx.sparks.spawn(
        x, y, z, vx, vy, vz,
        rand(0.20, 0.34),
        1.0, 0.92, 0.66, 7,
        0.16, 1.55, 1.0, 0.04,
        0.22, 1.8, 0.48, 3.8
      );
    }
  }
}
