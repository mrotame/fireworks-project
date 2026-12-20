import { describe, expect, it } from 'vitest';
import {
  GOLD_CHAMPAGNE,
  getComplementary,
  resolveShellColors,
} from '../../src/engine/presets';

describe('getComplementary & resolveShellColors (B3)', () => {
  it('maps GOLD_CHAMPAGNE to sapphire blue instead of gold fallback', () => {
    const comp = getComplementary(GOLD_CHAMPAGNE);
    expect(comp.b).toBeGreaterThan(0.8);
    expect(comp.r).toBeLessThan(0.4);
  });

  it('resolves Saturn authentic palette to champagne ring and blue core', () => {
    const { primary, secondary } = resolveShellColors('saturn', 'authentic');
    expect(primary).toEqual(GOLD_CHAMPAGNE);
    expect(secondary.b).toBeGreaterThan(0.8);
    expect(secondary.r).toBeLessThan(0.35);
  });
});
