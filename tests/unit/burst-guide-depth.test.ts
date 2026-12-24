import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_SIM_DT, FireworkEngine } from '../../src/engine/FireworkEngine';
import {
  MAX_FLASHES,
  MAX_SMOKE,
  MAX_SPARKS,
  SceneRenderer,
} from '../../src/engine/SceneRenderer';
import { NO_BURST_GROUP } from '../../src/engine/pools/SparkPool';
import { BURST_GUIDE_RATIO, estimateBurstExtentM } from '../../src/show/BurstExtent';
import {
  computeDepthVisualScale,
  launchDepthCmToWorldZ,
} from '../../src/show/LaunchDepth';
import { SHOW_LIMITS } from '../../src/show/ShowTypes';
import { computeDirectionalExplosionScalePct } from '../../src/ui/SkyStageOverlay';
import { FireworkTypeId } from '../../src/types';

function createHeadlessRenderer() {
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.5, 20000);
  camera.position.set(0, 17, 66);
  camera.lookAt(0, 22, 0);
  camera.updateMatrixWorld();

  const stageRefCamera = camera.clone();
  stageRefCamera.updateMatrixWorld();
  const raycaster = new THREE.Raycaster();
  const targetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const ndc = new THREE.Vector2();

  const normalizedStageToWorld = (nx: number, ny: number, planeZ = 0) => {
    ndc.set(nx * 2 - 1, -(ny * 2 - 1));
    raycaster.setFromCamera(ndc, stageRefCamera);
    targetPlane.constant = -planeZ;
    const hit = new THREE.Vector3();
    raycaster.ray.intersectPlane(targetPlane, hit);
    return hit;
  };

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
    getScenario: () => 'night-beach',
    isWaterEnabled: () => false,
    isSurfaceWaterActive: () => true,
    setElapsedTime: () => {},
    spawnStateless: () => {},
    getStatelessHighWater: () => 0,
    resetStateless: () => {},
    setDynamicLight: () => {},
    clearDynamicLightsFrom: () => {},
    resetAllDynamicLights: () => {},
    setSkyGlow: () => {},
    normalizedStageToWorld,
    getStageBottomWorldY: (planeZ = 0) =>
      normalizedStageToWorld(0.5, 1.0, planeZ).y,
    stageNormalizedXOnSurface: (nx: number, planeZ: number) => {
      const w = normalizedStageToWorld(nx, 1.0, planeZ);
      return new THREE.Vector3(w.x, 0, planeZ);
    },
    commitBuffers: () => {},
  };

  return {
    renderer: mock as unknown as SceneRenderer,
    normalizedStageToWorld,
  };
}

function measureBurst(
  type: FireworkTypeId,
  launchDepthCm: number,
  burstDepthCm: number | undefined,
  explosionScalePct: number
) {
  const { renderer, normalizedStageToWorld } = createHeadlessRenderer();
  const engine = new FireworkEngine(renderer, undefined, { forceCpu: true });
  const effBurstCm =
    type === 'mine' || burstDepthCm === undefined ? launchDepthCm : burstDepthCm;
  const burstZ = launchDepthCmToWorldZ(effBurstCm);
  const expectedTarget =
    type === 'mine'
      ? new THREE.Vector3(normalizedStageToWorld(0.5, 1.0, burstZ).x, 0, burstZ)
      : normalizedStageToWorld(0.5, 0.35, burstZ);

  engine.launchAtNormalizedPoint(0.5, 0.35, type, 'authentic', {
    seed: 42,
    silent: true,
    ascentSec: type === 'mine' ? undefined : 1.0,
    launchDepthCm,
    usesClassicScreenBase: false,
    burstDepthCm,
    explosionScalePct,
  });

  const rockets = (
    engine as unknown as {
      rockets: {
        rockets: Array<{ targetX: number; targetY: number; targetZ: number }>;
      };
    }
  ).rockets.rockets;
  const actualRocketTarget = rockets[0]
    ? { x: rockets[0].targetX, y: rockets[0].targetY, z: rockets[0].targetZ }
    : null;

  const sp = (
    engine as unknown as {
      sparks: {
        count: number;
        px: Float32Array;
        py: Float32Array;
        pz: Float32Array;
        burstGroupId: Uint8Array;
      };
    }
  ).sparks;

  let peakP90 = 0;
  let burstAt = type === 'mine' ? 0 : -1;
  const steps = Math.ceil(5.0 / FIXED_SIM_DT);
  for (let s = 0; s < steps; s++) {
    engine.stepSimulation(FIXED_SIM_DT, true);
    const t = (s + 1) * FIXED_SIM_DT;
    if (burstAt < 0 && rockets.length === 0) burstAt = t;
    if (burstAt < 0) continue;

    const d3: number[] = [];
    for (let i = 0; i < sp.count; i++) {
      if (sp.burstGroupId[i] === NO_BURST_GROUP) continue;
      d3.push(
        Math.hypot(
          sp.px[i] - expectedTarget.x,
          sp.py[i] - expectedTarget.y,
          sp.pz[i] - expectedTarget.z
        )
      );
    }
    if (d3.length < 5) continue;
    d3.sort((a, b) => a - b);
    const p90 = d3[Math.floor(d3.length * 0.9)];
    if (p90 > peakP90) peakP90 = p90;
  }

  return { expectedTarget, actualRocketTarget, peakP90 };
}

describe('Burst guide radius & depth invariance', () => {
  it('detonates at the exact burst-plane target height even when launchDepthCm >> burstDepthCm', () => {
    const res = measureBurst('peony', 12000, 660, 100);
    expect(res.actualRocketTarget).not.toBeNull();
    expect(res.actualRocketTarget!.z).toBeCloseTo(res.expectedTarget.z, 3);
    expect(res.actualRocketTarget!.y).toBeCloseTo(res.expectedTarget.y, 3);
  });

  it('keeps guideRadius / realP90 invariant across launch, burst and scale combinations', () => {
    const combos: Array<[number, number | undefined, number]> = [
      [660, undefined, 100],
      [1500, undefined, 100],
      [1500, 660, 100],
      [660, 1500, 100],
      [12000, 660, 100],
      [660, 5000, 100],
      [1500, 5000, 150],
      [5000, 1500, 200],
    ];

    const ratios: number[] = [];
    for (const [launchCm, burstCm, pct] of combos) {
      const { peakP90 } = measureBurst('peony', launchCm, burstCm, pct);
      const effBurstCm = burstCm ?? launchCm;
      const guideRadiusM =
        estimateBurstExtentM('peony') *
        BURST_GUIDE_RATIO *
        computeDepthVisualScale(effBurstCm) *
        (pct / 100);
      ratios.push(guideRadiusM / peakP90);
    }

    const baseRatio = ratios[0];
    for (const ratio of ratios) {
      expect(Math.abs(ratio - baseRatio)).toBeLessThan(0.05);
    }
  });

  it('mine ignores burstDepthCm and scales strictly from its launch plane depth', () => {
    const auto = measureBurst('mine', 1500, undefined, 100);
    const overridden = measureBurst('mine', 1500, 5000, 100);
    expect(overridden.peakP90).toBeCloseTo(auto.peakP90, 2);
  });
});

describe('Directional explosion scale drag', () => {
  it('increases scale when moving right or up, decreases when moving left or down', () => {
    const startPct = 100;
    const x0 = 500;
    const y0 = 300;

    expect(computeDirectionalExplosionScalePct(startPct, x0, y0, x0 + 60, y0)).toBeGreaterThan(startPct);
    expect(computeDirectionalExplosionScalePct(startPct, x0, y0, x0, y0 - 60)).toBeGreaterThan(startPct);
    expect(computeDirectionalExplosionScalePct(startPct, x0, y0, x0 + 60, y0 - 60)).toBeGreaterThan(
      computeDirectionalExplosionScalePct(startPct, x0, y0, x0 + 60, y0)
    );

    expect(computeDirectionalExplosionScalePct(startPct, x0, y0, x0 - 60, y0)).toBeLessThan(startPct);
    expect(computeDirectionalExplosionScalePct(startPct, x0, y0, x0, y0 + 60)).toBeLessThan(startPct);
    expect(computeDirectionalExplosionScalePct(startPct, x0, y0, x0 - 60, y0 + 60)).toBeLessThan(
      computeDirectionalExplosionScalePct(startPct, x0, y0, x0 - 60, y0)
    );
  });

  it('keeps shrinking when dragging further left or down even far past origin', () => {
    const x0 = 500;
    const y0 = 300;
    const nearLeft = computeDirectionalExplosionScalePct(200, x0, y0, x0 - 50, y0);
    const farLeft = computeDirectionalExplosionScalePct(200, x0, y0, x0 - 250, y0);
    expect(farLeft).toBeLessThan(nearLeft);

    const nearDown = computeDirectionalExplosionScalePct(200, x0, y0, x0, y0 + 50);
    const farDown = computeDirectionalExplosionScalePct(200, x0, y0, x0, y0 + 250);
    expect(farDown).toBeLessThan(nearDown);
  });

  it('clamps to configured MIN/MAX explosion scale bounds', () => {
    expect(computeDirectionalExplosionScalePct(100, 500, 300, -5000, 5000)).toBe(
      SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT
    );
    expect(computeDirectionalExplosionScalePct(100, 500, 300, 5000, -5000)).toBe(
      SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT
    );
  });
});
