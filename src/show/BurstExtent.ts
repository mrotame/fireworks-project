import { FireworkTypeId } from '../types';

/**
 * Feature 015 (T016) — pure burst-extent estimation table (data-model.md §3).
 *
 * `estimateBurstExtentM` returns an approximate radius (meters) of each
 * firework's detonation sphere, calibrated from the base speeds of the
 * generators in `src/engine/bursts/*` × typical star lifetime × drag
 * efficiency (~0.3–0.4 of the vacuum radius). Values are deterministic and
 * intended EXCLUSIVELY for transient UI (the scale guide circle drawn by
 * `SkyStageOverlay`); they must never enter simulation, `.fw` persistence,
 * undo history or MCP payloads.
 */

/** Guide circle radius ≈ 90% of the real extent (inner padding). */
export const BURST_GUIDE_RATIO = 0.9;

/**
 * Calibrated extent per firework type (meters).
 * Derivation: base speed midpoint (m/s) × effective star lifetime (s) ×
 * drag efficiency factor. Sources: classic.ts (peony 27–32, chrysanthemum
 * 30–35, willow 21–26, brocade 28–34 m/s), ground.ts (mine jet 40–58 m/s),
 * leaves.ts (falling-leaves 26–33), patterns.ts (ring 26–30, heart 26–31),
 * secondary.ts (crossette/pistil/strobe/crackling 20–31), structural.ts
 * (saturn/multibreak/timerain 18–32), kamuro 33–40 (classic.ts).
 */
const BURST_EXTENT_M: Record<FireworkTypeId, number> = {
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
  // Mine has no ascent — the extent describes its ground jet cone.
  mine: 8,
};

/**
 * Approximate detonation radius (meters) for a firework type. Always finite
 * and > 0, including `mine` (jet extension). Pure and deterministic.
 */
export function estimateBurstExtentM(type: FireworkTypeId): number {
  return BURST_EXTENT_M[type];
}