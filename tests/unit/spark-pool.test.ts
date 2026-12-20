import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_CROSSETTE,
  BEHAVIOR_NONE,
  SparkPool,
} from '../../src/engine/pools/SparkPool';

describe('SparkPool', () => {
  it('spawns with default optional fields and returns -1 when full', () => {
    const pool = new SparkPool(2);
    const i0 = pool.spawn(1, 2, 3, 4, 5, 6, 1.5, 1, 0.5, 0.2, 1, 0.2, 1.2, 0.9, 0.05, 0.1, 0.4, 0.8, 0.5);
    const i1 = pool.spawn(7, 8, 9, 0, 0, 0, 2.0, 0.2, 0.8, 1, 0, 0.3, 1.0, 0.7, 0.04, 0.2, 0.5, 0.7, 0.2);
    const i2 = pool.spawn(0, 0, 0, 0, 0, 0, 1.0, 1, 1, 1, 0, 0.1, 1.0, 1.0, 0.02, 0.1, 0.1, 0.5, 0.0);

    expect(i0).toBe(0);
    expect(i1).toBe(1);
    expect(i2).toBe(-1);
    expect(pool.count).toBe(2);
    expect(pool.ribbonId[i0]).toBe(-1);
    expect(pool.behavior[i0]).toBe(BEHAVIOR_NONE);
    expect(pool.curveId[i0]).toBe(1);
  });

  it('swap-removes every array cleanly and releases dead ribbon exactly once', () => {
    const pool = new SparkPool(4);
    const released: number[] = [];
    pool.onReleaseRibbon = (id) => released.push(id);

    const a = pool.spawn(1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0.2, 1, 1, 0.05, 0.1, 0.2, 0.5, 0.3);
    const b = pool.spawn(2, 2, 2, 2, 2, 2, 2, 0, 1, 0, 4, 0.3, 1.2, 0.8, 0.06, 0.2, 0.3, 0.6, 0.4);
    pool.setRibbon(a, 10);
    pool.setRibbon(b, 20);
    pool.setFlutter(b, 3.5, 9.0);
    pool.setBehavior(b, BEHAVIOR_CROSSETTE, 0.5, 2);
    pool.setTrail(b, 15, 0.5, 0.1, 0.2, 0.4, 0.6, 3, 0.5);

    // Remove index 0 (non-last): b (ribbon 20) moves into slot 0, dead ribbon 10 released once
    pool.remove(0);
    expect(pool.count).toBe(1);
    expect(released).toEqual([10]);
    expect(pool.px[0]).toBe(2);
    expect(pool.curveId[0]).toBe(4);
    expect(pool.ribbonId[0]).toBe(20);
    expect(pool.flutterAmp[0]).toBe(3.5);
    expect(pool.flutterFreq[0]).toBe(9.0);
    expect(pool.behavior[0]).toBe(BEHAVIOR_CROSSETTE);
    expect(pool.popsRemaining[0]).toBe(2);
    expect(pool.shedCurveId[0]).toBe(3);

    // Remove index 0 (now last): dead ribbon 20 must STILL be released once
    pool.remove(0);
    expect(pool.count).toBe(0);
    expect(released).toEqual([10, 20]);
  });
});
