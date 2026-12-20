import * as THREE from 'three';
import {
  ColorPaletteId,
  EngineStats,
  FireworkAudioEvents,
  FireworkTypeId,
} from '../types';
import { mixRgb, rand, resolveShellColors } from './presets';
import { MAX_SPARKS, SceneRenderer, WATER_Y } from './SceneRenderer';
import { CurlField3D } from './CurlField3D';
import { GpuSparkSystem, MAX_MOTHER_STARS } from './GpuSparkSystem';
import { SparkPool } from './pools/SparkPool';
import { SmokePool, WIND_X } from './pools/SmokePool';
import { FlashPool } from './pools/FlashPool';
import { AdaptiveLOD } from './systems/AdaptiveLOD';
import { LightManager } from './systems/LightManager';
import { RocketSystem } from './systems/RocketSystem';
import { PhysicsSystem } from './systems/PhysicsSystem';
import { BURST_REGISTRY, BurstContext } from './bursts';

export interface FireworkEngineOptions {
  forceCpu?: boolean;
}

export interface CueLaunchTiming {
  ascentSec?: number;
  particleTimeScale?: number;
}

export class FireworkEngine {
  private readonly renderer: SceneRenderer;
  private readonly audio?: FireworkAudioEvents;
  private readonly forceCpu: boolean;

  private elapsedTime = 0;

  private readonly curlField = new CurlField3D();
  private readonly gpuSparks: GpuSparkSystem | null;
  private readonly sparks: SparkPool;
  private readonly smoke = new SmokePool();
  private readonly flashes = new FlashPool();
  private readonly lod = new AdaptiveLOD();
  private readonly lights = new LightManager();
  private readonly rockets = new RocketSystem();
  private readonly physics = new PhysicsSystem();
  private readonly burstCtx: BurstContext;

  constructor(
    renderer: SceneRenderer,
    audio?: FireworkAudioEvents,
    options?: FireworkEngineOptions
  ) {
    this.renderer = renderer;
    this.audio = audio;
    this.forceCpu = options?.forceCpu ?? false;

    this.gpuSparks = this.forceCpu
      ? null
      : this.renderer.initGpuSparks(this.curlField);
    this.sparks = new SparkPool(this.gpuSparks ? MAX_MOTHER_STARS : MAX_SPARKS);
    this.sparks.onReleaseRibbon = (id) => this.renderer.ribbons.release(id);

    const tmpQuat = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();
    const tmpVec = new THREE.Vector3();
    const tmpAx1 = new THREE.Vector3();
    const tmpAx2 = new THREE.Vector3();
    const lodRef = this.lod;
    const camPos = this.renderer.camera.position;

    this.burstCtx = {
      sparks: this.sparks,
      smoke: this.smoke,
      flashes: this.flashes,
      lights: this.lights,
      lod: this.lod,
      gpuSparks: this.gpuSparks ?? undefined,
      ribbons: this.renderer.ribbons,
      stateless: {
        spawn: (x, y, z, vx, vy, vz, ml, dk, gs, sz, br, st, cid, r, g, b) => {
          const ts = this.sparks.spawnTimeScale;
          const tsStreak = ts < 0.25 ? 0.25 : ts > 1.4 ? 1.4 : ts;
          return this.renderer.spawnStateless(
            x,
            y,
            z,
            vx * ts,
            vy * ts,
            vz * ts,
            ml / ts,
            dk * ts,
            gs * ts * ts,
            sz,
            br,
            st * tsStreak,
            cid,
            r,
            g,
            b
          );
        },
      },
      audio: this.audio,
      tmpQuat,
      tmpEuler,
      tmpVec,
      tmpAx1,
      tmpAx2,
      cameraPos: camPos,
      scaleCount: (n: number) => lodRef.scaleCount(n),
      scaleShedRate: (r: number) => lodRef.scaleShedRate(r),
      randomOrientation: () => {
        tmpEuler.set(rand(0, Math.PI * 2), rand(0, Math.PI * 2), rand(0, Math.PI * 2));
        return tmpQuat.setFromEuler(tmpEuler);
      },
      fibonacciDirection: (index, total, quat, jitter = 0.08) => {
        const phi = Math.acos(1 - (2 * (index + 0.5)) / total);
        const theta = Math.PI * (1 + Math.sqrt(5)) * index;
        return tmpVec
          .set(
            Math.sin(phi) * Math.cos(theta) + rand(-jitter, jitter),
            Math.cos(phi) + rand(-jitter, jitter),
            Math.sin(phi) * Math.sin(theta) + rand(-jitter, jitter)
          )
          .normalize()
          .applyQuaternion(quat);
      },
      computeDist3D: (x: number, y: number, z: number) => {
        const dx = x - camPos.x;
        const dy = y - camPos.y;
        const dz = z - camPos.z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
      },
    };
  }

  public getCurlField(): CurlField3D {
    return this.curlField;
  }

  public launchAtScreenPoint(
    clientX: number,
    clientY: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId
  ): void {
    const targetZ = rand(-8, 5);
    const target = this.renderer.screenToWorld(clientX, clientY, targetZ);
    const bottomY = this.renderer.getBottomWorldY(targetZ);
    const pan = THREE.MathUtils.clamp(
      (clientX / Math.max(window.innerWidth, 1)) * 2 - 1,
      -0.8,
      0.8
    );

    this.rockets.launch(
      target.x,
      target.y,
      target.z,
      bottomY,
      pan,
      type,
      colorPalette,
      this.handleDetonate,
      this.audio,
      this.renderer.isWaterEnabled(),
      WATER_Y
    );
  }

  public launchAtNormalizedPoint(
    nx: number,
    ny: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    timing?: CueLaunchTiming
  ): void {
    const clampedX = THREE.MathUtils.clamp(nx, 0.04, 0.96);
    const clampedY = THREE.MathUtils.clamp(ny, 0.06, 0.82);
    const targetZ = rand(-8, 5);
    const target = this.renderer.normalizedToWorld(clampedX, clampedY, targetZ);
    const bottomY = this.renderer.getBottomWorldY(targetZ);
    const pan = THREE.MathUtils.clamp((clampedX * 2 - 1) * 0.8, -0.8, 0.8);

    this.rockets.launch(
      target.x,
      target.y,
      target.z,
      bottomY,
      pan,
      type,
      colorPalette,
      this.handleDetonate,
      this.audio,
      this.renderer.isWaterEnabled(),
      WATER_Y,
      timing?.ascentSec,
      timing?.particleTimeScale ?? 1.0
    );
  }

  public isIdle(): boolean {
    return (
      this.rockets.rockets.length === 0 &&
      this.sparks.count === 0 &&
      this.smoke.count === 0 &&
      this.flashes.count === 0 &&
      this.renderer.ribbons.activeCount === 0 &&
      this.renderer.getStatelessHighWater() === 0 &&
      (!this.gpuSparks || this.gpuSparks.isIdle(this.elapsedTime))
    );
  }

  public reset(): void {
    this.rockets.clear();
    this.sparks.clear();
    this.smoke.clear();
    this.flashes.clear();
    this.lights.clear();
    this.gpuSparks?.reset();
    this.renderer.resetStateless();
    this.renderer.resetAllDynamicLights();
    this.renderer.commitBuffers(0, 0, 0, this.elapsedTime);
  }

  private readonly handleDetonate = (
    cx: number,
    cy: number,
    cz: number,
    type: FireworkTypeId,
    palette: ColorPaletteId,
    pan: number,
    boomWeight: number,
    particleTimeScale = 1.0
  ): void => {
    const ts = THREE.MathUtils.clamp(particleTimeScale, 0.05, 8.0);
    const fxTimeScale = THREE.MathUtils.clamp(ts, 0.25, 2.0);
    const invFxScale = 1.0 / fxTimeScale;
    const { primary, secondary } = resolveShellColors(type, palette);
    if (type !== 'mine') {
      const fc = mixRgb(primary, { r: 1, g: 0.96, b: 0.9 }, 0.35);
      this.flashes.spawn(
        cx, cy, cz, fc.r, fc.g, fc.b,
        2.6 * boomWeight, 19.5 * boomWeight, 0.24 * invFxScale, 1.35 * boomWeight
      );
      this.lights.add(cx, cy, cz, primary.r, primary.g, primary.b, 0.0085, 2.8 * boomWeight, 0.32 * invFxScale);
      const sc = mixRgb(primary, secondary, 0.35);
      const secondaryLightLife =
        (type === 'kamuro' || type === 'willow' || type === 'brocade' ? 3.2 : 1.85) * invFxScale;
      this.lights.add(
        cx, cy - 1.5, cz, sc.r, sc.g, sc.b, 0.0042, 1.15 * boomWeight,
        secondaryLightLife
      );
    }

    // Toned-down central smoke puffs so Pistil/Heart/Ring/Brocade stay crisp (B10)
    const smokePuffs = type === 'kamuro' || type === 'brocade' ? 10 : type === 'mine' ? 6 : 8;
    for (let i = 0; i < smokePuffs; i++) {
      const a1 = rand(0, Math.PI * 2);
      const a2 = Math.acos(rand(-1, 1));
      const rad = rand(0.6, 3.8);
      const dx = Math.sin(a2) * Math.cos(a1);
      const dy = Math.cos(a2);
      const dz = Math.sin(a2) * Math.sin(a1);
      this.smoke.spawn(
        cx + dx * rad, cy + Math.abs(dy) * rad * (type === 'mine' ? 1 : 0) + (type === 'mine' ? 0 : dy * rad), cz + dz * rad,
        dx * rand(1.2, 3.2) * fxTimeScale + WIND_X * 0.4,
        ((type === 'mine' ? Math.abs(dy) : dy) * rand(1.0, 2.6) + 0.75) * fxTimeScale,
        dz * rand(1.0, 2.4) * fxTimeScale,
        rand(3.0, 4.8) * invFxScale, rand(8.5, 14.2) * boomWeight, rand(4.2, 6.8), rand(0.08, 0.13)
      );
    }

    this.sparks.spawnTimeScale = ts;
    try {
      BURST_REGISTRY[type](this.burstCtx, {
        cx, cy, cz, primary, secondary, palette, pan, boomWeight,
      });
    } finally {
      this.sparks.spawnTimeScale = 1.0;
    }

    if (type !== 'mine') {
      this.audio?.onBurst(pan, this.burstCtx.computeDist3D(cx, cy, cz), boomWeight, type);
    }
  };

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    this.elapsedTime += clampedDt;

    this.lod.update(clampedDt, this.sparks.count, this.sparks.capacity);
    this.rockets.update(clampedDt, this.sparks, this.smoke, this.handleDetonate, this.gpuSparks ?? undefined);
    this.physics.updateSparks(clampedDt, this.elapsedTime, this.burstCtx, this.curlField, this.renderer.ribbons);
    this.gpuSparks?.step(clampedDt, this.elapsedTime);
    this.smoke.update(clampedDt, this.curlField, this.elapsedTime);
    this.flashes.update(clampedDt);
    this.lights.updateAndUpload(clampedDt, this.renderer, this.rockets.rockets);
    this.writeGpuBuffers();
  }

  private writeGpuBuffers(): void {
    const sp = this.sparks;
    const sb = this.renderer.sparkBuffers;
    for (let i = 0; i < sp.count; i++) {
      const i3 = i * 3;
      const i2 = i * 2;
      const lifeRatio = sp.age[i] / sp.maxLife[i];
      const ts = sp.timeScale[i];
      const tsVis = ts < 0.25 ? 0.25 : ts > 1.4 ? 1.4 : ts;
      const shutter = sp.streakTime[i] * tsVis * (1.0 - lifeRatio * 0.25);

      sb.pos[i3] = sp.px[i];
      sb.pos[i3 + 1] = sp.py[i];
      sb.pos[i3 + 2] = sp.pz[i];

      sb.prevPos[i3] = sp.px[i] - sp.vx[i] * shutter;
      sb.prevPos[i3 + 1] = sp.py[i] - sp.vy[i] * shutter;
      sb.prevPos[i3 + 2] = sp.pz[i] - sp.vz[i] * shutter;

      // M14: normalized Uint8Array color + heat (4 bytes replacing 16 bytes)
      const heat = sp.heatInit[i] * Math.pow(1.0 - lifeRatio, 1.4);
      const i4 = i << 2;
      const ch = sb.colorHeat;
      const rB = (sp.cr[i] * 255.0 + 0.5) | 0;
      const gB = (sp.cg[i] * 255.0 + 0.5) | 0;
      const bB = (sp.cb[i] * 255.0 + 0.5) | 0;
      const hB = (heat * 255.0 + 0.5) | 0;
      ch[i4] = rB < 0 ? 0 : rB > 255 ? 255 : rB;
      ch[i4 + 1] = gB < 0 ? 0 : gB > 255 ? 255 : gB;
      ch[i4 + 2] = bB < 0 ? 0 : bB > 255 ? 255 : bB;
      ch[i4 + 3] = hB < 0 ? 0 : hB > 255 ? 255 : hB;

      sb.lifeCurve[i2] = lifeRatio;
      sb.lifeCurve[i2 + 1] = (sp.curveId[i] + 0.5) / 8.0;

      const fadeOut =
        lifeRatio < 0.65
          ? 1.0 - lifeRatio * 0.22
          : Math.pow(Math.max(0, 1.0 - (lifeRatio - 0.65) / 0.35), 1.45) * 0.857;
      const fadeIn = Math.min(1.0, sp.age[i] * 35.0);

      sb.size[i] = sp.size[i] * (0.45 + 0.55 * (1.0 - lifeRatio));
      sb.alpha[i] = sp.brightness[i] * fadeOut * fadeIn;

      sb.flicker[i3] = sp.flickerFreq[i];
      sb.flicker[i3 + 1] = sp.flickerPhase[i];
      sb.flicker[i3 + 2] = sp.flickerMode[i];
    }

    this.smoke.writeTo(this.renderer.smokeBuffers);
    this.flashes.writeTo(this.renderer.flashBuffers);
    this.renderer.commitBuffers(sp.count, this.smoke.count, this.flashes.count, this.elapsedTime);
  }

  public getStats(): EngineStats {
    return {
      rockets: this.rockets.rockets.length,
      sparks: this.sparks.count,
      gpuSparks: this.gpuSparks?.activeEstimate ?? 0,
      ribbons: this.renderer.ribbons.activeCount,
      stateless: this.renderer.getStatelessHighWater(),
      smoke: this.smoke.count,
      lodScale: this.lod.scale,
      emaDtMs: this.lod.emaDt * 1000,
      mode: this.gpuSparks ? 'gpu-tf' : 'cpu',
    };
  }
}
