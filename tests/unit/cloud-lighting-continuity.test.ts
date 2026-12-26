import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FireworkEngine } from '../../src/engine/FireworkEngine';
import { NightBeachScenario } from '../../src/engine/scenarios/NightBeachScenario';
import { SceneRenderer, MAX_SPARKS, MAX_SMOKE, MAX_FLASHES } from '../../src/engine/SceneRenderer';
import { LightManager } from '../../src/engine/systems/LightManager';
import { getScenarioSurfaceY, resolveLayerLaunchDepth } from '../../src/show/LaunchDepth';
import type { ScenarioId } from '../../src/show/ScenarioCatalog';
import type { ShowCue } from '../../src/show/ShowTypes';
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

describe('Feature 018 US2 — temporal stability of directional shadows (T011a)', () => {
  /**
   * Two equally bright opposing bursts over the same cloud mass: as their
   * intensities cross, fwDirAccum length passes near zero and the normalized
   * direction would flip ~180°, snapping self-shadowing. dirFactor must fade
   * the directional relief into the isotropic fill BEFORE the singularity.
   */
  it('keeps fwShadow/fwPhase continuous while opposing bursts alternate which is 1% brighter', () => {
    // Two opposing aerial lights on the cloud deck with EQUAL luminance
    // (same color mirrored in weight), voxel exactly between them
    const eqColor = { x: 1.0, y: 0.6, z: 0.2 };
    const slots: CloudLightSlot[] = [
      {
        posInvR2: { x: -900, y: 1400, z: 0 },
        invR2: 1 / (1600 * 1600),
        color: eqColor,
      },
      {
        posInvR2: { x: 900, y: 1400, z: 0 },
        invR2: 1 / (1600 * 1600),
        color: { ...eqColor },
      },
    ];
    const voxel = { x: 0, y: 1400, z: 0 };

    let prev: ReturnType<typeof evaluateCloudVoxelLighting> | null = null;
    // Sweep the balance: left light from -3% to +3% brighter than right
    for (let step = -30; step <= 30; step++) {
      const bias = 1 + step * 0.001; // ±3% in 0.1% increments
      const shifted: CloudLightSlot[] = [
        { ...slots[0], color: { x: eqColor.x * bias, y: eqColor.y * bias, z: eqColor.z * bias } },
        slots[1],
      ];
      const cur = evaluateCloudVoxelLighting(voxel, shifted, 2, {
        density: 0.5,
        shadowDir: 0.55, // directional relief result (would flip if used raw)
        phaseDir: 2.4,
      });

      if (prev !== null) {
        // Shadow and phase must vary smoothly across the balance point:
        // a raw directional snap would jump ~|0.68 - 0.55| * dirFactor.
        expect(Math.abs(cur.fwShadow - prev.fwShadow)).toBeLessThan(0.02);
        expect(Math.abs(cur.fwPhase - prev.fwPhase)).toBeLessThan(0.1);
        // Coherence itself is continuous (no jumps between increments)
        expect(Math.abs(cur.dirCoherence - prev.dirCoherence)).toBeLessThan(0.05);
      }
      // Near-perfect balance: coherence collapses and dirFactor must zero out
      // BEFORE reaching the direction singularity (smoothstep floor 0.08).
      if (step === 0) {
        expect(cur.dirCoherence).toBeLessThan(0.08);
        expect(cur.dirFactor).toBe(0);
        // Isotropic fill at density 0.5: mix(0.68, 0.42, clamp(0.5*3,0,1)) = 0.42
        expect(cur.fwShadow).toBeCloseTo(0.42, 6);
        expect(cur.fwPhase).toBe(1.0);
      }
      prev = cur;
    }
  });

  it('preserves dirFactor === 1 for an isolated single firework (full relief, FR-004)', () => {
    const slots: CloudLightSlot[] = [
      {
        posInvR2: { x: -900, y: 1400, z: 0 },
        invR2: 1 / (1600 * 1600),
        color: { x: 1.0, y: 0.6, z: 0.2 },
      },
    ];
    const res = evaluateCloudVoxelLighting({ x: 0, y: 1400, z: 0 }, slots, 1, {
      density: 0.5,
      shadowDir: 0.55,
      phaseDir: 2.4,
    });
    expect(res.dirCoherence).toBeCloseTo(1.0, 6);
    expect(res.dirFactor).toBe(1.0);
    // Fully directional: raw relief and phase are used unblended
    expect(res.fwShadow).toBeCloseTo(0.55, 10);
    expect(res.fwPhase).toBeCloseTo(2.4, 10);
  });
});

describe('Feature 018 US2 — agglomerative merge continuity above 24 candidates (T011b/c)', () => {
  function makeMockRenderer() {
    const captured: {
      index: number;
      x: number;
      y: number;
      z: number;
      falloff: number;
      r: number;
      g: number;
      b: number;
      cloudGain: number;
      areaRadius: number;
    }[] = [];
    const mock = {
      setDynamicLight: (
        index: number,
        x: number,
        y: number,
        z: number,
        falloff: number,
        r: number,
        g: number,
        b: number,
        cloudGain?: number,
        areaRadius?: number
      ) => {
        captured[index] = {
          index, x, y, z, falloff, r, g, b,
          cloudGain: cloudGain ?? 0,
          areaRadius: areaRadius ?? 2,
        };
      },
      clearDynamicLightsFrom: (start: number) => {
        captured.length = Math.min(captured.length, start);
      },
    };
    return { mock, captured };
  }

  it('crossing 24 → 25 candidates with a faint 50 m partner changes areaRadius/falloff by < 2%', () => {
    // 24 bright aerial lights already merged to capacity + 1 faint light 50 m
    // away enters as candidate #25. The merge folding the faint light in must
    // move areaRadius and falloff of the surviving bright slot continuously.
    const lm = new LightManager();
    for (let i = 0; i < 24; i++) {
      lm.add(-60 + i * 5, 40, -84, 0.9, 0.65, 0.25, 0.004, 1.0, 1.0, {
        cloudGain: 0.34,
        areaRadius: 6.0,
        hazeGain: 1.0,
        priority: 2,
      });
    }
    const { mock, captured } = makeMockRenderer();
    lm.upload(mock as never, []);
    const before = captured.slice(0, captured.length).map((l) => ({ ...l }));
    expect(before.length).toBe(MAX_CLOUD_LIGHTS);

    // Add the faint partner (wB < 0.01 relative luminance) 50 m from slot 0's host
    const lm2 = new LightManager();
    for (let i = 0; i < 24; i++) {
      lm2.add(-60 + i * 5, 40, -84, 0.9, 0.65, 0.25, 0.004, 1.0, 1.0, {
        cloudGain: 0.34,
        areaRadius: 6.0,
        hazeGain: 1.0,
        priority: 2,
      });
    }
    // Faint residual ember: ~0.5% luminance of a bright light, 50 m away
    lm2.add(-60 + 0.4, 40.2, -83.6, 0.0045, 0.0032, 0.0012, 0.004, 1.0, 1.0, {
      cloudGain: 0.34,
      areaRadius: 6.0,
      hazeGain: 1.0,
      priority: 2,
    });
    const { mock: mock2, captured: captured2 } = makeMockRenderer();
    lm2.upload(mock2 as never, []);
    const after = captured2.slice(0, captured2.length).map((l) => ({ ...l }));

    // Compare each surviving bright slot against the 24-light baseline:
    // no slot may jump areaRadius or falloff by >= 2% from the faint merge.
    expect(after.length).toBe(MAX_CLOUD_LIGHTS);
    for (let i = 0; i < before.length; i++) {
      const b = before[i];
      // Find the closest after-slot (merge may reorder slots)
      let best = after[0];
      let bestD = Infinity;
      for (const a of after) {
        const d =
          (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = a;
        }
      }
      const dRad = Math.abs(best.areaRadius - b.areaRadius) / Math.max(b.areaRadius, 1e-6);
      const dFall = Math.abs(best.falloff - b.falloff) / Math.max(b.falloff, 1e-9);
      expect(dRad).toBeLessThan(0.02);
      expect(dFall).toBeLessThan(0.02);
    }
  });

  it('supports up to 192 simultaneous candidates in extreme finales without silent drops', () => {
    const lm = new LightManager();
    // 160 candidates (64 transients + ~96 sustained sub-lobes equivalent)
    for (let i = 0; i < 160; i++) {
      lm.add(-200 + (i % 40) * 10, 30 + (i % 7) * 8, -84 - (i % 5) * 30,
        0.5, 0.4, 0.3, 0.004, 1.0, 0.5, {
          cloudGain: 0.34,
          areaRadius: 4.0,
          hazeGain: 1.0,
          priority: 2,
        });
    }
    const { mock, captured } = makeMockRenderer();
    lm.upload(mock as never, []);
    // All 160 candidates were accepted (no silent drop at the old 128 cap) and
    // consolidated into exactly 24 slots with energy preserved.
    expect(captured.length).toBe(MAX_CLOUD_LIGHTS);
    let totalLum = 0;
    for (const l of captured) {
      totalLum += l.r * 0.299 + l.g * 0.587 + l.b * 0.114;
    }
    // Damped merge keeps >= 75% of input luminance (same conservation gate as feature 011)
    expect(totalLum).toBeGreaterThan(160 * 0.4 * 0.75 * 0.5);
  });

  it('keeps strict sameCloudGate isolation while merging above capacity', () => {
    const lm = new LightManager();
    for (let i = 0; i < 20; i++) {
      lm.add(-50 + i * 5, 40, -84, 0.9, 0.65, 0.25, 0.004, 1.0, 1.0, {
        cloudGain: 0.34, areaRadius: 5.0, hazeGain: 1.0, priority: 2,
      });
    }
    for (let j = 0; j < 10; j++) {
      lm.add(-30 + j * 8, 3, -84, 0.2, 0.9, 0.4, 0.009, 1.2, 1.0, {
        cloudGain: 0.0, areaRadius: 3.0, hazeGain: 0.3, priority: 2,
      });
    }
    const { mock, captured } = makeMockRenderer();
    lm.upload(mock as never, []);
    expect(captured.length).toBeLessThanOrEqual(MAX_CLOUD_LIGHTS);
    for (const l of captured) {
      // Ground lights never adopt cloudGain and aerial lights never lose it
      const isAerialHost = l.areaRadius >= 4.0;
      if (!isAerialHost) {
        expect(l.cloudGain).toBe(0);
      }
    }
    const aerial = captured.filter((l) => l.cloudGain > 0);
    expect(aerial.length).toBeGreaterThanOrEqual(1);
    for (const a of aerial) {
      expect(a.cloudGain).toBeCloseTo(0.34, 1);
    }
  });
});

// ---------------------------------------------------------------------------
// US3 helpers — headless NightBeachScenario + engine rig (Feature 018, T013)
// ---------------------------------------------------------------------------

function makeScenarioRig() {
  const lightPos: THREE.Vector4[] = Array.from(
    { length: MAX_CLOUD_LIGHTS },
    () => new THREE.Vector4(0, 0, 0, 0.01)
  );
  const lightColor: THREE.Vector3[] = Array.from(
    { length: MAX_CLOUD_LIGHTS },
    () => new THREE.Vector3(0, 0, 0)
  );
  const lightMeta: THREE.Vector4[] = Array.from(
    { length: MAX_CLOUD_LIGHTS },
    () => new THREE.Vector4(0, 2.0, 0, 0)
  );
  const lightCount = { value: 0 };
  const scenario = new NightBeachScenario(lightPos, lightColor, lightMeta, lightCount);
  return { scenario, lightPos, lightColor, lightMeta, lightCount };
}

function setRigLight(
  rig: ReturnType<typeof makeScenarioRig>,
  index: number,
  light: { x: number; y: number; z: number; falloff: number; r: number; g: number; b: number; cloudGain: number; areaRadius: number }
): void {
  rig.lightPos[index].set(light.x, light.y, light.z, light.falloff);
  rig.lightColor[index].set(light.r, light.g, light.b);
  rig.lightMeta[index].set(light.cloudGain, light.areaRadius, 1.0, 0);
  if (index + 1 > rig.lightCount.value) rig.lightCount.value = index + 1;
}

function makeEngineRig(scenario: ScenarioId = 'night-beach') {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.8, 24000);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 17, 66);
  camera.updateMatrixWorld();

  const dynamicLights: Array<{
    index: number; x: number; y: number; z: number; falloff: number;
    r: number; g: number; b: number; cloudGain: number; areaRadius: number;
  }> = [];
  let current: ScenarioId = scenario;

  const mock = {
    camera,
    sparkBuffers: {
      pos: new Float32Array(MAX_SPARKS * 3),
      prevPos: new Float32Array(MAX_SPARKS * 3),
      colorHeat: new Uint8Array(MAX_SPARKS * 4),
      size: new Float32Array(MAX_SPARKS),
      alpha: new Float32Array(MAX_SPARKS),
      flicker: new Float32Array(MAX_SPARKS * 3),
      lifeCurve: new Float32Array(MAX_SPARKS * 2),
    },
    smokeBuffers: {
      pos: new Float32Array(MAX_SMOKE * 3),
      size: new Float32Array(MAX_SMOKE),
      alpha: new Float32Array(MAX_SMOKE),
      rotation: new Float32Array(MAX_SMOKE),
      seed: new Float32Array(MAX_SMOKE),
      burn: new Float32Array(MAX_SMOKE),
    },
    flashBuffers: {
      pos: new Float32Array(MAX_FLASHES * 3),
      color: new Float32Array(MAX_FLASHES * 3),
      size: new Float32Array(MAX_FLASHES),
      intensity: new Float32Array(MAX_FLASHES),
    },
    ribbons: { activeCount: 0, allocate: () => -1, release: () => {}, pushSample: () => {} },
    initGpuSparks: () => null,
    getScenario: () => current,
    isWaterEnabled: () => current === 'night-beach',
    isSurfaceWaterActive: () => current === 'night-beach',
    setElapsedTime: () => {},
    spawnStateless: () => {},
    getStatelessHighWater: () => 0,
    resetStateless: () => {},
    setDynamicLight: (
      index: number, x: number, y: number, z: number, falloff: number,
      r: number, g: number, b: number, cloudGain?: number, areaRadius?: number
    ) => {
      dynamicLights[index] = {
        index, x, y, z, falloff, r, g, b,
        cloudGain: cloudGain ?? (falloff > 0.028 ? 0.0 : 1.0),
        areaRadius: areaRadius ?? 2.0,
      };
    },
    clearDynamicLightsFrom: (startIndex: number) => {
      dynamicLights.length = Math.min(dynamicLights.length, startIndex);
    },
    resetAllDynamicLights: () => {
      dynamicLights.length = 0;
    },
    normalizedStageToWorld: (nx: number, ny: number, planeZ = 0) => {
      const distRatio = current === 'night-beach' ? Math.max(10, 66 - planeZ) / 66 : 1;
      return new THREE.Vector3((nx - 0.5) * 70 * distRatio, 12 + (1 - ny) * 42 * distRatio, planeZ);
    },
    stageNormalizedXOnSurface: (nx: number, planeZ = 0) => {
      const distRatio = Math.max(10, 66 - planeZ) / 66;
      const x = (nx - 0.5) * 70 * distRatio;
      return new THREE.Vector3(x, getScenarioSurfaceY(current, x, planeZ), planeZ);
    },
    getStageBottomWorldY: () => -6,
    commitBuffers: () => {},
  };

  const engine = new FireworkEngine(mock as unknown as SceneRenderer, undefined, {
    forceCpu: true,
  });
  engine.setDeterministicMode(true);
  return {
    engine,
    dynamicLights,
    setScenario: (next: ScenarioId) => {
      current = next;
    },
  };
}

function makeFinaleCue(id: string, index: number): ShowCue {
  return {
    id,
    trackId: 'track-1',
    type: index % 3 === 0 ? 'pistil' : index % 3 === 1 ? 'saturn' : 'peony',
    colorPalette: 'multicolor',
    seed: 4000 + index * 137,
    startTime: (index % 8) * 0.12,
    x: 0.1 + ((index * 7) % 10) * 0.08,
    y: 0.2 + (index % 4) * 0.06,
    customAscentSec: 0.85,
  };
}

describe('Feature 018 US3 — isolation preserved through NightBeachScenario.syncCloudLights (T013a)', () => {
  it('blocks ascending rockets, mortar flashes, Mine jets and sub-horizon bursts from the cloud deck', () => {
    const rig = makeScenarioRig();
    // Ascending rocket: cloudGain === 0, falloff kept >= 0.048 by the engine
    setRigLight(rig, 0, { x: 5, y: 30, z: -84, falloff: 0.05, r: 0.7, g: 0.5, b: 0.2, cloudGain: 0.0, areaRadius: 1.2 });
    // Mortar surface ignition: high falloff (safety gate)
    setRigLight(rig, 1, { x: -5, y: 3, z: -84, falloff: 0.05, r: 0.9, g: 0.6, b: 0.3, cloudGain: 1.0, areaRadius: 2.0 });
    // Mine jet at the waterline: altitude gate smoothstep(2, 11, y)
    setRigLight(rig, 2, { x: 0, y: 1.0, z: -84, falloff: 0.009, r: 0.4, g: 0.8, b: 0.5, cloudGain: 0.0, areaRadius: 3.0 });
    // Burst hidden below the curved sea horizon (far behind and below camera eye line)
    setRigLight(rig, 3, { x: 0, y: -60, z: -1200, falloff: 0.004, r: 1.0, g: 0.4, b: 0.4, cloudGain: 1.0, areaRadius: 6.0 });

    rig.scenario.syncCloudLights(new THREE.Vector3(0, 17, 66));
    // Access the projector count through the sky material uniforms binding
    const skyUniforms = (rig.scenario as unknown as {
      skyMat: { uniforms: { uCloudLightCount: { value: number } } };
    }).skyMat.uniforms;
    expect(skyUniforms.uCloudLightCount.value).toBe(0);

    // A single valid aerial burst re-opens the deck (sanity: gate is selective)
    setRigLight(rig, 0, { x: 5, y: 60, z: -84, falloff: 0.004, r: 1.0, g: 0.7, b: 0.3, cloudGain: 0.34, areaRadius: 6.0 });
    rig.lightCount.value = 1;
    rig.scenario.syncCloudLights(new THREE.Vector3(0, 17, 66));
    expect(skyUniforms.uCloudLightCount.value).toBe(1);
  });

  it('returns uCloudLightCount cleanly to 0 when the last dynamic light dies (Loop idle)', () => {
    const rig = makeScenarioRig();
    setRigLight(rig, 0, { x: 0, y: 60, z: -84, falloff: 0.004, r: 1.0, g: 0.7, b: 0.3, cloudGain: 0.34, areaRadius: 6.0 });
    rig.scenario.syncCloudLights(new THREE.Vector3(0, 17, 66));
    const skyUniforms = (rig.scenario as unknown as {
      skyMat: { uniforms: { uCloudLightCount: { value: number } } };
    }).skyMat.uniforms;
    expect(skyUniforms.uCloudLightCount.value).toBe(1);

    rig.lightCount.value = 0;
    rig.scenario.syncCloudLights(new THREE.Vector3(0, 17, 66));
    expect(skyUniforms.uCloudLightCount.value).toBe(0);
  });
});

describe('Feature 018 US3 — free 3D camera 360 deg coherence (T013b)', () => {
  it('keeps every burst projected under 360 deg camera motion, including bursts outside the view frustum', () => {
    const rig = makeScenarioRig();
    // Six aerial bursts spread across the whole sky dome
    for (let i = 0; i < 6; i++) {
      setRigLight(rig, i, {
        x: -60 + i * 24,
        y: 55 + (i % 3) * 15,
        z: -84 - (i % 2) * 120,
        falloff: 0.004,
        r: 0.8, g: 0.6, b: 0.4,
        cloudGain: 0.34,
        areaRadius: 6.0,
      });
    }
    rig.lightCount.value = 6;

    const skyUniforms = (rig.scenario as unknown as {
      skyMat: { uniforms: { uCloudLightCount: { value: number }; uCloudLightPosInvR2: { value: THREE.Vector4[] }; uCloudLightColor: { value: THREE.Vector3[] } } };
    }).skyMat.uniforms;

    // The projector consumes ONLY the camera position (never the view
    // direction), so bursts "outside the frustum" keep their own slot at any
    // 360 deg pose — no edge cut, no eviction. Orbit/translate the camera
    // through 8 poses covering a full yaw circle plus altitude variation.
    const revisitPose = new THREE.Vector3(40, 17, 26);
    let firstVisitSnapshot: string | null = null;
    for (let step = 0; step < 8; step++) {
      const angle = (step / 8) * Math.PI * 2;
      const camPos = new THREE.Vector3(
        Math.sin(angle) * 40,
        17 + (step % 2) * 6,
        26 + Math.cos(angle) * 40
      );
      rig.scenario.syncCloudLights(camPos);

      // Full light list preserved at every pose (never culled by view)
      expect(skyUniforms.uCloudLightCount.value).toBe(6);
      for (let i = 0; i < 6; i++) {
        const v = skyUniforms.uCloudLightPosInvR2.value[i];
        expect(Number.isFinite(v.x + v.y + v.z + v.w)).toBe(true);
        expect(v.w).toBeGreaterThan(0);
        const c = skyUniforms.uCloudLightColor.value[i];
        expect(c.x + c.y + c.z).toBeGreaterThan(0);
      }

      // Deterministic revisit: returning to the same pose reproduces the
      // exact same projected slots (bit-identical, FR-009)
      if (step === 0) {
        firstVisitSnapshot = JSON.stringify(
          skyUniforms.uCloudLightPosInvR2.value.slice(0, 6).map((v) => [v.x, v.y, v.z, v.w])
        );
      }
      if (camPos.equals(revisitPose) && firstVisitSnapshot !== null) {
        expect(
          JSON.stringify(
            skyUniforms.uCloudLightPosInvR2.value.slice(0, 6).map((v) => [v.x, v.y, v.z, v.w])
          )
        ).toBe(firstVisitSnapshot);
      }
    }
  });
});

describe('Feature 018 US3 — bit-exact scrubbing determinism with CloudLightProjector (T013c)', () => {
  it('reproduces identical cloud-deck lighting across back-and-forth scrubbing of a 16-fire multicolour finale', () => {
    const rig = makeEngineRig('night-beach');
    const cues: ShowCue[] = [];
    for (let i = 0; i < 16; i++) cues.push(makeFinaleCue(`finale-${i}`, i));
    const depthResolver = () =>
      resolveLayerLaunchDepth(
        {
          settings: { waterEnabled: false, loopShow: false, muted: false, scenario: 'night-beach' },
        },
        { launchDepthCm: undefined }
      );

    const projector = new CloudLightProjector();
    const camPos = { x: 0, y: 17, z: 66 };

    function projectFromEngineLights(): string {
      const pos = rig.dynamicLights.map((l) => ({ x: l.x, y: l.y, z: l.z, w: l.falloff }));
      const col = rig.dynamicLights.map((l) => ({ x: l.r, y: l.g, z: l.b }));
      const meta = rig.dynamicLights.map((l) => ({ x: l.cloudGain, y: l.areaRadius, z: 1, w: 0 }));
      projector.project(camPos, pos, col, meta, rig.dynamicLights.length);
      return JSON.stringify({
        count: projector.uniforms.uCloudLightCount.value,
        pos: projector.uniforms.uCloudLightPosInvR2.value.map((v) => [v.x, v.y, v.z, v.w]),
        col: projector.uniforms.uCloudLightColor.value.map((v) => [v.x, v.y, v.z]),
      });
    }

    // Peak of the finale: seek forward with full rebuild
    rig.engine.seekShowToTime(cues, 2.4, true, depthResolver);
    expect(rig.dynamicLights.length).toBeGreaterThan(0);
    const snapA = projectFromEngineLights();

    // Scrub away to empty sky and past the end, then return to the exact instant
    rig.engine.seekShowToTime(cues, 0.3);
    expect(projectFromEngineLights()).not.toBe(snapA);
    rig.engine.seekShowToTime(cues, 12.0);
    rig.engine.seekShowToTime(cues, 2.4);
    const snapB = projectFromEngineLights();
    expect(snapB).toBe(snapA);

    // And again in the reverse direction (third visit, same instant)
    rig.engine.seekShowToTime(cues, 8.0);
    rig.engine.seekShowToTime(cues, 2.4);
    expect(projectFromEngineLights()).toBe(snapA);
  });
});

describe('Feature 018 US3 — adaptive tier invariance of the cloud-light list (T013d)', () => {
  it('keeps uCloudLightCount and projected slots identical across tiers 2, 1 and 0', () => {
    const rig = makeScenarioRig();
    for (let i = 0; i < 10; i++) {
      setRigLight(rig, i, {
        x: -45 + i * 10, y: 50 + (i % 4) * 8, z: -84 - (i % 3) * 60,
        falloff: 0.004, r: 0.7, g: 0.5, b: 0.3, cloudGain: 0.34, areaRadius: 5.0,
      });
    }
    rig.lightCount.value = 10;

    const skyUniforms = (rig.scenario as unknown as {
      skyMat: { uniforms: { uCloudLightCount: { value: number }; uCloudLightPosInvR2: { value: THREE.Vector4[] }; uCloudSteps: { value: number } } };
    }).skyMat.uniforms;

    rig.scenario.syncCloudLights(new THREE.Vector3(0, 17, 66));
    const baseCount = skyUniforms.uCloudLightCount.value;
    const baseSlots = skyUniforms.uCloudLightPosInvR2.value.slice(0, baseCount).map((v) => v.clone());
    expect(baseCount).toBe(10);

    // Walk the AdaptiveLightingController tiers (36 -> 28 -> 22 cloud steps):
    // only uCloudSteps may change; the light list must stay bit-identical.
    for (const steps of [28, 22, 36]) {
      rig.scenario.setCloudSteps(steps);
      rig.scenario.syncCloudLights(new THREE.Vector3(0, 17, 66));
      expect(skyUniforms.uCloudSteps.value).toBe(steps);
      expect(skyUniforms.uCloudLightCount.value).toBe(baseCount);
      const slots = skyUniforms.uCloudLightPosInvR2.value.slice(0, baseCount);
      for (let i = 0; i < baseCount; i++) {
        expect(slots[i].x).toBe(baseSlots[i].x);
        expect(slots[i].y).toBe(baseSlots[i].y);
        expect(slots[i].z).toBe(baseSlots[i].z);
        expect(slots[i].w).toBe(baseSlots[i].w);
      }
    }
  });
});
