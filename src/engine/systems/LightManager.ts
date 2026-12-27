import { SparkPool } from '../pools/SparkPool';
import { SceneRenderer } from '../SceneRenderer';
import { MAX_DYNAMIC_LIGHTS } from '../shaders';
import {
  ParticleLightAggregator,
  SustainedLightSink,
} from './ParticleLightAggregator';

export interface ActiveRocketLight {
  prevX: number;
  prevY: number;
  prevZ: number;
  launchFloorY?: number;
  visualScale?: number;
  trailColor: { r: number; g: number; b: number };
  /** Feature 023 (T008): when true, this ascending rocket is skipped from dynamic-light upload. */
  hideAscentVisual?: boolean;
}

export interface DynamicLightEntry {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  falloff: number;
  cloudGain: number;
  areaRadius: number;
  hazeGain: number;
  priority: number;
}

export type ResolvedLightSlot = DynamicLightEntry;

export interface LightMetadataOptions {
  cloudGain?: number;
  areaRadius?: number;
  hazeGain?: number;
  priority?: number;
}

interface TransientLight {
  active: boolean;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  age: number;
  duration: number;
  falloff: number;
  peakIntensity: number;
  cloudGain: number;
  areaRadius: number;
  hazeGain: number;
  priority: number;
}

const MAX_TRANSIENT_LIGHTS = 64;
// Feature 018 (FR-003): 64 transients + 32x3 sustained sub-lobes can reach ~160
// candidates in extreme finales; 128 silently dropped late candidates.
const MAX_CANDIDATE_LIGHTS = 192;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function entryLuminance(e: DynamicLightEntry): number {
  return Math.max(0.0001, e.r * 0.299 + e.g * 0.587 + e.b * 0.114);
}

export class LightManager implements SustainedLightSink {
  private readonly transients: TransientLight[] = [];
  private transientCount = 0;

  private readonly candidates: DynamicLightEntry[] = [];
  private candidateCount = 0;

  private lastUploadedCount = 0;

  constructor() {
    for (let i = 0; i < MAX_TRANSIENT_LIGHTS; i++) {
      this.transients.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        r: 0,
        g: 0,
        b: 0,
        age: 0,
        duration: 1,
        falloff: 0.01,
        peakIntensity: 0,
        cloudGain: 0,
        areaRadius: 2.0,
        hazeGain: 0,
        priority: 0,
      });
    }

    for (let i = 0; i < MAX_CANDIDATE_LIGHTS; i++) {
      this.candidates.push({
        x: 0,
        y: 0,
        z: 0,
        r: 0,
        g: 0,
        b: 0,
        falloff: 0.01,
        cloudGain: 0,
        areaRadius: 2.0,
        hazeGain: 0,
        priority: 0,
      });
    }
  }

  public add(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    falloff: number,
    peakIntensity: number,
    duration: number,
    meta?: LightMetadataOptions
  ): void {
    const safeDuration = Math.max(duration, 0.01);
    let slot = -1;
    if (this.transientCount < MAX_TRANSIENT_LIGHTS) {
      slot = this.transientCount++;
    } else {
      // Recycle the transient with smallest remaining intensity (deterministic, zero-GC)
      let weakestRem = Infinity;
      for (let i = 0; i < MAX_TRANSIENT_LIGHTS; i++) {
        const t = this.transients[i];
        const rem = t.peakIntensity * Math.max(0, 1 - t.age / t.duration);
        if (rem < weakestRem) {
          weakestRem = rem;
          slot = i;
        }
      }
      if (slot < 0) slot = 0;
    }

    const defaultIsAerial = falloff <= 0.028;
    const t = this.transients[slot];
    t.active = true;
    t.x = x;
    t.y = y;
    t.z = z;
    t.r = r;
    t.g = g;
    t.b = b;
    t.age = 0;
    t.duration = safeDuration;
    t.falloff = falloff;
    t.peakIntensity = peakIntensity;
    t.cloudGain =
      meta?.cloudGain !== undefined ? meta.cloudGain : defaultIsAerial ? 1.0 : 0.0;
    t.areaRadius = meta?.areaRadius !== undefined ? meta.areaRadius : 2.5;
    t.hazeGain =
      meta?.hazeGain !== undefined ? meta.hazeGain : defaultIsAerial ? 0.85 : 0.0;
    t.priority = meta?.priority !== undefined ? meta.priority : defaultIsAerial ? 3 : 1;
  }

  public update(dt: number): void {
    let i = 0;
    while (i < this.transientCount) {
      const t = this.transients[i];
      t.age += dt;
      if (t.age >= t.duration) {
        const last = --this.transientCount;
        if (i !== last) {
          const src = this.transients[last];
          t.x = src.x;
          t.y = src.y;
          t.z = src.z;
          t.r = src.r;
          t.g = src.g;
          t.b = src.b;
          t.age = src.age;
          t.duration = src.duration;
          t.falloff = src.falloff;
          t.peakIntensity = src.peakIntensity;
          t.cloudGain = src.cloudGain;
          t.areaRadius = src.areaRadius;
          t.hazeGain = src.hazeGain;
          t.priority = src.priority;
        }
        this.transients[last].active = false;
        continue;
      }
      i++;
    }
  }

  public pushCandidate(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    falloff: number,
    cloudGain: number,
    areaRadius: number,
    hazeGain: number,
    priority: number
  ): void {
    if (r + g + b <= 0.0005) return;
    if (this.candidateCount >= MAX_CANDIDATE_LIGHTS) return;
    const c = this.candidates[this.candidateCount++];
    c.x = x;
    c.y = y;
    c.z = z;
    c.r = r;
    c.g = g;
    c.b = b;
    c.falloff = clamp(falloff, 0.0001, 0.2);
    c.cloudGain = clamp(cloudGain, 0.0, 1.0);
    c.areaRadius = clamp(areaRadius, 0.8, 60.0);
    c.hazeGain = clamp(hazeGain, 0.0, 1.0);
    c.priority = clamp(priority, 0, 3);
  }

  /**
   * Zero-GC energy-conserving agglomerative merge reducing candidate lights to
   * MAX_DYNAMIC_LIGHTS (24) without abruptly dropping bright bursts or crossing
   * the cloudGate boundary (ground/rocket lights NEVER merge with aerial cloud lights).
   */
  public mergeToCapacity(maxSlots = MAX_DYNAMIC_LIGHTS): void {
    const cap = Math.max(1, Math.min(maxSlots, MAX_CANDIDATE_LIGHTS));
    const list = this.candidates;

    while (this.candidateCount > cap) {
      const n = this.candidateCount;
      let bestA = -1;
      let bestB = -1;
      let bestCost = Infinity;

      for (let i = 0; i < n - 1; i++) {
        const a = list[i];
        const aCloud = a.cloudGain > 0.0005;
        const lumA = entryLuminance(a);
        const prioMulA = a.priority >= 3 ? 3.5 : a.priority === 2 ? 1.5 : 1.0;

        for (let j = i + 1; j < n; j++) {
          const b = list[j];
          const bCloud = b.cloudGain > 0.0005;
          if (aCloud !== bCloud) continue; // Strict sameCloudGate isolation!

          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dz = a.z - b.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          const lumB = entryLuminance(b);
          const prioMulB = b.priority >= 3 ? 3.5 : b.priority === 2 ? 1.5 : 1.0;
          const minLum = lumA < lumB ? lumA : lumB;
          const cost = (distSq + 4.0) * minLum * (prioMulA < prioMulB ? prioMulA : prioMulB);

          if (cost < bestCost) {
            bestCost = cost;
            bestA = i;
            bestB = j;
          }
        }
      }

      // Fallback if all remaining pairs straddle the cloudGate boundary (extremely rare)
      if (bestA < 0) {
        let weakestIdx = 0;
        let weakestScore = Infinity;
        for (let i = 0; i < n; i++) {
          const score = entryLuminance(list[i]) * (1 + list[i].priority);
          if (score < weakestScore) {
            weakestScore = score;
            weakestIdx = i;
          }
        }
        const last = --this.candidateCount;
        if (weakestIdx !== last) {
          this.copyEntry(list[weakestIdx], list[last]);
        }
        continue;
      }

      const a = list[bestA];
      const b = list[bestB];
      const lumA = entryLuminance(a);
      const lumB = entryLuminance(b);
      const lumSum = lumA + lumB;
      const wA = lumA / lumSum;
      const wB = lumB / lumSum;

      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dz = a.z - b.z;
      const distAB = Math.sqrt(dx * dx + dy * dy + dz * dz);

      const sumR = a.r + b.r;
      const sumG = a.g + b.g;
      const sumB = a.b + b.b;
      // Gentle peak damping keeps combined intensity physically balanced without whiteout
      const peak = Math.max(sumR, sumG, sumB);
      const damp = peak > 3.2 ? (3.2 + (peak - 3.2) * 0.45) / peak : 1.0;

      a.x = a.x * wA + b.x * wB;
      a.y = a.y * wA + b.y * wB;
      a.z = a.z * wA + b.z * wB;
      a.r = sumR * damp;
      a.g = sumG * damp;
      a.b = sumB * damp;

      const minRad = a.areaRadius < b.areaRadius ? a.areaRadius : b.areaRadius;
      // Feature 018 (FR-003/FR-005): luminance-weighted second moment instead of
      // the old step expansion max(maxRad, 0.5*distAB + 0.5*minRad). When a dying
      // faint light (wB -> 0) is folded in, wA*wB*distAB^2 -> 0 smoothly, so no
      // areaRadius jump occurs when the candidate count crosses 24 <-> 25.
      const mergedRadSq =
        wA * a.areaRadius * a.areaRadius +
        wB * b.areaRadius * b.areaRadius +
        wA * wB * distAB * distAB;
      a.areaRadius = clamp(
        Math.max(minRad, Math.sqrt(mergedRadSq)),
        0.8,
        60.0
      );
      a.cloudGain = clamp(a.cloudGain * wA + b.cloudGain * wB, 0.0, 1.0);
      a.hazeGain = clamp(a.hazeGain * wA + b.hazeGain * wB, 0.0, 1.0);

      // Weighted harmonic mean falloff softened slightly by merged spread
      const harmFalloff =
        1.0 / (wA / Math.max(a.falloff, 0.0001) + wB / Math.max(b.falloff, 0.0001));
      // Feature 018: pair balance 2*sqrt(wA*wB) in [0, 1] scales the spread
      // softening by pair equilibrium — a vanishing partner (wB -> 0) fades the
      // softening out continuously instead of flipping falloff in a step.
      const pairBalance = 2.0 * Math.sqrt(wA * wB);
      const spreadSoften =
        a.cloudGain > 0.0005 ? 1.0 / (1.0 + distAB * 0.012 * pairBalance) : 1.0;
      const minFloor = a.cloudGain <= 0.0005 && a.priority === 0 && b.priority === 0 ? 0.05 : 0.0001;
      a.falloff = clamp(harmFalloff * spreadSoften, minFloor, 0.2);
      a.priority = a.priority > b.priority ? a.priority : b.priority;

      const last = --this.candidateCount;
      if (bestB !== last) {
        this.copyEntry(list[bestB], list[last]);
      }
    }
  }

  private copyEntry(dst: DynamicLightEntry, src: DynamicLightEntry): void {
    dst.x = src.x;
    dst.y = src.y;
    dst.z = src.z;
    dst.r = src.r;
    dst.g = src.g;
    dst.b = src.b;
    dst.falloff = src.falloff;
    dst.cloudGain = src.cloudGain;
    dst.areaRadius = src.areaRadius;
    dst.hazeGain = src.hazeGain;
    dst.priority = src.priority;
  }

  public getLastUploadedCount(): number {
    return this.lastUploadedCount;
  }

  /** Read-only view of the resolved light slots from the most recent upload (indices 0..getLastUploadedCount()-1) */
  public getResolvedSlot(index: number): Readonly<ResolvedLightSlot> {
    return this.candidates[index];
  }

  public upload(
    renderer: SceneRenderer,
    rockets: readonly ActiveRocketLight[],
    aggregator?: ParticleLightAggregator,
    sparks?: SparkPool,
    elapsedTime = 0
  ): void {
    this.candidateCount = 0;

    // 1. Transient pulses (aerial detonation flashes, Multi-Break stages, surface mortar ignitions)
    for (let i = this.transientCount - 1; i >= 0; i--) {
      const l = this.transients[i];
      const u = clamp(l.age / l.duration, 0, 1);
      const envelope = Math.pow(1 - u, 1.85);
      const intensity = l.peakIntensity * envelope;
      this.pushCandidate(
        l.x,
        l.y,
        l.z,
        l.r * intensity,
        l.g * intensity,
        l.b * intensity,
        l.falloff,
        l.cloudGain,
        l.areaRadius,
        l.hazeGain,
        l.priority
      );
    }

    // 2. Sustained emitters aggregated directly from live SparkPool particles
    if (aggregator && sparks) {
      aggregator.aggregate(sparks, elapsedTime, this);
    }

    // 3. Ascending rockets (strictly gated out of clouds: cloudGain=0, falloff=0.05)
    for (let i = 0; i < rockets.length; i++) {
      const r = rockets[i];
      // Feature 023 (T008): per-rocket scoped hiding skips this rocket's ascent light only.
      if (r.hideAscentVisual) continue;
      const floorY = r.launchFloorY ?? -2.0;
      const vScale = r.visualScale ?? 1.0;
      const emergeSpan = 4.5 * Math.max(1.0, vScale * 0.85);
      const emerge = Math.min(1, Math.max(0, (r.prevY - floorY) / emergeSpan));
      if (emerge <= 0.01) continue;
      // CRITICAL: keep rocket falloff strictly >= 0.048 (> 0.028 cloud shader burst gate)
      // AND cloudGain === 0.0 so ascending rockets NEVER illuminate volumetric clouds!
      this.pushCandidate(
        r.prevX,
        r.prevY,
        r.prevZ,
        r.trailColor.r * 0.7 * emerge,
        r.trailColor.g * 0.7 * emerge,
        r.trailColor.b * 0.7 * emerge,
        0.05,
        0.0,
        1.2 * vScale,
        0.0,
        0
      );
    }

    if (this.candidateCount > MAX_DYNAMIC_LIGHTS) {
      this.mergeToCapacity(MAX_DYNAMIC_LIGHTS);
    }

    for (let slot = 0; slot < this.candidateCount; slot++) {
      const c = this.candidates[slot];
      renderer.setDynamicLight(
        slot,
        c.x,
        c.y,
        c.z,
        c.falloff,
        c.r,
        c.g,
        c.b,
        c.cloudGain,
        c.areaRadius,
        c.hazeGain
      );
    }

    this.lastUploadedCount = this.candidateCount;
    renderer.clearDynamicLightsFrom(this.candidateCount);
  }

  public updateAndUpload(
    dt: number,
    renderer: SceneRenderer,
    rockets: readonly ActiveRocketLight[],
    aggregator?: ParticleLightAggregator,
    sparks?: SparkPool,
    elapsedTime = 0
  ): void {
    this.update(dt);
    this.upload(renderer, rockets, aggregator, sparks, elapsedTime);
  }

  public clear(): void {
    for (let i = 0; i < this.transientCount; i++) {
      this.transients[i].active = false;
    }
    this.transientCount = 0;
    this.candidateCount = 0;
    this.lastUploadedCount = 0;
  }
}
