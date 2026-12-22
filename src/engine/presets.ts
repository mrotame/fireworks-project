import * as THREE from 'three';
import {
  ColorPaletteId,
  FireworkTypeId,
  RGB,
} from '../types';
import { COLOR_OPTIONS, FIREWORK_PRESETS } from '../show/FireworkCatalog';
import {
  SeededRng,
  createSeededRng,
  normalizeCustomFireworkRgb,
} from '../show/SeededRandom';

export { COLOR_OPTIONS, FIREWORK_PRESETS };

/** Active scoped RNG (null falls back to Math.random for free unseeded calls) */
let activeRng: SeededRng | null = null;

/** Zero-GC Mulberry32 state stack for per-rocket and per-particle hot loops */
const MULBERRY_STACK_CAP = 16;
const mulberryStateStack = new Uint32Array(MULBERRY_STACK_CAP);
const mulberryActiveStack = new Uint8Array(MULBERRY_STACK_CAP);
let mulberryDepth = 0;
let activeMulberryState = 0;
let useMulberryState = false;

export function enterMulberryState(state: number): void {
  if (mulberryDepth < MULBERRY_STACK_CAP) {
    mulberryStateStack[mulberryDepth] = activeMulberryState;
    mulberryActiveStack[mulberryDepth] = useMulberryState ? 1 : 0;
  }
  mulberryDepth++;
  activeMulberryState = (state >>> 0) || 1;
  useMulberryState = true;
}

export function exitMulberryState(): number {
  const finalState = activeMulberryState >>> 0;
  if (mulberryDepth > 0) {
    mulberryDepth--;
    if (mulberryDepth < MULBERRY_STACK_CAP) {
      activeMulberryState = mulberryStateStack[mulberryDepth];
      useMulberryState = mulberryActiveStack[mulberryDepth] === 1;
    } else {
      useMulberryState = false;
    }
  } else {
    useMulberryState = false;
  }
  return finalState;
}

export function withSeededRng<T>(rng: SeededRng | number, fn: () => T): T {
  const prevRng = activeRng;
  const prevUseMulberry = useMulberryState;
  activeRng = typeof rng === 'number' ? createSeededRng(rng) : rng;
  useMulberryState = false;
  try {
    return fn();
  } finally {
    activeRng = prevRng;
    useMulberryState = prevUseMulberry;
  }
}

export function getActiveRng(): SeededRng | null {
  return activeRng;
}

export function rngNext(): number {
  if (useMulberryState) {
    const s = (activeMulberryState + 0x6d2b79f5) >>> 0;
    activeMulberryState = s;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return activeRng ? activeRng.next() : Math.random();
}

export function rngUint32(): number {
  if (useMulberryState) {
    const s = (activeMulberryState + 0x6d2b79f5) >>> 0;
    activeMulberryState = s;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  return activeRng
    ? activeRng.nextUint32()
    : ((Math.random() * 0x100000000) >>> 0);
}

/** O(1) bit-for-bit exact Mulberry32 state advance for culled leaf sparks during scrub replay */
export function skipRngDraws(steps: number): void {
  if (steps <= 0) return;
  if (useMulberryState) {
    activeMulberryState =
      (activeMulberryState + Math.imul(0x6d2b79f5, steps)) >>> 0;
    return;
  }
  for (let i = 0; i < steps; i++) {
    rngNext();
  }
}

export const LUT_WIDTH = 256;
export const LUT_HEIGHT = 8;

/**
 * Full 12-hue pyrotechnic color wheel covering 360° of vivid saturation
 * for `'random'` and `'multicolor'` across all 17 firework types.
 */
export const FULL_SPECTRUM_COLORS: readonly RGB[] = [
  { r: 1.0, g: 0.125, b: 0.251 }, // 0: Crimson (#ff2040)
  { r: 1.0, g: 0.416, b: 0.078 }, // 1: Tangerine Orange (#ff6a14)
  { r: 1.0, g: 0.745, b: 0.18 },  // 2: Warm Gold (#ffbe2e)
  { r: 1.0, g: 0.902, b: 0.149 }, // 3: Lemon Yellow (#ffe626)
  { r: 0.518, g: 1.0, b: 0.141 }, // 4: Lime Green (#84ff24)
  { r: 0.086, g: 1.0, b: 0.392 }, // 5: Emerald (#16ff64)
  { r: 0.071, g: 0.941, b: 0.847 }, // 6: Turquoise (#12f0d8)
  { r: 0.118, g: 0.737, b: 1.0 }, // 7: Sky Blue (#1ebcff)
  { r: 0.157, g: 0.392, b: 1.0 }, // 8: Sapphire Blue (#2864ff)
  { r: 0.42, g: 0.22, b: 1.0 },   // 9: Electric Indigo (#6b38ff)
  { r: 0.714, g: 0.204, b: 1.0 }, // 10: Vivid Violet (#b634ff)
  { r: 1.0, g: 0.141, b: 0.612 }, // 11: Magenta Rose (#ff249c)
];

// Curated real pyrotechnic chemical colors (linear-friendly vibrant primaries)
export const VIVID_CHEMICALS: RGB[] = [
  { r: 1.0, g: 0.08, b: 0.16 }, // Strontium crimson
  { r: 0.08, g: 1.0, b: 0.34 }, // Barium emerald
  { r: 0.1, g: 0.44, b: 1.0 },  // Copper sapphire
  { r: 1.0, g: 0.44, b: 0.06 }, // Calcium/Sodium amber
  { r: 0.68, g: 0.16, b: 1.0 }, // Strontium+Copper violet
  { r: 1.0, g: 0.16, b: 0.58 }, // Magenta rose
  { r: 0.08, g: 0.92, b: 0.92 }, // Aqua turquoise
  { r: 1.0, g: 0.72, b: 0.22 },  // Titanium gold
];

export const GOLD_WARM: RGB = { r: 1.0, g: 0.72, b: 0.3 };
export const GOLD_CHAMPAGNE: RGB = { r: 1.0, g: 0.85, b: 0.56 };
export const GOLD_CHARCOAL: RGB = { r: 1.0, g: 0.62, b: 0.22 };
export const SILVER_BRIGHT: RGB = { r: 0.9, g: 0.95, b: 1.0 };

export const PISTIL_PAIRS: [RGB, RGB][] = [
  [{ r: 1.0, g: 0.15, b: 0.24 }, { r: 0.18, g: 1.0, b: 0.48 }], // Crimson + Emerald
  [{ r: 0.18, g: 0.55, b: 1.0 }, { r: 1.0, g: 0.76, b: 0.3 }],  // Sapphire + Gold
  [{ r: 0.78, g: 0.26, b: 1.0 }, { r: 0.2, g: 0.96, b: 0.88 }], // Violet + Aqua
  [{ r: 1.0, g: 0.45, b: 0.16 }, { r: 0.24, g: 0.62, b: 1.0 }], // Amber + Blue
  [{ r: 1.0, g: 0.24, b: 0.62 }, { r: 1.0, g: 0.88, b: 0.42 }], // Rose + Champagne
  [{ r: 0.16, g: 1.0, b: 0.46 }, { r: 1.0, g: 0.18, b: 0.34 }], // Emerald + Ruby
];

export function getColorById(id: ColorPaletteId): RGB | null {
  const found = COLOR_OPTIONS.find((c) => c.id === id);
  return found?.rgb ?? null;
}

export function getComplementary(rgb: RGB): RGB {
  // Choose a visually punchy pyrotechnic complement rather than dull RGB inversion
  if (rgb.r > 0.8 && rgb.g < 0.35 && rgb.b < 0.4) {
    return { r: 0.18, g: 1.0, b: 0.52 }; // Red -> Emerald
  }
  if (rgb.g > 0.8 && rgb.r < 0.35) {
    return { r: 1.0, g: 0.22, b: 0.45 }; // Green -> Ruby/Rose
  }
  if (rgb.b > 0.8 && rgb.r < 0.35) {
    return { r: 1.0, g: 0.76, b: 0.3 }; // Blue -> Gold
  }
  if (rgb.r > 0.8 && rgb.g > 0.6 && rgb.b < 0.62) {
    return { r: 0.2, g: 0.58, b: 1.0 }; // Gold/Amber/Champagne -> Sapphire
  }
  if (rgb.r > 0.6 && rgb.b > 0.8) {
    return { r: 0.22, g: 0.98, b: 0.85 }; // Violet -> Aqua
  }
  return { r: 1.0, g: 0.78, b: 0.36 };
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

export function jitterRgb(base: RGB, amount = 0.08): RGB {
  const j = () => (rngNext() * 2 - 1) * amount;
  return {
    r: Math.min(1.0, Math.max(0.03, base.r + j())),
    g: Math.min(1.0, Math.max(0.03, base.g + j())),
    b: Math.min(1.0, Math.max(0.03, base.b + j())),
  };
}

export function rand(min: number, max: number): number {
  return min + rngNext() * (max - min);
}

export function pick<T>(arr: readonly T[]): T {
  const idx = Math.floor(rngNext() * arr.length);
  return arr[idx < arr.length ? idx : arr.length - 1];
}

export function pickFullSpectrum(): RGB {
  return pick(FULL_SPECTRUM_COLORS);
}

export function pickVivid(): RGB {
  return pick(FULL_SPECTRUM_COLORS);
}

export function resolveShellColors(
  type: FireworkTypeId,
  palette: ColorPaletteId,
  customColorHex?: string,
  forcedSpectrumIndex?: number
): { primary: RGB; secondary: RGB } {
  if (palette === 'custom') {
    const primary = normalizeCustomFireworkRgb(customColorHex ?? '#00f5d4');
    return { primary, secondary: getComplementary(primary) };
  }
  if (palette === 'random') {
    const n = FULL_SPECTRUM_COLORS.length;
    const idx =
      forcedSpectrumIndex !== undefined && Number.isFinite(forcedSpectrumIndex)
        ? ((Math.floor(forcedSpectrumIndex) % n) + n) % n
        : Math.floor(rngNext() * n) % n;
    const secOffset = 4 + (Math.floor(rngNext() * 5) % 5);
    return {
      primary: FULL_SPECTRUM_COLORS[idx],
      secondary: FULL_SPECTRUM_COLORS[(idx + secOffset) % n],
    };
  }
  if (palette === 'multicolor') {
    const n = FULL_SPECTRUM_COLORS.length;
    const idx = Math.floor(rngNext() * n) % n;
    const secOffset = 4 + (Math.floor(rngNext() * 5) % 5);
    return {
      primary: FULL_SPECTRUM_COLORS[idx],
      secondary: FULL_SPECTRUM_COLORS[(idx + secOffset) % n],
    };
  }
  const chosen = getColorById(palette);
  if (chosen) {
    return { primary: chosen, secondary: getComplementary(chosen) };
  }
  switch (type) {
    case 'willow':
      return { primary: GOLD_CHARCOAL, secondary: GOLD_WARM };
    case 'brocade':
      return { primary: GOLD_CHAMPAGNE, secondary: GOLD_WARM };
    case 'kamuro':
      return { primary: GOLD_WARM, secondary: GOLD_CHAMPAGNE };
    case 'palm':
      return { primary: GOLD_WARM, secondary: { r: 1.0, g: 0.45, b: 0.14 } };
    case 'strobe': {
      const c = pick([
        SILVER_BRIGHT,
        { r: 1.0, g: 0.9, b: 0.65 },
        { r: 0.72, g: 0.92, b: 1.0 },
        { r: 1.0, g: 0.76, b: 0.88 },
      ]);
      return { primary: c, secondary: SILVER_BRIGHT };
    }
    case 'pistil': {
      const pair = pick(PISTIL_PAIRS);
      return { primary: pair[0], secondary: pair[1] };
    }
    case 'heart':
      return { primary: { r: 1.0, g: 0.16, b: 0.48 }, secondary: { r: 1.0, g: 0.78, b: 0.86 } };
    case 'ring':
      return { primary: { r: 0.18, g: 0.96, b: 0.82 }, secondary: GOLD_CHAMPAGNE };
    case 'saturn':
      return { primary: GOLD_CHAMPAGNE, secondary: { r: 0.18, g: 0.56, b: 1.0 } };
    case 'timerain':
      return { primary: GOLD_WARM, secondary: { r: 1.0, g: 0.92, b: 0.66 } };
    default: {
      const primary = pick(VIVID_CHEMICALS);
      return { primary, secondary: getComplementary(primary) };
    }
  }
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampRange = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
const toByte = (v: number): number => Math.round(clamp01(v) * 255);

export function buildThermalGradientLUT(): THREE.DataTexture {
  const data = new Uint8Array(LUT_WIDTH * LUT_HEIGHT * 4);

  const write = (
    row: number,
    x: number,
    r: number,
    g: number,
    b: number,
    a: number
  ): void => {
    const idx = (row * LUT_WIDTH + x) * 4;
    data[idx] = toByte(r);
    data[idx + 1] = toByte(g);
    data[idx + 2] = toByte(b);
    data[idx + 3] = toByte(a);
  };

  for (let x = 0; x < LUT_WIDTH; x++) {
    const u = x / (LUT_WIDTH - 1);

    // Row 0: Pure chemical color (alpha = 0 -> no thermal tint)
    write(0, x, 1, 1, 1, 0);

    // Row 1: Charcoal / Kamuro blackbody
    write(
      1,
      x,
      clampRange(1.0 - 0.15 * Math.pow(u, 1.4), 0.25, 1.0),
      clampRange(0.95 * Math.pow(1.0 - u, 0.85) + 0.12, 0.08, 1.0),
      clampRange(0.85 * Math.pow(1.0 - u, 2.6), 0.02, 1.0),
      clamp01(0.15 + 0.85 * Math.pow(u, 1.1))
    );

    // Row 2: Titanium silver-gold
    write(
      2,
      x,
      clampRange(0.96 + 0.04 * (1.0 - u), 0.72, 1.0),
      clampRange(0.96 * Math.pow(1.0 - u, 0.42), 0.38, 1.0),
      clampRange(Math.pow(1.0 - u, 1.65), 0.08, 1.0),
      clamp01(0.85 * Math.pow(u, 1.05))
    );

    // Row 3: Brocade champagne
    write(
      3,
      x,
      clampRange(1.0 - 0.10 * Math.pow(u, 1.3), 0.55, 1.0),
      clampRange(0.88 * Math.pow(1.0 - u, 0.72) + 0.06, 0.22, 1.0),
      clampRange(0.62 * Math.pow(1.0 - u, 2.1), 0.04, 1.0),
      clamp01(0.80 * Math.pow(u, 1.15))
    );

    // Row 4: Complementary chemical shift weight (RGB computed in shader from base vColor)
    const tShift = clamp01((u - 0.25) / 0.60);
    const sShift = tShift * tShift * (3 - 2 * tShift);
    write(4, x, 1, 1, 1, sShift);

    // Row 5: Warm gold tail / Chrysanthemum ember fade
    write(
      5,
      x,
      clampRange(1.0 - 0.22 * Math.pow(u, 1.3), 0.45, 1.0),
      clampRange(0.72 * Math.pow(1.0 - u, 0.9), 0.16, 1.0),
      clampRange(0.30 * Math.pow(1.0 - u, 2.2), 0.02, 1.0),
      clamp01(0.48 * Math.pow(u, 1.3))
    );

    // Row 6: Cool silver fade
    write(
      6,
      x,
      clampRange(0.90 * (1.0 - 0.55 * u), 0.30, 1.0),
      clampRange(0.95 * (1.0 - 0.48 * u), 0.40, 1.0),
      clampRange(1.00 * (1.0 - 0.30 * u), 0.60, 1.0),
      clamp01(0.75 * u)
    );

    // Row 7: Dragon-egg / Crackle flash
    write(
      7,
      x,
      1.0,
      clampRange(0.94 * Math.pow(1.0 - u, 0.55), 0.42, 1.0),
      clampRange(0.70 * Math.pow(1.0 - u, 2.4), 0.06, 1.0),
      clamp01(0.90 * Math.pow(u, 0.9))
    );
  }

  const tex = new THREE.DataTexture(data, LUT_WIDTH, LUT_HEIGHT, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
