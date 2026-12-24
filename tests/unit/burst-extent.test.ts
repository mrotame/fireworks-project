import { describe, expect, it } from 'vitest';
import {
  BURST_GUIDE_RATIO,
  estimateBurstExtentM,
} from '../../src/show/BurstExtent';
import { FIREWORK_PRESETS } from '../../src/show/FireworkCatalog';
import { FireworkTypeId } from '../../src/types';

/**
 * Feature 015 (T015) — snapshot numérico com tolerância da tabela pura de
 * extensão de explosão (data-model.md §3). Valores de referência calibrados a
 * partir das velocidades-base dos geradores (`src/engine/bursts/*`) × tempo
 * de vida típico das estrelas × eficiência de arrasto (~0,3–0,4).
 */
const REFERENCE_EXTENT_M: Record<FireworkTypeId, number> = {
  peony: 16,
  chrysanthemum: 19,
  willow: 14,
  brocade: 18,
  palm: 20,
  crossette: 15,
  pistil: 16,
  strobe: 10,
  crackling: 13,
  kamuro: 20,
  'falling-leaves': 16,
  ring: 17,
  heart: 15,
  saturn: 16,
  multibreak: 20,
  timerain: 18,
  mine: 8,
};

const ALL_TYPES = Object.keys(REFERENCE_EXTENT_M) as FireworkTypeId[];

describe('BurstExtent (feature 015 — T015/T016)', () => {
  it('expõe BURST_GUIDE_RATIO === 0.9', () => {
    expect(BURST_GUIDE_RATIO).toBe(0.9);
  });

  it('cobre exatamente os 17 tipos do catálogo', () => {
    expect(FIREWORK_PRESETS.length).toBe(17);
    const catalogIds = FIREWORK_PRESETS.map((p) => p.id);
    for (const id of ALL_TYPES) {
      expect(catalogIds).toContain(id);
    }
  });

  it.each(ALL_TYPES)(
    'estimateBurstExtentM(%s) é finita e > 0',
    (type) => {
      const extent = estimateBurstExtentM(type);
      expect(Number.isFinite(extent)).toBe(true);
      expect(extent).toBeGreaterThan(0);
    }
  );

  it.each(ALL_TYPES)(
    'estimateBurstExtentM(%s) bate o snapshot com tolerância de ±25%',
    (type) => {
      const extent = estimateBurstExtentM(type);
      const reference = REFERENCE_EXTENT_M[type];
      expect(Math.abs(extent - reference)).toBeLessThanOrEqual(
        reference * 0.25
      );
    }
  );

  it('mine devolve extensão do jato (finite > 0) mesmo sem subida', () => {
    const extent = estimateBurstExtentM('mine');
    expect(Number.isFinite(extent)).toBe(true);
    expect(extent).toBeGreaterThan(0);
    // O jato do Mine é mais contido que as esferas aéreas.
    expect(extent).toBeLessThan(estimateBurstExtentM('peony'));
  });

  it('é determinística (duas chamadas → mesmo valor)', () => {
    for (const type of ALL_TYPES) {
      expect(estimateBurstExtentM(type)).toBe(estimateBurstExtentM(type));
    }
  });
});