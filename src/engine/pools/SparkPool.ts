import { ColorPaletteId, ThermalCurveId } from '../../types';
import { rngNext, rngUint32 } from '../presets';

export const BEHAVIOR_NONE = 0;
export const BEHAVIOR_CROSSETTE = 1;
export const BEHAVIOR_CRACKLE = 2;
export const BEHAVIOR_TIMERAIN = 3;
export const BEHAVIOR_MULTIBREAK = 4;
export const NO_BURST_GROUP = 255;

const PALETTE_ORDER: readonly ColorPaletteId[] = [
  'authentic',
  'gold',
  'strontium',
  'barium',
  'copper',
  'sodium',
  'violet',
  'silver',
  'multicolor',
  'random',
  'custom',
];

export function encodePaletteId(palette: ColorPaletteId): number {
  const idx = PALETTE_ORDER.indexOf(palette);
  return idx >= 0 ? idx : 0;
}

export function decodePaletteId(code: number): ColorPaletteId {
  return PALETTE_ORDER[code] ?? 'authentic';
}

export class SparkPool {
  public count = 0;
  public readonly capacity: number;

  // Kinematics
  public readonly px: Float32Array;
  public readonly py: Float32Array;
  public readonly pz: Float32Array;
  public readonly vx: Float32Array;
  public readonly vy: Float32Array;
  public readonly vz: Float32Array;
  public readonly age: Float32Array;
  public readonly maxLife: Float32Array;

  // Color & Thermal LUT
  public readonly cr: Float32Array;
  public readonly cg: Float32Array;
  public readonly cb: Float32Array;
  public readonly curveId: Uint8Array;

  // Render appearance
  public readonly size: Float32Array;
  public readonly brightness: Float32Array;
  public readonly heatInit: Float32Array;
  public readonly streakTime: Float32Array;

  // Physics
  public readonly quadDrag: Float32Array;
  public readonly linDrag: Float32Array;
  public readonly gravScale: Float32Array;
  public readonly turbulence: Float32Array;
  public readonly flutterAmp: Float32Array;
  public readonly flutterFreq: Float32Array;

  // Flicker
  public readonly flickerFreq: Float32Array;
  public readonly flickerPhase: Float32Array;
  public readonly flickerMode: Float32Array;
  public readonly isRocket: Uint8Array;

  // Trail shedding (mother stars)
  public readonly shedRate: Float32Array;
  public readonly shedAccum: Float32Array;
  public readonly shedLife: Float32Array;
  public readonly shedSize: Float32Array;
  public readonly shedR: Float32Array;
  public readonly shedG: Float32Array;
  public readonly shedB: Float32Array;
  public readonly shedCurveId: Uint8Array;
  public readonly shedFlicker: Float32Array;

  // Secondary stage triggers & ribbon link
  public readonly behavior: Uint8Array;
  public readonly triggerTime: Float32Array;
  public readonly popsRemaining: Uint8Array;
  public readonly ribbonId: Int16Array;
  public readonly panAttr: Float32Array;
  public readonly paletteId: Uint8Array;
  public readonly timeScale: Float32Array;
  public readonly spatialScale: Float32Array;
  public readonly rngState: Uint32Array;

  // Dynamic particle lighting group & sub-lobe metadata (Feature 011)
  public readonly burstGroupId: Uint8Array;
  public readonly lobeHint: Uint8Array;

  /** Scoped burst group ID applied to all particles created via spawn() */
  public spawnBurstGroupId = NO_BURST_GROUP;
  /** Scoped sub-lobe hint (0=core/general, 1=outer/sector A, 2=sector B) */
  public spawnLobeHint = 0;

  /** Scoped timeScale applied to all particles created via spawn() */
  public spawnTimeScale = 1.0;

  /** Scoped spatialScale applied zero-GC to burst particles created via spawn() */
  public spawnSpatialScale = 1.0;
  private spawnSizeScale = 1.0;
  private spawnInvScale = 1.0;
  private hasSpawnOrigin = false;
  private spawnOriginX = 0;
  private spawnOriginY = 0;
  private spawnOriginZ = 0;

  /**
   * When >= 0 during deterministic scrub replay, pure leaf trail sparks whose
   * expiration precedes `replayTargetTime` can be safely skipped after advancing
   * RNG state (preserving bit-for-bit parent determinism while cutting replay cost ~5-10x).
   */
  public replayTargetTime = -1;
  public replayCurrentTime = 0;

  public onReleaseRibbon?: (ribbonId: number) => void;

  constructor(capacity: number) {
    this.capacity = capacity;

    this.px = new Float32Array(capacity);
    this.py = new Float32Array(capacity);
    this.pz = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);

    this.cr = new Float32Array(capacity);
    this.cg = new Float32Array(capacity);
    this.cb = new Float32Array(capacity);
    this.curveId = new Uint8Array(capacity);

    this.size = new Float32Array(capacity);
    this.brightness = new Float32Array(capacity);
    this.heatInit = new Float32Array(capacity);
    this.streakTime = new Float32Array(capacity);

    this.quadDrag = new Float32Array(capacity);
    this.linDrag = new Float32Array(capacity);
    this.gravScale = new Float32Array(capacity);
    this.turbulence = new Float32Array(capacity);
    this.flutterAmp = new Float32Array(capacity);
    this.flutterFreq = new Float32Array(capacity);

    this.flickerFreq = new Float32Array(capacity);
    this.flickerPhase = new Float32Array(capacity);
    this.flickerMode = new Float32Array(capacity);
    this.isRocket = new Uint8Array(capacity);

    this.shedRate = new Float32Array(capacity);
    this.shedAccum = new Float32Array(capacity);
    this.shedLife = new Float32Array(capacity);
    this.shedSize = new Float32Array(capacity);
    this.shedR = new Float32Array(capacity);
    this.shedG = new Float32Array(capacity);
    this.shedB = new Float32Array(capacity);
    this.shedCurveId = new Uint8Array(capacity);
    this.shedFlicker = new Float32Array(capacity);

    this.behavior = new Uint8Array(capacity);
    this.triggerTime = new Float32Array(capacity);
    this.popsRemaining = new Uint8Array(capacity);
    this.ribbonId = new Int16Array(capacity);
    this.ribbonId.fill(-1);
    this.panAttr = new Float32Array(capacity);
    this.paletteId = new Uint8Array(capacity);
    this.timeScale = new Float32Array(capacity);
    this.timeScale.fill(1.0);
    this.spatialScale = new Float32Array(capacity);
    this.spatialScale.fill(1.0);
    this.rngState = new Uint32Array(capacity);
    this.burstGroupId = new Uint8Array(capacity);
    this.burstGroupId.fill(NO_BURST_GROUP);
    this.lobeHint = new Uint8Array(capacity);
  }

  public beginBurstGroup(groupId: number, lobeHint = 0): void {
    this.spawnBurstGroupId =
      groupId >= 0 && groupId < NO_BURST_GROUP ? groupId : NO_BURST_GROUP;
    this.spawnLobeHint = lobeHint;
  }

  public setSpawnLobeHint(lobeHint: number): void {
    this.spawnLobeHint = lobeHint;
  }

  public endBurstGroup(): void {
    this.spawnBurstGroupId = NO_BURST_GROUP;
    this.spawnLobeHint = 0;
  }

  public beginBurstScale(
    originX: number,
    originY: number,
    originZ: number,
    scale: number
  ): void {
    const s = Number.isFinite(scale) && scale > 0.05 ? scale : 1.0;
    if (Math.abs(s - 1.0) < 1e-4) {
      this.spawnSpatialScale = 1.0;
      this.spawnSizeScale = 1.0;
      this.spawnInvScale = 1.0;
      this.hasSpawnOrigin = false;
      return;
    }
    this.spawnSpatialScale = s;
    this.spawnSizeScale = Math.pow(s, 0.85);
    this.spawnInvScale = 1.0 / s;
    this.hasSpawnOrigin = true;
    this.spawnOriginX = originX;
    this.spawnOriginY = originY;
    this.spawnOriginZ = originZ;
  }

  public endBurstScale(): void {
    this.spawnSpatialScale = 1.0;
    this.spawnSizeScale = 1.0;
    this.spawnInvScale = 1.0;
    this.hasSpawnOrigin = false;
  }

  /** Core positional spawn — ZERO heap allocations; returns slot index or -1 if full */
  public spawn(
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
    curveId: ThermalCurveId,
    size: number,
    brightness: number,
    heat: number,
    streakTime: number,
    quadDrag: number,
    linDrag: number,
    gravScale: number,
    turbulence: number
  ): number {
    if (this.count >= this.capacity) return -1;
    const i = this.count++;
    const s = this.spawnSpatialScale;

    if (s !== 1.0) {
      if (this.hasSpawnOrigin) {
        this.px[i] = this.spawnOriginX + (x - this.spawnOriginX) * s;
        this.py[i] = this.spawnOriginY + (y - this.spawnOriginY) * s;
        this.pz[i] = this.spawnOriginZ + (z - this.spawnOriginZ) * s;
      } else {
        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
      }
      this.vx[i] = vx * s;
      this.vy[i] = vy * s;
      this.vz[i] = vz * s;
      this.size[i] = size * this.spawnSizeScale;
      this.quadDrag[i] = quadDrag * this.spawnInvScale;
      this.gravScale[i] = gravScale * s;
      this.turbulence[i] = turbulence * s;
    } else {
      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.vz[i] = vz;
      this.size[i] = size;
      this.quadDrag[i] = quadDrag;
      this.gravScale[i] = gravScale;
      this.turbulence[i] = turbulence;
    }

    this.age[i] = 0;
    this.maxLife[i] = maxLife;

    this.cr[i] = r;
    this.cg[i] = g;
    this.cb[i] = b;
    this.curveId[i] = curveId;

    this.brightness[i] = brightness;
    this.heatInit[i] = heat;
    this.streakTime[i] = streakTime;

    this.linDrag[i] = linDrag;
    this.flutterAmp[i] = 0;
    this.flutterFreq[i] = 0;

    this.flickerFreq[i] = 0;
    this.flickerPhase[i] = rngNext() * Math.PI * 2;
    this.flickerMode[i] = 0;
    this.isRocket[i] = 0;

    this.shedRate[i] = 0;
    this.shedAccum[i] = 0;
    this.shedLife[i] = 0.35;
    this.shedSize[i] = 0.1;
    this.shedR[i] = r;
    this.shedG[i] = g;
    this.shedB[i] = b;
    this.shedCurveId[i] = curveId;
    this.shedFlicker[i] = 0;

    this.behavior[i] = BEHAVIOR_NONE;
    this.triggerTime[i] = 999;
    this.popsRemaining[i] = 0;
    this.ribbonId[i] = -1;
    this.panAttr[i] = 0;
    this.paletteId[i] = 0;
    this.timeScale[i] = this.spawnTimeScale;
    this.spatialScale[i] = s;
    this.rngState[i] = rngUint32() || 1;
    this.burstGroupId[i] = this.spawnBurstGroupId;
    this.lobeHint[i] = this.spawnLobeHint;

    return i;
  }

  public setFlicker(idx: number, freq: number, mode: number): void {
    if (idx < 0) return;
    this.flickerFreq[idx] = freq;
    this.flickerMode[idx] = mode;
  }

  public setTrail(
    idx: number,
    rate: number,
    life: number,
    size: number,
    r: number,
    g: number,
    b: number,
    curveId: ThermalCurveId,
    flickerMode = 0
  ): void {
    if (idx < 0) return;
    this.shedRate[idx] = rate;
    this.shedAccum[idx] = rngNext();
    this.shedLife[idx] = life;
    this.shedSize[idx] =
      this.spawnSpatialScale !== 1.0 ? size * this.spawnSizeScale : size;
    this.shedR[idx] = r;
    this.shedG[idx] = g;
    this.shedB[idx] = b;
    this.shedCurveId[idx] = curveId;
    this.shedFlicker[idx] = flickerMode;
  }

  public setBehavior(
    idx: number,
    behavior: number,
    triggerTime: number,
    popsRemaining = 0
  ): void {
    if (idx < 0) return;
    this.behavior[idx] = behavior;
    this.triggerTime[idx] = triggerTime;
    this.popsRemaining[idx] = popsRemaining;
  }

  public setFlutter(idx: number, amp: number, freq: number): void {
    if (idx < 0) return;
    this.flutterAmp[idx] =
      this.spawnSpatialScale !== 1.0 ? amp * this.spawnSpatialScale : amp;
    this.flutterFreq[idx] = freq;
  }

  public setRibbon(idx: number, ribbonId: number): void {
    if (idx < 0) return;
    this.ribbonId[idx] = ribbonId;
  }

  public setPan(idx: number, pan: number): void {
    if (idx < 0) return;
    this.panAttr[idx] = pan;
  }

  public setPaletteId(idx: number, palette: ColorPaletteId): void {
    if (idx < 0) return;
    this.paletteId[idx] = encodePaletteId(palette);
  }

  /** Swap-remove O(1) — reads deadRibbon BEFORE copying [last] -> [i] */
  public remove(i: number): void {
    const deadRibbon = this.ribbonId[i];
    const last = --this.count;

    if (i !== last) {
      // Keep ALL 41 arrays in sync!
      this.px[i] = this.px[last];
      this.py[i] = this.py[last];
      this.pz[i] = this.pz[last];
      this.vx[i] = this.vx[last];
      this.vy[i] = this.vy[last];
      this.vz[i] = this.vz[last];
      this.age[i] = this.age[last];
      this.maxLife[i] = this.maxLife[last];

      this.cr[i] = this.cr[last];
      this.cg[i] = this.cg[last];
      this.cb[i] = this.cb[last];
      this.curveId[i] = this.curveId[last];

      this.size[i] = this.size[last];
      this.brightness[i] = this.brightness[last];
      this.heatInit[i] = this.heatInit[last];
      this.streakTime[i] = this.streakTime[last];

      this.quadDrag[i] = this.quadDrag[last];
      this.linDrag[i] = this.linDrag[last];
      this.gravScale[i] = this.gravScale[last];
      this.turbulence[i] = this.turbulence[last];
      this.flutterAmp[i] = this.flutterAmp[last];
      this.flutterFreq[i] = this.flutterFreq[last];

      this.flickerFreq[i] = this.flickerFreq[last];
      this.flickerPhase[i] = this.flickerPhase[last];
      this.flickerMode[i] = this.flickerMode[last];
      this.isRocket[i] = this.isRocket[last];

      this.shedRate[i] = this.shedRate[last];
      this.shedAccum[i] = this.shedAccum[last];
      this.shedLife[i] = this.shedLife[last];
      this.shedSize[i] = this.shedSize[last];
      this.shedR[i] = this.shedR[last];
      this.shedG[i] = this.shedG[last];
      this.shedB[i] = this.shedB[last];
      this.shedCurveId[i] = this.shedCurveId[last];
      this.shedFlicker[i] = this.shedFlicker[last];

      this.behavior[i] = this.behavior[last];
      this.triggerTime[i] = this.triggerTime[last];
      this.popsRemaining[i] = this.popsRemaining[last];
      this.ribbonId[i] = this.ribbonId[last];
      this.panAttr[i] = this.panAttr[last];
      this.paletteId[i] = this.paletteId[last];
      this.timeScale[i] = this.timeScale[last];
      this.spatialScale[i] = this.spatialScale[last];
      this.rngState[i] = this.rngState[last];
      this.burstGroupId[i] = this.burstGroupId[last];
      this.lobeHint[i] = this.lobeHint[last];
    }

    if (deadRibbon >= 0) {
      this.onReleaseRibbon?.(deadRibbon);
    }
  }

  public clear(): void {
    for (let i = 0; i < this.count; i++) {
      const r = this.ribbonId[i];
      if (r >= 0) {
        this.onReleaseRibbon?.(r);
        this.ribbonId[i] = -1;
      }
    }
    this.count = 0;
  }
}
