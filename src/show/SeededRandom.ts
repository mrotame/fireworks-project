import { RGB } from '../types';

export const SEED_MIN = 1;
export const SEED_MAX = 999_999;
export const DEFAULT_CUSTOM_COLOR_HEX = '#00f5d4';

const HEX6_RE = /^#[0-9a-f]{6}$/i;
const HEX3_RE = /^#[0-9a-f]{3}$/i;

export interface SeededRng {
  /** Uniform float in [0, 1) */
  next(): number;
  /** Uniform unsigned 32-bit integer in [0, 0xffffffff] */
  nextUint32(): number;
  /** Uniform float in [min, max) */
  range(min: number, max: number): number;
  /** Uniform element pick from a non-empty readonly array */
  pick<T>(items: readonly T[]): T;
  /** Derive an independent deterministic child stream */
  fork(salt: number): SeededRng;
  /** Current internal 32-bit unsigned state */
  getState(): number;
}

/**
 * Avalanche mix (Murmur3 finalizer) so adjacent user seeds (e.g. 1 vs 2)
 * produce uncorrelated starting states immediately on the first draw.
 */
export function mixSeed32(seed: number): number {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Zero-GC Mulberry32 state advance */
export function nextMulberry32State(state: number): number {
  return (state + 0x6d2b79f5) >>> 0;
}

/** Convert a Mulberry32 state word to an unsigned 32-bit integer */
export function mulberry32ToUint32(state: number): number {
  let t = state >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Zero-GC conversion from Mulberry32 state word to float in [0, 1) */
export function mulberry32ToUnit(state: number): number {
  return mulberry32ToUint32(state) / 4294967296;
}

/** Functional Mulberry32 step returning value in [0, 1) and next state */
export function nextMulberry32(state: number): { value: number; state: number } {
  const next = nextMulberry32State(state);
  return { value: mulberry32ToUnit(next), state: next };
}

export function createSeededRng(seed: number): SeededRng {
  let state = mixSeed32(seed);

  const nextUint32 = (): number => {
    state = nextMulberry32State(state);
    return mulberry32ToUint32(state);
  };

  const next = (): number => {
    return nextUint32() / 4294967296;
  };

  const range = (min: number, max: number): number => {
    return min + next() * (max - min);
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('SeededRng.pick() called with an empty array');
    }
    const idx = Math.floor(next() * items.length);
    return items[idx < items.length ? idx : items.length - 1];
  };

  const fork = (salt: number): SeededRng => {
    const childSeed = (state ^ Math.imul((salt | 0) + 1, 0x9e3779b1)) >>> 0;
    return createSeededRng(childSeed);
  };

  const getState = (): number => state >>> 0;

  return {
    next,
    nextUint32,
    range,
    pick,
    fork,
    getState,
  };
}

function clampSeedInt(n: number): number {
  const rounded = Math.round(n);
  if (rounded < SEED_MIN) return SEED_MIN;
  if (rounded > SEED_MAX) return SEED_MAX;
  return rounded;
}

/**
 * Sanitize arbitrary user/file/tool input into a valid integer seed in [1, 999999].
 */
export function sanitizeSeed(raw: unknown, fallback = SEED_MIN): number {
  const safeFallback = Number.isFinite(fallback) ? clampSeedInt(fallback) : SEED_MIN;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return safeFallback;
    return clampSeedInt(raw);
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return safeFallback;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return safeFallback;
    return clampSeedInt(parsed);
  }

  return safeFallback;
}

/**
 * Generate a random integer seed in [1, 999999], optionally guaranteeing it differs from `excludeSeed`.
 */
export function generateRandomSeed(
  excludeSeed?: number,
  rng: () => number = Math.random
): number {
  const span = SEED_MAX - SEED_MIN + 1;
  let candidate = SEED_MIN + Math.floor(rng() * span);
  if (candidate > SEED_MAX) candidate = SEED_MAX;
  if (candidate < SEED_MIN) candidate = SEED_MIN;

  if (excludeSeed !== undefined && candidate === excludeSeed) {
    candidate = candidate >= SEED_MAX ? SEED_MIN : candidate + 1;
  }
  return candidate;
}

/**
 * Deterministic FNV-1a 32-bit hash deriving a stable seed in [1, 999999]
 * for legacy .fw v1/v2 cues that did not persist a seed.
 */
export function deriveLegacyCueSeed(cueId: string, index: number): number {
  const input = `${cueId}#${index}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const span = SEED_MAX - SEED_MIN + 1;
  return SEED_MIN + (hash % span);
}

/**
 * Check if a value is a strict `#rrggbb` hexadecimal color string.
 */
export function isValidHexColor(raw: unknown): raw is string {
  return typeof raw === 'string' && HEX6_RE.test(raw.trim());
}

/**
 * Normalize `#rgb` or `#rrggbb` input into lowercase `#rrggbb`.
 * Falls back to `fallback` (default `#00f5d4`) if invalid.
 */
export function normalizeCustomColorHex(
  raw: unknown,
  fallback = DEFAULT_CUSTOM_COLOR_HEX
): string {
  const safeFallback = isValidHexColor(fallback)
    ? fallback.trim().toLowerCase()
    : DEFAULT_CUSTOM_COLOR_HEX;

  if (typeof raw !== 'string') return safeFallback;
  const trimmed = raw.trim();
  if (HEX6_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (HEX3_RE.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return safeFallback;
}

export function hexToRgb(hex: string): RGB {
  const normalized = normalizeCustomColorHex(hex);
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  return { r, g, b };
}

export function rgbToHex(rgb: RGB): string {
  const toByte = (v: number): string =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rgb.r)}${toByte(rgb.g)}${toByte(rgb.b)}`;
}

/**
 * Convert a user-chosen hex color into a firework RGB triple with a minimum
 * luminance floor (`max(r, g, b) >= 0.30`) so very dark / near-black picker
 * selections remain visible against the #000000 sky while preserving hue.
 */
export function normalizeCustomFireworkRgb(hex: string): RGB {
  const rgb = hexToRgb(hex);
  const maxChannel = Math.max(rgb.r, rgb.g, rgb.b);
  if (maxChannel < 0.005) {
    // Pure black -> soft warm ember glow
    return { r: 0.42, g: 0.34, b: 0.24 };
  }
  const minFloor = 0.3;
  if (maxChannel < minFloor) {
    const scale = minFloor / maxChannel;
    return {
      r: Math.min(1, rgb.r * scale),
      g: Math.min(1, rgb.g * scale),
      b: Math.min(1, rgb.b * scale),
    };
  }
  return rgb;
}

/**
 * Shuffle-bag anti-repeat hue selector for Test Mode `'random'` launches.
 * Guarantees wide full-spectrum coverage (all N hues before repeating) and
 * never draws the same hue index twice in a row across bag boundaries.
 */
export class RandomColorDeck {
  private readonly bucketCount: number;
  private readonly rng: () => number;
  private bag: number[] = [];
  private lastIndex: number | null = null;

  constructor(bucketCount = 12, rng: () => number = Math.random) {
    this.bucketCount = Math.max(2, Math.floor(bucketCount));
    this.rng = rng;
  }

  public nextIndex(): number {
    if (this.bag.length === 0) {
      this.refill();
    }
    const idx = this.bag.pop()!;
    this.lastIndex = idx;
    return idx;
  }

  public reset(): void {
    this.bag.length = 0;
    this.lastIndex = null;
  }

  private refill(): void {
    const items: number[] = [];
    for (let i = 0; i < this.bucketCount; i++) {
      items.push(i);
    }
    // Fisher-Yates shuffle
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    // Prevent boundary repeat: pop() takes from the end of `items`
    if (this.lastIndex !== null && items[items.length - 1] === this.lastIndex) {
      const swapIdx = Math.floor(this.rng() * (items.length - 1));
      const tmp = items[items.length - 1];
      items[items.length - 1] = items[swapIdx];
      items[swapIdx] = tmp;
    }
    this.bag = items;
  }
}
