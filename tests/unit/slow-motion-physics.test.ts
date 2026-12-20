import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BurstContext } from '../../src/engine/bursts';
import { FlashPool } from '../../src/engine/pools/FlashPool';
import { SmokePool } from '../../src/engine/pools/SmokePool';
import { SparkPool } from '../../src/engine/pools/SparkPool';
import { AdaptiveLOD } from '../../src/engine/systems/AdaptiveLOD';
import { LightManager } from '../../src/engine/systems/LightManager';
import { PhysicsSystem } from '../../src/engine/systems/PhysicsSystem';
import { RocketSystem } from '../../src/engine/systems/RocketSystem';

function makeMinimalBurstContext(sparks: SparkPool): BurstContext {
  const smoke = new SmokePool();
  const flashes = new FlashPool();
  const lights = new LightManager();
  const lod = new AdaptiveLOD();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpVec = new THREE.Vector3();
  const tmpAx1 = new THREE.Vector3();
  const tmpAx2 = new THREE.Vector3();
  const cameraPos = new THREE.Vector3(0, 14, 66);

  return {
    sparks,
    smoke,
    flashes,
    lights,
    lod,
    tmpQuat,
    tmpEuler,
    tmpVec,
    tmpAx1,
    tmpAx2,
    cameraPos,
    scaleCount: (n) => n,
    scaleShedRate: (r) => r,
    randomOrientation: () => tmpQuat,
    fibonacciDirection: () => tmpVec.set(0, 1, 0),
    computeDist3D: () => 66,
  };
}

describe('Slow-Motion Rocket & Particle Physics (US1)', () => {
  it('ascends monotonically and detonates at exact targetY for custom ascents (0.25s..20.0s)', () => {
    const customAscents = [0.25, 1.0, 8.0, 20.0];

    for (const flightTime of customAscents) {
      const rockets = new RocketSystem();
      const sparks = new SparkPool(4096);
      const smoke = new SmokePool();

      let detonatedAt: {
        t: number;
        x: number;
        y: number;
        z: number;
        particleTimeScale?: number;
      } | null = null;

      const targetX = 4.5;
      const targetY = 26.0;
      const targetZ = -2.0;
      const bottomY = -6.0;
      const expectedScale = 0.35;

      const onDetonate = (
        cx: number,
        cy: number,
        cz: number,
        _type: unknown,
        _palette: unknown,
        _pan: number,
        _weight: number,
        particleTimeScale?: number
      ) => {
        detonatedAt = { t: elapsed, x: cx, y: cy, z: cz, particleTimeScale };
      };

      rockets.launch(
        targetX,
        targetY,
        targetZ,
        bottomY,
        0,
        'heart',
        'strontium',
        onDetonate as never,
        undefined,
        false,
        -2.0,
        flightTime,
        expectedScale
      );

      expect(rockets.rockets.length).toBe(1);
      const r = rockets.rockets[0];
      expect(r.flightTime).toBeCloseTo(flightTime, 4);

      let elapsed = 0;
      let prevY = r.startY;
      const dt = 0.01;
      const maxSteps = Math.ceil((flightTime + 0.5) / dt);

      for (let step = 0; step < maxSteps && !detonatedAt; step++) {
        elapsed += dt;
        rockets.update(dt, sparks, smoke, onDetonate as never);
        if (rockets.rockets.length > 0) {
          const curY = rockets.rockets[0].prevY;
          // Strictly monotonic upward climb — never overshoots and falls back down
          expect(curY).toBeGreaterThanOrEqual(prevY - 1e-4);
          expect(curY).toBeLessThanOrEqual(targetY + 0.05);
          prevY = curY;
        }
      }

      expect(detonatedAt).not.toBeNull();
      expect(Math.abs(detonatedAt!.t - flightTime)).toBeLessThanOrEqual(dt + 1e-6);
      expect(detonatedAt!.x).toBeCloseTo(targetX, 3);
      expect(detonatedAt!.y).toBeCloseTo(targetY, 3);
      expect(detonatedAt!.z).toBeCloseTo(targetZ, 3);
      expect(detonatedAt!.particleTimeScale).toBeCloseTo(expectedScale, 5);
    }
  });

  it('preserves exact 3D spark trajectories under proportional timeScale = 0.25 and 2.0', () => {
    function simulateSingleStar(timeScale: number, totalSimTime: number, stepDt: number) {
      const sp = new SparkPool(64);
      const physics = new PhysicsSystem();
      const ctx = makeMinimalBurstContext(sp);

      sp.spawnTimeScale = timeScale;
      sp.spawn(
        0, 20, 0, // position
        18, 12, -6, // velocity
        2.5, // maxLife
        1, 0.5, 0.2, 0,
        0.3, 1.2, 0.9, 0.05,
        0.08, 0.45, 0.85, 0 // turbulence = 0 for deterministic exact trajectory check
      );
      sp.spawnTimeScale = 1.0;

      const steps = Math.round(totalSimTime / stepDt);
      let elapsed = 0;
      for (let s = 0; s < steps; s++) {
        elapsed += stepDt;
        physics.updateSparks(stepDt, elapsed, ctx);
      }

      return {
        count: sp.count,
        px: sp.px[0],
        py: sp.py[0],
        pz: sp.pz[0],
        vx: sp.vx[0],
        vy: sp.vy[0],
        vz: sp.vz[0],
        age: sp.age[0],
      };
    }

    // Reference: timeScale = 1.0 simulated for 1.0s with dt = 0.01s (100 steps of localDt = 0.01)
    const ref = simulateSingleStar(1.0, 1.0, 0.01);

    // 4x slow motion: timeScale = 0.25 simulated for 4.0s with dt = 0.04s (100 steps of localDt = 0.01)
    const slow = simulateSingleStar(0.25, 4.0, 0.04);

    // 2x fast motion: timeScale = 2.0 simulated for 0.5s with dt = 0.005s (100 steps of localDt = 0.01)
    const fast = simulateSingleStar(2.0, 0.5, 0.005);

    expect(ref.count).toBe(1);
    expect(slow.count).toBe(1);
    expect(fast.count).toBe(1);

    expect(slow.px).toBeCloseTo(ref.px, 4);
    expect(slow.py).toBeCloseTo(ref.py, 4);
    expect(slow.pz).toBeCloseTo(ref.pz, 4);
    expect(slow.vx).toBeCloseTo(ref.vx, 4);
    expect(slow.vy).toBeCloseTo(ref.vy, 4);
    expect(slow.vz).toBeCloseTo(ref.vz, 4);
    expect(slow.age).toBeCloseTo(ref.age, 4);

    expect(fast.px).toBeCloseTo(ref.px, 4);
    expect(fast.py).toBeCloseTo(ref.py, 4);
    expect(fast.pz).toBeCloseTo(ref.pz, 4);
    expect(fast.vx).toBeCloseTo(ref.vx, 4);
    expect(fast.vy).toBeCloseTo(ref.vy, 4);
    expect(fast.vz).toBeCloseTo(ref.vz, 4);
    expect(fast.age).toBeCloseTo(ref.age, 4);
  });

  it('keeps SparkPool.timeScale aligned during O(1) swap-remove', () => {
    const sp = new SparkPool(8);
    sp.spawnTimeScale = 0.25;
    const i0 = sp.spawn(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0.2, 1, 1, 0.04, 0, 0, 0, 0);
    sp.spawnTimeScale = 0.5;
    const i1 = sp.spawn(1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0.2, 1, 1, 0.04, 0, 0, 0, 0);
    sp.spawnTimeScale = 1.75;
    const i2 = sp.spawn(2, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0.2, 1, 1, 0.04, 0, 0, 0, 0);

    expect(sp.timeScale[i0]).toBeCloseTo(0.25, 5);
    expect(sp.timeScale[i1]).toBeCloseTo(0.5, 5);
    expect(sp.timeScale[i2]).toBeCloseTo(1.75, 5);

    // Removing i0 moves last element (i2) into slot 0
    sp.remove(i0);
    expect(sp.count).toBe(2);
    expect(sp.px[0]).toBeCloseTo(2, 5);
    expect(sp.timeScale[0]).toBeCloseTo(1.75, 5);
    expect(sp.timeScale[1]).toBeCloseTo(0.5, 5);
  });
});
