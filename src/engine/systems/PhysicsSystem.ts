import { ThermalCurveId } from '../../types';
import {
  enterMulberryState,
  exitMulberryState,
  rand,
  rngNext,
  rngUint32,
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

    let i = 0;
    while (i < sp.count) {
      const ts = sp.timeScale[i];
      const localDt = dt * ts;
      const nextAge = sp.age[i] + localDt;
      const lifeMax = sp.maxLife[i];

      const beh = sp.behavior[i];
      if (beh !== BEHAVIOR_NONE && nextAge >= sp.triggerTime[i]) {
        const prevSpawnScale = sp.spawnTimeScale;
        sp.spawnTimeScale = ts;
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
            triggerNextMultiBreak(ctx, i);
            shouldRemove = true;
          } else if (beh === BEHAVIOR_TIMERAIN) {
            triggerTimeRainPop(ctx, i);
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
        }
        if (shouldRemove) {
          sp.remove(i);
          continue;
        }
      }

      if (nextAge >= lifeMax) {
        sp.remove(i);
        continue;
      }

      sp.age[i] = nextAge;
      const lifeRatio = nextAge / lifeMax;

      const oldX = sp.px[i];
      const oldY = sp.py[i];
      const oldZ = sp.pz[i];

      let vxi = sp.vx[i];
      let vyi = sp.vy[i];
      let vzi = sp.vz[i];

      // Quadratic aerodynamic drag + age-increasing mass-loss drag
      const speed = Math.sqrt(vxi * vxi + vyi * vyi + vzi * vzi);
      const effQuadDrag = sp.quadDrag[i] * (1.0 + 0.95 * lifeRatio);
      const damp = 1.0 / (1.0 + (effQuadDrag * speed + sp.linDrag[i]) * localDt);

      vxi *= damp;
      vyi = vyi * damp - GRAVITY * sp.gravScale[i] * localDt;
      vzi *= damp;

      const turb = sp.turbulence[i];
      const windScale = Math.max(0.4, Math.min(2.2, 0.4 + 0.035 * oldY));
      if (turb > 0.01) {
        const phase = sp.flickerPhase[i];
        const sampleTime = elapsedTime * ts;
        if (curlField) {
          curlField.sample(oldX, oldY, oldZ, sampleTime, tc);
          const turbScale = turb * 0.65 * (0.25 + 0.75 * lifeRatio) * localDt;
          vxi += WIND_X * 0.45 * windScale * localDt + tc[0] * turbScale;
          vyi += tc[1] * turbScale * 0.55;
          vzi += WIND_Z * 0.45 * windScale * localDt + tc[2] * turbScale;
        } else {
          const turbScale = turb * (0.25 + 0.75 * lifeRatio) * localDt;
          vxi +=
            WIND_X * 0.45 * windScale * localDt +
            Math.sin(sampleTime * 3.1 + oldY * 0.35 + phase) * turbScale;
          vyi +=
            Math.cos(sampleTime * 2.6 + oldX * 0.35 + phase) *
            turbScale *
            0.55;
          vzi +=
            WIND_Z * 0.45 * windScale * localDt +
            Math.sin(sampleTime * 2.9 + oldZ * 0.35 + phase * 1.3) * turbScale;
        }
      }

      // M7 anisotropic aerodynamic flutter (Falling Leaves)
      const fAmp = sp.flutterAmp[i];
      if (fAmp > 0.01) {
        const fFreq = sp.flutterFreq[i];
        const fPhase = sp.flickerPhase[i];
        const fTime = elapsedTime * ts;
        const swing = Math.sin(fTime * fFreq + fPhase);
        vxi += swing * fAmp * localDt;
        vzi += Math.cos(fTime * fFreq * 0.78 + fPhase * 1.4) * fAmp * 0.65 * localDt;
        vyi += Math.abs(swing) * fAmp * 0.28 * localDt;
      }

      const newX = oldX + vxi * localDt;
      const newY = oldY + vyi * localDt;
      const newZ = oldZ + vzi * localDt;

      sp.vx[i] = vxi;
      sp.vy[i] = vyi;
      sp.vz[i] = vzi;
      sp.px[i] = newX;
      sp.py[i] = newY;
      sp.pz[i] = newZ;

      const rId = sp.ribbonId[i];
      if (rId >= 0 && ribbons) {
        ribbons.pushSample(rId, newX, newY, newZ, localDt);
      }

      const rate = sp.shedRate[i];
      if (rate > 0 && lifeRatio < 0.88 && (ctx.gpuSparks || sp.count < capGuard)) {
        const activeRate = rate * (1.0 - lifeRatio * 0.55);
        sp.shedAccum[i] += activeRate * localDt;
        const emitCount = Math.min(4, Math.floor(sp.shedAccum[i]));
        if (emitCount > 0) {
          sp.shedAccum[i] -= emitCount;
          const sLifeBase = sp.shedLife[i];
          const sSizeBase = sp.shedSize[i];
          const sr = sp.shedR[i];
          const sg = sp.shedG[i];
          const sb = sp.shedB[i];
          const sCurve = sp.shedCurveId[i] as ThermalCurveId;
          const sFlick = sp.shedFlicker[i];
          const ts2 = ts * ts;
          const tsStreak = ts < 0.25 ? 0.25 : ts > 1.4 ? 1.4 : ts;
          const prevSpawnScale = sp.spawnTimeScale;
          sp.spawnTimeScale = ts;
          const cullCutoff =
            sp.replayTargetTime >= 0 ? sp.replayTargetTime - 0.02 : -1;
          enterMulberryState(sp.rngState[i]);
          try {
            for (let e = 0; e < emitCount; e++) {
              const frac = (e + rngNext()) / emitCount;
              const ex = oldX + (newX - oldX) * frac;
              const ey = oldY + (newY - oldY) * frac;
              const ez = oldZ + (newZ - oldZ) * frac;
              const evx = vxi * 0.14 + rand(-0.95, 0.95);
              const evy = vyi * 0.14 + rand(-0.95, 0.75);
              const evz = vzi * 0.14 + rand(-0.95, 0.95);
              const eLife =
                sLifeBase * rand(0.68, 1.25) * (1.0 - lifeRatio * 0.35);
              const eSize = sSizeBase * rand(0.75, 1.18);
              const eBright = rand(0.52, 0.88) * (1.0 - lifeRatio * 0.4);
              const eHeat = 0.35 * (1.0 - lifeRatio * 0.5);
              const fFreq = sFlick > 0 ? rand(24, 48) : 0;

              if (cullCutoff >= 0 && elapsedTime + eLife / ts < cullCutoff) {
                // Leaf trail spark dies before targetTime: keep parent RNG parity
                rngNext();
                rngUint32();
              } else if (
                !ctx.gpuSparks?.queueSpawn(
                  ex, ey, ez,
                  evx * ts, evy * ts, evz * ts,
                  eLife / ts,
                  sr, sg, sb, sCurve,
                  eSize, eBright, eHeat, 0.036 * tsStreak,
                  0.32, 2.2 * ts, 0.38 * ts2, 2.2 * ts2, fFreq, sFlick
                )
              ) {
                const sIdx = sp.spawn(
                  ex, ey, ez, evx, evy, evz, eLife,
                  sr, sg, sb, sCurve,
                  eSize, eBright, eHeat, 0.036,
                  0.32, 2.2, 0.38, 2.2
                );
                if (fFreq > 0) sp.setFlicker(sIdx, fFreq, sFlick);
              }
            }
          } finally {
            sp.rngState[i] = exitMulberryState();
            sp.spawnTimeScale = prevSpawnScale;
          }
        }
      }

      i++;
    }
  }
}
