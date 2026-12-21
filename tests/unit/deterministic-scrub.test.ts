import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FIXED_SIM_DT, FireworkEngine } from '../../src/engine/FireworkEngine';
import {
  MAX_FLASHES,
  MAX_SMOKE,
  MAX_SPARKS,
  SceneRenderer,
} from '../../src/engine/SceneRenderer';
import { ShowCue } from '../../src/show/ShowTypes';
import { FireworkAudioEvents, FireworkTypeId } from '../../src/types';

function createHeadlessMockRenderer(): {
  renderer: SceneRenderer;
  committedCounts: Array<{
    sparks: number;
    smoke: number;
    flashes: number;
    elapsed: number;
  }>;
} {
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.5, 400);
  camera.position.set(0, 17, 66);
  camera.lookAt(0, 22, 0);
  camera.updateMatrixWorld();

  const committedCounts: Array<{
    sparks: number;
    smoke: number;
    flashes: number;
    elapsed: number;
  }> = [];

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
    isWaterEnabled: () => false,
    isSurfaceWaterActive: () => false,
    setElapsedTime: () => {},
    spawnStateless: () => {
      statelessHighWater++;
    },
    getStatelessHighWater: () => statelessHighWater,
    resetStateless: () => {
      statelessHighWater = 0;
    },
    setDynamicLight: () => {},
    clearDynamicLightsFrom: () => {},
    resetAllDynamicLights: () => {},
    normalizedToWorld: (nx: number, ny: number, planeZ = 0) =>
      new THREE.Vector3((nx - 0.5) * 70, 5 + (1 - ny) * 42, planeZ),
    normalizedStageToWorld: (nx: number, ny: number, planeZ = 0) =>
      new THREE.Vector3((nx - 0.5) * 70, 5 + (1 - ny) * 42, planeZ),
    screenToWorld: (cx: number, cy: number, planeZ = 0) =>
      new THREE.Vector3((cx / 1280 - 0.5) * 70, 5 + (1 - cy / 720) * 42, planeZ),
    screenToSandboxTarget: (cx: number, cy: number, planeZ = 0) => ({
      target: new THREE.Vector3(
        (cx / 1280 - 0.5) * 70,
        5 + (1 - cy / 720) * 42,
        planeZ
      ),
      bottomY: -6,
    }),
    getBottomWorldY: () => -6,
    getStageBottomWorldY: () => -6,
    commitBuffers: (
      sparks: number,
      smoke: number,
      flashes: number,
      elapsed: number
    ) => {
      committedCounts.push({ sparks, smoke, flashes, elapsed });
    },
  };

  return { renderer: mock as unknown as SceneRenderer, committedCounts };
}

function makeAudioSpy(): FireworkAudioEvents {
  return {
    onLaunch: vi.fn(),
    onBurst: vi.fn(),
    onCrossetteSnap: vi.fn(),
    onCracklePop: vi.fn(),
    onSalute: vi.fn(),
    onMineLaunch: vi.fn(),
  };
}

function captureSparkSnapshot(engine: FireworkEngine) {
  const sp = engine.getSparkPool();
  const n = sp.count;
  return {
    count: n,
    rockets: engine.getRocketCount(),
    smoke: engine.getSmokePool().count,
    elapsed: engine.getElapsedTime(),
    px: Array.from(sp.px.subarray(0, n)),
    py: Array.from(sp.py.subarray(0, n)),
    pz: Array.from(sp.pz.subarray(0, n)),
    vx: Array.from(sp.vx.subarray(0, n)),
    vy: Array.from(sp.vy.subarray(0, n)),
    vz: Array.from(sp.vz.subarray(0, n)),
    cr: Array.from(sp.cr.subarray(0, n)),
    cg: Array.from(sp.cg.subarray(0, n)),
    cb: Array.from(sp.cb.subarray(0, n)),
    age: Array.from(sp.age.subarray(0, n)),
  };
}

function makeCue(overrides: Partial<ShowCue> & { id: string }): ShowCue {
  return {
    trackId: 'track-1',
    type: 'chrysanthemum',
    colorPalette: 'authentic',
    seed: 42019,
    startTime: 0.0,
    x: 0.5,
    y: 0.28,
    ...overrides,
  };
}

describe('Deterministic Seed Replay, Pause Freeze & Scrubbing (US1)', () => {
  it('reproduces bit-for-bit identical particle state for the same seed and differs for another seed', () => {
    const { renderer } = createHeadlessMockRenderer();
    const audio = makeAudioSpy();
    const engine = new FireworkEngine(renderer, audio, { forceCpu: true });
    engine.setDeterministicMode(true);

    const cueA = makeCue({ id: 'c1', type: 'crossette', seed: 42019, startTime: 0.5 });
    const cueAOtherSeed = makeCue({ id: 'c1', type: 'crossette', seed: 777123, startTime: 0.5 });

    // Seek mid-burst + secondary split (~2.2s)
    engine.seekShowToTime([cueA], 2.2, true);
    const snap1 = captureSparkSnapshot(engine);
    expect(snap1.count).toBeGreaterThan(20);

    // Scrub backward to ascent, forward to empty sky, then back to 2.2s
    engine.seekShowToTime([cueA], 0.9);
    expect(engine.getRocketCount()).toBe(1);

    engine.seekShowToTime([cueA], 18.0);
    expect(engine.getSparkPool().count).toBe(0);
    expect(engine.getRocketCount()).toBe(0);
    expect(engine.getSmokePool().count).toBe(0);

    engine.seekShowToTime([cueA], 2.2);
    const snap2 = captureSparkSnapshot(engine);

    expect(snap2).toEqual(snap1);

    // Different seed must produce a distinct visual formation
    engine.seekShowToTime([cueAOtherSeed], 2.2, true);
    const snapOther = captureSparkSnapshot(engine);
    expect(snapOther.px).not.toEqual(snap1.px);

    // Seeking must NEVER trigger audio events
    expect(audio.onLaunch).not.toHaveBeenCalled();
    expect(audio.onBurst).not.toHaveBeenCalled();
    expect(audio.onCrossetteSnap).not.toHaveBeenCalled();
  });

  it('isolates per-cue RNG so removing/editing an unrelated cue never alters another cue', () => {
    const { renderer } = createHeadlessMockRenderer();
    const engine = new FireworkEngine(renderer, undefined, { forceCpu: true });
    engine.setDeterministicMode(true);

    const targetCue = makeCue({
      id: 'target',
      type: 'peony',
      colorPalette: 'strontium',
      seed: 123456,
      startTime: 1.0,
      x: 0.72,
      y: 0.25,
    });
    const earlyCue = makeCue({
      id: 'early',
      type: 'kamuro',
      colorPalette: 'gold',
      seed: 999111,
      startTime: 0.0,
      x: 0.22,
      y: 0.3,
    });

    // Simulate targetCue alone at t = 2.6s
    engine.seekShowToTime([targetCue], 2.6, true);
    const alone = captureSparkSnapshot(engine);
    expect(alone.count).toBeGreaterThan(100);

    // Simulate with an extra overlapping earlyCue, then filter sparks on the right side (x > 0)
    engine.seekShowToTime([earlyCue, targetCue], 2.6, true);
    const combined = engine.getSparkPool();

    // Every single spark from `targetCue` (near x > 5) must match an exact coordinate from `alone`
    const aloneSet = new Set<string>();
    for (let i = 0; i < alone.count; i++) {
      aloneSet.add(`${alone.px[i].toFixed(4)}|${alone.py[i].toFixed(4)}|${alone.pz[i].toFixed(4)}`);
    }

    let matched = 0;
    for (let i = 0; i < combined.count; i++) {
      const key = `${combined.px[i].toFixed(4)}|${combined.py[i].toFixed(4)}|${combined.pz[i].toFixed(4)}`;
      if (aloneSet.has(key)) matched++;
    }

    expect(matched).toBe(alone.count);
  });

  it('freezes completely when paused (no stepSimulation calls) and resumes smoothly without jump', () => {
    const { renderer } = createHeadlessMockRenderer();
    const engine = new FireworkEngine(renderer, undefined, { forceCpu: true });
    engine.setDeterministicMode(true);

    const cue = makeCue({ id: 'pause-cue', type: 'willow', seed: 5555, startTime: 0.0 });

    // Seek to mid-ascent (0.5s) -> rocket is flying
    engine.seekShowToTime([cue], 0.5, true);
    const frozenAtAscent = captureSparkSnapshot(engine);
    expect(frozenAtAscent.rockets).toBe(1);

    // Calling commitToRenderer without stepSimulation keeps elapsedTime and all pools frozen
    engine.commitToRenderer();
    engine.commitToRenderer();
    expect(captureSparkSnapshot(engine)).toEqual(frozenAtAscent);

    // Advancing 10 fixed steps (10/60s) from paused state matches direct seek to 0.5s + 10/60s
    for (let s = 0; s < 10; s++) {
      engine.stepSimulation(FIXED_SIM_DT, true);
    }
    engine.commitToRenderer();
    const afterResume = captureSparkSnapshot(engine);

    engine.seekShowToTime([cue], 0.5 + 10 * FIXED_SIM_DT, true);
    const directSeek = captureSparkSnapshot(engine);
    expect(afterResume.count).toBe(directSeek.count);
    expect(afterResume.rockets).toBe(directSeek.rockets);
    expect(afterResume.px[0]).toBeCloseTo(directSeek.px[0], 3);
    expect(afterResume.py[0]).toBeCloseTo(directSeek.py[0], 3);
  });

  it('supports isolated previewSingleCue without corrupting subsequent playhead seeks', () => {
    const { renderer } = createHeadlessMockRenderer();
    const engine = new FireworkEngine(renderer, undefined, { forceCpu: true });
    engine.setDeterministicMode(true);

    const lateCue = makeCue({ id: 'late', type: 'heart', seed: 80808, startTime: 8.0 });

    // Playhead at 0.0s is empty
    engine.seekShowToTime([lateCue], 0.0, true);
    expect(engine.getSparkPool().count).toBe(0);

    // Isolated live preview shows lateCue in mid-bloom
    engine.previewSingleCue(lateCue);
    expect(engine.getSparkPool().count).toBeGreaterThan(50);

    // Restoring playhead at 0.0s returns to empty dark sky
    engine.seekShowToTime([lateCue], 0.0);
    expect(engine.getSparkPool().count).toBe(0);
    expect(engine.getRocketCount()).toBe(0);
  });

  it('reconstructs 20 simultaneous overlapping cues in under 100ms (SC-004)', () => {
    const { renderer } = createHeadlessMockRenderer();
    const engine = new FireworkEngine(renderer, undefined, { forceCpu: true });
    engine.setDeterministicMode(true);

    const types: FireworkTypeId[] = [
      'peony',
      'chrysanthemum',
      'willow',
      'brocade',
      'palm',
      'crossette',
      'pistil',
      'strobe',
      'crackling',
      'kamuro',
      'falling-leaves',
      'ring',
      'heart',
      'saturn',
      'multibreak',
      'timerain',
      'mine',
      'peony',
      'willow',
      'kamuro',
    ];

    const cues: ShowCue[] = types.map((type, idx) =>
      makeCue({
        id: `c-${idx}`,
        trackId: `track-${idx + 1}`,
        type,
        colorPalette: idx % 2 === 0 ? 'authentic' : 'copper',
        seed: 1000 + idx * 137,
        startTime: (idx % 5) * 0.25,
        x: 0.1 + ((idx * 0.043) % 0.8),
        y: 0.15 + ((idx * 0.03) % 0.35),
      })
    );

    // Warm up JIT once
    engine.seekShowToTime(cues, 2.0, true);

    const t0 = performance.now();
    engine.seekShowToTime(cues, 2.25, true);
    const elapsedMs = performance.now() - t0;

    expect(engine.getSparkPool().count).toBeGreaterThan(500);
    expect(elapsedMs).toBeLessThan(100);
  });

  it('keeps rocket ascent position invariant to seed changes when launchX, launchAngleDeg, and swayIntensity=0 are fixed (US4/US5)', () => {
    const { renderer } = createHeadlessMockRenderer();
    const engine = new FireworkEngine(renderer, undefined, { forceCpu: true });
    engine.setDeterministicMode(true);

    const cueA = makeCue({
      id: 'fixed-traj',
      type: 'peony',
      seed: 11111,
      startTime: 0,
      x: 0.65,
      y: 0.22,
      customAscentSec: 1.5,
      launchX: 0.2,
      launchAngleDeg: 45,
      swayIntensity: 0,
    });
    const cueB = { ...cueA, seed: 888888 };

    // Scrub mid-ascent at t = 0.75s
    engine.seekShowToTime([cueA], 0.75, true);
    const rocketsA = (engine as unknown as { rockets: { rockets: Array<{ prevX: number; prevY: number; wobbleAmp: number }> } }).rockets.rockets;
    expect(rocketsA.length).toBe(1);
    const posA = { x: rocketsA[0].prevX, y: rocketsA[0].prevY, amp: rocketsA[0].wobbleAmp };

    engine.seekShowToTime([cueB], 0.75, true);
    const rocketsB = (engine as unknown as { rockets: { rockets: Array<{ prevX: number; prevY: number; wobbleAmp: number }> } }).rockets.rockets;
    expect(rocketsB.length).toBe(1);
    const posB = { x: rocketsB[0].prevX, y: rocketsB[0].prevY, amp: rocketsB[0].wobbleAmp };

    expect(posA.amp).toBe(0);
    expect(posB.amp).toBe(0);
    expect(posA.x).toBeCloseTo(posB.x, 5);
    expect(posA.y).toBeCloseTo(posB.y, 5);
  });
});
