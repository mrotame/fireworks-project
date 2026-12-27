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
import { LightManager, ActiveRocketLight } from './systems/LightManager';
import { ParticleLightAggregator } from './systems/ParticleLightAggregator';
import { RocketSystem } from './systems/RocketSystem';
import { PhysicsSystem } from './systems/PhysicsSystem';
import { BURST_REGISTRY, BurstContext } from './bursts';
import { resolveCueTiming, hasRocketAscent } from '../show/FireworkTiming';
import {
  DEFAULT_CAMERA_POSE,
  getNightBeachHorizonDistance,
  getNightBeachHorizonSlope,
  getNightBeachSurfaceY,
} from '../show/CameraState';
import {
  ResolvedLayerLaunchDepth,
  computeDepthVisualScale,
  getScenarioDefaultLaunchDepthCm,
  launchDepthCmToWorldZ,
} from '../show/LaunchDepth';
import { resolveCueTrajectory } from '../show/RocketTrajectory';
import { getScenarioDefinition } from '../show/ScenarioCatalog';
import { mixSeed32 } from '../show/SeededRandom';
import { ShowCue } from '../show/ShowTypes';

export const FIXED_SIM_DT = 1 / 60;

/** Feature 019 (T006): zero-allocation empty list for LightManager.upload when ascent light is suppressed. */
const NO_ROCKET_LIGHTS: readonly ActiveRocketLight[] = [];

export type CueLaunchDepthResolver = (
  cue: ShowCue
) => Pick<ResolvedLayerLaunchDepth, 'effectiveCm' | 'usesClassicScreenBase'> & {
  /** Effective burst depth in cm when the cascade resolves to a fixed plane; undefined = automatic (burst on launch plane) — feature 015 */
  burstDepthCm?: number;
};

/** Feature 023: per-cue ascent-presentation resolver (cascade cue → layer → project), same pattern as CueLaunchDepthResolver. */
export type CueAscentPresentationResolver = (cue: ShowCue) => {
  hideVisuals: boolean;
  muteAudio: boolean;
};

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
  /** Effective launch depth in cm (1:10 scale, 250..100000); defaults to scenario automatic depth */
  launchDepthCm?: number;
  /** True only for 'black' scenario in automatic mode (preserves exact legacy screen-bottom launch) */
  usesClassicScreenBase?: boolean;
  /**
   * Effective burst (detonation) depth in cm when the feature-015 cascade resolves to a FIXED
   * plane (layer override or project default). Undefined = automatic mode: the rocket bursts on
   * the effective launch plane preserving the current per-seed jitter (FR-003/FR-004).
   */
  burstDepthCm?: number;
  /** Per-cue explosion scale factor in percent (25..400, default 100); affects ONLY the detonation (T017) */
  explosionScalePct?: number;
  /** Feature 023: effective per-launch ascent-presentation gates (cascade-resolved by the caller); undefined = inherit (classic). */
  hideVisuals?: boolean;
  muteAudio?: boolean;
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
  /** Feature 019 (T006): ascent dynamic-light suppression mirror of rockets.hideAscentVisuals. */
  private ascentHideVisuals = false;

  private readonly curlField = new CurlField3D();
  private readonly gpuSparks: GpuSparkSystem | null;
  private readonly sparks: SparkPool;
  private readonly smoke = new SmokePool();
  private readonly flashes = new FlashPool();
  private readonly lod = new AdaptiveLOD();
  private readonly lights = new LightManager();
  private readonly particleLights = new ParticleLightAggregator();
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
          const ss = this.sparks.spawnSpatialScale;
          const szScale = ss !== 1.0 ? Math.pow(ss, 0.85) : 1.0;
          return this.renderer.spawnStateless(
            x,
            y,
            z,
            vx * ss * ts,
            vy * ss * ts,
            vz * ss * ts,
            ml / ts,
            dk * ts,
            gs * ss * ts * ts,
            sz * szScale,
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
      burstLighting: {
        addPopPulse: (groupId, x, y, z, r, g, b, energy) => {
          this.particleLights.addPopPulse(groupId, x, y, z, r, g, b, energy);
        },
        beginSubBurst: (x, y, z, visualScale, isMulticolor, useChromaticSplit = false) => {
          const scenario = this.renderer.getScenario();
          const baseSurfaceY =
            scenario === 'night-beach' ? getNightBeachSurfaceY(x, z) : WATER_Y;
          const { visibleFloorY } = this.computeVisibleHorizonFloorY(
            scenario,
            x,
            z,
            baseSurfaceY
          );
          const minVisibleY = this.renderer.isSurfaceWaterActive()
            ? visibleFloorY
            : -1000;
          return this.particleLights.allocateGroup(
            x,
            y,
            z,
            visualScale,
            false,
            isMulticolor,
            minVisibleY,
            useChromaticSplit
          );
        },
        markGroundEffect: (groupId) => {
          this.particleLights.markGroupGroundEffect(groupId, true);
        },
      },
      get isNightBeach() {
        return engineRef.renderer.getScenario() === 'night-beach';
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

  /**
   * Feature 019 (T007/R2-R3): ascent presentation gate — two primitive booleans (zero
   * allocation), read per launch/frame by RocketSystem and LightManager upload. Applies to the
   * NEXT launches immediately, without restarting playback (FR-007). Defaults false = classic.
   */
  public setAscentPresentation(presentation: {
    hideVisuals?: boolean;
    muteAudio?: boolean;
  }): void {
    const hide = presentation.hideVisuals === true;
    const mute = presentation.muteAudio === true;
    this.ascentHideVisuals = hide;
    this.rockets.hideAscentVisuals = hide;
    this.rockets.muteLaunchAudio = mute;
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

  private readonly emitSurfaceLaunchFlash = (
    x: number,
    y: number,
    z: number,
    scale: number,
    color: { r: number; g: number; b: number }
  ): void => {
    const s = Math.min(3.2, Math.max(0.65, scale));
    this.flashes.spawn(
      x,
      y,
      z,
      color.r,
      color.g,
      color.b,
      0.8 * s,
      3.8 * s,
      0.12,
      0.72
    );
    // Keep falloff strictly > 0.028 (cloud shader burst gate) and cloudGain=0 so mortar ignition
    // NEVER lights up the sky or volumetric clouds before/during ascent at ANY distance!
    this.lights.add(
      x,
      y + 0.45,
      z,
      color.r,
      color.g,
      color.b,
      0.065,
      0.38,
      0.18,
      {
        cloudGain: 0.0,
        areaRadius: 1.8 * s,
        hazeGain: 0.25,
        priority: 1,
      }
    );
  };

  private computeVisibleHorizonFloorY(
    scenario: string,
    x: number,
    z: number,
    surfaceY: number
  ): { isBehindHorizon: boolean; visibleFloorY: number } {
    if (scenario !== 'night-beach') {
      return { isBehindHorizon: false, visibleFloorY: surfaceY };
    }
    const camY = this.renderer.camera?.position.y ?? DEFAULT_CAMERA_POSE.y;
    const horizR = Math.hypot(
      x - DEFAULT_CAMERA_POSE.x,
      z - DEFAULT_CAMERA_POSE.z
    );
    const rHor = getNightBeachHorizonDistance(camY);
    if (horizR > rHor + 15) {
      const horLineY = camY + getNightBeachHorizonSlope(camY) * horizR;
      return {
        isBehindHorizon: true,
        visibleFloorY: Math.max(surfaceY, horLineY),
      };
    }
    return { isBehindHorizon: false, visibleFloorY: surfaceY };
  }

  public launchAtScreenPoint(
    clientX: number,
    clientY: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    options?: CueLaunchOptions
  ): void {
    const scenario = this.renderer.getScenario();
    const depthCm =
      options?.launchDepthCm !== undefined && Number.isFinite(options.launchDepthCm)
        ? options.launchDepthCm
        : getScenarioDefaultLaunchDepthCm(scenario);
    const usesClassicScreenBase =
      options?.usesClassicScreenBase ??
      (!getScenarioDefinition(scenario).hasTerrainSurface &&
        options?.launchDepthCm === undefined);
    const baseZ = launchDepthCmToWorldZ(depthCm);
    const visualScale = computeDepthVisualScale(depthCm);
    const jitterSpan = Math.min(2.0, Math.max(0.8, visualScale));

    // Feature 015 (FR-004/FR-010): a FIXED burst plane applies only to rockets with ascent;
    // Mine keeps its jet at the launch/base plane ignoring burstDepthCm.
    const burstFixed =
      hasRocketAscent(type) &&
      options?.burstDepthCm !== undefined &&
      Number.isFinite(options.burstDepthCm);

    let targetZ: number;
    if (burstFixed) {
      // Fixed mode: exact world Z of the burst plane, NO per-seed jitter between mortiers.
      targetZ = launchDepthCmToWorldZ(options!.burstDepthCm!);
    } else if (options?.seed !== undefined) {
      enterMulberryState(mixSeed32((options.seed ^ 0x243f6a88) >>> 0));
      try {
        targetZ = usesClassicScreenBase
          ? rand(-8, 5)
          : baseZ + rand(-3.5, 3.5) * jitterSpan;
      } finally {
        exitMulberryState();
      }
    } else {
      targetZ = usesClassicScreenBase
        ? rand(-8, 5)
        : baseZ + rand(-3.5, 3.5) * jitterSpan;
    }

    const { target, bottomY } = this.renderer.screenToSandboxTarget(
      clientX,
      clientY,
      targetZ,
      !usesClassicScreenBase,
      burstFixed ? baseZ : undefined
    );
    const pan = THREE.MathUtils.clamp(
      (clientX / Math.max(window.innerWidth, 1)) * 2 - 1,
      -0.8,
      0.8
    );
    const launchDist3D = this.burstCtx.computeDist3D(target.x, bottomY, target.z);
    const { isBehindHorizon, visibleFloorY } = this.computeVisibleHorizonFloorY(
      scenario,
      target.x,
      target.z,
      bottomY
    );
    // Feature 015 (T017/R4): composed detonation-only scale factor relative to the launch-plane
    // visualScale — computeDepthVisualScale(burst plane) × explosionScalePct/100 ÷ launch base.
    // Auto mode (burst==launch plane) ⇒ factor = pct/100 only; Mine never changes origin (FR-010).
    const burstPlaneCm = burstFixed ? options!.burstDepthCm! : depthCm;
    const burstVisualScale = computeDepthVisualScale(burstPlaneCm);
    const explosionScaleFactor = this.computeExplosionScaleFactor(
      options?.explosionScalePct,
      burstPlaneCm,
      visualScale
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
      options?.forcedSpectrumIndex,
      {
        usesSurfaceOrigin: !usesClassicScreenBase,
        visibleFloorY,
        visualScale,
        burstVisualScale,
        explosionScaleFactor,
        launchDist3D,
        // Fixed burst plane: the rocket departs from the launch plane Z and interpolates
        // to targetZ WITHIN the already-defined ascent time (Q3 — durations unchanged).
        launchPlaneZ: burstFixed ? baseZ : undefined,
        onSurfaceLaunchFlash:
          !usesClassicScreenBase && !isBehindHorizon
            ? this.emitSurfaceLaunchFlash
            : undefined,
      },
      // Feature 023 (T009): cascade-resolved scoped gates (undefined = inherit classic).
      options?.hideVisuals ?? false,
      options?.muteAudio ?? false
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

    const scenario = this.renderer.getScenario();
    const depthCm =
      options?.launchDepthCm !== undefined && Number.isFinite(options.launchDepthCm)
        ? options.launchDepthCm
        : getScenarioDefaultLaunchDepthCm(scenario);
    const usesClassicScreenBase =
      options?.usesClassicScreenBase ??
      (!getScenarioDefinition(scenario).hasTerrainSurface &&
        options?.launchDepthCm === undefined);
    const baseZ = launchDepthCmToWorldZ(depthCm);
    const visualScale = computeDepthVisualScale(depthCm);
    const jitterSpan = Math.min(2.0, Math.max(0.8, visualScale));

    // Feature 015 (FR-004/FR-010): FIXED burst plane only for rockets with ascent;
    // Mine ignores burstDepthCm and keeps its jet at the base/launch plane.
    const burstFixed =
      hasRocketAscent(type) &&
      options?.burstDepthCm !== undefined &&
      Number.isFinite(options.burstDepthCm);

    let targetZ: number;
    if (burstFixed) {
      // Fixed mode: exact world Z of the burst plane, NO per-seed jitter between mortiers.
      targetZ = launchDepthCmToWorldZ(options!.burstDepthCm!);
    } else if (options?.seed !== undefined) {
      enterMulberryState(mixSeed32((options.seed ^ 0x243f6a88) >>> 0));
      try {
        targetZ = usesClassicScreenBase
          ? rand(-8, 5)
          : baseZ + rand(-3.5, 3.5) * jitterSpan;
      } finally {
        exitMulberryState();
      }
    } else {
      targetZ = usesClassicScreenBase
        ? rand(-8, 5)
        : baseZ + rand(-3.5, 3.5) * jitterSpan;
    }

    const target = this.renderer.normalizedStageToWorld(clampedX, clampedY, targetZ);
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

    // Feature 015 (FR-004/R3): when the burst plane is fixed and differs from the launch
    // plane, the ORIGIN (bottomY/startX) is resolved on the LAUNCH plane surface while the
    // TARGET stays on the burst plane; occlusion/dist are computed at the detonation point.
    const originPlaneZ = burstFixed ? baseZ : targetZ;

    let bottomY: number;
    let startX: number | undefined;
    let launchTargetX = target.x;

    if (usesClassicScreenBase) {
      bottomY = this.renderer.getStageBottomWorldY(originPlaneZ);
      if (resolvedTraj.hasAscent) {
        const baseWorld = this.renderer.normalizedStageToWorld(
          resolvedTraj.launchX,
          1.0,
          originPlaneZ
        );
        startX = baseWorld.x;
      }
    } else {
      const originNx = resolvedTraj.hasAscent ? resolvedTraj.launchX : clampedX;
      const surfaceStart = this.renderer.stageNormalizedXOnSurface(
        originNx,
        originPlaneZ
      );
      bottomY = surfaceStart.y;
      if (resolvedTraj.hasAscent) {
        startX = surfaceStart.x;
      } else {
        launchTargetX = surfaceStart.x;
      }
    }

    const originX = startX ?? launchTargetX;
    // FR-004/R3: with a FIXED burst plane, launchDist3D and visibleFloorY are evaluated at the
    // DETONATION point; automatic mode keeps the exact legacy expressions (SC-005 retro-compat).
    const horizonEvalX = burstFixed ? launchTargetX : originX;
    const launchDist3D = this.burstCtx.computeDist3D(
      horizonEvalX,
      bottomY,
      targetZ
    );
    const { isBehindHorizon, visibleFloorY } = this.computeVisibleHorizonFloorY(
      scenario,
      horizonEvalX,
      targetZ,
      bottomY
    );
    // Feature 015 (T017/R4): composed detonation-only scale factor (see launchAtScreenPoint).
    const burstPlaneCm = burstFixed ? options!.burstDepthCm! : depthCm;
    const burstVisualScale = computeDepthVisualScale(burstPlaneCm);
    const explosionScaleFactor = this.computeExplosionScaleFactor(
      options?.explosionScalePct,
      burstPlaneCm,
      visualScale
    );

    this.rockets.launch(
      launchTargetX,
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
            startX,
            launchAngleDeg: resolvedTraj.launchAngleDeg,
            swayIntensity: resolvedTraj.swayIntensity,
            wobbleFreq: resolvedTraj.wobbleFreq,
            wobblePhase: resolvedTraj.wobblePhase,
            usesSurfaceOrigin: !usesClassicScreenBase,
            visibleFloorY,
            visualScale,
            burstVisualScale,
            explosionScaleFactor,
            launchDist3D,
            // Fixed burst plane: depart from the launch plane Z, interpolate to targetZ
            // within the already-defined ascent time (Q3 — timeline durations unchanged).
            launchPlaneZ: burstFixed ? baseZ : undefined,
            onSurfaceLaunchFlash:
              !usesClassicScreenBase && !isBehindHorizon
                ? this.emitSurfaceLaunchFlash
                : undefined,
          }
        : {
            usesSurfaceOrigin: !usesClassicScreenBase,
            visibleFloorY,
            visualScale,
            explosionScaleFactor,
            launchDist3D,
          },
      // Feature 023 (T009): cascade-resolved scoped gates (undefined = inherit classic).
      options?.hideVisuals ?? false,
      options?.muteAudio ?? false
    );
  }

  /**
   * Feature 015 (T017/R4): factor = computeDepthVisualScale(burst plane) × pct/100 divided by the
   * launch-plane base scale, so handleDetonate composes s = visualScale × factor back to the exact
   * detonation scale. Undefined/non-positive pct ⇒ 1 (legacy). Auto mode ⇒ burst==launch ⇒ cancels.
   */
  private computeExplosionScaleFactor(
    explosionScalePct: number | undefined,
    burstPlaneCm: number,
    launchVisualScale: number
  ): number {
    const pct =
      explosionScalePct !== undefined &&
      Number.isFinite(explosionScalePct) &&
      explosionScalePct > 0
        ? explosionScalePct / 100
        : 1;
    const burstScale = computeDepthVisualScale(burstPlaneCm);
    const base = launchVisualScale > 0.05 ? launchVisualScale : 1;
    return (burstScale * pct) / base;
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
    this.particleLights.clear();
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
    forcedSpectrumIndex?: number,
    visualScale = 1.0,
    explosionScaleFactor = 1.0
  ): void => {
    const ts = THREE.MathUtils.clamp(particleTimeScale, 0.05, 8.0);
    const fxTimeScale = THREE.MathUtils.clamp(ts, 0.25, 2.0);
    const invFxScale = 1.0 / fxTimeScale;
    const sBase =
      Number.isFinite(visualScale) && visualScale > 0.05 ? visualScale : 1.0;
    // Feature 015 (T017/R4): composed detonation-only scale —
    // computeDepthVisualScale(burst plane) × explosionScalePct/100. Applied EXCLUSIVELY to
    // detonation spawns (beginBurstScale, flash, light areaRadius, smoke puffs, light group and
    // burst generators); ascent/trail/muzzle flash keep the launch-plane base scale (FR-009/SC-004).
    const sFactor =
      Number.isFinite(explosionScaleFactor) && explosionScaleFactor > 0
        ? explosionScaleFactor
        : 1.0;
    const s = sBase * sFactor;
    const falloffDiv = s !== 1.0 ? Math.min(Math.pow(s, 1.4), 22.0) : 1.0;

    const prevSuppress = this.suppressAudio;
    if (silent) this.suppressAudio = true;

    const seeded = seed !== undefined;
    if (seeded) {
      enterMulberryState(mixSeed32((seed! ^ 0x517cc1b7) >>> 0));
    }

    const scenario = this.renderer.getScenario();
    const isNightBeach = scenario === 'night-beach';
    const baseSurfaceY = isNightBeach ? getNightBeachSurfaceY(cx, cz) : WATER_Y;
    const { visibleFloorY } = this.computeVisibleHorizonFloorY(
      scenario,
      cx,
      cz,
      baseSurfaceY
    );
    const minVisibleY = this.renderer.isSurfaceWaterActive()
      ? visibleFloorY
      : -1000;
    const isGroundEffect = type === 'mine';
    const isBicolor = type === 'pistil' || type === 'saturn' || type === 'palm';
    const useChromaticSplit =
      palette === 'multicolor' ||
      (type === 'falling-leaves' && palette === 'authentic');
    const isMulticolor = isBicolor || useChromaticSplit;

    const groupId = this.particleLights.allocateGroup(
      cx,
      cy,
      cz,
      s,
      isGroundEffect,
      isMulticolor,
      minVisibleY,
      useChromaticSplit
    );

    this.sparks.spawnTimeScale = ts;
    this.sparks.beginBurstScale(cx, cy, cz, s);
    this.sparks.beginBurstGroup(groupId, 0);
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
          2.6 * boomWeight * s, 19.5 * boomWeight * s, 0.24 * invFxScale, 1.35 * boomWeight
        );
        // Phase 1 transient aerial detonation flash; sustained glow is driven directly
        // by live particles via ParticleLightAggregator (Feature 011 — FR-001)
        const flashLightCol = mixRgb(primary, { r: 1, g: 0.96, b: 0.9 }, 0.22);
        this.lights.add(
          cx,
          cy,
          cz,
          flashLightCol.r,
          flashLightCol.g,
          flashLightCol.b,
          0.0085 / falloffDiv,
          1.96 * boomWeight,
          0.30 * invFxScale,
          {
            cloudGain: 1.0,
            areaRadius: 4.5 * s,
            hazeGain: 0.85,
            priority: 3,
          }
        );
      }

      // Toned-down central smoke puffs so Pistil/Heart/Ring/Brocade stay crisp on Fundo Preto (B10);
      // Night Beach boosts alpha gently and spawns ~35% extra plumes AFTER BURST_REGISTRY using an
      // isolated sub-seed so star burst geometry stays bit-for-bit identical across scenarios (FR-006).
      const smokePuffs = type === 'kamuro' || type === 'brocade' ? 10 : type === 'mine' ? 6 : 8;
      const alphaMin = isNightBeach ? 0.11 : 0.08;
      const alphaMax = isNightBeach ? 0.17 : 0.13;
      for (let i = 0; i < smokePuffs; i++) {
        const a1 = rand(0, Math.PI * 2);
        const a2 = Math.acos(rand(-1, 1));
        const rad = rand(0.6, 3.8) * s;
        const dx = Math.sin(a2) * Math.cos(a1);
        const dy = Math.cos(a2);
        const dz = Math.sin(a2) * Math.sin(a1);
        this.smoke.spawn(
          cx + dx * rad, cy + Math.abs(dy) * rad * (type === 'mine' ? 1 : 0) + (type === 'mine' ? 0 : dy * rad), cz + dz * rad,
          (dx * rand(1.2, 3.2) * fxTimeScale + WIND_X * 0.4) * s,
          ((type === 'mine' ? Math.abs(dy) : dy) * rand(1.0, 2.6) + 0.75) * fxTimeScale * s,
          dz * rand(1.0, 2.4) * fxTimeScale * s,
          rand(3.0, 4.8) * invFxScale, rand(8.5, 14.2) * boomWeight * s, rand(4.2, 6.8) * s, rand(alphaMin, alphaMax)
        );
      }

      BURST_REGISTRY[type](this.burstCtx, {
        cx, cy, cz, primary, secondary, palette, customColorHex, pan, boomWeight,
      });

      if (isNightBeach) {
        const extraPuffs = Math.max(2, Math.round(smokePuffs * 0.35));
        const extraSeed = mixSeed32(((seed ?? 1) ^ 0x9e3779b9) >>> 0);
        enterMulberryState(extraSeed);
        try {
          for (let i = 0; i < extraPuffs; i++) {
            const a1 = rand(0, Math.PI * 2);
            const a2 = Math.acos(rand(-1, 1));
            const rad = rand(1.4, 5.2) * s;
            const dx = Math.sin(a2) * Math.cos(a1);
            const dy = Math.cos(a2);
            const dz = Math.sin(a2) * Math.sin(a1);
            this.smoke.spawn(
              cx + dx * rad,
              cy + (type === 'mine' ? Math.abs(dy) * rad : dy * rad),
              cz + dz * rad,
              (dx * rand(1.4, 3.6) * fxTimeScale + WIND_X * 0.45) * s,
              ((type === 'mine' ? Math.abs(dy) : dy) * rand(1.1, 2.8) + 0.65) * fxTimeScale * s,
              dz * rand(1.2, 2.8) * fxTimeScale * s,
              rand(3.4, 5.4) * invFxScale,
              rand(10.0, 16.5) * boomWeight * s,
              rand(4.5, 7.2) * s,
              rand(0.10, 0.16)
            );
          }
        } finally {
          exitMulberryState();
        }
      }

      if (type !== 'mine' && !this.suppressAudio) {
        this.audio?.onBurst(pan, this.burstCtx.computeDist3D(cx, cy, cz), boomWeight, type);
      }
    } finally {
      this.sparks.endBurstGroup();
      this.sparks.endBurstScale();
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
      this.particleLights.step(clampedDt);
    } finally {
      this.suppressAudio = prevSuppress;
    }
  }

  /** Uploads current SparkPool / SmokePool / FlashPool / LightManager state to GPU */
  public commitToRenderer(): void {
    const isNightBeach = this.renderer.getScenario() === 'night-beach';
    const camY = this.renderer.camera?.position.y ?? DEFAULT_CAMERA_POSE.y;
    this.particleLights.refreshVisibilityFloors(
      isNightBeach,
      this.renderer.isSurfaceWaterActive(),
      camY,
      WATER_Y
    );
    this.lights.upload(
      this.renderer,
      this.ascentHideVisuals ? NO_ROCKET_LIGHTS : this.rockets.rockets,
      this.particleLights,
      this.sparks,
      this.elapsedTime
    );
    this.writeGpuBuffers();
  }

  public update(dt: number): void {
    this.stepSimulation(dt, false);
    this.commitToRenderer();
  }

  private fireCueDeterministic(
    cue: ShowCue,
    silent: boolean,
    resolveDepth?: CueLaunchDepthResolver,
    resolveAscent?: CueAscentPresentationResolver
  ): void {
    const timing = resolveCueTiming(cue);
    const depth = resolveDepth?.(cue);
    // Feature 023 (T009): presentation is cascade-resolved per cue (presentation-only —
    // never feeds the simulation signature, so determinism stays bit-identical).
    const ascent = resolveAscent?.(cue);
    this.launchAtNormalizedPoint(cue.x, cue.y, cue.type, cue.colorPalette, {
      ascentSec: timing.hasAscent ? timing.ascentSec : undefined,
      particleTimeScale: timing.particleTimeScale,
      seed: cue.seed,
      customColorHex: cue.customColorHex,
      silent,
      launchX: cue.launchX,
      launchAngleDeg: cue.launchAngleDeg,
      swayIntensity: cue.swayIntensity,
      launchDepthCm: depth?.effectiveCm,
      usesClassicScreenBase: depth?.usesClassicScreenBase,
      // Feature 015 (FR-016/R9): effective burst plane + explosion scale feed the launch so
      // scrub reconstruction is bit-identical for the same authorial configuration.
      burstDepthCm: depth?.burstDepthCm,
      explosionScalePct: cue.explosionScalePct,
      hideVisuals: ascent?.hideVisuals ?? false,
      muteAudio: ascent?.muteAudio ?? false,
    });
  }

  private buildCuesSignature(
    cues: readonly ShowCue[],
    resolveDepth?: CueLaunchDepthResolver
  ): string {
    const parts: string[] = [
      this.renderer.isWaterEnabled() ? 'w1' : 'w0',
      this.renderer.getScenario(),
    ];
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      const d = resolveDepth?.(c);
      // Feature 015: effective burst pair (`effectiveCm:configured?`) + explosion scale enter
      // the signature so any authorial change invalidates deterministic reconstruction.
      const burstCm =
        d?.burstDepthCm !== undefined && Number.isFinite(d.burstDepthCm)
          ? d.burstDepthCm
          : null;
      parts.push(
        `${c.id}|${c.type}|${c.colorPalette}|${c.customColorHex ?? ''}|${c.seed}|${c.startTime}|${c.x}|${c.y}|${c.customAscentSec ?? ''}|${c.customAfterglowSec ?? ''}|${c.launchX ?? ''}|${c.launchAngleDeg ?? ''}|${c.swayIntensity ?? ''}|${d ? `${d.effectiveCm}:${d.usesClassicScreenBase ? 1 : 0}` : ''}|${burstCm !== null ? `${burstCm}:1` : ':0'}|${c.explosionScalePct ?? ''}`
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
    forceRebuild = false,
    resolveDepth?: CueLaunchDepthResolver,
    // Feature 023 (T009): presentation-only resolver; never feeds the sim signature.
    resolveAscent?: CueAscentPresentationResolver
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
    const sig = this.buildCuesSignature(activeCues, resolveDepth);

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
          this.fireCueDeterministic(activeCues[nextIdx++], true, resolveDepth, resolveAscent);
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
      this.fireCueDeterministic(activeCues[nextIdx++], true, resolveDepth, resolveAscent);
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
          this.fireCueDeterministic(activeCues[nextIdx++], true, resolveDepth, resolveAscent);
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
  public previewSingleCue(
    cue: ShowCue,
    previewOffsetSec?: number,
    resolveDepth?: CueLaunchDepthResolver,
    resolveAscent?: CueAscentPresentationResolver
  ): void {
    const resolved = resolveCueTiming(cue);
    const defaultOffset =
      resolved.ascentSec +
      Math.min(0.55, Math.max(0.24, resolved.afterglowSec * 0.24));
    const offset = previewOffsetSec ?? defaultOffset;
    this.seekShowToTime([cue], cue.startTime + offset, true, resolveDepth, resolveAscent);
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
