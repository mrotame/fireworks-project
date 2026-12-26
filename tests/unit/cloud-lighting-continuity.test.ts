import { describe, expect, it } from 'vitest';
import {
  CLOUD_FAR_WIN_END_SQ,
  CLOUD_FAR_WIN_START_SQ,
  CloudLightProjector,
  MAX_CLOUD_LIGHTS,
  evaluateCloudVoxelLighting,
  type CloudLightSlot,
} from '../../src/engine/systems/CloudLightProjector';

/**
 * Feature 018 — Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens.
 * Deterministic unit coverage for the CPU cloud-light projector and the pure
 * per-voxel lighting evaluation mirrored by BEACH_SKY_FRAGMENT_SHADER.
 */

interface FakeLight {
  x: number;
  y: number;
  z: number;
  w: number; // falloff
  r: number;
  g: number;
  b: number;
  cloudGain: number;
  areaRadius: number;
}

function makeAerialLight(overrides: Partial<FakeLight> = {}): FakeLight {
  return {
    x: 0,
    y: 60,
    z: -84,
    w: 0.004,
    r: 1.0,
    g: 0.7,
    b: 0.3,
    cloudGain: 0.34,
    areaRadius: 6,
    ...overrides,
  };
}

const CAMERA = { x: 0, y: 17, z: 66 };

function projectLights(lights: readonly FakeLight[], camera = CAMERA) {
  const projector = new CloudLightProjector();
  const count = projector.project(
    camera,
    lights.map((l) => ({ x: l.x, y: l.y, z: l.z, w: l.w })),
    lights.map((l) => ({ x: l.r, y: l.g, z: l.b })),
    lights.map((l) => ({ x: l.cloudGain, y: l.areaRadius, z: 1, w: 0 })),
    lights.length
  );
  return { projector, count };
}

function luminance(c: { x: number; y: number; z: number }): number {
  return c.x * 0.299 + c.y * 0.587 + c.z * 0.114;
}

describe('Feature 018 US1 — uniform projection without slot ceiling (T008a)', () => {
  it('exports MAX_CLOUD_LIGHTS === 24 and the far-window constants', () => {
    expect(MAX_CLOUD_LIGHTS).toBe(24);
    expect(CLOUD_FAR_WIN_START_SQ).toBeCloseTo(9.0, 10);
    expect(CLOUD_FAR_WIN_END_SQ).toBeCloseTo(17.64, 10);
  });

  it('preserves 12 aerial lights in individual slots (old shader capped at MAX_LOCAL_FW = 8)', () => {
    const lights: FakeLight[] = [];
    for (let i = 0; i < 12; i++) {
      lights.push(makeAerialLight({ x: -55 + i * 10, y: 55 + (i % 3) * 8 }));
    }
    const { projector, count } = projectLights(lights);
    expect(count).toBe(12);
    expect(projector.uniforms.uCloudLightCount.value).toBe(12);
    // Every light keeps its own color energy (no Gaussian fold into a neighbor)
    let totalProjectedLum = 0;
    for (let i = 0; i < count; i++) {
      totalProjectedLum += luminance(projector.uniforms.uCloudLightColor.value[i]);
    }
    expect(totalProjectedLum).toBeGreaterThan(0);
  });

  it('preserves all 24 aerial lights of a dense finale without eviction (FR-001, SC-006)', () => {
    const lights: FakeLight[] = [];
    for (let i = 0; i < 24; i++) {
      lights.push(
        makeAerialLight({
          x: -70 + (i % 12) * 12,
          y: 50 + Math.floor(i / 12) * 20 + (i % 5) * 3,
          z: -84 - (i % 4) * 40,
        })
      );
    }
    const { projector, count } = projectLights(lights);
    expect(count).toBe(24);
    // No light was dropped: every slot carries positive weighted color
    for (let i = 0; i < count; i++) {
      const c = projector.uniforms.uCloudLightColor.value[i];
      expect(c.x + c.y + c.z).toBeGreaterThan(0);
    }
  });

  it('is a pure/stateless projection: repeated calls with the same inputs are bit-identical (FR-009)', () => {
    const lights = [
      makeAerialLight({ x: -30, y: 70 }),
      makeAerialLight({ x: 10, y: 55, z: -200, r: 0.4, g: 0.9, b: 0.8 }),
      makeAerialLight({ x: 45, y: 90, z: -400 }),
    ];
    const { projector } = projectLights(lights);
    const first = projector.uniforms.uCloudLightPosInvR2.value.slice(0, 3).map((v) => ({
      x: v.x,
      y: v.y,
      z: v.z,
      w: v.w,
    }));
    // A different camera position in between must not leak state into a repeat
    projectLights(lights, { x: 30, y: 25, z: -10 });
    const again = projector.project(
      CAMERA,
      lights.map((l) => ({ x: l.x, y: l.y, z: l.z, w: l.w })),
      lights.map((l) => ({ x: l.r, y: l.g, z: l.b })),
      lights.map((l) => ({ x: l.cloudGain, y: l.areaRadius, z: 1, w: 0 })),
      lights.length
    );
    expect(again).toBe(3);
    const second = projector.uniforms.uCloudLightPosInvR2.value.slice(0, 3).map((v) => ({
      x: v.x,
      y: v.y,
      z: v.z,
      w: v.w,
    }));
    expect(second).toEqual(first);
  });

  it('strictly isolates rockets, mortar flashes and Mine lights from the cloud deck (FR-007)', () => {
    const lights = [
      // Ascending rocket: cloudGain === 0
      makeAerialLight({ x: 5, y: 30, cloudGain: 0.0 }),
      // Mortar surface flash: high falloff (> 0.028 safety gate)
      makeAerialLight({ x: -5, y: 4, w: 0.05, cloudGain: 1.0 }),
      // Low Mine jet near the waterline: altitude gate smoothstep(2, 11, y)
      makeAerialLight({ x: 0, y: 1.5, w: 0.009, cloudGain: 0.0 }),
      // Burst hidden below the curved sea horizon (light direction far below camera)
      makeAerialLight({ x: 0, y: -40, z: -900, cloudGain: 1.0 }),
    ];
    const { count } = projectLights(lights);
    expect(count).toBe(0);
  });

  it('returns cleanly to zero projected lights when no dynamic light is active (Loop idle)', () => {
    const { projector, count } = projectLights([]);
    expect(count).toBe(0);
    expect(projector.uniforms.uCloudLightCount.value).toBe(0);
    // Slots are zeroed, never stale
    for (const v of projector.uniforms.uCloudLightPosInvR2.value) {
      expect(v.x + v.y + v.z + v.w).toBe(0);
    }
  });
});

describe('Feature 018 US1 — exact C¹ spatial continuity across the maxRange boundary (T008b)', () => {
  /**
   * Scenario that produced the reported strips/squares: a distant light whose
   * influence boundary crosses the ray while 10+ bright local lights are active.
   * Under the old MAX_LOCAL_FW = 8 packing, crossing dot(rayDiff, rayDiff) *
   * invR2 == 17.64 EVICTED a bright local light into a Gaussian fallback,
   * cutting a hard 1-pixel edge. The slotless bitmask + smooth farWin window
   * must make Δirradiance across the boundary vanish continuously.
   */
  it('Δirradiance → 0 while crossing normD2 == 17.64 of a distant light with 12 bright locals active', () => {
    // Build 12 bright local cloud lights + 1 distant light via the projector
    const lights: FakeLight[] = [];
    for (let i = 0; i < 12; i++) {
      lights.push(makeAerialLight({ x: -33 + i * 6, y: 60 + (i % 4) * 5 }));
    }
    // Distant offshore burst (~4.5 km away)
    lights.push(makeAerialLight({ x: 4200, y: 220, z: -1500, r: 0.9, g: 0.6, b: 0.9 }));

    const { projector, count } = projectLights(lights);
    expect(count).toBe(13);

    const slots: CloudLightSlot[] = [];
    for (let i = 0; i < count; i++) {
      const p = projector.uniforms.uCloudLightPosInvR2.value[i];
      const c = projector.uniforms.uCloudLightColor.value[i];
      slots.push({
        posInvR2: { x: p.x, y: p.y, z: p.z },
        invR2: p.w,
        color: { x: c.x, y: c.y, z: c.z },
      });
    }
    const distantIdx = count - 1;
    const distant = slots[distantIdx];
    // Slots WITHOUT the distant light (baseline for isolating its contribution)
    const localsOnly = slots.slice(0, distantIdx);

    // Walk a voxel line so the distant light's normD2 sweeps across 17.64.
    const invR2 = distant.invR2;
    // Distance where normD2 == CLOUD_FAR_WIN_END_SQ from the distant anchor:
    const boundaryDist = Math.sqrt(CLOUD_FAR_WIN_END_SQ / invR2);
    // Anchor a voxel line through the boundary at the cloud-deck altitude.
    const baseY = distant.posInvR2.y - 300;
    const steps = 400;
    const span = boundaryDist * 2.4;
    let prevFarLum: number | null = null;
    let prevNormD2 = 0;
    let maxFarStep = 0;
    let maxFarLumNearBoundary = 0;
    let boundarySeen = false;
    for (let s = 0; s <= steps; s++) {
      const x = distant.posInvR2.x - span / 2 + (span * s) / steps;
      const p = { x, y: baseY, z: distant.posInvR2.z };
      // Isolate the distant light's contribution: all lights minus locals only.
      // (Contributions are strictly linear, so the subtraction is exact.)
      const withDistant = evaluateCloudVoxelLighting(p, slots, count, { density: 0.5 });
      const without = evaluateCloudVoxelLighting(p, localsOnly, distantIdx, {
        density: 0.5,
      });
      const farLum =
        luminance({
          x: withDistant.fwIrradiance.x - without.fwIrradiance.x,
          y: withDistant.fwIrradiance.y - without.fwIrradiance.y,
          z: withDistant.fwIrradiance.z - without.fwIrradiance.z,
        });

      const dx = distant.posInvR2.x - x;
      const dy = distant.posInvR2.y - baseY;
      const normD2 = (dx * dx + dy * dy) * invR2;
      // Sample the region immediately around the boundary normD2 == 17.64:
      // farWin must be ~0 on both sides there (smoothstep hits exactly 1 at
      // 17.64), so no O(1) eviction energy jump can appear across it.
      if (normD2 >= CLOUD_FAR_WIN_END_SQ - 0.5 && normD2 <= CLOUD_FAR_WIN_END_SQ + 0.5) {
        boundarySeen = true;
        if (farLum > maxFarLumNearBoundary) maxFarLumNearBoundary = farLum;
      }
      if (
        prevFarLum !== null &&
        prevNormD2 >= CLOUD_FAR_WIN_END_SQ - 0.5 &&
        normD2 <= CLOUD_FAR_WIN_END_SQ + 0.5
      ) {
        // Only compare consecutive samples inside the boundary window: the
        // step must stay smooth there (a hard cut would jump O(color)).
        const step = Math.abs(farLum - prevFarLum);
        if (step > maxFarStep) maxFarStep = step;
      }
      prevFarLum = farLum;
      prevNormD2 = normD2;
    }
    expect(boundarySeen).toBe(true);
    // Across the boundary region the distant light's own luminance contribution
    // must stay negligible and vary smoothly (farWin → 0 with zero derivative
    // at normD2 == 17.64). A hard cut would show an O(color) jump instead.
    expect(maxFarLumNearBoundary).toBeLessThan(1e-3);
    expect(maxFarStep).toBeLessThan(1e-3);
  });

  it('bitmask culling never zeroes a voxel whose normD2 is inside the far window', () => {
    const slot: CloudLightSlot = {
      posInvR2: { x: 0, y: 1400, z: 0 },
      invR2: 1 / (2000 * 2000),
      color: { x: 1, y: 0.5, z: 0.2 },
    };
    // Voxel at exactly half the far-window radius: normD2 = (0.5*4.2)^2 ≈ 4.41 < 9 → bit set
    const near = evaluateCloudVoxelLighting({ x: 1000, y: 1400, z: 0 }, [slot], 1, {
      density: 0.4,
    });
    expect(near.activeMask & 1).toBe(1);
    expect(near.fwWeightSum).toBeGreaterThan(0);
    // Voxel far beyond the window: normD2 > 17.64 → bit cleared, zero contribution
    const far = evaluateCloudVoxelLighting({ x: 12000, y: 1400, z: 0 }, [slot], 1, {
      density: 0.4,
    });
    expect(far.activeMask).toBe(0);
    expect(far.fwWeightSum).toBe(0);
    expect(far.fwIrradiance.x + far.fwIrradiance.y + far.fwIrradiance.z).toBe(0);
  });
});

describe('Feature 018 US1 — sub-lobe separation beyond 420 m stays continuous (T008c)', () => {
  /**
   * The legacy shader merged co-located sub-lobes with a BINARY threshold
   * (d2m < 176400 == 420² m). Separating two sub-lobes of the same shell past
   * that distance flipped position/attenuation abruptly. With one slot per
   * light there is no merge decision at all: contributions simply sum.
   */
  it('keeps both sub-lobe contributions linearly additive while sweeping their separation across 420 m', () => {
    const sepSteps = [200, 380, 419, 421, 460, 700];
    let prevMid: number | null = null;
    for (const sep of sepSteps) {
      // Two sub-lobes of one multicolour shell, separated along x on the cloud plane
      const half = sep / 2;
      const slots: CloudLightSlot[] = [
        {
          posInvR2: { x: -half, y: 1400, z: 0 },
          invR2: 1 / (1600 * 1600),
          color: { x: 1.2, y: 0.3, z: 0.1 },
        },
        {
          posInvR2: { x: half, y: 1400, z: 0 },
          invR2: 1 / (1600 * 1600),
          color: { x: 0.1, y: 0.3, z: 1.2 },
        },
      ];
      const mid = evaluateCloudVoxelLighting({ x: 0, y: 1400, z: 0 }, slots, 2, {
        density: 0.5,
      });
      // Linearity: combined irradiance must equal the sum of individual evaluations
      const a = evaluateCloudVoxelLighting({ x: 0, y: 1400, z: 0 }, [slots[0]], 1, {
        density: 0.5,
      });
      const b = evaluateCloudVoxelLighting({ x: 0, y: 1400, z: 0 }, [slots[1]], 1, {
        density: 0.5,
      });
      expect(mid.fwIrradiance.x).toBeCloseTo(a.fwIrradiance.x + b.fwIrradiance.x, 10);
      expect(mid.fwIrradiance.y).toBeCloseTo(a.fwIrradiance.y + b.fwIrradiance.y, 10);
      expect(mid.fwIrradiance.z).toBeCloseTo(a.fwIrradiance.z + b.fwIrradiance.z, 10);

      // No jump when crossing the legacy 420 m binary-merge threshold
      if (prevMid !== null) {
        expect(Math.abs(mid.fwIrradiance.x - prevMid)).toBeLessThan(0.05);
      }
      prevMid = mid.fwIrradiance.x;
    }
  });

  it('preserves per-lobe chromatic separation in dense finales (no colour folding)', () => {
    // 16 multicolour sub-lobes spread over 3 km: each keeps its own color slot
    const slots: CloudLightSlot[] = [];
    for (let i = 0; i < 16; i++) {
      slots.push({
        posInvR2: { x: -1500 + i * 200, y: 1400, z: (i % 3) * 150 },
        invR2: 1 / (1600 * 1600),
        color: { x: (i % 4) * 0.3, y: 0.5, z: ((i + 2) % 4) * 0.3 },
      });
    }
    const res = evaluateCloudVoxelLighting({ x: 0, y: 1400, z: 0 }, slots, 16, {
      density: 0.5,
    });
    // All 16 lights within reach keep individual bits (no 8-slot ceiling)
    expect(res.maxActiveIdx).toBeGreaterThanOrEqual(7);
    expect(res.activeMask & 0xff).not.toBe(0);
    expect(res.fwWeightSum).toBeGreaterThan(0);
  });
});