import * as THREE from 'three';
import {
  ColorPaletteId,
  EngineStats,
  FireworkAudioEvents,
  FireworkTypeId,
} from '../types';
import {
  enterMulberryState,
  exitMulberryState,
  mixRgb,
  rand,
  resolveShellColors,
} from './presets';
import { MAX_SPARKS, SceneRenderer, WATER_Y } from './SceneRenderer';
import { CurlField3D } from './CurlField3D';
import { GpuSparkSystem } from './GpuSparkSystem';
import { SparkPool } from './pools/SparkPool';
import { SmokePool, WIND_X } from './pools/SmokePool';
import { FlashPool } from './pools/FlashPool';
import { AdaptiveLOD } from './systems/AdaptiveLOD';
import { LightManager } from './systems/LightManager';
import { RocketSystem } from './systems/RocketSystem';
import { PhysicsSystem } from './systems/PhysicsSystem';
import { BURST_REGISTRY, BurstContext } from './bursts';
import { resolveCueTiming } from '../show/FireworkTiming';
import { resolveCueTrajectory } from '../show/RocketTrajectory';
import { mixSeed32 } from '../show/SeededRandom';
import { ShowCue } from '../show/ShowTypes';

export const FIXED_SIM_DT = 1 / 60;

export interface FireworkEngineOptions {
  forceCpu?: boolean;
}

export interface CueLaunchOptions {
  ascentSec?: number;
  particleTimeScale?: number;
  seed?: number;
  customColorHex?: string;
  silent?: boolean;
  forcedSpectrumIndex?: number;
  launchX?: number;
  launchAngleDeg?: number;
  swayIntensity?: number;
}

export type CueLaunchTiming = CueLaunchOptions;

export class FireworkEngine {
  private readonly renderer: SceneRenderer;
  private readonly audio?: FireworkAudioEvents;
  private readonly forceCpu: boolean;

  private elapsedTime = 0;
  private deterministicMode = false;
  private suppressAudio = false;
  private simIsSynced = false;
  private simSignature = '';
  private simCurrentStep = 0;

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
    // Always allocate full MAX_SPARKS capacity so deterministic CPU mode fits 20+ simultaneous cues
    this.sparks = new SparkPool(MAX_SPARKS);
    this.sparks.onReleaseRibbon = (id) => this.renderer.ribbons.release(id);

    const tmpQuat = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();
    const tmpVec = new THREE.Vector3();
    const tmpAx1 = new THREE.Vector3();
    const tmpAx2 = new THREE.Vector3();
    const lodRef = this.lod;
    const camPos = this.renderer.camera.position;
    const engineRef = this;

    this.burstCtx = {
      sparks: this.sparks,
      smoke: this.smoke,
      flashes: this.flashes,
      lights: this.lights,
      lod: this.lod,
      get gpuSparks() {
        return engineRef.deterministicMode
          ? undefined
          : (engineRef.gpuSparks ?? undefined);
      },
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
      get audio() {
        return engineRef.suppressAudio ? undefined : engineRef.audio;
      },
      tmpQuat,
      tmpEuler,
      tmpVec,
      tmpAx1,
      tmpAx2,
      cameraPos: camPos,
      scaleCount: (n: number) => (engineRef.deterministicMode ? n : lodRef.scaleCount(n)),
      scaleShedRate: (r: number) =>
        engineRef.deterministicMode ? r : lodRef.scaleShedRate(r),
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

  public setDeterministicMode(enabled: boolean): void {
    if (this.deterministicMode === enabled) return;
    this.deterministicMode = enabled;
    if (enabled) {
      this.gpuSparks?.reset();
    }
    this.simIsSynced = false;
  }

  public isDeterministicMode(): boolean {
    return this.deterministicMode;
  }

  public getElapsedTime(): number {
    return this.elapsedTime;
  }

  public getSparkPool(): SparkPool {
    return this.sparks;
  }

  public getSmokePool(): SmokePool {
    return this.smoke;
  }

  public getRocketCount(): number {
    return this.rockets.rockets.length;
  }

  public getCurlField(): CurlField3D {
    return this.curlField;
  }

  public launchAtScreenPoint(
    clientX: number,
    clientY: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    options?: CueLaunchOptions
  ): void {
    let targetZ: number;
    if (options?.seed !== undefined) {
      enterMulberryState(mixSeed32((options.seed ^ 0x243f6a88) >>> 0));
      try {
        targetZ = rand(-8, 5);
      } finally {
        exitMulberryState();
      }
    } else {
      targetZ = rand(-8, 5);
    }

    const { target, bottomY } = this.renderer.screenToSandboxTarget(
      clientX,
      clientY,
      targetZ
    );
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
      options?.silent ? undefined : this.audio,
      this.renderer.isSurfaceWaterActive(),
      WATER_Y,
      options?.ascentSec,
      options?.particleTimeScale ?? 1.0,
      options?.seed,
      options?.customColorHex,
      options?.silent ?? false,
      options?.forcedSpectrumIndex
    );
  }

  public launchAtNormalizedPoint(
    nx: number,
    ny: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    options?: CueLaunchOptions
  ): void {
    const clampedX = THREE.MathUtils.clamp(nx, 0.04, 0.96);
    const clampedY = THREE.MathUtils.clamp(ny, 0.06, 0.82);

    let targetZ: number;
    if (options?.seed !== undefined) {
      enterMulberryState(mixSeed32((options.seed ^ 0x243f6a88) >>> 0));
      try {
        targetZ = rand(-8, 5);
      } finally {
        exitMulberryState();
      }
    } else {
      targetZ = rand(-8, 5);
    }

    const target = this.renderer.normalizedStageToWorld(clampedX, clampedY, targetZ);
    const bottomY = this.renderer.getStageBottomWorldY(targetZ);
    const pan = THREE.MathUtils.clamp((clampedX * 2 - 1) * 0.8, -0.8, 0.8);

    const resolvedTraj = resolveCueTrajectory({
      type,
      x: clampedX,
      y: clampedY,
      seed: options?.seed ?? 1,
      launchX: options?.launchX,
      launchAngleDeg: options?.launchAngleDeg,
      swayIntensity: options?.swayIntensity,
    });

    const baseWorld = resolvedTraj.hasAscent
      ? this.renderer.normalizedStageToWorld(resolvedTraj.launchX, 1.0, targetZ)
      : null;

    this.rockets.launch(
      target.x,
      target.y,
      target.z,
      bottomY,
      pan,
      type,
      colorPalette,
      this.handleDetonate,
      options?.silent ? undefined : this.audio,
      this.renderer.isSurfaceWaterActive(),
      WATER_Y,
      options?.ascentSec,
      options?.particleTimeScale ?? 1.0,
      options?.seed,
      options?.customColorHex,
      options?.silent ?? false,
      options?.forcedSpectrumIndex,
      resolvedTraj.hasAscent
        ? {
            startX: baseWorld!.x,
            launchAngleDeg: resolvedTraj.launchAngleDeg,
            swayIntensity: resolvedTraj.swayIntensity,
            wobbleFreq: resolvedTraj.wobbleFreq,
            wobblePhase: resolvedTraj.wobblePhase,
          }
        : undefined
    );
  }

  public isIdle(): boolean {
    const activeGpu = this.deterministicMode ? null : this.gpuSparks;
    return (
      this.rockets.rockets.length === 0 &&
      this.sparks.count === 0 &&
      this.smoke.count === 0 &&
      this.flashes.count === 0 &&
      this.renderer.ribbons.activeCount === 0 &&
      this.renderer.getStatelessHighWater() === 0 &&
      (!activeGpu || activeGpu.isIdle(this.elapsedTime))
    );
  }

  private clearPoolsInMemory(elapsedTime: number): void {
    this.rockets.clear();
    this.sparks.clear();
    this.smoke.clear();
    this.flashes.clear();
    this.lights.clear();
    this.renderer.resetStateless();
    this.renderer.resetAllDynamicLights();
    this.elapsedTime = elapsedTime;
    this.renderer.setElapsedTime(elapsedTime);
  }

  public reset(elapsedTime = 0): void {
    this.clearPoolsInMemory(elapsedTime);
    if (!this.deterministicMode) {
      this.gpuSparks?.reset();
    }
    this.renderer.commitBuffers(0, 0, 0, this.elapsedTime);
    this.simIsSynced = false;
  }

  public invalidateSync(): void {
    this.simIsSynced = false;
  }

  private readonly handleDetonate = (
    cx: number,
    cy: number,
    cz: number,
    type: FireworkTypeId,
    palette: ColorPaletteId,
    pan: number,
    boomWeight: number,
    particleTimeScale = 1.0,
    seed?: number,
    customColorHex?: string,
    silent = false,
    forcedSpectrumIndex?: number
  ): void => {
    const ts = THREE.MathUtils.clamp(particleTimeScale, 0.05, 8.0);
    const fxTimeScale = THREE.MathUtils.clamp(ts, 0.25, 2.0);
    const invFxScale = 1.0 / fxTimeScale;

    const prevSuppress = this.suppressAudio;
    if (silent) this.suppressAudio = true;

    const seeded = seed !== undefined;
    if (seeded) {
      enterMulberryState(mixSeed32((seed! ^ 0x517cc1b7) >>> 0));
    }

    this.sparks.spawnTimeScale = ts;
    try {
      const { primary, secondary } = resolveShellColors(
        type,
        palette,
        customColorHex,
        forcedSpectrumIndex
      );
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

      BURST_REGISTRY[type](this.burstCtx, {
        cx, cy, cz, primary, secondary, palette, customColorHex, pan, boomWeight,
      });

      if (type !== 'mine' && !this.suppressAudio) {
        this.audio?.onBurst(pan, this.burstCtx.computeDist3D(cx, cy, cz), boomWeight, type);
      }
    } finally {
      this.sparks.spawnTimeScale = 1.0;
      if (seeded) {
        exitMulberryState();
      }
      this.suppressAudio = prevSuppress;
    }
  };

  /** Advances physics by exact dt without uploading GPU buffers (used in batch scrub replay) */
  public stepSimulation(dt: number, silent = false): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    this.elapsedTime += clampedDt;
    this.sparks.replayCurrentTime = this.elapsedTime;
    this.renderer.setElapsedTime(this.elapsedTime);

    const activeGpu = this.deterministicMode ? undefined : (this.gpuSparks ?? undefined);
    if (!this.deterministicMode) {
      this.lod.update(clampedDt, this.sparks.count, this.sparks.capacity);
    }

    const prevSuppress = this.suppressAudio;
    if (silent) this.suppressAudio = true;
    try {
      this.rockets.update(clampedDt, this.sparks, this.smoke, this.handleDetonate, activeGpu);
      this.physics.updateSparks(clampedDt, this.elapsedTime, this.burstCtx, this.curlField, this.renderer.ribbons);
      activeGpu?.step(clampedDt, this.elapsedTime);
      this.smoke.update(clampedDt, this.curlField, this.elapsedTime);
      this.flashes.update(clampedDt);
      this.lights.update(clampedDt);
    } finally {
      this.suppressAudio = prevSuppress;
    }
  }

  /** Uploads current SparkPool / SmokePool / FlashPool / LightManager state to GPU */
  public commitToRenderer(): void {
    this.lights.upload(this.renderer, this.rockets.rockets);
    this.writeGpuBuffers();
  }

  public update(dt: number): void {
    this.stepSimulation(dt, false);
    this.commitToRenderer();
  }

  private fireCueDeterministic(cue: ShowCue, silent: boolean): void {
    const timing = resolveCueTiming(cue);
    this.launchAtNormalizedPoint(cue.x, cue.y, cue.type, cue.colorPalette, {
      ascentSec: timing.hasAscent ? timing.ascentSec : undefined,
      particleTimeScale: timing.particleTimeScale,
      seed: cue.seed,
      customColorHex: cue.customColorHex,
      silent,
      launchX: cue.launchX,
      launchAngleDeg: cue.launchAngleDeg,
      swayIntensity: cue.swayIntensity,
    });
  }

  private buildCuesSignature(cues: readonly ShowCue[]): string {
    const parts: string[] = [this.renderer.isWaterEnabled() ? 'w1' : 'w0'];
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      parts.push(
        `${c.id}|${c.type}|${c.colorPalette}|${c.customColorHex ?? ''}|${c.seed}|${c.startTime}|${c.x}|${c.y}|${c.customAscentSec ?? ''}|${c.customAfterglowSec ?? ''}|${c.launchX ?? ''}|${c.launchAngleDeg ?? ''}|${c.swayIntensity ?? ''}`
      );
    }
    return parts.join(';');
  }

  /**
   * Reconstructs the exact deterministic visual frame at `targetTimeSec` over `visibleCues`.
   * Uses incremental forward stepping when safe, or resets and replays from active window start.
   * Always silent (no audio burst) and commits once to GPU at targetTimeSec.
   */
  public seekShowToTime(
    visibleCues: readonly ShowCue[],
    targetTimeSec: number,
    forceRebuild = false
  ): void {
    if (!this.deterministicMode) {
      this.setDeterministicMode(true);
    }

    const target = Math.max(0, Number.isFinite(targetTimeSec) ? targetTimeSec : 0);
    const targetStep = Math.round(target / FIXED_SIM_DT);
    const targetQuantized = targetStep * FIXED_SIM_DT;

    // Select only cues whose visual lifetime (sparks + smoke) overlaps targetQuantized
    const activeCues: ShowCue[] = [];
    for (let i = 0; i < visibleCues.length; i++) {
      const cue = visibleCues[i];
      if (cue.startTime > targetQuantized + 1e-6) continue;
      const resolved = resolveCueTiming(cue);
      const visualEnd =
        cue.startTime + Math.max(resolved.totalDurationSec + 2.0, resolved.ascentSec + 7.2);
      if (visualEnd >= targetQuantized - 1e-6) {
        activeCues.push(cue);
      }
    }

    activeCues.sort((a, b) => a.startTime - b.startTime || a.id.localeCompare(b.id));
    const sig = this.buildCuesSignature(activeCues);

    if (activeCues.length === 0) {
      this.clearPoolsInMemory(targetQuantized);
      this.commitToRenderer();
      this.simSignature = sig;
      this.simCurrentStep = targetStep;
      this.simIsSynced = true;
      return;
    }

    // Fast-path incremental forward scrub (<= 0.5s ahead on unchanged active cue set)
    if (
      !forceRebuild &&
      this.simIsSynced &&
      this.simSignature === sig &&
      targetStep >= this.simCurrentStep &&
      targetStep - this.simCurrentStep <= 30
    ) {
      if (targetStep === this.simCurrentStep) {
        return;
      }
      const prevStepTime = this.simCurrentStep * FIXED_SIM_DT;
      let nextIdx = 0;
      while (
        nextIdx < activeCues.length &&
        activeCues[nextIdx].startTime <= prevStepTime + 1e-6
      ) {
        nextIdx++;
      }

      for (let step = this.simCurrentStep + 1; step <= targetStep; step++) {
        this.stepSimulation(FIXED_SIM_DT, true);
        const stepTime = step * FIXED_SIM_DT;
        this.elapsedTime = stepTime;
        this.renderer.setElapsedTime(stepTime);
        while (
          nextIdx < activeCues.length &&
          activeCues[nextIdx].startTime <= stepTime + 1e-6
        ) {
          this.fireCueDeterministic(activeCues[nextIdx++], true);
        }
      }

      this.commitToRenderer();
      this.simCurrentStep = targetStep;
      return;
    }

    // Full active-window deterministic rebuild
    const minStart = activeCues[0].startTime;
    const startStep = Math.max(0, Math.floor(minStart / FIXED_SIM_DT));
    const startTime = startStep * FIXED_SIM_DT;

    this.clearPoolsInMemory(startTime);

    let nextIdx = 0;
    while (
      nextIdx < activeCues.length &&
      activeCues[nextIdx].startTime <= startTime + 1e-6
    ) {
      this.fireCueDeterministic(activeCues[nextIdx++], true);
    }

    this.sparks.replayTargetTime = targetQuantized;
    try {
      for (let step = startStep + 1; step <= targetStep; step++) {
        this.stepSimulation(FIXED_SIM_DT, true);
        const stepTime = step * FIXED_SIM_DT;
        this.elapsedTime = stepTime;
        this.sparks.replayCurrentTime = stepTime;
        this.renderer.setElapsedTime(stepTime);
        while (
          nextIdx < activeCues.length &&
          activeCues[nextIdx].startTime <= stepTime + 1e-6
        ) {
          this.fireCueDeterministic(activeCues[nextIdx++], true);
        }
      }
    } finally {
      this.sparks.replayTargetTime = -1;
    }

    this.commitToRenderer();
    this.simSignature = sig;
    this.simCurrentStep = targetStep;
    this.simIsSynced = true;
  }

  /**
   * Renders an isolated live preview of a single cue at its representative post-burst instant
   * without altering the caller's timeline playhead.
   */
  public previewSingleCue(cue: ShowCue, previewOffsetSec?: number): void {
    const resolved = resolveCueTiming(cue);
    const defaultOffset =
      resolved.ascentSec +
      Math.min(0.55, Math.max(0.24, resolved.afterglowSec * 0.24));
    const offset = previewOffsetSec ?? defaultOffset;
    this.seekShowToTime([cue], cue.startTime + offset, true);
    // Force next seekShowToTime(projectCues, playhead) to rebuild full show cleanly
    this.simIsSynced = false;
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
    const usingGpu = !this.deterministicMode && this.gpuSparks !== null;
    return {
      rockets: this.rockets.rockets.length,
      sparks: this.sparks.count,
      gpuSparks: usingGpu ? (this.gpuSparks?.activeEstimate ?? 0) : 0,
      ribbons: this.renderer.ribbons.activeCount,
      stateless: this.renderer.getStatelessHighWater(),
      smoke: this.smoke.count,
      lodScale: this.deterministicMode ? 1.0 : this.lod.scale,
      emaDtMs: this.lod.emaDt * 1000,
      mode: usingGpu ? 'gpu-tf' : 'cpu',
    };
  }
}
