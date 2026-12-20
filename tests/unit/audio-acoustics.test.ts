import { describe, expect, it } from 'vitest';
import {
  computeAirAbsorptionHz,
  computeDelay,
} from '../../src/audio/FireworkAudio';

describe('acoustic propagation helpers (M11)', () => {
  it('computes monotonically non-decreasing travel delay clamped at 0.02s minimum', () => {
    expect(computeDelay(0)).toBeCloseTo(0.02, 5);
    expect(computeDelay(45)).toBeCloseTo(0.02, 5);
    expect(computeDelay(66)).toBeCloseTo(((66 - 45) / 343.0) * 0.65, 5);
    expect(computeDelay(92)).toBeGreaterThan(computeDelay(66));
    expect(computeDelay(120)).toBeGreaterThan(computeDelay(92));
  });

  it('computes atmospheric low-pass cutoff clamped to [1400, 14000] Hz', () => {
    expect(computeAirAbsorptionHz(20)).toBe(14000);
    expect(computeAirAbsorptionHz(50)).toBe(14000);
    expect(computeAirAbsorptionHz(70)).toBeLessThan(14000);
    expect(computeAirAbsorptionHz(70)).toBeGreaterThan(computeAirAbsorptionHz(95));
    expect(computeAirAbsorptionHz(500)).toBe(1400);
  });
});
