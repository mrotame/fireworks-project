import { describe, expect, it } from 'vitest';
import {
  MAX_CUE_DURATION_SEC,
  MIN_AFTERGLOW_SEC,
  MIN_ASCENT_SEC,
  estimateAscentDuration,
  estimateTotalDuration,
  generateCueWaveform,
  getCueTimingProfile,
  getDefaultAfterglowDuration,
  isCueMarkerVisible,
  resolveCueColorHex,
  resolveCueTiming,
} from '../../src/show/FireworkTiming';
import { FIREWORK_TYPE_ORDER } from '../../src/show/ShowTypes';

describe('FireworkTiming', () => {
  it('produces valid positive durations and burst waveforms for all 17 firework types', () => {
    for (const type of FIREWORK_TYPE_ORDER) {
      const profile = getCueTimingProfile(type, 0.28, 48);
      expect(profile.totalDurationSec).toBeGreaterThanOrEqual(2.0);
      expect(profile.totalDurationSec).toBeLessThanOrEqual(7.0);
      expect(profile.burstPeaks.length).toBeGreaterThanOrEqual(1);
      expect(profile.waveform.length).toBe(48);

      let maxBar = 0;
      for (let i = 0; i < profile.waveform.length; i++) {
        const v = profile.waveform[i];
        expect(v).toBeGreaterThanOrEqual(0.05);
        expect(v).toBeLessThanOrEqual(1.0);
        if (v > maxBar) maxBar = v;
      }
      expect(maxBar).toBeGreaterThanOrEqual(0.84);
    }
  });

  it('gives Mine zero ascent time and Willow/Kamuro longer lifespans than Peony', () => {
    expect(estimateAscentDuration('mine', 0.3)).toBe(0);
    expect(estimateAscentDuration('peony', 0.2)).toBeGreaterThan(
      estimateAscentDuration('peony', 0.7)
    );
    expect(estimateTotalDuration('willow', 0.28)).toBeGreaterThan(
      estimateTotalDuration('peony', 0.28)
    );
    expect(estimateTotalDuration('kamuro', 0.28)).toBeGreaterThan(
      estimateTotalDuration('peony', 0.28)
    );
  });

  it('exposes multiple explosion peaks for Multi-Break, Crossette, Crackling, and Time Rain', () => {
    expect(getCueTimingProfile('multibreak').burstPeaks.length).toBe(3);
    expect(getCueTimingProfile('crossette').burstPeaks.length).toBe(2);
    expect(getCueTimingProfile('crackling').burstPeaks.length).toBeGreaterThanOrEqual(3);
    expect(getCueTimingProfile('timerain').burstPeaks.length).toBeGreaterThanOrEqual(3);
  });

  it('generates deterministic waveforms and valid CSS colors', () => {
    const a = getCueTimingProfile('chrysanthemum', 0.3, 40);
    const b = getCueTimingProfile('chrysanthemum', 0.3, 40);
    expect(Array.from(a.waveform)).toEqual(Array.from(b.waveform));

    expect(resolveCueColorHex('peony', 'strontium')).toMatch(/^#[0-9a-f]{6}$/i);
    expect(resolveCueColorHex('willow', 'authentic')).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('resolves custom ascent/afterglow with clamping, Mine zero-ascent, and proportional particleTimeScale', () => {
    const defaultHeart = resolveCueTiming({ type: 'heart', y: 0.28 });
    expect(defaultHeart.hasAscent).toBe(true);
    expect(defaultHeart.particleTimeScale).toBeCloseTo(1.0, 5);
    expect(defaultHeart.isCustomized).toBe(false);

    // Stretched 4x slow-motion Heart
    const slowHeart = resolveCueTiming({
      type: 'heart',
      y: 0.28,
      customAscentSec: 4.0,
      customAfterglowSec: getDefaultAfterglowDuration('heart') * 4,
    });
    expect(slowHeart.ascentSec).toBe(4.0);
    expect(slowHeart.particleTimeScale).toBeCloseTo(0.25, 4);
    expect(slowHeart.totalDurationSec).toBeCloseTo(
      4.0 + getDefaultAfterglowDuration('heart') * 4,
      2
    );
    expect(slowHeart.isCustomized).toBe(true);

    // Clamp extreme values
    const extreme = resolveCueTiming({
      type: 'chrysanthemum',
      y: 0.28,
      customAscentSec: 0.01,
      customAfterglowSec: 99,
    });
    expect(extreme.ascentSec).toBe(MIN_ASCENT_SEC);
    expect(extreme.totalDurationSec).toBeLessThanOrEqual(MAX_CUE_DURATION_SEC);

    const tiny = resolveCueTiming({
      type: 'peony',
      y: 0.28,
      customAscentSec: 0.05,
      customAfterglowSec: 0.05,
    });
    expect(tiny.ascentSec).toBe(MIN_ASCENT_SEC);
    expect(tiny.afterglowSec).toBe(MIN_AFTERGLOW_SEC);

    // Mine always has ascentSec = 0 even if customAscentSec is supplied
    const slowMine = resolveCueTiming({
      type: 'mine',
      y: 0.5,
      customAscentSec: 5.0,
      customAfterglowSec: 10.0,
    });
    expect(slowMine.hasAscent).toBe(false);
    expect(slowMine.ascentSec).toBe(0);
    expect(slowMine.afterglowSec).toBe(10.0);
    expect(slowMine.particleTimeScale).toBeCloseTo(2.5 / 10.0, 4);
  });

  it('shifts main burst peak and scales secondary peaks proportionally in custom waveforms', () => {
    const defMulti = generateCueWaveform('multibreak', 0.28, 64);
    const customMulti = generateCueWaveform('multibreak', 0.28, 64, {
      customAscentSec: 3.0,
      customAfterglowSec: getDefaultAfterglowDuration('multibreak') * 2,
    });

    expect(customMulti.ascentSec).toBe(3.0);
    expect(customMulti.burstPeaks[0].offsetSec).toBeCloseTo(3.0, 2);

    const defDelay1 = defMulti.burstPeaks[1].offsetSec - defMulti.burstPeaks[0].offsetSec;
    const custDelay1 =
      customMulti.burstPeaks[1].offsetSec - customMulti.burstPeaks[0].offsetSec;
    expect(custDelay1).toBeCloseTo(defDelay1 * 2, 1);
  });

  it('evaluates isCueMarkerVisible strictly by playhead intersection and layer visibility', () => {
    const cue = {
      type: 'chrysanthemum' as const,
      y: 0.28,
      startTime: 6.0,
      customAscentSec: 2.0,
      customAfterglowSec: 8.0, // interval [6.0, 16.0]
    };

    // Inclusive boundaries when layer is visible
    expect(isCueMarkerVisible(cue, true, 5.99)).toBe(false);
    expect(isCueMarkerVisible(cue, true, 6.0)).toBe(true);
    expect(isCueMarkerVisible(cue, true, 11.0)).toBe(true);
    expect(isCueMarkerVisible(cue, true, 16.0)).toBe(true);
    expect(isCueMarkerVisible(cue, true, 16.01)).toBe(false);

    // Hidden layer always hides sky marker when not selected
    expect(isCueMarkerVisible(cue, false, 6.0)).toBe(false);
    expect(isCueMarkerVisible(cue, false, 11.0)).toBe(false);
    expect(isCueMarkerVisible(cue, false, 16.0)).toBe(false);

    // Selected cue is ALWAYS visible regardless of playhead or layer visibility (FR-003)
    expect(isCueMarkerVisible(cue, true, 0.0, true)).toBe(true);
    expect(isCueMarkerVisible(cue, true, 25.0, true)).toBe(true);
    expect(isCueMarkerVisible(cue, false, 0.0, true)).toBe(true);
    expect(isCueMarkerVisible(cue, false, 11.0, true)).toBe(true);
  });
});
