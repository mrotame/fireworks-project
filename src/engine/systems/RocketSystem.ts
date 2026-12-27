import * as THREE from 'three';
import {
  AscentStyle,
  ColorPaletteId,
  FireworkAudioEvents,
  FireworkTypeId,
  RGB,
} from '../../types';
import {
  FIREWORK_PRESETS,
  GOLD_WARM,
  SILVER_BRIGHT,
  enterMulberryState,
  exitMulberryState,
  jitterRgb,
  rand,
  rngNext,
  rngUint32,
  skipRngDraws,
} from '../presets';
import { mixSeed32 } from '../../show/SeededRandom';
import {
  computeQuadraticControlX,
  swayIntensityToWorldAmp,
} from '../../show/RocketTrajectory';
import { SparkPool } from '../pools/SparkPool';
import { SmokePool } from '../pools/SmokePool';
import { ActiveRocketLight } from './LightManager';
import { estimateRocketFlightTime } from '../../show/FireworkCatalog';

export { estimateRocketFlightTime };

export interface RocketTrajectoryOptions {
  /** Resolved world-space base launch X (projected from normalized launchX) */
  startX?: number;
  /** Resolved departure angle in degrees from vertical in [-60, +60] */
  launchAngleDeg?: number;
  /** Resolved lateral sway intensity in [0, 1] (0 = zero oscillation) */
  swayIntensity?: number;
  /** Optional deterministic wobble frequency */
  wobbleFreq?: number;
  /** Optional deterministic wobble phase */
  wobblePhase?: number;
  /** True when rocket emerges from a real 3D scenario surface (sand/ocean) instead of classic screen bottom */
  usesSurfaceOrigin?: boolean;
  /**
   * Feature 015: world Z of the LAUNCH plane when the burst plane is fixed and separate.
   * The rocket departs at startZ = launchPlaneZ (no per-seed jitter) and interpolates to
   * targetZ within the same flightTime (Q3 — ascent duration unchanged). Undefined = legacy
   * behavior (startZ derived from targetZ with natural jitter).
   */
  launchPlaneZ?: number;
  /** Minimum world Y where the rocket becomes visible above the curved horizon line-of-sight */
  visibleFloorY?: number;
  /** Soft compensated visual scale factor (1.0 at classic 660 cm) */
  visualScale?: number;
  /**
   * Feature 015: depth visual scale of the BURST plane (separate from launch plane).
   * Keeps minBurstY anchored to the detonation plane rather than inflating the burst
   * height when launching far behind the burst plane.
   */
  burstVisualScale?: number;
  /**
   * Feature 015 (T017): composed detonation scale multiplier over the launch-plane visualScale —
   * `computeDepthVisualScale(burst plane) × explosionScalePct/100` factored by the launch base.
   * Default 1.0 = legacy behavior. NEVER affects ascent/trail/muzzle flash (FR-009/SC-004).
   */
  explosionScaleFactor?: number;
  /** Real 3D distance from camera to launch point for spatial mortar audio */
  launchDist3D?: number;
  /** Optional callback to emit a subtle mortar ignition flash on the launch surface */
  onSurfaceLaunchFlash?: (
    x: number,
    y: number,
    z: number,
    scale: number,
    color: RGB
  ) => void;
}

export interface Rocket extends ActiveRocketLight {
  startX: number;
  startY: number;
  startZ: number;
  launchFloorY: number;
  visualScale: number;
  /** Feature 015 (T017): composed detonation-only scale multiplier (default 1.0) */
  explosionScaleFactor: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  controlX: number;
  height: number;
  hasQuadraticCurve: boolean;
  vx0: number;
  vy0: number;
  vz0: number;
  gravity: number;
  flightTime: number;
  age: number;
  wobbleFreq: number;
  wobbleAmp: number;
  wobblePhase: number;
  shedAccum: number;
  smokeAccum: number;
  type: FireworkTypeId;
  colorPalette: ColorPaletteId;
  customColorHex?: string;
  seed?: number;
  rngState: number;
  silent: boolean;
  forcedSpectrumIndex?: number;
  ascentStyle: AscentStyle;
  boomWeight: number;
  pan: number;
  particleTimeScale: number;
  /** Feature 023 (T007): effective per-rocket ascent visual suppression (global OR scoped override). */
  hideVisualsEffective: boolean;
  /** Feature 023 (T007): effective per-rocket launch-audio muting (global OR scoped override). */
  muteAudioEffective: boolean;
  }

export interface RocketDetonationCallback {
  (
    cx: number,
    cy: number,
    cz: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    pan: number,
    boomWeight: number,
    particleTimeScale?: number,
    seed?: number,
    customColorHex?: string,
    silent?: boolean,
    forcedSpectrumIndex?: number,
    visualScale?: number,
    /** Feature 015 (T017): composed detonation-only scale multiplier (default 1.0) */
    explosionScaleFactor?: number
  ): void;
}

export interface SimpleGpuSpawner {
  queueSpawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    r: number,
    g: number,
    b: number,
    curveId: number,
    size: number,
    brightness: number,
    heat: number,
    streakTime: number,
    quadDrag: number,
    linDrag: number,
    gravScale: number,
    turbulence: number,
    flickerFreq: number,
    flickerMode: number,
    isRocket?: number
  ): boolean;
}

export class RocketSystem {
  public readonly rockets: Rocket[] = [];

  /**
   * Feature 019 (T005/R2): presentation-only ascent suppression flags, propagated by
   * FireworkEngine.setAscentPresentation. When hideAscentVisuals is true, the rocket still
   * exists in simulation (ballistics/flightTime/detonation/rngState untouched) but emits no
   * head/tail sparks and no launch smoke. Default false = classic behavior.
   */
  public hideAscentVisuals = false;

  /**
   * Feature 019 (T007/R3): when true, launches emit no audio.onLaunch (mortar/whistle).
   * Bursts and the Mine continuous jet are untouched. Default false = classic behavior.
   */
  public muteLaunchAudio = false;

  public clear(): void {
    this.rockets.length = 0;
  }

  public launch(
    targetX: number,
    targetY: number,
    targetZ: number,
    bottomY: number,
    pan: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    onDetonate: RocketDetonationCallback,
    audio?: FireworkAudioEvents,
    waterEnabled = false,
    waterY = -2.0,
    customFlightTime?: number,
    particleTimeScale = 1.0,
    seed?: number,
    customColorHex?: string,
    silent = false,
    forcedSpectrumIndex?: number,
    trajectory?: RocketTrajectoryOptions,
    /**
     * Feature 023 (T027): per-rocket ascent-presentation scoped overrides.
     * `undefined` = inherit the global feature-019 flag; explicit `true`/`false`
     * STRICTLY wins over the global (an explicit `false` re-enables the ascent
     * even when the project global hides it — FR-003/SC-003).
     */
    scopedHideAscentVisuals?: boolean,
    scopedMuteLaunchAudio?: boolean
  ): void {
    const preset =
      FIREWORK_PRESETS.find((p) => p.id === type) ?? FIREWORK_PRESETS[0];
    // Feature 023 (T027): strict precedence — scoped decision (when present) beats global.
    const hideVisualsEffective =
      scopedHideAscentVisuals ?? this.hideAscentVisuals;
    const muteAudioEffective = scopedMuteLaunchAudio ?? this.muteLaunchAudio;
    const usesSurfaceOrigin = trajectory?.usesSurfaceOrigin ?? false;
    const visualScale =
      trajectory?.visualScale !== undefined &&
      Number.isFinite(trajectory.visualScale)
        ? trajectory.visualScale
        : 1.0;
    // Feature 015 (T017): composed detonation-only scale multiplier (default 1.0 = legacy).
    const explosionScaleFactor =
      trajectory?.explosionScaleFactor !== undefined &&
      Number.isFinite(trajectory.explosionScaleFactor) &&
      trajectory.explosionScaleFactor > 0
        ? trajectory.explosionScaleFactor
        : 1.0;

    // M9 ground-effect bypass ('none' -> Mine fires directly from real curved surface or classic base)
    if ((preset.ascentStyle as string) === 'none') {
      const launchY = usesSurfaceOrigin
        ? bottomY + 0.65
        : waterEnabled
          ? Math.max(bottomY, waterY + 0.55)
          : bottomY;
      onDetonate(
        targetX,
        launchY,
        targetZ,
        type,
        colorPalette,
        pan,
        preset.boomWeight,
        particleTimeScale,
        seed,
        customColorHex,
        silent,
        forcedSpectrumIndex,
        visualScale,
        explosionScaleFactor
      );
      return;
    }

    const visibleFloorY =
      trajectory?.visibleFloorY !== undefined &&
      Number.isFinite(trajectory.visibleFloorY)
        ? Math.max(bottomY, trajectory.visibleFloorY)
        : bottomY;
    const burstVisualScale =
      trajectory?.burstVisualScale !== undefined &&
      Number.isFinite(trajectory.burstVisualScale) &&
      trajectory.burstVisualScale > 0
        ? trajectory.burstVisualScale
        : visualScale;
    const minBurstY = visibleFloorY + Math.max(10, 10 * burstVisualScale);
    const finalTargetY = targetY < minBurstY ? minBurstY : targetY;

    const initialRngState =
      seed !== undefined ? mixSeed32(seed) : (rngUint32() || 1);
    enterMulberryState(initialRngState);
    let startX = 0;
    let startZ = 0;
    let wobbleFreq = 0;
    let wobbleAmp = 0;
    let wobblePhase = 0;
    let nextRngState = initialRngState;
    try {
      const randStartX = targetX + rand(-5.5, 5.5) * Math.min(visualScale, 2.2);
      // Feature 015 (FR-004): with a fixed burst plane the rocket departs exactly at the
      // launch plane Z (no per-seed jitter); automatic mode keeps the legacy jitter around
      // targetZ. The rand draw is preserved in both branches to keep the RNG stream stable.
      const legacyStartZJitter =
        targetZ +
        rand(-2.5, 2.5) * (usesSurfaceOrigin ? Math.min(visualScale, 1.5) : 1.0);
      const hasLaunchPlane =
        trajectory?.launchPlaneZ !== undefined &&
        Number.isFinite(trajectory.launchPlaneZ);
      startZ = hasLaunchPlane ? trajectory!.launchPlaneZ! : legacyStartZJitter;
      const randWobbleFreq = rand(14, 22);
      const randWobbleAmp = rand(0.18, 0.42);
      const randWobblePhase = rand(0, Math.PI * 2);

      startX =
        trajectory?.startX !== undefined && Number.isFinite(trajectory.startX)
          ? trajectory.startX
          : randStartX;
      wobbleFreq =
        trajectory?.wobbleFreq !== undefined && Number.isFinite(trajectory.wobbleFreq)
          ? trajectory.wobbleFreq
          : randWobbleFreq;
      const baseWobbleAmp =
        trajectory?.swayIntensity !== undefined &&
        Number.isFinite(trajectory.swayIntensity)
          ? swayIntensityToWorldAmp(trajectory.swayIntensity)
          : randWobbleAmp;
      wobbleAmp =
        visualScale === 1.0
          ? baseWobbleAmp
          : baseWobbleAmp * Math.pow(visualScale, 0.8);
      wobblePhase =
        trajectory?.wobblePhase !== undefined && Number.isFinite(trajectory.wobblePhase)
          ? trajectory.wobblePhase
          : randWobblePhase;
    } finally {
      nextRngState = exitMulberryState();
    }

    const startY = usesSurfaceOrigin ? bottomY : bottomY - 1.5;
    const height = Math.max(finalTargetY - startY, 8);
    const hasQuadraticCurve =
      trajectory?.launchAngleDeg !== undefined &&
      Number.isFinite(trajectory.launchAngleDeg);
    const controlX = hasQuadraticCurve
      ? computeQuadraticControlX(startX, height, trajectory!.launchAngleDeg!)
      : 0.5 * (startX + targetX);

    const hasCustomFlight =
      customFlightTime !== undefined && Number.isFinite(customFlightTime);
    const normalizedHeightForFlight =
      visualScale === 1.0 ? height : height / Math.pow(visualScale, 0.65);
    const flightTime = hasCustomFlight
      ? THREE.MathUtils.clamp(customFlightTime!, 0.25, 29.65)
      : estimateRocketFlightTime(normalizedHeightForFlight);

    // Exact monotonic analytic ballistic parabola reaching exact targetY at t = flightTime
    let gRocket: number;
    let vy0: number;
    if (hasCustomFlight) {
      const vApex = Math.min(4.2 * visualScale, (0.35 * height) / flightTime);
      gRocket = Math.max(
        0.001,
        (2 * (height - vApex * flightTime)) / (flightTime * flightTime)
      );
      vy0 = height / flightTime + 0.5 * gRocket * flightTime;
    } else {
      const vApex = 4.2 * Math.max(1.0, visualScale * 0.75);
      gRocket = Math.max(
        12,
        (2 * (height - vApex * flightTime)) / (flightTime * flightTime)
      );
      vy0 = vApex + gRocket * flightTime;
    }
    const vx0 = (targetX - startX) / flightTime;
    const vz0 = (targetZ - startZ) / flightTime;

    const trailColor: RGB =
      preset.ascentStyle === 'silver-fine'
        ? SILVER_BRIGHT
        : preset.ascentStyle === 'thick-gold'
          ? GOLD_WARM
          : { r: 1.0, g: 0.76, b: 0.36 };

    if (usesSurfaceOrigin && !hideVisualsEffective) {
      trajectory?.onSurfaceLaunchFlash?.(
        startX,
        startY + 0.45,
        startZ,
        visualScale,
        trailColor
      );
    }

    this.rockets.push({
      startX,
      startY,
      startZ,
      launchFloorY: usesSurfaceOrigin ? visibleFloorY : waterY,
      visualScale,
      explosionScaleFactor,
      targetX,
      targetY: finalTargetY,
      targetZ,
      controlX,
      height,
      hasQuadraticCurve,
      vx0,
      vy0,
      vz0,
      gravity: gRocket,
      flightTime,
      age: 0,
      wobbleFreq,
      wobbleAmp,
      wobblePhase,
      prevX: startX,
      prevY: startY,
      prevZ: startZ,
      shedAccum: 0,
      smokeAccum: 0,
      type,
      colorPalette,
      customColorHex,
      seed,
      rngState: nextRngState,
      silent,
      forcedSpectrumIndex,
      ascentStyle: preset.ascentStyle,
      boomWeight: preset.boomWeight,
      pan,
      particleTimeScale,
      trailColor,
      // Feature 023 (T027): effective per-rocket gates resolved at launch time with
      // STRICT precedence (scoped decision wins; undefined inherits the global);
      // update-loop gates read these.
      hideVisualsEffective,
      muteAudioEffective,
      // Feature 023 (T008): the same effective gate skips this rocket's ascent light.
      hideAscentVisual: hideVisualsEffective,
    });

    // Feature 019 (T007/R3): muteLaunchAudio suppresses ONLY the mortar/whistle ascent event;
    // bursts, the Mine continuous jet and the silent-per-cue flag stay orthogonal.
    // Feature 023 (T027): strict precedence — the scoped decision wins when present.
    if (!silent && !muteAudioEffective) {
      audio?.onLaunch(
        pan,
        preset.ascentStyle,
        flightTime,
        trajectory?.launchDist3D
      );
    }
  }

  public update(
    dt: number,
    sparks: SparkPool,
    smoke: SmokePool,
    onDetonate: RocketDetonationCallback,
    gpuSparks?: SimpleGpuSpawner
  ): void {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      const t = Math.min(r.age, r.flightTime);
      const progress = t / r.flightTime;

      const wobbleEnv = Math.sin(progress * Math.PI);
      const wobbleX =
        r.wobbleAmp > 0
          ? Math.sin(t * r.wobbleFreq + r.wobblePhase) * r.wobbleAmp * wobbleEnv
          : 0;
      const wobbleZ =
        r.wobbleAmp > 0
          ? Math.cos(t * r.wobbleFreq * 0.85 + r.wobblePhase) *
            r.wobbleAmp *
            0.5 *
            wobbleEnv
          : 0;

      const y = r.startY + r.vy0 * t - 0.5 * r.gravity * t * t;
      let baseX: number;
      if (r.hasQuadraticCurve) {
        const rawU = (y - r.startY) / r.height;
        const u = rawU < 0 ? 0 : rawU > 1 ? 1 : rawU;
        const invU = 1 - u;
        baseX =
          invU * invU * r.startX +
          2 * invU * u * r.controlX +
          u * u * r.targetX;
      } else {
        baseX = r.startX + r.vx0 * t;
      }
      const x = baseX + wobbleX;
      const z = r.startZ + r.vz0 * t + wobbleZ;

      const invDt = 1.0 / Math.max(dt, 0.001);
      const vx = (x - r.prevX) * invDt;
      const vy = (y - r.prevY) * invDt;
      const vz = (z - r.prevZ) * invDt;

      const isThickGold = r.ascentStyle === 'thick-gold';
      const isSilver = r.ascentStyle === 'silver-fine';
      const isCracklingTail = r.ascentStyle === 'crackling-tail';
      const isWhistle = r.ascentStyle === 'whistle';

      const vScale = r.visualScale;
      const sizeScale = vScale === 1.0 ? 1.0 : Math.pow(vScale, 0.82);
      const headLife = Math.max(dt * 1.85, 0.034);
      const headSize = (isThickGold ? 0.42 : isWhistle ? 0.30 : 0.27) * sizeScale;
      const headBright = isThickGold ? 1.65 : 1.35;
      const headStreak = isThickGold ? 0.068 : 0.052;
      const cullCutoff =
        sparks.replayTargetTime >= 0 ? sparks.replayTargetTime - 0.02 : -1;

      enterMulberryState(r.rngState);
      try {
        // Feature 019 (T005/R2): presentation gate — when hiding ascent visuals, skip ALL
        // ascent spawn draws (head/tail sparks and launch smoke). Ballistics, flightTime,
        // detonation and the rngState pipeline stay intact; the rocket rngState is not
        // consumed downstream of ascent.
        if (r.hideVisualsEffective) {
          // No-op: zero ascent presentation for this frame.
        } else if (cullCutoff >= 0 && sparks.replayCurrentTime + headLife < cullCutoff) {
          // Pure leaf head spark expires before scrub target: O(1) RNG parity skip
          skipRngDraws(2);
        } else if (
          !gpuSparks?.queueSpawn(
            x, y, z,
            vx * 0.85, vy * 0.85, vz * 0.85,
            headLife,
            r.trailColor.r, r.trailColor.g, r.trailColor.b, 0,
            headSize, headBright, 1.0, headStreak,
            0.02 / vScale, 0.2, 0.2 * vScale, 0, 0, 0, 1
          )
        ) {
          const headIdx = sparks.spawn(
            x, y, z,
            vx * 0.85, vy * 0.85, vz * 0.85,
            headLife,
            r.trailColor.r, r.trailColor.g, r.trailColor.b, 0,
            headSize, headBright, 1.0, headStreak,
            0.02 / vScale, 0.2, 0.2 * vScale, 0
          );
          if (headIdx >= 0 && sparks.isRocket) sparks.isRocket[headIdx] = 1;
        }

        const baseRate = isThickGold ? 175 : isCracklingTail ? 140 : isWhistle ? 120 : 105;
        const slowShedScale =
          r.flightTime > 1.8
            ? THREE.MathUtils.clamp(1.6 / r.flightTime, 0.25, 1.0)
            : 1.0;
        const rate = baseRate * slowShedScale;
        r.shedAccum += rate * dt;
        const count = Math.floor(r.shedAccum);
        r.shedAccum -= count;

        const spread = (isThickGold ? 2.6 : isCracklingTail ? 3.8 : 1.7) * vScale;
        const tailCurve = isSilver || isWhistle ? 6 : isCracklingTail ? 7 : 1;
        const maxTailLife = isThickGold ? 1.35 : isSilver ? 0.62 : 0.72;

        if (r.hideVisualsEffective) {
          // Feature 019 (T005/R2): gate — zero tail sparks during ascent.
        } else if (
          count > 0 &&
          cullCutoff >= 0 &&
          sparks.replayCurrentTime + maxTailLife < cullCutoff
        ) {
          // All tail sparks emitted this step expire before scrub target: O(1) RNG parity skip
          skipRngDraws(count * (isThickGold || isCracklingTail ? 16 : 15));
        } else {
          for (let s = 0; s < count; s++) {
            const frac = (s + rngNext()) / Math.max(count, 1);
            const sx = r.prevX + (x - r.prevX) * frac + rand(-0.08, 0.08) * vScale;
            const sy = r.prevY + (y - r.prevY) * frac + rand(-0.08, 0.08) * vScale;
            const sz = r.prevZ + (z - r.prevZ) * frac + rand(-0.08, 0.08) * vScale;

            const life = isThickGold
              ? rand(0.75, 1.35)
              : isSilver
                ? rand(0.32, 0.62)
                : rand(0.38, 0.72);

            const col = isThickGold
              ? jitterRgb(GOLD_WARM, 0.07)
              : isSilver
                ? jitterRgb(SILVER_BRIGHT, 0.05)
                : jitterRgb(r.trailColor, 0.08);

            const svx = -vx * 0.05 + rand(-spread, spread);
            const svy = -vy * 0.06 + rand(-spread * 0.7, spread * 0.4);
            const svz = -vz * 0.05 + rand(-spread, spread);
            const sSize = (isThickGold ? rand(0.16, 0.28) : rand(0.1, 0.18)) * sizeScale;
            const sBright = isThickGold ? rand(0.85, 1.25) : rand(0.55, 0.95);
            const sHeat = isThickGold ? 0.65 : 0.45;
            const sStreak = isThickGold ? 0.048 : 0.032;
            const sGrav = (isThickGold ? 0.45 : 0.6) * vScale;
            const sTurb = (isThickGold ? 2.8 : 1.8) * vScale;
            const fFreq = isThickGold || isCracklingTail ? rand(26, 48) : 0;
            const fMode = isCracklingTail ? 1.0 : isThickGold ? 0.5 : 0;

            if (cullCutoff >= 0 && sparks.replayCurrentTime + life < cullCutoff) {
              skipRngDraws(2);
            } else if (
              !gpuSparks?.queueSpawn(
                sx, sy, sz, svx, svy, svz, life,
                col.r, col.g, col.b, tailCurve,
                sSize, sBright, sHeat, sStreak,
                0.22 / vScale, 1.8, sGrav, sTurb, fFreq, fMode, 1
              )
            ) {
              const idx = sparks.spawn(
                sx, sy, sz, svx, svy, svz, life,
                col.r, col.g, col.b, tailCurve,
                sSize, sBright, sHeat, sStreak,
                0.22 / vScale, 1.8, sGrav, sTurb
              );
              if (idx >= 0 && sparks.isRocket) sparks.isRocket[idx] = 1;
              if (fFreq > 0) sparks.setFlicker(idx, fFreq, fMode);
            }
          }
        }

        // Feature 019 (T005/R2): gate — zero launch smoke during ascent (accumulator untouched).
        if (!r.hideVisualsEffective) {
          r.smokeAccum += (isThickGold ? 16 : 9) * dt;
          while (r.smokeAccum >= 1) {
            r.smokeAccum -= 1;
            smoke.spawn(
              x + rand(-0.3, 0.3) * vScale,
              y + rand(-0.3, 0.3) * vScale,
              z + rand(-0.3, 0.3) * vScale,
              rand(-0.4, 0.4) * vScale,
              rand(0.2, 0.7) * vScale,
              rand(-0.3, 0.3) * vScale,
              rand(1.2, 2.0),
              rand(3.8, 5.8) * vScale,
              rand(3.2, 5.2) * vScale,
              isThickGold ? 0.22 : 0.14
            );
          }
        }
      } finally {
        r.rngState = exitMulberryState();
      }

      r.prevX = x;
      r.prevY = y;
      r.prevZ = z;

      if (r.age >= r.flightTime) {
        onDetonate(
          r.targetX,
          r.targetY,
          r.targetZ,
          r.type,
          r.colorPalette,
          r.pan,
          r.boomWeight,
          r.particleTimeScale,
          r.seed,
          r.customColorHex,
          r.silent,
          r.forcedSpectrumIndex,
          r.visualScale,
          r.explosionScaleFactor
        );
        this.rockets.splice(i, 1);
      }
    }
  }
}
