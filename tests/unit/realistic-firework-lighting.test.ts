import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { FIXED_SIM_DT, FireworkEngine } from '../../src/engine/FireworkEngine';
import {
  MAX_FLASHES,
  MAX_SMOKE,
  MAX_SPARKS,
  SceneRenderer,
  WATER_Y,
} from '../../src/engine/SceneRenderer';
import {
  AdaptiveLightingController,
  syncMirrorCamera,
} from '../../src/engine/PlanarReflectionPass';
import { LightManager } from '../../src/engine/systems/LightManager';
import { MAX_DYNAMIC_LIGHTS } from '../../src/engine/shaders';
import { COLOR_OPTIONS, FIREWORK_PRESETS } from '../../src/show/FireworkCatalog';
import { getScenarioSurfaceY, resolveLayerLaunchDepth } from '../../src/show/LaunchDepth';
import { ScenarioId } from '../../src/show/ScenarioCatalog';
import { ShowCue } from '../../src/show/ShowTypes';
import { FireworkTypeId } from '../../src/types';

export interface CapturedDynamicLight {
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
  hazeGain: number;
}

export function createLightingMockRenderer(initialScenario: ScenarioId = 'night-beach') {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.8, 24000);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 17, 66);
  camera.rotation.set(THREE.MathUtils.degToRad(21), 0, 0, 'YXZ');
  camera.updateMatrixWorld();

  const dynamicLights: CapturedDynamicLight[] = [];
  let scenario: ScenarioId = initialScenario;
  let legacyWater = false;
  let statelessHighWater = 0;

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
    ribbons: {
      activeCount: 0,
      allocate: () => -1,
      release: () => {},
      pushSample: () => {},
    },
    initGpuSparks: () => null,
    getScenario: () => scenario,
    isWaterEnabled: () => scenario === 'night-beach' || legacyWater,
    isSurfaceWaterActive: () => scenario === 'night-beach' || legacyWater,
    setElapsedTime: () => {},
    spawnStateless: () => {
      statelessHighWater++;
    },
    getStatelessHighWater: () => statelessHighWater,
    resetStateless: () => {
      statelessHighWater = 0;
    },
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
      areaRadius?: number,
      hazeGain?: number
    ) => {
      dynamicLights[index] = {
        index,
        x,
        y,
        z,
        falloff,
        r,
        g,
        b,
        cloudGain: cloudGain ?? (falloff > 0.028 ? 0.0 : 1.0),
        areaRadius: areaRadius ?? 2.0,
        hazeGain: hazeGain ?? (falloff > 0.028 ? 0.0 : 0.85),
      };
    },
    clearDynamicLightsFrom: (startIndex: number) => {
      dynamicLights.length = Math.min(dynamicLights.length, startIndex);
    },
    resetAllDynamicLights: () => {
      dynamicLights.length = 0;
    },
    normalizedStageToWorld: (nx: number, ny: number, planeZ = 0) => {
      const distRatio =
        scenario === 'night-beach' ? Math.max(10, 66 - planeZ) / 66 : 1;
      return new THREE.Vector3(
        (nx - 0.5) * 70 * distRatio,
        12 + (1 - ny) * 42 * distRatio,
        planeZ
      );
    },
    stageNormalizedXOnSurface: (nx: number, planeZ = 0) => {
      const distRatio = Math.max(10, 66 - planeZ) / 66;
      const x = (nx - 0.5) * 70 * distRatio;
      const y = getScenarioSurfaceY(scenario, x, planeZ);
      return new THREE.Vector3(x, y, planeZ);
    },
    getStageBottomWorldY: () => -6,
    commitBuffers: () => {},
  };

  return {
    renderer: mock as unknown as SceneRenderer,
    camera,
    dynamicLights,
    setScenario: (next: ScenarioId) => {
      scenario = next;
    },
    setLegacyWater: (enabled: boolean) => {
      legacyWater = enabled;
    },
  };
}

function makeCue(overrides: Partial<ShowCue> & { id: string }): ShowCue {
  return {
    trackId: 'track-1',
    type: 'willow',
    colorPalette: 'authentic',
    seed: 12345,
    startTime: 0.0,
    x: 0.5,
    y: 0.28,
    customAscentSec: 1.0,
    ...overrides,
  };
}

function totalLightEnergy(lights: readonly CapturedDynamicLight[]): number {
  let sum = 0;
  for (const l of lights) {
    sum += l.r * 0.299 + l.g * 0.587 + l.b * 0.114;
  }
  return sum;
}

const sharedRig = createLightingMockRenderer('night-beach');
const sharedEngine = new FireworkEngine(sharedRig.renderer, undefined, {
  forceCpu: true,
});
sharedEngine.setDeterministicMode(true);

function resetSharedEngine(scenario: ScenarioId = 'night-beach', legacyWater = false) {
  sharedRig.setScenario(scenario);
  sharedRig.setLegacyWater(legacyWater);
  sharedEngine.reset(0);
}

describe('Feature 011 US1 — Sustained particle lighting, canopy motion & mirrorCamera off-screen projection', () => {
  const { dynamicLights } = sharedRig;
  const engine = sharedEngine;

  beforeEach(() => {
    resetSharedEngine('night-beach', false);
  });

  it.each(['willow', 'kamuro', 'brocade'] as FireworkTypeId[])(
    'maintains sustained luminous energy for >= 85% of visible particle life for %s (SC-001)',
    (type) => {
      const depth1500 = resolveLayerLaunchDepth(
        {
          settings: {
            waterEnabled: false,
            loopShow: false,
            muted: false,
            scenario: 'night-beach',
          },
        },
        { launchDepthCm: undefined }
      );
      const cue = makeCue({ id: `sustained-${type}`, type, customAscentSec: 1.0 });

      engine.seekShowToTime([cue], 1.0, true, () => depth1500);

      let visibleSteps = 0;
      let litSteps = 0;
      const sampleDt = 0.25;
      for (let k = 0; k < 28; k++) {
        for (let s = 0; s < 5; s++) {
          engine.stepSimulation(0.05, true);
        }
        engine.commitToRenderer();
        const sparksAlive = engine.getSparkPool().count;
        if (sparksAlive >= 10) {
          visibleSteps++;
          if (totalLightEnergy(dynamicLights) > 0.12) {
            litSteps++;
          }
        } else if (visibleSteps > 0) {
          break;
        }
      }

      expect(visibleSteps).toBeGreaterThanOrEqual(12);
      expect(litSteps / visibleSteps).toBeGreaterThanOrEqual(0.85);
      expect(sampleDt).toBeCloseTo(0.25, 5);
    }
  );

  it('tracks gravitational descent of the sustained centroid and expansion of areaRadius in Willow (FR-002)', () => {
    const cue = makeCue({
      id: 'willow-motion',
      type: 'willow',
      colorPalette: 'gold',
      customAscentSec: 1.0,
    });

    // t = 1.45s (right after initial flash expires, canopy still compact & high)
    engine.seekShowToTime([cue], 1.45, true);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    const early = { ...dynamicLights[0] };

    // t = 3.20s (canopy widely expanded & drooping downward toward the sea)
    engine.seekShowToTime([cue], 3.20, false);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    const late = { ...dynamicLights[0] };

    expect(late.y).toBeLessThan(early.y - 4.0);
    expect(late.areaRadius).toBeGreaterThan(early.areaRadius * 1.25);
  });

  it('delivers dramatically higher surface irradiance directly beneath a low Mine than under a high aerial burst (FR-004)', () => {
    const evalWaterIrradianceAt = (
      lights: readonly CapturedDynamicLight[],
      wx: number,
      wy: number,
      wz: number
    ): number => {
      let irr = 0;
      for (const l of lights) {
        const dx = l.x - wx;
        const dy = l.y - wy;
        const dz = l.z - wz;
        const d2 = dx * dx + dy * dy + dz * dz;
        const lum = l.r * 0.299 + l.g * 0.587 + l.b * 0.114;
        const effD2 = Math.max(0, d2 - l.areaRadius * l.areaRadius * 0.25);
        irr += lum / (1.0 + effD2 * l.falloff);
      }
      return irr;
    };

    const highCue = makeCue({
      id: 'high-peony',
      type: 'peony',
      colorPalette: 'gold',
      y: 0.18,
      customAscentSec: 1.0,
    });
    engine.seekShowToTime([highCue], 1.45, true);
    const highSpot = dynamicLights[0];
    expect(highSpot).toBeDefined();
    const highSurfaceIrr = evalWaterIrradianceAt(
      dynamicLights,
      highSpot.x,
      WATER_Y,
      highSpot.z
    );

    const mineCue = makeCue({
      id: 'low-mine',
      type: 'mine',
      colorPalette: 'gold',
      y: 0.72,
    });
    engine.seekShowToTime([mineCue], 0.35, true);
    const mineSpot = dynamicLights[0];
    expect(mineSpot).toBeDefined();
    const lowSurfaceIrr = evalWaterIrradianceAt(
      dynamicLights,
      mineSpot.x,
      WATER_Y,
      mineSpot.z
    );

    expect(lowSurfaceIrr).toBeGreaterThan(highSurfaceIrr * 2.0);
  });

  it('keeps off-screen aerial fireworks inside mirrorCamera frustum when main camera tilts downward pitchDeg=-25 (FR-013)', () => {
    const mainCam = new THREE.PerspectiveCamera(75, 16 / 9, 0.8, 24000);
    mainCam.rotation.order = 'YXZ';
    mainCam.position.set(0, 17, 66);
    // Tilt strongly downward to focus on ocean waves, pushing sky bursts above top edge of viewport
    mainCam.rotation.set(THREE.MathUtils.degToRad(-25), 0, 0, 'YXZ');
    mainCam.updateMatrixWorld();
    mainCam.updateProjectionMatrix();

    const mirrorCam = new THREE.PerspectiveCamera(91, 16 / 9, 0.8, 24000);
    syncMirrorCamera(mainCam, mirrorCam, WATER_Y);

    // Burst high in the sky over the 1500cm ocean line (z = -84, y = 68 -> above top edge at pitch=-25°, fov=75°)
    const burstPos = new THREE.Vector3(0, 68, -84);

    const mainNdc = burstPos.clone().project(mainCam);
    // Confirm burst is genuinely off-screen above top of main viewport
    expect(mainNdc.y).toBeGreaterThan(1.0);

    // Mirror camera positioned below WATER_Y looking upward MUST see the burst inside its NDC frustum!
    expect(mirrorCam.position.y).toBeCloseTo(2 * WATER_Y - mainCam.position.y, 4);
    const mirrorNdc = burstPos.clone().project(mirrorCam);
    expect(Math.abs(mirrorNdc.x)).toBeLessThanOrEqual(1.0);
    expect(Math.abs(mirrorNdc.y)).toBeLessThanOrEqual(1.0);
    expect(mirrorNdc.z).toBeGreaterThanOrEqual(-1.0);
    expect(mirrorNdc.z).toBeLessThanOrEqual(1.0);
  });
});

describe('Feature 011 US2 — Two-phase cloudGain calibration, surface/Mine/rocket blocking & Strobe modulation', () => {
  const { dynamicLights } = sharedRig;
  const engine = sharedEngine;

  beforeEach(() => {
    resetSharedEngine('night-beach', false);
  });

  it('distinguishes Phase 1 aerial flash (cloudGain=1.0) from Phase 2 sustained canopy (cloudGain in [0.25, 0.40]) (FR-005)', () => {
    const cue = makeCue({
      id: 'cloud-phases',
      type: 'kamuro',
      colorPalette: 'gold',
      customAscentSec: 1.0,
    });

    // Right at detonation (t = 1.05s): both initial flash (cloudGain = 1.0) & sustained canopy exist
    engine.seekShowToTime([cue], 1.05, true);
    const hasPeakFlash = dynamicLights.some((l) => l.cloudGain >= 0.99);
    expect(hasPeakFlash).toBe(true);

    // After flash expires (t = 1.80s): only sustained aerial canopy remains with cloudGain in [0.25, 0.40]
    engine.seekShowToTime([cue], 1.8, false);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.cloudGain).toBeGreaterThanOrEqual(0.25);
      expect(l.cloudGain).toBeLessThanOrEqual(0.40);
    }
  });

  it('strictly blocks cloud illumination (cloudGain === 0) for mortar launch flash, ascending rockets, and Mine (FR-005, FR-007)', () => {
    const rocketCue = makeCue({
      id: 'rocket-block',
      type: 'peony',
      colorPalette: 'strontium',
      customAscentSec: 1.5,
    });

    // Surface mortar ignition at t = 0.02s
    engine.seekShowToTime([rocketCue], 0.02, true);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.cloudGain).toBe(0);
    }

    // Mid-ascent rocket at t = 0.85s
    engine.seekShowToTime([rocketCue], 0.85, false);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.cloudGain).toBe(0);
      expect(l.falloff).toBeGreaterThan(0.04);
    }

    // Mine launch flash (t = 0.05s) AND sustained cone particles (t = 0.85s) must both keep cloudGain === 0
    const mineCue = makeCue({
      id: 'mine-block',
      type: 'mine',
      colorPalette: 'copper',
    });
    engine.seekShowToTime([mineCue], 0.05, true);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.cloudGain).toBe(0);
    }

    engine.seekShowToTime([mineCue], 0.85, false);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.cloudGain).toBe(0);
    }
  });

  it('produces real collective temporal luminance pulsation in Strobe derived from live flicker phases (FR-007)', () => {
    const cue = makeCue({
      id: 'strobe-pulse',
      type: 'strobe',
      colorPalette: 'silver',
      customAscentSec: 1.0,
    });

    engine.seekShowToTime([cue], 1.6, true);
    const energies: number[] = [];
    for (let k = 0; k < 24; k++) {
      engine.stepSimulation(FIXED_SIM_DT, true);
      engine.commitToRenderer();
      energies.push(totalLightEnergy(dynamicLights));
    }

    const minE = Math.min(...energies);
    const maxE = Math.max(...energies);
    // Strobe collective pulsation must show meaningful non-monotonic variation across frames
    expect(minE).toBeGreaterThan(0.1);
    expect(maxE / minE).toBeGreaterThan(1.06);
    // Check that energy both rises and falls (not purely monotonic decay)
    let rises = 0;
    let falls = 0;
    for (let i = 1; i < energies.length; i++) {
      if (energies[i] > energies[i - 1] + 0.002) rises++;
      if (energies[i] < energies[i - 1] - 0.002) falls++;
    }
    expect(rises).toBeGreaterThanOrEqual(3);
    expect(falls).toBeGreaterThanOrEqual(3);
  });
});

describe('Feature 011 US3 — Scenario-differentiated smoke, coastal hazeGain & pure black sky extinction', () => {
  const { dynamicLights } = sharedRig;
  const engine = sharedEngine;

  beforeEach(() => {
    resetSharedEngine('night-beach', false);
  });

  it('spawns richer smoke volume in night-beach than in black while preserving star counts (FR-006)', () => {
    const cue = makeCue({
      id: 'smoke-diff',
      type: 'willow',
      colorPalette: 'gold',
      seed: 55123,
      customAscentSec: 1.0,
    });

    // Fundo Preto: discrete minimal smoke
    resetSharedEngine('black', false);
    engine.seekShowToTime([cue], 1.55, true);
    const blackSmokeCount = engine.getSmokePool().count;
    const blackSparkCount = engine.getSparkPool().count;

    // Praia à Noite: richer central puffs + subtle trail smoke on dense trails
    resetSharedEngine('night-beach', false);
    engine.seekShowToTime([cue], 1.55, true);
    const beachSmokeCount = engine.getSmokePool().count;
    const beachSparkCount = engine.getSparkPool().count;

    expect(blackSmokeCount).toBeGreaterThan(0);
    expect(beachSmokeCount).toBeGreaterThan(blackSmokeCount);
    expect(beachSparkCount).toBeGreaterThan(100);
    expect(blackSparkCount).toBeGreaterThan(100);
  });

  it('calibrates hazeGain distinctly for aerial flash, sustained aerial canopy, Mine, and ascending rockets (FR-006)', () => {
    const cue = makeCue({
      id: 'haze-aerial',
      type: 'peony',
      colorPalette: 'strontium',
      customAscentSec: 1.2,
    });

    // Ascending rocket: hazeGain === 0
    engine.seekShowToTime([cue], 0.6, true);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.hazeGain).toBe(0);
    }

    // Aerial detonation flash (t = 1.24s): flash has hazeGain ~ 0.85, sustained has 1.0
    engine.seekShowToTime([cue], 1.24, false);
    expect(dynamicLights.some((l) => l.hazeGain >= 0.8 && l.hazeGain <= 0.9)).toBe(true);

    // Sustained aerial canopy (t = 1.85s): hazeGain === 1.0
    engine.seekShowToTime([cue], 1.85, false);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.hazeGain).toBeCloseTo(1.0, 2);
    }

    // Mine ground effect: subtle coastal haze (~0.35), never full aerial haze
    const mineCue = makeCue({ id: 'haze-mine', type: 'mine', colorPalette: 'gold' });
    engine.seekShowToTime([mineCue], 0.65, true);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    for (const l of dynamicLights) {
      expect(l.hazeGain).toBeCloseTo(0.35, 2);
    }
  });

  it('extinguishes all dynamic smoke/ambient lights cleanly to zero once particles die in Fundo Preto (SC-007)', () => {
    resetSharedEngine('black', false);
    const cue = makeCue({
      id: 'black-extinct',
      type: 'peony',
      colorPalette: 'barium',
      customAscentSec: 0.8,
    });

    // Mid-burst: lights are active
    engine.seekShowToTime([cue], 1.4, true);
    expect(dynamicLights.length).toBeGreaterThan(0);

    // Well after particles finish (t = 5.5s): zero active dynamic lights (smoke 100% invisible on pure black)
    engine.seekShowToTime([cue], 5.5, false);
    expect(engine.getSparkPool().count).toBe(0);
    expect(dynamicLights.length).toBe(0);
  });
});

describe('Feature 011 US4 — All 17 firework types, 11 palettes, slow-motion, depths & secondary pulses', () => {
  const { dynamicLights } = sharedRig;
  const engine = sharedEngine;

  beforeEach(() => {
    resetSharedEngine('night-beach', false);
  });

  it('produces valid sustained lighting across all 17 firework types and all 11 color palettes including #38f2a8 (SC-003)', () => {
    for (const preset of FIREWORK_PRESETS) {
      resetSharedEngine('night-beach', false);
      const cue = makeCue({
        id: `type-${preset.id}`,
        type: preset.id,
        colorPalette: 'authentic',
        customAscentSec: preset.ascentStyle === 'none' ? undefined : 0.8,
      });
      const sampleTime = preset.ascentStyle === 'none' ? 0.55 : 1.35;
      engine.seekShowToTime([cue], sampleTime, true);
      expect(dynamicLights.length, `${preset.id} should emit sustained light`).toBeGreaterThanOrEqual(1);
      for (const l of dynamicLights) {
        expect(Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z)).toBe(true);
        expect(l.r + l.g + l.b).toBeGreaterThan(0.05);
      }
    }

    for (const color of COLOR_OPTIONS) {
      resetSharedEngine('night-beach', false);
      const cue = makeCue({
        id: `pal-${color.id}`,
        type: 'peony',
        colorPalette: color.id,
        customColorHex: color.id === 'custom' ? '#38f2a8' : undefined,
        customAscentSec: 0.8,
      });
      engine.seekShowToTime([cue], 1.35, true);
      expect(dynamicLights.length, `palette ${color.id} should emit light`).toBeGreaterThanOrEqual(1);
      if (color.id === 'custom') {
        // #38f2a8 is emerald-mint: green strongest, blue second, red lowest
        const l = dynamicLights[0];
        expect(l.g).toBeGreaterThan(l.b);
        expect(l.b).toBeGreaterThan(l.r);
      }
    }
  });

  it('separates chromatic sub-lobes in bicolor (pistil, saturn, palm) and multicolor/falling-leaves shells (FR-002)', () => {
    const cases: Array<{ type: FireworkTypeId; palette: 'authentic' | 'multicolor' }> = [
      { type: 'pistil', palette: 'authentic' },
      { type: 'saturn', palette: 'authentic' },
      { type: 'palm', palette: 'authentic' },
      { type: 'peony', palette: 'multicolor' },
      { type: 'falling-leaves', palette: 'authentic' },
    ];

    for (const c of cases) {
      resetSharedEngine('night-beach', false);
      const cue = makeCue({
        id: `lobe-${c.type}-${c.palette}`,
        type: c.type,
        colorPalette: c.palette,
        seed: 42019,
        customAscentSec: 0.8,
      });
      // Sample after initial detonation flash expires (~1.45s)
      engine.seekShowToTime([cue], 1.45, true);
      expect(dynamicLights.length, `${c.type} (${c.palette}) should emit >= 2 sub-lobes`).toBeGreaterThanOrEqual(2);

      // Verify the lobes carry genuinely distinct normalized colors (not identical grey)
      const norm = (l: CapturedDynamicLight) => {
        const m = Math.max(l.r, l.g, l.b, 1e-4);
        return [l.r / m, l.g / m, l.b / m];
      };
      const c0 = norm(dynamicLights[0]);
      const c1 = norm(dynamicLights[1]);
      const colorDiff =
        Math.abs(c0[0] - c1[0]) + Math.abs(c0[1] - c1[1]) + Math.abs(c0[2] - c1[2]);
      expect(colorDiff, `${c.type} (${c.palette}) lobes should have distinct colors`).toBeGreaterThan(0.25);
    }
  });

  it('keeps sustained lighting active at t=8.0s for a Willow stretched to 12.0s in slow-motion (FR-009, SC-006)', () => {
    const cue = makeCue({
      id: 'slowmo-willow',
      type: 'willow',
      colorPalette: 'gold',
      customAscentSec: 1.5,
      customAfterglowSec: 10.5, // total = 12.0s
    });

    engine.seekShowToTime([cue], 8.0, true);
    expect(engine.getSparkPool().count).toBeGreaterThan(50);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    expect(totalLightEnergy(dynamicLights)).toBeGreaterThan(0.25);
  });

  it('differentiates nearshore (400cm) vs offshore (3500cm) illumination and suppresses submerged/behind-horizon particles (FR-013)', () => {
    const depth400 = resolveLayerLaunchDepth(
      { settings: { waterEnabled: false, loopShow: false, muted: false, scenario: 'night-beach' } },
      { launchDepthCm: 400 }
    );
    const depth3500 = resolveLayerLaunchDepth(
      { settings: { waterEnabled: false, loopShow: false, muted: false, scenario: 'night-beach' } },
      { launchDepthCm: 3500 }
    );

    const cue = makeCue({ id: 'depth-cue', type: 'peony', colorPalette: 'gold', customAscentSec: 1.0 });

    engine.seekShowToTime([cue], 1.5, true, () => depth400);
    const nearLight = { ...dynamicLights[0] };

    engine.seekShowToTime([cue], 1.5, true, () => depth3500);
    const farLight = { ...dynamicLights[0] };

    // Nearshore light is much closer to the sandy shore (z=-25) than offshore light
    expect(farLight.z).toBeLessThan(nearLight.z - 200);
    const shoreDistSqNear = nearLight.x * nearLight.x + (nearLight.y - WATER_Y) ** 2 + (nearLight.z + 25) ** 2;
    const shoreDistSqFar = farLight.x * farLight.x + (farLight.y - WATER_Y) ** 2 + (farLight.z + 25) ** 2;
    const nearIrr = (nearLight.r + nearLight.g + nearLight.b) / (1 + shoreDistSqNear * nearLight.falloff);
    const farIrr = (farLight.r + farLight.g + farLight.b) / (1 + shoreDistSqFar * farLight.falloff);
    expect(nearIrr).toBeGreaterThan(farIrr * 2.5);

    // Behind curved Earth horizon (50000cm) right at launch (t=0.0s, before emerging): zero light emitted
    const depth50000 = resolveLayerLaunchDepth(
      { settings: { waterEnabled: false, loopShow: false, muted: false, scenario: 'night-beach' } },
      { launchDepthCm: 50000 }
    );
    engine.seekShowToTime([cue], 0.0, true, () => depth50000);
    expect(dynamicLights.length).toBe(0);

    // Particles fallen below WATER_Y (submerged) must be excluded from light aggregation
    resetSharedEngine('night-beach', false);
    engine.seekShowToTime([cue], 1.5, true, () => depth400);
    const sp = engine.getSparkPool();
    expect(sp.count).toBeGreaterThan(20);
    for (let i = 0; i < sp.count; i++) {
      sp.py[i] = WATER_Y - 1.5; // Force all particles below water surface
    }
    engine.commitToRenderer();
    expect(dynamicLights.length).toBe(0);
  });

  it('produces depth-accurate Cox-Munk ocean column reflections for distant offshore bursts (bright ahead, zero behind)', () => {
    const depth15000 = resolveLayerLaunchDepth(
      { settings: { waterEnabled: false, loopShow: false, muted: false, scenario: 'night-beach' } },
      { launchDepthCm: 15000 } // ~1.5km offshore (z = -1434)
    );
    const cue = makeCue({
      id: 'far-sea-column',
      type: 'willow',
      colorPalette: 'gold',
      customAscentSec: 1.0,
    });
    engine.seekShowToTime([cue], 1.65, true, () => depth15000);
    expect(dynamicLights.length).toBeGreaterThanOrEqual(1);
    const light = dynamicLights[0];
    expect(light.z).toBeLessThan(-1300);

    // Mirror the shader's anisotropic GGX half-vector column evaluation at two ocean points:
    // (A) Ahead of the distant burst (between burst and beach, z = -600) -> clear column
    // (B) Behind the distant burst (beyond burst toward horizon, z = -2200) -> near-zero
    const camPos = new THREE.Vector3(0, 17, 66);
    const lightPos = new THREE.Vector3(light.x, light.y, light.z);
    const lightCamDist = lightPos.distanceTo(camPos);
    const farAtmo =
      1.0 / (1.0 + lightCamDist / 3200.0 + (lightCamDist * lightCamDist) / 20000000.0);

    const evalColumn = (waterZ: number): number => {
      const wp = new THREE.Vector3(light.x, WATER_Y, waterZ);
      const V = camPos.clone().sub(wp).normalize();
      const toL = lightPos.clone().sub(wp);
      const d = toL.length();
      const L = toL.divideScalar(d);
      const H = L.add(V).normalize();
      if (H.y <= 0.06) return 0;
      const viewDir = wp.clone().sub(camPos).normalize();
      const viewHoriz = new THREE.Vector2(viewDir.x, viewDir.z).normalize();
      const hFwd = (H.x * viewHoriz.x + H.z * viewHoriz.y) / H.y;
      const sigZ = 0.175 + Math.min(0.24, Math.max(0.010, light.areaRadius / d)) * 0.24;
      const nz = hFwd / sigZ;
      const ggxCore = 1.0 / Math.pow(1.0 + nz * nz * 0.58, 2.2);
      return farAtmo * ggxCore * (light.r * 0.299 + light.g * 0.587 + light.b * 0.114);
    };

    const colAhead = evalColumn(-600);
    const colBehind = evalColumn(-2200);
    expect(colAhead).toBeGreaterThan(0.05);
    expect(colBehind).toBeLessThan(0.001);
    expect(colAhead).toBeGreaterThan(colBehind * 50);

    // Also verify progressive maritime attenuation from 1.5km -> 4km (clearly softer at 4km, yet still legible)
    const depth40000 = resolveLayerLaunchDepth(
      { settings: { waterEnabled: false, loopShow: false, muted: false, scenario: 'night-beach' } },
      { launchDepthCm: 40000 }
    );
    engine.seekShowToTime([cue], 1.65, true, () => depth40000);
    const veryFar = dynamicLights[0];
    const veryFarDist = new THREE.Vector3(veryFar.x, veryFar.y, veryFar.z).distanceTo(camPos);
    const veryFarAtmo =
      1.0 / (1.0 + veryFarDist / 3200.0 + (veryFarDist * veryFarDist) / 20000000.0);
    expect(veryFarAtmo).toBeGreaterThan(0.25);
    expect(veryFarAtmo).toBeLessThan(farAtmo * 0.65);
  });

  it('triggers synchronized lighting pulses for Crossette, Crackling, Time Rain, and Multi-Break stages (FR-007)', () => {
    // 1. Multi-Break second aerial stage fires a fresh cloudGain=1.0 flash around t = 0.8 + 0.68 = 1.48s
    const mbCue = makeCue({
      id: 'mb-stages',
      type: 'multibreak',
      colorPalette: 'strontium',
      seed: 10101,
      customAscentSec: 0.8,
    });
    engine.seekShowToTime([mbCue], 1.52, true);
    expect(dynamicLights.some((l) => l.cloudGain >= 0.99)).toBe(true);
    // And each stage spawns in its own burst group -> >= 2 sustained/flash emitters
    expect(dynamicLights.length).toBeGreaterThanOrEqual(2);

    // 2. Crackling micro-pops inject synchronized popEnergy pulse around t = 1.85s
    resetSharedEngine('night-beach', false);
    const crCue = makeCue({
      id: 'crackle-pops',
      type: 'crackling',
      colorPalette: 'gold',
      seed: 20202,
      customAscentSec: 0.8,
    });
    engine.seekShowToTime([crCue], 1.9, true);
    const groups = (
      engine as unknown as { particleLights: { groups: ReadonlyArray<{ active: boolean; popEnergy: number }> } }
    ).particleLights.groups;
    expect(groups.some((g) => g.active && g.popEnergy > 0.05)).toBe(true);

    // 3. Crossette split injects synchronized popEnergy pulse around t = 0.8 + 0.52 = 1.32s
    resetSharedEngine('night-beach', false);
    const cxCue = makeCue({
      id: 'crossette-pops',
      type: 'crossette',
      colorPalette: 'barium',
      seed: 30303,
      customAscentSec: 0.8,
    });
    engine.seekShowToTime([cxCue], 1.38, true);
    expect(groups.some((g) => g.active && g.popEnergy > 0.05)).toBe(true);

    // 4. Time Rain delayed pops inject synchronized popEnergy pulse around t = 0.8 + 1.45 = 2.25s
    resetSharedEngine('night-beach', false);
    const trCue = makeCue({
      id: 'timerain-pops',
      type: 'timerain',
      colorPalette: 'gold',
      seed: 40404,
      customAscentSec: 0.8,
    });
    engine.seekShowToTime([trCue], 2.3, true);
    expect(groups.some((g) => g.active && g.popEnergy > 0.05)).toBe(true);
  });
});

describe('Feature 011 US5 — Agglomerative merging (25+ bursts), bit-exact scrub determinism, AdaptiveLightingTier & clean Loop idle', () => {
  const { dynamicLights } = sharedRig;
  const engine = sharedEngine;

  beforeEach(() => {
    resetSharedEngine('night-beach', false);
  });

  it('merges 28+ simultaneous lights conservatively into <= 24 slots while enforcing strict sameCloudGate isolation (FR-010, SC-005)', () => {
    const lm = new LightManager();
    const captured: CapturedDynamicLight[] = [];
    const mockR = {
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
        areaRadius?: number,
        hazeGain?: number
      ) => {
        captured[index] = {
          index,
          x,
          y,
          z,
          falloff,
          r,
          g,
          b,
          cloudGain: cloudGain ?? 0,
          areaRadius: areaRadius ?? 2,
          hazeGain: hazeGain ?? 0,
        };
      },
      clearDynamicLightsFrom: (start: number) => {
        captured.length = Math.min(captured.length, start);
      },
    } as unknown as SceneRenderer;

    // Add 26 aerial bursts (cloudGain = 0.34) + 4 ground Mines (cloudGain = 0.0) = 30 candidates > 24
    let inputAerialEnergy = 0;
    let inputGroundEnergy = 0;
    for (let i = 0; i < 26; i++) {
      const r = 0.9;
      const g = 0.65;
      const b = 0.25;
      inputAerialEnergy += r * 0.299 + g * 0.587 + b * 0.114;
      lm.add(-60 + i * 5, 32 + (i % 4) * 5, -84, r, g, b, 0.004, 1.0, 2.0, {
        cloudGain: 0.34,
        areaRadius: 6.0,
        hazeGain: 1.0,
        priority: 2,
      });
    }
    for (let j = 0; j < 4; j++) {
      const r = 0.2;
      const g = 0.95;
      const b = 0.45;
      inputGroundEnergy += r * 0.299 + g * 0.587 + b * 0.114;
      lm.add(-30 + j * 20, 4, -84, r, g, b, 0.009, 1.2, 2.0, {
        cloudGain: 0.0,
        areaRadius: 3.5,
        hazeGain: 0.35,
        priority: 2,
      });
    }

    lm.upload(mockR, []);

    expect(captured.length).toBeLessThanOrEqual(MAX_DYNAMIC_LIGHTS);
    expect(captured.length).toBe(MAX_DYNAMIC_LIGHTS);

    // Every ground light kept strictly cloudGain === 0; every aerial light kept strictly cloudGain ≈ 0.34
    const groundSlots = captured.filter((l) => l.cloudGain === 0);
    const aerialSlots = captured.filter((l) => l.cloudGain > 0);
    expect(groundSlots.length).toBeGreaterThanOrEqual(1);
    for (const a of aerialSlots) {
      expect(a.cloudGain).toBeCloseTo(0.34, 2);
    }

    // Energy conservation (no abrupt drop of brightness) & expanded areaRadius on merged slots
    const outAerialEnergy = totalLightEnergy(aerialSlots);
    const outGroundEnergy = totalLightEnergy(groundSlots);
    expect(outAerialEnergy).toBeGreaterThan(inputAerialEnergy * 0.75);
    expect(outGroundEnergy).toBeGreaterThan(inputGroundEnergy * 0.75);
    expect(aerialSlots.some((l) => l.areaRadius > 6.5)).toBe(true);
  });

  it('produces bit-for-bit identical lighting across back-and-forth seekShowToTime scrubbing and immediate live color updates (FR-011, SC-004)', () => {
    const cues: ShowCue[] = [
      makeCue({ id: 's1', type: 'willow', colorPalette: 'gold', seed: 1111, startTime: 0.0, x: 0.35, customAscentSec: 0.9 }),
      makeCue({ id: 's2', type: 'pistil', colorPalette: 'authentic', seed: 2222, startTime: 0.2, x: 0.65, customAscentSec: 0.9 }),
    ];

    engine.seekShowToTime(cues, 1.8, true);
    const snapA = dynamicLights.map((l) => ({ ...l }));
    expect(snapA.length).toBeGreaterThanOrEqual(3);

    // Scrub backward, forward to empty sky, and return to exact t = 1.8s
    engine.seekShowToTime(cues, 0.4);
    engine.seekShowToTime(cues, 12.0);
    expect(dynamicLights.length).toBe(0);

    engine.seekShowToTime(cues, 1.8);
    const snapB = dynamicLights.map((l) => ({ ...l }));
    expect(snapB).toEqual(snapA);

    // Live color edit at frozen instant t = 1.8s updates light hue immediately
    const editedRed = makeCue({ id: 'edit', type: 'peony', colorPalette: 'strontium', seed: 777, startTime: 0.0, customAscentSec: 0.8 });
    const editedGreen = { ...editedRed, colorPalette: 'barium' as const };
    engine.seekShowToTime([editedRed], 1.4, true);
    expect(dynamicLights[0].r).toBeGreaterThan(dynamicLights[0].g * 2.0);

    engine.seekShowToTime([editedGreen], 1.4, false);
    expect(dynamicLights[0].g).toBeGreaterThan(dynamicLights[0].r * 2.0);
  });

  it('applies hysteresis in AdaptiveLightingController without ever disabling planar reflection (FR-012)', () => {
    const ctrl = new AdaptiveLightingController();
    expect(ctrl.tier).toBe(2);
    expect(ctrl.getConfig().uvScale).toBe(1.0);
    expect(ctrl.getConfig().cloudSteps).toBe(36);

    // Brief spike (0.6s < 1.0s) must NOT downgrade
    for (let i = 0; i < 6; i++) ctrl.update(0.1, 30.0);
    expect(ctrl.tier).toBe(2);

    // Sustained > 1.0s at 30ms downgrades 2 -> 1
    for (let i = 0; i < 12; i++) ctrl.update(0.1, 30.0);
    expect(ctrl.tier).toBe(1);
    expect(ctrl.getConfig().uvScale).toBe(0.7);
    expect(ctrl.getConfig().cloudSteps).toBe(28);

    // Sustained > 1.0s at 36ms downgrades 1 -> 0 (uvScale stays 0.50 > 0: reflection stays ON!)
    for (let i = 0; i < 12; i++) ctrl.update(0.1, 36.0);
    expect(ctrl.tier).toBe(0);
    expect(ctrl.getConfig().uvScale).toBe(0.5);
    expect(ctrl.getConfig().cloudSteps).toBe(22);

    // Sustained >= 2.5s at 14ms upgrades 0 -> 1, then another >= 2.5s upgrades 1 -> 2
    for (let i = 0; i < 26; i++) ctrl.update(0.1, 14.0);
    expect(ctrl.tier).toBe(1);
    for (let i = 0; i < 26; i++) ctrl.update(0.1, 14.0);
    expect(ctrl.tier).toBe(2);
  });

  it('returns FireworkEngine.isIdle() cleanly to true with zero residual lights for Play Show + Loop (FR-014, SC-006)', () => {
    const cue = makeCue({
      id: 'loop-idle',
      type: 'peony',
      colorPalette: 'copper',
      customAscentSec: 0.7,
    });

    engine.seekShowToTime([cue], 1.2, true);
    expect(engine.isIdle()).toBe(false);
    expect(dynamicLights.length).toBeGreaterThan(0);

    // Advance well past last particle & smoke expiration
    engine.seekShowToTime([cue], 10.5, false);
    expect(engine.isIdle()).toBe(true);
    expect(dynamicLights.length).toBe(0);
    const activeGroups = (
      engine as unknown as { particleLights: { getActiveGroupCount(): number } }
    ).particleLights.getActiveGroupCount();
    expect(activeGroups).toBe(0);
  });
});
