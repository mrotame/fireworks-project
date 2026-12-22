import {
  DEFAULT_CAMERA_POSE,
  getNightBeachHorizonDistance,
  getNightBeachHorizonSlope,
  getNightBeachSurfaceY,
} from '../../show/CameraState';
import { NO_BURST_GROUP, SparkPool } from '../pools/SparkPool';

export const MAX_BURST_GROUPS = 32;
export const LOBES_PER_GROUP = 3;
const TOTAL_LOBE_SLOTS = MAX_BURST_GROUPS * LOBES_PER_GROUP;

/** Default sustained cloud gain for aerial particle canopies (25%-40% of initial flash — FR-005) */
export const SUSTAINED_AERIAL_CLOUD_GAIN = 0.34;
export const SUSTAINED_AERIAL_HAZE_GAIN = 1.0;
export const GROUND_EFFECT_HAZE_GAIN = 0.35;

export interface ActiveBurstGroup {
  active: boolean;
  originX: number;
  originY: number;
  originZ: number;
  visualScale: number;
  isGroundEffect: boolean;
  isMulticolor: boolean;
  minVisibleY: number;
  popEnergy: number;
  popR: number;
  popG: number;
  popB: number;
  popX: number;
  popY: number;
  popZ: number;
  /** Internal: true when multicolor chromatic sectoring is active (palette=multicolor or authentic falling-leaves) */
  useChromaticSplit: boolean;
  /** Internal: simulation age since slot allocation for deterministic recycling */
  ageSinceAlloc: number;
  /** Internal: last frame's total luminous weight for deterministic recycling */
  lastLiveEnergy: number;
  /** Internal: cached 1 / visualScale^0.85 for zero-pow hot-loop normalization */
  invSizeScale: number;
}

export interface SustainedLightSink {
  pushCandidate(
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
  ): void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const THERMAL_LUT_WIDTH = 256;
const THERMAL_LUT_HEIGHT = 8;
let cachedThermalLut: Float32Array | null = null;

function getThermalLut(): Float32Array {
  if (cachedThermalLut) return cachedThermalLut;
  const lut = new Float32Array(THERMAL_LUT_WIDTH * THERMAL_LUT_HEIGHT * 4);
  const write = (row: number, x: number, r: number, g: number, b: number, a: number) => {
    const idx = (row * THERMAL_LUT_WIDTH + x) * 4;
    lut[idx] = clamp01(r);
    lut[idx + 1] = clamp01(g);
    lut[idx + 2] = clamp01(b);
    lut[idx + 3] = clamp01(a);
  };

  for (let x = 0; x < THERMAL_LUT_WIDTH; x++) {
    const u = x / (THERMAL_LUT_WIDTH - 1);
    const oneMinusU = 1.0 - u;
    write(0, x, 1, 1, 1, 0);
    write(
      1, x,
      clamp(1.0 - 0.15 * Math.pow(u, 1.4), 0.25, 1.0),
      clamp(0.95 * Math.pow(oneMinusU, 0.85) + 0.12, 0.08, 1.0),
      clamp(0.85 * Math.pow(oneMinusU, 2.6), 0.02, 1.0),
      clamp01(0.15 + 0.85 * Math.pow(u, 1.1))
    );
    write(
      2, x,
      clamp(0.96 + 0.04 * oneMinusU, 0.72, 1.0),
      clamp(0.96 * Math.pow(oneMinusU, 0.42), 0.38, 1.0),
      clamp(Math.pow(oneMinusU, 1.65), 0.08, 1.0),
      clamp01(0.85 * Math.pow(u, 1.05))
    );
    write(
      3, x,
      clamp(1.0 - 0.10 * Math.pow(u, 1.3), 0.55, 1.0),
      clamp(0.88 * Math.pow(oneMinusU, 0.72) + 0.06, 0.22, 1.0),
      clamp(0.62 * Math.pow(oneMinusU, 2.1), 0.04, 1.0),
      clamp01(0.80 * Math.pow(u, 1.15))
    );
    const tShift = clamp01((u - 0.25) / 0.60);
    write(4, x, 1, 1, 1, tShift * tShift * (3.0 - 2.0 * tShift));
    write(
      5, x,
      clamp(1.0 - 0.22 * Math.pow(u, 1.3), 0.45, 1.0),
      clamp(0.72 * Math.pow(oneMinusU, 0.9), 0.16, 1.0),
      clamp(0.30 * Math.pow(oneMinusU, 2.2), 0.02, 1.0),
      clamp01(0.48 * Math.pow(u, 1.3))
    );
    write(
      6, x,
      clamp(0.90 * (1.0 - 0.55 * u), 0.30, 1.0),
      clamp(0.95 * (1.0 - 0.48 * u), 0.40, 1.0),
      clamp(1.00 * (1.0 - 0.30 * u), 0.60, 1.0),
      clamp01(0.75 * u)
    );
    write(
      7, x,
      1.0,
      clamp(0.94 * Math.pow(oneMinusU, 0.55), 0.42, 1.0),
      clamp(0.70 * Math.pow(oneMinusU, 2.4), 0.06, 1.0),
      clamp01(0.90 * Math.pow(u, 0.9))
    );
  }
  cachedThermalLut = lut;
  return lut;
}

/**
 * Evaluates the particle's shaded RGB color along its thermal/chemical curve (0..7)
 * using a cached O(1) 256x8 LUT mirroring buildThermalGradientLUT() & pyrotechnicComplement().
 * Zero Math.pow and zero heap allocations in the hot aggregation loop.
 */
function evalThermalCurveRgb(
  r: number,
  g: number,
  b: number,
  curveId: number,
  u: number,
  lut: Float32Array,
  outRgb: Float32Array
): void {
  if (curveId === 0 || curveId >= THERMAL_LUT_HEIGHT) {
    outRgb[0] = r;
    outRgb[1] = g;
    outRgb[2] = b;
    return;
  }

  const xi = (u * 255.0 + 0.5) | 0;
  const x = xi < 0 ? 0 : xi > 255 ? 255 : xi;
  const idx = (curveId * THERMAL_LUT_WIDTH + x) << 2;
  const alpha = lut[idx + 3];

  let tr: number;
  let tg: number;
  let tb: number;
  if (curveId === 4) {
    if (r > 0.8 && g < 0.35 && b < 0.4) {
      tr = 0.18; tg = 1.0; tb = 0.52;
    } else if (g > 0.8 && r < 0.35) {
      tr = 1.0; tg = 0.22; tb = 0.45;
    } else if (b > 0.8 && r < 0.35) {
      tr = 1.0; tg = 0.76; tb = 0.30;
    } else if (r > 0.8 && g > 0.6 && b < 0.62) {
      tr = 0.20; tg = 0.58; tb = 1.0;
    } else if (r > 0.6 && b > 0.8) {
      tr = 0.22; tg = 0.98; tb = 0.85;
    } else {
      tr = 1.0; tg = 0.78; tb = 0.36;
    }
  } else {
    tr = lut[idx];
    tg = lut[idx + 1];
    tb = lut[idx + 2];
  }

  outRgb[0] = r + (tr - r) * alpha;
  outRgb[1] = g + (tg - g) * alpha;
  outRgb[2] = b + (tb - b) * alpha;
}

/**
 * Zero-GC single-pass O(N) aggregator turning live SparkPool particles + transient
 * secondary micro-pop pulses into physically calibrated area light emitters.
 */
export class ParticleLightAggregator {
  public readonly groups: readonly ActiveBurstGroup[];

  // 96 pre-allocated sub-lobe accumulators (32 groups x 3 lobes)
  private readonly sumWeight = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumUnflickWeight = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumStrobeWeight = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWX = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWY = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWZ = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWX2 = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWY2 = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWZ2 = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWR = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWG = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly sumWB = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly maxHeight = new Float32Array(TOTAL_LOBE_SLOTS);
  private readonly minHeight = new Float32Array(TOTAL_LOBE_SLOTS);

  private readonly tmpRgb = new Float32Array(3);
  private readonly thermalLut = getThermalLut();
  private activeGroupCount = 0;

  constructor() {
    const arr: ActiveBurstGroup[] = [];
    for (let i = 0; i < MAX_BURST_GROUPS; i++) {
      arr.push({
        active: false,
        originX: 0,
        originY: 0,
        originZ: 0,
        visualScale: 1.0,
        isGroundEffect: false,
        isMulticolor: false,
        minVisibleY: -1000,
        popEnergy: 0,
        popR: 1,
        popG: 0.92,
        popB: 0.66,
        popX: 0,
        popY: 0,
        popZ: 0,
        useChromaticSplit: false,
        ageSinceAlloc: 0,
        lastLiveEnergy: 0,
        invSizeScale: 1.0,
      });
    }
    this.groups = arr;
  }

  public getActiveGroupCount(): number {
    return this.activeGroupCount;
  }

  public allocateGroup(
    originX: number,
    originY: number,
    originZ: number,
    visualScale: number,
    isGroundEffect: boolean,
    isMulticolor: boolean,
    minVisibleY: number,
    useChromaticSplit = false
  ): number {
    const groups = this.groups;
    let slot = -1;

    for (let i = 0; i < MAX_BURST_GROUPS; i++) {
      if (!groups[i].active) {
        slot = i;
        break;
      }
    }

    if (slot < 0) {
      // Deterministic recycle of weakest/oldest active slot when >32 simultaneous bursts
      let bestScore = Infinity;
      for (let i = 0; i < MAX_BURST_GROUPS; i++) {
        const g = groups[i];
        const score = g.lastLiveEnergy - g.ageSinceAlloc * 0.25;
        if (score < bestScore) {
          bestScore = score;
          slot = i;
        }
      }
      if (slot < 0) slot = 0;
    }

    const g = groups[slot];
    if (!g.active) {
      this.activeGroupCount++;
    }
    g.active = true;
    g.originX = originX;
    g.originY = originY;
    g.originZ = originZ;
    g.visualScale = Number.isFinite(visualScale) && visualScale >= 0.05 ? visualScale : 1.0;
    g.invSizeScale = g.visualScale !== 1.0 ? 1.0 / Math.pow(g.visualScale, 0.85) : 1.0;
    g.isGroundEffect = isGroundEffect;
    g.isMulticolor = isMulticolor;
    g.minVisibleY = minVisibleY;
    g.popEnergy = 0;
    g.popR = 1;
    g.popG = 0.92;
    g.popB = 0.66;
    g.popX = originX;
    g.popY = originY;
    g.popZ = originZ;
    g.useChromaticSplit = useChromaticSplit;
    g.ageSinceAlloc = 0;
    g.lastLiveEnergy = 1000; // Protect brand-new slot before first aggregate pass

    return slot;
  }

  public markGroupGroundEffect(groupId: number, isGroundEffect: boolean): void {
    if (groupId < 0 || groupId >= MAX_BURST_GROUPS) return;
    const g = this.groups[groupId];
    if (g.active) {
      g.isGroundEffect = isGroundEffect;
    }
  }

  public addPopPulse(
    groupId: number,
    x: number,
    y: number,
    z: number,
    r: number,
    gCol: number,
    b: number,
    energy: number
  ): void {
    if (groupId < 0 || groupId >= MAX_BURST_GROUPS || energy <= 0) return;
    const grp = this.groups[groupId];
    if (!grp.active) return;
    if (y < grp.minVisibleY) return;

    const prevE = grp.popEnergy;
    const nextE = Math.min(prevE + energy, 4.5);
    const blend = energy / Math.max(prevE + energy, 1e-4);

    grp.popX = grp.popX + (x - grp.popX) * blend;
    grp.popY = grp.popY + (y - grp.popY) * blend;
    grp.popZ = grp.popZ + (z - grp.popZ) * blend;
    grp.popR = grp.popR + (r - grp.popR) * blend;
    grp.popG = grp.popG + (gCol - grp.popG) * blend;
    grp.popB = grp.popB + (b - grp.popB) * blend;
    grp.popEnergy = nextE;
  }

  public step(dt: number): void {
    if (this.activeGroupCount === 0 || dt <= 0) return;
    const popDecay = Math.exp(-dt * 7.5);
    const groups = this.groups;
    for (let i = 0; i < MAX_BURST_GROUPS; i++) {
      const g = groups[i];
      if (!g.active) continue;
      g.ageSinceAlloc += dt;
      if (g.popEnergy > 0) {
        g.popEnergy *= popDecay;
        if (g.popEnergy < 0.002) {
          g.popEnergy = 0;
        }
      }
    }
  }

  /**
   * Keeps each active group's horizon/surface visibility cutoff synchronized with the
   * active 3D camera elevation on Night Beach (zero allocations).
   */
  public refreshVisibilityFloors(
    isNightBeach: boolean,
    isSurfaceWaterActive: boolean,
    camY: number,
    waterY: number
  ): void {
    if (this.activeGroupCount === 0) return;
    const groups = this.groups;
    const rHor = isNightBeach ? getNightBeachHorizonDistance(camY) : 0;
    const mHor = isNightBeach ? getNightBeachHorizonSlope(camY) : 0;

    for (let i = 0; i < MAX_BURST_GROUPS; i++) {
      const g = groups[i];
      if (!g.active) continue;
      if (isNightBeach) {
        const surfY = getNightBeachSurfaceY(g.originX, g.originZ);
        const horizR = Math.hypot(
          g.originX - DEFAULT_CAMERA_POSE.x,
          g.originZ - DEFAULT_CAMERA_POSE.z
        );
        if (horizR > rHor + 15) {
          const horLineY = camY + mHor * horizR;
          g.minVisibleY = Math.max(surfY, horLineY);
        } else {
          g.minVisibleY = surfY;
        }
      } else if (isSurfaceWaterActive) {
        g.minVisibleY = waterY;
      } else {
        g.minVisibleY = -1000;
      }
    }
  }

  public aggregate(
    sparks: SparkPool,
    elapsedTime: number,
    sink: SustainedLightSink
  ): void {
    if (this.activeGroupCount === 0) return;

    const sw = this.sumWeight;
    const suw = this.sumUnflickWeight;
    const ssw = this.sumStrobeWeight;
    const swx = this.sumWX;
    const swy = this.sumWY;
    const swz = this.sumWZ;
    const swx2 = this.sumWX2;
    const swy2 = this.sumWY2;
    const swz2 = this.sumWZ2;
    const swr = this.sumWR;
    const swg = this.sumWG;
    const swb = this.sumWB;
    const maxH = this.maxHeight;
    const minH = this.minHeight;
    const groups = this.groups;

    // Reset only active group accumulators
    for (let gIdx = 0; gIdx < MAX_BURST_GROUPS; gIdx++) {
      if (!groups[gIdx].active) continue;
      const base = gIdx * LOBES_PER_GROUP;
      for (let l = 0; l < LOBES_PER_GROUP; l++) {
        const s = base + l;
        sw[s] = 0;
        suw[s] = 0;
        ssw[s] = 0;
        swx[s] = 0;
        swy[s] = 0;
        swz[s] = 0;
        swx2[s] = 0;
        swy2[s] = 0;
        swz2[s] = 0;
        swr[s] = 0;
        swg[s] = 0;
        swb[s] = 0;
        maxH[s] = -1e9;
        minH[s] = 1e9;
      }
    }

    // Single O(N) pass over SparkPool
    const count = sparks.count;
    const pxArr = sparks.px;
    const pyArr = sparks.py;
    const pzArr = sparks.pz;
    const ageArr = sparks.age;
    const maxLifeArr = sparks.maxLife;
    const crArr = sparks.cr;
    const cgArr = sparks.cg;
    const cbArr = sparks.cb;
    const curveArr = sparks.curveId;
    const sizeArr = sparks.size;
    const brightArr = sparks.brightness;
    const fModeArr = sparks.flickerMode;
    const fFreqArr = sparks.flickerFreq;
    const fPhaseArr = sparks.flickerPhase;
    const groupIdArr = sparks.burstGroupId;
    const lobeHintArr = sparks.lobeHint;
    const rgbOut = this.tmpRgb;
    const thermalLut = this.thermalLut;

    for (let i = 0; i < count; i++) {
      const gIdx = groupIdArr[i];
      if (gIdx === NO_BURST_GROUP || gIdx >= MAX_BURST_GROUPS) continue;
      const grp = groups[gIdx];
      if (!grp.active) continue;

      const py = pyArr[i];
      if (py < grp.minVisibleY) continue;

      const maxLife = maxLifeArr[i];
      if (maxLife <= 0.0001) continue;
      const age = ageArr[i];
      const lifeRatio = age / maxLife;
      if (lifeRatio >= 1.0) continue;

      const fadeOut =
        lifeRatio < 0.65
          ? 1.0 - lifeRatio * 0.22
          : Math.pow(Math.max(0, 1.0 - (lifeRatio - 0.65) / 0.35), 1.45) * 0.857;
      const fadeIn = age * 35.0;
      const alpha = brightArr[i] * fadeOut * (fadeIn < 1.0 ? fadeIn : 1.0);
      if (alpha <= 0.002) continue;

      const sizeNow = sizeArr[i] * (0.45 + 0.55 * (1.0 - lifeRatio));
      // Normalize out visualScale's billboard boost so intrinsic lumens stay invariant to depth (FR-004)
      const baseW = alpha * (0.35 + sizeNow * grp.invSizeScale * 2.4);

      const fMode = fModeArr[i];
      let flick = 1.0;
      let isStrobe = false;
      if (fMode > 0.75) {
        isStrobe = true;
        const wave = 0.5 + 0.5 * Math.sin(elapsedTime * fFreqArr[i] + fPhaseArr[i]);
        const tP = (wave - 0.58) * (1.0 / 0.36);
        const cP = tP <= 0 ? 0 : tP >= 1 ? 1 : tP;
        const pulse = cP * cP * (3.0 - 2.0 * cP);
        flick = 0.05 + 1.55 * pulse;
      } else if (fMode > 0.25) {
        const w1 = 0.5 + 0.5 * Math.sin(elapsedTime * fFreqArr[i] + fPhaseArr[i]);
        const w2 =
          0.5 + 0.5 * Math.sin(elapsedTime * fFreqArr[i] * 1.73 + fPhaseArr[i] * 2.1);
        const prod = w1 * w2;
        flick = 0.42 + 0.95 * (prod * Math.sqrt(prod));
      }

      const w = baseW * flick;
      evalThermalCurveRgb(crArr[i], cgArr[i], cbArr[i], curveArr[i], lifeRatio, thermalLut, rgbOut);
      const sr = rgbOut[0];
      const sg = rgbOut[1];
      const sb = rgbOut[2];

      let lobe = 0;
      if (grp.isMulticolor) {
        const hint = lobeHintArr[i];
        if (hint > 0) {
          if (grp.useChromaticSplit) {
            lobe = sr >= sb ? 1 : 2;
          } else {
            lobe = hint < LOBES_PER_GROUP ? hint : 1;
          }
        } else if (grp.useChromaticSplit) {
          if (sg > sr && sg >= sb) {
            lobe = 1;
          } else if (sb > sr && sb > sg) {
            lobe = 2;
          } else {
            lobe = 0;
          }
        }
      }

      const slot = gIdx * LOBES_PER_GROUP + lobe;
      const px = pxArr[i];
      const pz = pzArr[i];

      sw[slot] += w;
      suw[slot] += baseW;
      if (isStrobe) {
        ssw[slot] += baseW;
      }
      swx[slot] += w * px;
      swy[slot] += w * py;
      swz[slot] += w * pz;
      swx2[slot] += w * px * px;
      swy2[slot] += w * py * py;
      swz2[slot] += w * pz * pz;
      swr[slot] += w * sr;
      swg[slot] += w * sg;
      swb[slot] += w * sb;
      if (py > maxH[slot]) maxH[slot] = py;
      if (py < minH[slot]) minH[slot] = py;
    }

    // Emit sustained area lights per active group & sub-lobe
    for (let gIdx = 0; gIdx < MAX_BURST_GROUPS; gIdx++) {
      const grp = groups[gIdx];
      if (!grp.active) continue;

      const base = gIdx * LOBES_PER_GROUP;
      const vScale = grp.visualScale;
      // Scale falloff with burst visualScale so far offshore bursts still illuminate their own
      // scaled smoke plumes while preserving natural shore distance attenuation (FR-004, FR-013)
      const falloffDiv =
        vScale !== 1.0 ? Math.min(Math.pow(Math.max(vScale, 0.5), 1.35), 28.0) : 1.0;

      let groupTotalWeight = 0;
      let strongestLobe = -1;
      let strongestLobeWeight = 0;

      for (let l = 0; l < LOBES_PER_GROUP; l++) {
        const s = base + l;
        const wSum = sw[s];
        groupTotalWeight += wSum;
        if (wSum > strongestLobeWeight) {
          strongestLobeWeight = wSum;
          strongestLobe = l;
        }
      }

      grp.lastLiveEnergy = groupTotalWeight + grp.popEnergy * 25.0;

      if (groupTotalWeight <= 0.0005 && grp.popEnergy <= 0.002) {
        // Deactivate once all live particles and micro-pop pulses have extinguished
        if (grp.ageSinceAlloc > 0.05) {
          grp.active = false;
          this.activeGroupCount--;
        }
        continue;
      }

      // Case A: Particles expired (e.g. final Crackle/TimeRain stars popped into stateless micro-sparks)
      // but transient micro-pop pulse energy is still glowing
      if (groupTotalWeight <= 0.0005 && grp.popEnergy > 0.002) {
        const popIntensity = Math.min(grp.popEnergy * 0.68, 1.55);
        const areaRadius = clamp(6.0 * vScale, 1.5 * vScale, 42.0 * vScale);
        const falloff = clamp(0.0055 / falloffDiv, 0.00015, 0.2);
        const cloudGain = grp.isGroundEffect ? 0.0 : 0.38;
        const hazeGain = grp.isGroundEffect ? GROUND_EFFECT_HAZE_GAIN : 0.85;
        sink.pushCandidate(
          grp.popX,
          grp.popY,
          grp.popZ,
          grp.popR * popIntensity,
          grp.popG * popIntensity,
          grp.popB * popIntensity,
          falloff,
          cloudGain,
          areaRadius,
          hazeGain,
          2
        );
        continue;
      }

      // Case B: Emit each active sub-lobe
      const minRadius = 1.5 * vScale;
      const maxRadius = 42.0 * vScale;

      for (let l = 0; l < LOBES_PER_GROUP; l++) {
        const s = base + l;
        const wSum = sw[s];
        if (wSum <= 0.0005) continue;

        const invW = 1.0 / wSum;
        let cx = swx[s] * invW;
        let cy = swy[s] * invW;
        let cz = swz[s] * invW;
        let lr = swr[s] * invW;
        let lg = swg[s] * invW;
        let lb = swb[s] * invW;

        const varX = swx2[s] * invW - cx * cx;
        const varY = swy2[s] * invW - cy * cy;
        const varZ = swz2[s] * invW - cz * cz;
        const varTotal = varX + varY + varZ;
        const spread = varTotal > 0 ? Math.sqrt(varTotal) : 0;
        const areaRadius = clamp(
          Math.max(spread * 1.15, minRadius),
          minRadius,
          maxRadius
        );

        // Sublinear perceptual curve keeps sustained lighting clearly alive for >= 85% of
        // visible particle life without blowing out 280-star canopies (SC-001).
        const uSum = suw[s];
        const strobeFrac = uSum > 1e-4 ? ssw[s] / uSum : 0;
        let intensity: number;
        if (strobeFrac > 0.35) {
          // Preserve real collective strobe pulsation derived from active SparkPool flicker phases
          const baseInt = 0.18 * Math.pow(uSum, 0.32) * (uSum / (uSum + 0.8));
          const liveRatio = clamp(wSum / Math.max(uSum, 1e-4), 0.12, 1.85);
          const mod = 1.0 + (liveRatio - 1.0) * (strobeFrac * 0.85);
          intensity = baseInt * mod;
        } else {
          intensity = 0.18 * Math.pow(wSum, 0.32) * (wSum / (wSum + 0.8));
        }

        // Slightly normalize multi-lobe total energy so multicolor shells match monochrome balance
        if (grp.isMulticolor && l !== strongestLobe && strongestLobeWeight > 0) {
          intensity *= 0.88;
        }

        if (grp.isGroundEffect) {
          // Mine jet: intense concentrated local surface & smoke lighting, zero high-cloud bleed
          intensity *= 1.22;
        }

        // Fold micro-pop pulse energy onto the strongest lobe of the group
        let cloudGain = grp.isGroundEffect ? 0.0 : SUSTAINED_AERIAL_CLOUD_GAIN;
        if (l === strongestLobe && grp.popEnergy > 0.002) {
          const popAdd = grp.popEnergy * 0.45;
          const popBlend = clamp(popAdd / (intensity + popAdd + 1e-4), 0, 0.65);
          lr = lr + (grp.popR - lr) * popBlend;
          lg = lg + (grp.popG - lg) * popBlend;
          lb = lb + (grp.popB - lb) * popBlend;
          cx = cx + (grp.popX - cx) * (popBlend * 0.5);
          cy = cy + (grp.popY - cy) * (popBlend * 0.5);
          cz = cz + (grp.popZ - cz) * (popBlend * 0.5);
          intensity += popAdd;
          if (!grp.isGroundEffect) {
            cloudGain = Math.min(0.40, SUSTAINED_AERIAL_CLOUD_GAIN + grp.popEnergy * 0.05);
          }
        }

        const radiusBoost = 1.0 + areaRadius / (10.0 * vScale);
        const baseFalloff = grp.isGroundEffect ? 0.0085 : 0.0042;
        const falloff = clamp(
          baseFalloff / (falloffDiv * (grp.isGroundEffect ? 1.0 : radiusBoost)),
          0.00015,
          0.2
        );
        const hazeGain = grp.isGroundEffect
          ? GROUND_EFFECT_HAZE_GAIN
          : SUSTAINED_AERIAL_HAZE_GAIN;
        const priority = l === strongestLobe ? 2 : 1;

        sink.pushCandidate(
          cx,
          cy,
          cz,
          lr * intensity,
          lg * intensity,
          lb * intensity,
          falloff,
          cloudGain,
          areaRadius,
          hazeGain,
          priority
        );
      }
    }
  }

  public clear(): void {
    const groups = this.groups;
    for (let i = 0; i < MAX_BURST_GROUPS; i++) {
      const g = groups[i];
      g.active = false;
      g.popEnergy = 0;
      g.ageSinceAlloc = 0;
      g.lastLiveEnergy = 0;
    }
    this.activeGroupCount = 0;
  }
}
