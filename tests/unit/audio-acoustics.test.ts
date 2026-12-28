import { describe, expect, it } from 'vitest';
import {
  ACOUSTIC_MAX_DELAY,
  FireworkAudio,
  clampAcousticDelay,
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

  it('scales propagation delay and high-frequency absorption coherently across offshore launch depths (66m -> 10000m)', () => {
    // 660 cm -> 66 m, 1500 cm -> 150 m, 5000 cm -> 500 m, 25000 cm -> 2500 m, 100000 cm -> 10000 m
    const distances = [66, 150, 300, 500, 2500, 5000, 10000];
    for (let i = 1; i < distances.length; i++) {
      expect(computeDelay(distances[i])).toBeGreaterThan(
        computeDelay(distances[i - 1])
      );
      expect(computeAirAbsorptionHz(distances[i])).toBeLessThanOrEqual(
        computeAirAbsorptionHz(distances[i - 1])
      );
    }
    expect(computeDelay(150)).toBeGreaterThan(0.15);
    expect(computeDelay(10000)).toBeLessThan(2.5);
    expect(computeAirAbsorptionHz(150)).toBeLessThan(3500);
  });

  it('caps travel delay for music-sync shows without touching the physics curve', () => {
    // Distant layers (5000/11000/20000 cm → ~500/1100/2000 m) must stay in sync.
    expect(clampAcousticDelay(computeDelay(500), ACOUSTIC_MAX_DELAY)).toBeLessThanOrEqual(ACOUSTIC_MAX_DELAY);
    expect(clampAcousticDelay(computeDelay(1100), ACOUSTIC_MAX_DELAY)).toBe(ACOUSTIC_MAX_DELAY);
    expect(clampAcousticDelay(computeDelay(20000), ACOUSTIC_MAX_DELAY)).toBe(ACOUSTIC_MAX_DELAY);
    // Close bursts under the cap are untouched; null cap restores physics exactly.
    expect(clampAcousticDelay(computeDelay(66), ACOUSTIC_MAX_DELAY)).toBeCloseTo(computeDelay(66), 5);
    expect(clampAcousticDelay(computeDelay(20000), null)).toBe(computeDelay(20000));
    // The cap never goes below the 0.02s floor.
    expect(clampAcousticDelay(5, 0.001)).toBe(0.02);
  });

  it('toggles burst audio mute independently from global mute', () => {
    const fwAudio = new FireworkAudio();
    expect(fwAudio.isMuted()).toBe(false);
    expect(fwAudio.isBurstAudioMuted()).toBe(false);

    fwAudio.setMuteBurstAudio(true);
    expect(fwAudio.isBurstAudioMuted()).toBe(true);
    expect(fwAudio.isMuted()).toBe(false);

    // Calling burst/salute/mine/secondary handlers while muted must be safe no-ops (no AudioContext unlock needed)
    expect(() => fwAudio.onBurst(0, 66, 1, 'peony')).not.toThrow();
    expect(() => fwAudio.onSalute(0, 66, 1)).not.toThrow();
    expect(() => fwAudio.onMineLaunch(0, 66, 1)).not.toThrow();
    expect(() => fwAudio.onCrossetteSnap(0, 66)).not.toThrow();
    expect(() => fwAudio.onCracklePop(0, 66)).not.toThrow();

    fwAudio.setMuteBurstAudio(false);
    expect(fwAudio.isBurstAudioMuted()).toBe(false);
  });
});
