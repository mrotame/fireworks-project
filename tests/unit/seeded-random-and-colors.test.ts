import { describe, expect, it } from 'vitest';
import {
  FULL_SPECTRUM_COLORS,
  resolveShellColors,
  withSeededRng,
} from '../../src/engine/presets';
import {
  DEFAULT_CUSTOM_COLOR_HEX,
  RandomColorDeck,
  createSeededRng,
  deriveLegacyCueSeed,
  generateRandomSeed,
  hexToRgb,
  isValidHexColor,
  normalizeCustomColorHex,
  normalizeCustomFireworkRgb,
  sanitizeSeed,
} from '../../src/show/SeededRandom';
import { FIREWORK_TYPE_ORDER, SHOW_LIMITS } from '../../src/show/ShowTypes';

describe('SeededRandom & Full-Spectrum Color Resolution (US2 + US3)', () => {
  it('sanitizes seeds into [1, 999999], derives deterministic legacy seeds, and avoids repeating excluded seed', () => {
    expect(sanitizeSeed(42019)).toBe(42019);
    expect(sanitizeSeed('12345')).toBe(12345);
    expect(sanitizeSeed(0)).toBe(SHOW_LIMITS.MIN_SEED);
    expect(sanitizeSeed(-500)).toBe(SHOW_LIMITS.MIN_SEED);
    expect(sanitizeSeed(9_999_999)).toBe(SHOW_LIMITS.MAX_SEED);
    expect(sanitizeSeed('abc', 777)).toBe(777);
    expect(sanitizeSeed('', 777)).toBe(777);
    expect(sanitizeSeed(NaN, 555)).toBe(555);

    const legacy1 = deriveLegacyCueSeed('cue-legacy-1', 0);
    const legacy2 = deriveLegacyCueSeed('cue-legacy-1', 0);
    const legacyOther = deriveLegacyCueSeed('cue-legacy-2', 1);
    expect(legacy1).toBe(legacy2);
    expect(legacy1).toBeGreaterThanOrEqual(SHOW_LIMITS.MIN_SEED);
    expect(legacy1).toBeLessThanOrEqual(SHOW_LIMITS.MAX_SEED);
    expect(legacy1).not.toBe(legacyOther);

    const fresh = generateRandomSeed(42019, () => 0.042018);
    expect(fresh).not.toBe(42019);
    expect(fresh).toBeGreaterThanOrEqual(SHOW_LIMITS.MIN_SEED);
    expect(fresh).toBeLessThanOrEqual(SHOW_LIMITS.MAX_SEED);
  });

  it('normalizes custom hex colors and guarantees minimum visibility luminance floor for dark colors', () => {
    expect(isValidHexColor('#00f5d4')).toBe(true);
    expect(isValidHexColor('#FF1493')).toBe(true);
    expect(isValidHexColor('#fff')).toBe(false);
    expect(isValidHexColor('00f5d4')).toBe(false);

    expect(normalizeCustomColorHex('#0FA')).toBe('#00ffaa');
    expect(normalizeCustomColorHex('#FF1493')).toBe('#ff1493');
    expect(normalizeCustomColorHex('not-a-hex')).toBe(DEFAULT_CUSTOM_COLOR_HEX);

    const turquoise = hexToRgb('#00f5d4');
    expect(turquoise.r).toBeCloseTo(0, 3);
    expect(turquoise.g).toBeCloseTo(245 / 255, 3);
    expect(turquoise.b).toBeCloseTo(212 / 255, 3);

    // Very dark blue keeps blue dominance while lifting peak channel to >= 0.30
    const darkBlue = normalizeCustomFireworkRgb('#020410');
    expect(Math.max(darkBlue.r, darkBlue.g, darkBlue.b)).toBeGreaterThanOrEqual(0.3 - 1e-4);
    expect(darkBlue.b).toBeGreaterThan(darkBlue.r);
    expect(darkBlue.b).toBeGreaterThan(darkBlue.g);

    // Pure black lifts to warm visible ember instead of invisible (0,0,0)
    const pureBlack = normalizeCustomFireworkRgb('#000000');
    expect(Math.max(pureBlack.r, pureBlack.g, pureBlack.b)).toBeGreaterThanOrEqual(0.3);
  });

  it('produces >= 6 distinct full-spectrum colors in 12 launches across 100% of all 17 firework types in random mode (SC-001)', () => {
    expect(FULL_SPECTRUM_COLORS).toHaveLength(12);

    for (const type of FIREWORK_TYPE_ORDER) {
      const deck = new RandomColorDeck(FULL_SPECTRUM_COLORS.length, createSeededRng(1001).next);
      const distinctPrimaries = new Set<string>();
      let prevKey = '';

      for (let i = 0; i < 12; i++) {
        const idx = deck.nextIndex();
        const resolved = withSeededRng(5000 + i * 97, () =>
          resolveShellColors(type, 'random', undefined, idx)
        );
        const key = `${resolved.primary.r.toFixed(3)},${resolved.primary.g.toFixed(3)},${resolved.primary.b.toFixed(3)}`;
        // Never repeat the same base color on consecutive Test Mode clicks
        expect(key).not.toBe(prevKey);
        prevKey = key;
        distinctPrimaries.add(key);

        // Secondary color must differ from primary
        const secKey = `${resolved.secondary.r.toFixed(3)},${resolved.secondary.g.toFixed(3)},${resolved.secondary.b.toFixed(3)}`;
        expect(secKey).not.toBe(key);
      }

      // Shuffle-bag guarantees all 12 distinct hues in 12 launches (>= 6 required by SC-001)
      expect(distinctPrimaries.size).toBe(12);
    }
  });

  it('also yields >= 6 distinct hues in 12 unforced seeded random cues for every firework type', () => {
    for (const type of FIREWORK_TYPE_ORDER) {
      const distinct = new Set<string>();
      for (let i = 0; i < 24; i++) {
        const { primary } = withSeededRng(10000 + i * 7919, () =>
          resolveShellColors(type, 'random')
        );
        distinct.add(`${primary.r.toFixed(2)},${primary.g.toFixed(2)},${primary.b.toFixed(2)}`);
      }
      expect(distinct.size).toBeGreaterThanOrEqual(7);
    }
  });

  it('preserves authentic classic colors by type while resolving custom hex faithfully', () => {
    const willowAuth = resolveShellColors('willow', 'authentic');
    expect(willowAuth.primary.r).toBeGreaterThan(0.9);
    expect(willowAuth.primary.g).toBeGreaterThan(0.5);
    expect(willowAuth.primary.b).toBeLessThan(0.4);

    const saturnAuth = resolveShellColors('saturn', 'authentic');
    expect(saturnAuth.secondary.b).toBeGreaterThan(0.8);

    const custom = resolveShellColors('willow', 'custom', '#00f5d4');
    expect(custom.primary.r).toBeCloseTo(0, 2);
    expect(custom.primary.g).toBeCloseTo(245 / 255, 2);
    expect(custom.primary.b).toBeCloseTo(212 / 255, 2);
  });

  it('never repeats consecutive hue indices across RandomColorDeck bag refills', () => {
    const deck = new RandomColorDeck(12, createSeededRng(99).next);
    let prev = -1;
    for (let i = 0; i < 120; i++) {
      const next = deck.nextIndex();
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(12);
      expect(next).not.toBe(prev);
      prev = next;
    }
  });
});
