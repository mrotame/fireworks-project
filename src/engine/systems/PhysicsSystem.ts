import { mixSeed32 } from '../../show/SeededRandom';
import { ThermalCurveId } from '../../types';
import {
  enterMulberryState,
  exitMulberryState,
  rand,
  rngNext,
  skipRngDraws,
} from '../presets';
import {
  BEHAVIOR_CRACKLE,
  BEHAVIOR_CROSSETTE,
  BEHAVIOR_MULTIBREAK,
  BEHAVIOR_NONE,
  BEHAVIOR_TIMERAIN,
} from '../pools/SparkPool';
import { CurlSampler, WIND_X, WIND_Z } from '../pools/SmokePool';
import { BurstContext } from '../bursts';
import {
  triggerCrackleBurst,
  triggerCrossetteSplit,
  triggerNextMultiBreak,
  triggerTimeRainPop,
} from '../bursts/secondary';

export const GRAVITY = 9.8;

export interface RibbonUpdater {
  pushSample(id: number, x: number, y: number, z: number, dt: number): void;
}

export class PhysicsSystem {
  private readonly tmpCurl = new Float32Array(3);

  private handleBehavior(
    i: number,
    beh: number,
    ts: number,
    nextAge: number,
    ctx: BurstContext
  ): boolean {
    const sp = ctx.sparks;
    const prevSpawnScale = sp.spawnTimeScale;
    const prevGroupId = sp.spawnBurstGroupId;
    const prevLobeHint = sp.spawnLobeHint;
    const parentSpatial = sp.spatialScale[i];
    sp.spawnTimeScale = ts;
    sp.spawnBurstGroupId = sp.burstGroupId[i];
    sp.spawnLobeHint = sp.lobeHint[i];
    enterMulberryState(sp.rngState[i]);
    let shouldRemove = false;
    try {
      if (beh === BEHAVIOR_CROSSETTE) {
        sp.behavior[i] = BEHAVIOR_NONE;
        triggerCrossetteSplit(ctx, i);
        shouldRemove = true;
      } else if (beh === BEHAVIOR_CRACKLE) {
        sp.behavior[i] = BEHAVIOR_NONE;
        triggerCrackleBurst(ctx, i);
        shouldRemove = true;
      } else if (beh === BEHAVIOR_MULTIBREAK) {
        sp.behavior[i] = BEHAVIOR_NONE;
        sp.beginBurstScale(sp.px[i], sp.py[i], sp.pz[i], parentSpatial);
        try {
          triggerNextMultiBreak(ctx, i);
        } finally {
          sp.endBurstScale();
        }
        shouldRemove = true;
      } else if (beh === BEHAVIOR_TIMERAIN) {
        sp.beginBurstScale(sp.px[i], sp.py[i], sp.pz[i], parentSpatial);
        try {
          triggerTimeRainPop(ctx, i);
        } finally {
          sp.endBurstScale();
        }
        const left = sp.popsRemaining[i];
        if (left > 1) {
          sp.popsRemaining[i] = left - 1;
          sp.triggerTime[i] = nextAge + 0.28 * rand(0.85, 1.15);
        } else {
          sp.behavior[i] = BEHAVIOR_NONE;
        }
      }
    } finally {
      sp.rngState[i] = exitMulberryState();
      sp.spawnTimeScale = prevSpawnScale;
      sp.spawnBurstGroupId = prevGroupId;
      sp.spawnLobeHint = prevLobeHint;
    }
    return shouldRemove;
  }

  private emitTrailSparks(
    i: number,
    emitCount: number,
    ts: number,
    lifeRatio: number,
    elapsedTime: number,
    oldX: number,
    oldY: number,
    oldZ: number,
    newX: number,
    newY: number,
    newZ: number,
    vxi: number,
    vyi: number,
    vzi: number,
    ctx: BurstContext
  ): void {
    const sp = ctx.sparks;
    const sLifeBase = sp.shedLife[i];
    const sSizeBase = sp.shedSize[i];
    const sr = sp.shedR[i];
    const sg = sp.shedG[i];
    const sb = sp.shedB[i];
    const sCurve = sp.shedCurveId[i] as ThermalCurveId;
    const sFlick = sp.shedFlicker[i];
    const sScale = sp.spatialScale[i];
    const invSScale = sScale !== 1.0 ? 1.0 / sScale : 1.0;
    const ts2 = ts * ts;
    const tsStreak = ts < 0.25 ? 0.25 : ts > 1.4 ? 1.4 : ts;
    const prevSpawnScale = sp.spawnTimeScale;
    const prevGroupId = sp.spawnBurstGroupId;
    const prevLobeHint = sp.spawnLobeHint;
    sp.spawnTimeScale = ts;
    sp.spawnBurstGroupId = sp.burstGroupId[i];
    sp.spawnLobeHint = sp.lobeHint[i];
    const cullCutoff =
      sp.replayTargetTime >= 0 ? sp.replayTargetTime - 0.02 : -1;
    enterMulberryState(sp.rngState[i]);
    try {
      const lifeFade = 1.0 - lifeRatio * 0.35;
      if (
        cullCutoff >= 0 &&
        elapsedTime + (sLifeBase * 1.25 * lifeFade) / ts < cullCutoff
      ) {
        // Every trail spark emitted this step dies before targetTime: O(1) RNG parity skip
        skipRngDraws(emitCount * (sFlick > 0 ? 10 : 9));
      } else {
        for (let e = 0; e < emitCount; e++) {
          const rFrac = rngNext();
          const rVx = rngNext();
          const rVy = rngNext();
          const rVz = rngNext();
          const eLife = sLifeBase * (0.68 + rngNext() * 0.57) * lifeFade;

          if (cullCutoff >= 0 && elapsedTime + eLife / ts < cullCutoff) {
            // Leaf trail spark dies before targetTime: O(1) RNG parity skip
            skipRngDraws(sFlick > 0 ? 5 : 4);
            continue;
          }

          const frac = (e + rFrac) / emitCount;
          const ex = oldX + (newX - oldX) * frac;
          const ey = oldY + (newY - oldY) * frac;
          const ez = oldZ + (newZ - oldZ) * frac;
          const evx = vxi * 0.14 + (-0.95 + rVx * 1.9) * sScale;
          const evy = vyi * 0.14 + (-0.95 + rVy * 1.7) * sScale;
          const evz = vzi * 0.14 + (-0.95 + rVz * 1.9) * sScale;
          const eSize = sSizeBase * (0.75 + rngNext() * 0.43);
          const eBright = (0.52 + rngNext() * 0.36) * (1.0 - lifeRatio * 0.4);
          const eHeat = 0.35 * (1.0 - lifeRatio * 0.5);
          const fFreq = sFlick > 0 ? 24 + rngNext() * 24 : 0;

          if (
            !ctx.gpuSparks?.queueSpawn(
              ex, ey, ez,
              evx * ts, evy * ts, evz * ts,
              eLife / ts,
              sr, sg, sb, sCurve,
              eSize, eBright, eHeat, 0.036 * tsStreak,
              0.32 * invSScale, 2.2 * ts, 0.38 * sScale * ts2, 2.2 * sScale * ts2, fFreq, sFlick
            )
          ) {
            const sIdx = sp.spawn(
              ex, ey, ez, evx, evy, evz, eLife,
              sr, sg, sb, sCurve,
              eSize, eBright, eHeat, 0.036,
              0.32 * invSScale, 2.2, 0.38 * sScale, 2.2 * sScale
            );
            if (sIdx >= 0) {
              sp.spatialScale[sIdx] = sScale;
              if (fFreq > 0) sp.setFlicker(sIdx, fFreq, sFlick);
            }
          }
        }
      }
    } finally {
      sp.rngState[i] = exitMulberryState();
      sp.spawnTimeScale = prevSpawnScale;
      sp.spawnBurstGroupId = prevGroupId;
      sp.spawnLobeHint = prevLobeHint;
    }

    // Subtle trail smoke on dense smoky trails (willow, kamuro, palm, brocade, mine) in Night Beach only (FR-006).
    // Uses an isolated deterministic sub-seed outside sp.rngState[i] so skipRngDraws() & star parity stay 100% intact.
    if (
      ctx.isNightBeach &&
      sp.shedRate[i] >= 24 &&
      lifeRatio > 0.14 &&
      lifeRatio < 0.78 &&
      ctx.smoke.count < ctx.smoke.capacity - 48
    ) {
      const smokeLife = 2.6 / Math.max(0.25, Math.min(ts, 2.0));
      if (cullCutoff < 0 || elapsedTime + smokeLife >= cullCutoff) {
        const stepBucket = (elapsedTime * 60 + 0.5) | 0;
        const hash = mixSeed32((sp.rngState[i] ^ Math.imul(stepBucket, 0x9e3779b1)) >>> 0);
        if ((hash & 63) === 0) {
          enterMulberryState(hash);
          try {
            ctx.smoke.spawn(
              newX + rand(-0.4, 0.4) * sScale,
              newY + rand(-0.4, 0.4) * sScale,
              newZ + rand(-0.4, 0.4) * sScale,
              (vxi * 0.08 + WIND_X * 0.35 + rand(-0.5, 0.5)) * sScale,
              (vyi * 0.08 + 0.45 + rand(-0.3, 0.4)) * sScale,
              (vzi * 0.08 + rand(-0.5, 0.5)) * sScale,
              rand(2.0, 3.2) * sScale,
              rand(5.8, 9.2) * sScale,
              smokeLife,
              rand(0.06, 0.11)
            );
          } finally {
            exitMulberryState();
          }
        }
      }
    }
  }

  public updateSparks(
    dt: number,
    elapsedTime: number,
    ctx: BurstContext,
    curlField?: CurlSampler,
    ribbons?: RibbonUpdater
  ): void {
    const sp = ctx.sparks;
    const capGuard = sp.capacity - 64;
    const tc = this.tmpCurl;
    const behNone = BEHAVIOR_NONE;
    const windX45 = WIND_X * 0.45;
    const windZ45 = WIND_Z * 0.45;
    const hasGpuSparks = ctx.gpuSparks !== undefined;

    const pxArr = sp.px;
    const pyArr = sp.py;
    const pzArr = sp.pz;
    const vxArr = sp.vx;
    const vyArr = sp.vy;
    const vzArr = sp.vz;
    const ageArr = sp.age;
    const maxLifeArr = sp.maxLife;
    const quadDragArr = sp.quadDrag;
    const linDragArr = sp.linDrag;
    const gravScaleArr = sp.gravScale;
    const turbArr = sp.turbulence;
    const fAmpArr = sp.flutterAmp;
    const fFreqArr = sp.flutterFreq;
    const fPhaseArr = sp.flickerPhase;
    const behArr = sp.behavior;
    const trigArr = sp.triggerTime;
    const tsArr = sp.timeScale;
    const shedRateArr = sp.shedRate;
    const shedAccumArr = sp.shedAccum;
    const ribArr = sp.ribbonId;

    let i = 0;
    while (i < sp.count) {
      const ts = tsArr[i];
      const localDt = dt * ts;
      const nextAge = ageArr[i] + localDt;
      const lifeMax = maxLifeArr[i];

      const beh = behArr[i];
      if (beh !== behNone && nextAge >= trigArr[i]) {
        if (this.handleBehavior(i, beh, ts, nextAge, ctx)) {
          sp.remove(i);
          continue;
        }
      }

      if (nextAge >= lifeMax) {
        sp.remove(i);
        continue;
      }

      ageArr[i] = nextAge;
      const lifeRatio = nextAge / lifeMax;

      const oldX = pxArr[i];
      const oldY = pyArr[i];
      const oldZ = pzArr[i];

      let vxi = vxArr[i];
      let vyi = vyArr[i];
      let vzi = vzArr[i];

      // Quadratic aerodynamic drag + age-increasing mass-loss drag
      const speed = Math.sqrt(vxi * vxi + vyi * vyi + vzi * vzi);
      const effQuadDrag = quadDragArr[i] * (1.0 + 0.95 * lifeRatio);
      const damp = 1.0 / (1.0 + (effQuadDrag * speed + linDragArr[i]) * localDt);

      vxi *= damp;
      vyi = vyi * damp - GRAVITY * gravScaleArr[i] * localDt;
      vzi *= damp;

      const turb = turbArr[i];
      if (turb > 0.01) {
        const rawWind = 0.4 + 0.035 * oldY;
        const windScale = rawWind < 0.4 ? 0.4 : rawWind > 2.2 ? 2.2 : rawWind;
        const sampleTime = elapsedTime * ts;
        if (curlField) {
          curlField.sample(oldX, oldY, oldZ, sampleTime, tc);
          const turbScale = turb * 0.65 * (0.25 + 0.75 * lifeRatio) * localDt;
          vxi += windX45 * windScale * localDt + tc[0] * turbScale;
          vyi += tc[1] * turbScale * 0.55;
          vzi += windZ45 * windScale * localDt + tc[2] * turbScale;
        } else {
          const phase = fPhaseArr[i];
          const turbScale = turb * (0.25 + 0.75 * lifeRatio) * localDt;
          vxi +=
            windX45 * windScale * localDt +
            Math.sin(sampleTime * 3.1 + oldY * 0.35 + phase) * turbScale;
          vyi +=
            Math.cos(sampleTime * 2.6 + oldX * 0.35 + phase) *
            turbScale *
            0.55;
          vzi +=
            windZ45 * windScale * localDt +
            Math.sin(sampleTime * 2.9 + oldZ * 0.35 + phase * 1.3) * turbScale;
        }
      }

      // M7 anisotropic aerodynamic flutter (Falling Leaves)
      const fAmp = fAmpArr[i];
      if (fAmp > 0.01) {
        const fFreq = fFreqArr[i];
        const fPhase = fPhaseArr[i];
        const fTime = elapsedTime * ts;
        const swing = Math.sin(fTime * fFreq + fPhase);
        vxi += swing * fAmp * localDt;
        vzi += Math.cos(fTime * fFreq * 0.78 + fPhase * 1.4) * fAmp * 0.65 * localDt;
        vyi += Math.abs(swing) * fAmp * 0.28 * localDt;
      }

      const newX = oldX + vxi * localDt;
      const newY = oldY + vyi * localDt;
      const newZ = oldZ + vzi * localDt;

      vxArr[i] = vxi;
      vyArr[i] = vyi;
      vzArr[i] = vzi;
      pxArr[i] = newX;
      pyArr[i] = newY;
      pzArr[i] = newZ;

      const rId = ribArr[i];
      if (rId >= 0 && ribbons) {
        ribbons.pushSample(rId, newX, newY, newZ, localDt);
      }

      const rate = shedRateArr[i];
      if (rate > 0 && lifeRatio < 0.88 && (hasGpuSparks || sp.count < capGuard)) {
        const activeRate = rate * (1.0 - lifeRatio * 0.55);
        shedAccumArr[i] += activeRate * localDt;
        const emitCount = Math.min(4, Math.floor(shedAccumArr[i]));
        if (emitCount > 0) {
          shedAccumArr[i] -= emitCount;
          this.emitTrailSparks(
            i,
            emitCount,
            ts,
            lifeRatio,
            elapsedTime,
            oldX,
            oldY,
            oldZ,
            newX,
            newY,
            newZ,
            vxi,
            vyi,
            vzi,
            ctx
          );
        }
      }

      i++;
    }
  }
}
