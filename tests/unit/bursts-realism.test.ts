import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SparkPool } from '../../src/engine/pools/SparkPool';
import { SmokePool } from '../../src/engine/pools/SmokePool';
import { FlashPool } from '../../src/engine/pools/FlashPool';
import { LightManager } from '../../src/engine/systems/LightManager';
import { AdaptiveLOD } from '../../src/engine/systems/AdaptiveLOD';
import { BurstContext } from '../../src/engine/bursts';
import { burstBrocade, burstKamuro, burstPeony, burstWillow } from '../../src/engine/bursts/classic';
import { burstPalm } from '../../src/engine/bursts/structural';
import { burstHeart, burstSaturn } from '../../src/engine/bursts/patterns';
import { burstMultiBreak, burstTimeRain } from '../../src/engine/bursts/secondary';
import { resolveShellColors, withSeededRng } from '../../src/engine/presets';

function makeContext() {
  const sparks = new SparkPool(2048);
  const allocateRibbon = vi.fn(() => 0);
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpVec = new THREE.Vector3();
  const tmpAx1 = new THREE.Vector3();
  const tmpAx2 = new THREE.Vector3();
  const ctx: BurstContext = {
    sparks,
    smoke: new SmokePool(64),
    flashes: new FlashPool(16),
    lights: new LightManager(),
    lod: new AdaptiveLOD(),
    ribbons: { allocate: allocateRibbon },
    tmpQuat,
    tmpEuler,
    tmpVec,
    tmpAx1,
    tmpAx2,
    cameraPos: new THREE.Vector3(0, 17, 66),
    scaleCount: (n) => n,
    scaleShedRate: (r) => r,
    randomOrientation: () => tmpQuat.identity(),
    fibonacciDirection: (index, total, quat, _jitter = 0) => {
      const phi = Math.acos(1 - (2 * (index + 0.5)) / total);
      const theta = Math.PI * (1 + Math.sqrt(5)) * index;
      return tmpVec
        .set(
          Math.sin(phi) * Math.cos(theta),
          Math.cos(phi),
          Math.sin(phi) * Math.sin(theta)
        )
        .normalize()
        .applyQuaternion(quat);
    },
    computeDist3D: () => 66,
  };
  return { ctx, sparks, allocateRibbon };
}

describe('Burst realism invariants (B3, B5, B6, B14, B16, B20)', () => {
  it('never allocates ribbons for Willow, Kamuro, or Palm and uses granular shedRate (Q1=A)', () => {
    for (const [fn, minShed, expectNoFlicker] of [
      [burstWillow, 28, true],
      [burstKamuro, 38, false],
      [burstPalm, 28, false],
    ] as const) {
      const { ctx, sparks, allocateRibbon } = makeContext();
      const colors = resolveShellColors('kamuro', 'authentic');
      fn(ctx, {
        cx: 0, cy: 20, cz: 0,
        primary: colors.primary, secondary: colors.secondary,
        palette: 'authentic', pan: 0, boomWeight: 1.0,
      });
      expect(allocateRibbon).not.toHaveBeenCalled();
      expect(sparks.count).toBeGreaterThan(0);
      expect(sparks.shedRate[0]).toBeGreaterThanOrEqual(minShed);
      if (expectNoFlicker) {
        expect(sparks.flickerMode[0]).toBe(0);
        expect(sparks.shedFlicker[0]).toBe(0);
      } else {
        expect(sparks.flickerMode[0]).toBe(0.5);
      }
    }
  });

  it('keeps pure chemical curveId=0 on Peony when not shifting tips (B16)', () => {
    const { ctx, sparks } = makeContext();
    burstPeony(ctx, {
      cx: 0, cy: 20, cz: 0,
      primary: { r: 0.1, g: 0.44, b: 1.0 },
      secondary: { r: 1.0, g: 0.76, b: 0.3 },
      palette: 'copper', pan: 0, boomWeight: 1.0,
    });
    expect(sparks.curveId[0]).toBe(0);
  });

  it('samples Heart with approximately uniform arc-length spacing (B14)', () => {
    const { ctx, sparks } = makeContext();
    burstHeart(ctx, {
      cx: 0, cy: 20, cz: 0,
      primary: { r: 1.0, g: 0.16, b: 0.48 },
      secondary: { r: 1.0, g: 0.78, b: 0.86 },
      palette: 'authentic', pan: 0, boomWeight: 1.0,
    });
    const n = sparks.count;
    expect(n).toBe(110);
    // Check spacing along the unit-scale contour (stripping random ±3.5% radial speed jitter)
    const dists: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = sparks.px[j] - sparks.px[i];
      const dy = sparks.py[j] - sparks.py[i];
      const dz = sparks.pz[j] - sparks.pz[i];
      dists.push(Math.sqrt(dx * dx + dy * dy + dz * dz));
    }
    const minD = Math.min(...dists);
    const maxD = Math.max(...dists);
    expect(maxD / minD).toBeLessThan(1.75);
  });

  it('gives Saturn authentic blue core sparks and subtle trails (B3, B17)', () => {
    const { ctx, sparks } = makeContext();
    const { primary, secondary } = resolveShellColors('saturn', 'authentic');
    burstSaturn(ctx, {
      cx: 0, cy: 20, cz: 0,
      primary, secondary,
      palette: 'authentic', pan: 0, boomWeight: 1.12,
    });
    expect(sparks.count).toBe(230);
    expect(sparks.shedRate[0]).toBeGreaterThan(0);
    // Core starts at index 120 and must be blue-dominant
    expect(sparks.cb[120]).toBeGreaterThan(0.8);
    expect(sparks.cr[120]).toBeLessThan(0.35);
  });

  it('stores user paletteId on Multi-Break carrier for propagation (B6)', () => {
    const { ctx, sparks } = makeContext();
    burstMultiBreak(ctx, {
      cx: 0, cy: 20, cz: 0,
      primary: { r: 1.0, g: 0.08, b: 0.16 },
      secondary: { r: 0.18, g: 1.0, b: 0.52 },
      palette: 'strontium', pan: 0, boomWeight: 1.15,
      breaksRemaining: 2,
    });
    const carrierIdx = sparks.count - 1;
    expect(sparks.behavior[carrierIdx]).toBe(4);
    expect(sparks.paletteId[carrierIdx]).toBe(2); // strontium
    expect(sparks.vy[carrierIdx]).toBeGreaterThanOrEqual(20);
  });

  it('preserves vivid chosen/random colors in Willow, Brocade, Kamuro, Palm, and TimeRain without amber LUT override (FR-003)', () => {
    const vividBlue = { r: 0.1, g: 0.44, b: 1.0 };
    const secondary = { r: 1.0, g: 0.76, b: 0.3 };

    const generators = [
      ['willow', burstWillow],
      ['brocade', burstBrocade],
      ['kamuro', burstKamuro],
      ['palm', burstPalm],
      ['timerain', burstTimeRain],
    ] as const;

    for (const [id, fn] of generators) {
      const { ctx, sparks } = makeContext();
      withSeededRng(42019, () => {
        fn(ctx, {
          cx: 0,
          cy: 20,
          cz: 0,
          primary: vividBlue,
          secondary,
          palette: 'custom',
          customColorHex: '#1970ff',
          pan: 0,
          boomWeight: 1.0,
        });
      });

      expect(sparks.count, `${id} should spawn sparks`).toBeGreaterThan(20);
      // Must NOT use charcoal/brocade golden thermal override curveId 1 or 3
      expect(sparks.curveId[0], `${id} curveId must stay pure (0)`).toBe(0);
      // Blue channel must remain strongly dominant over red
      expect(sparks.cb[0], `${id} blue channel should stay dominant`).toBeGreaterThan(0.75);
      expect(sparks.cr[0], `${id} red channel should not be amber-washed`).toBeLessThan(0.35);
    }
  });
});
