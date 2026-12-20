import { describe, expect, it } from 'vitest';
import {
  AdaptiveLOD,
  FPS_CRITICAL_DT,
  FPS_THRESHOLD_DT,
  LOD_MIN_SCALE,
} from '../../src/engine/systems/AdaptiveLOD';

describe('AdaptiveLOD', () => {
  it('stays at 1.0 under healthy 60 FPS and low pool occupancy', () => {
    const lod = new AdaptiveLOD();
    for (let i = 0; i < 60; i++) {
      lod.update(1 / 60, 5000, 55000);
    }
    expect(lod.scale).toBe(1.0);
    expect(lod.scaleCount(200)).toBe(200);
    expect(lod.scaleShedRate(30)).toBeCloseTo(30, 4);
  });

  it('drops toward LOD_MIN_SCALE under sustained slow frames without going below 0.45', () => {
    const lod = new AdaptiveLOD();
    for (let i = 0; i < 120; i++) {
      lod.update(FPS_CRITICAL_DT + 0.01, 5000, 55000);
    }
    expect(lod.emaDt).toBeGreaterThan(FPS_THRESHOLD_DT);
    expect(lod.scale).toBeCloseTo(LOD_MIN_SCALE, 3);
    expect(lod.scale).toBeGreaterThanOrEqual(LOD_MIN_SCALE);
    expect(lod.scaleCount(10)).toBe(8); // min floor
  });

  it('reduces scale when spark fill exceeds 80%', () => {
    const lod = new AdaptiveLOD();
    for (let i = 0; i < 40; i++) {
      lod.update(1 / 60, 55000, 55000);
    }
    expect(lod.sparkFillRatio).toBe(1);
    expect(lod.scale).toBeCloseTo(LOD_MIN_SCALE, 2);
  });

  it('drops faster than it recovers (asymmetric response)', () => {
    const lod = new AdaptiveLOD();
    lod.update(0.05, 55000, 55000);
    const dropDelta = 1.0 - lod.scale;

    const afterDrop = lod.scale;
    lod.update(1 / 60, 0, 55000);
    const recoverDelta = lod.scale - afterDrop;

    expect(dropDelta).toBeGreaterThan(recoverDelta);
  });
});
