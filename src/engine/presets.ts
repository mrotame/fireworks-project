import * as THREE from 'three';
import {
  ColorOption,
  ColorPaletteId,
  FireworkPreset,
  FireworkTypeId,
  RGB,
} from '../types';

export const LUT_WIDTH = 256;
export const LUT_HEIGHT = 8;

export const FIREWORK_PRESETS: FireworkPreset[] = [
  {
    id: 'peony',
    name: 'Peony',
    ptName: 'Peônia',
    tagline: 'Esfera clássica limpa e vibrante',
    shortcut: '1',
    accentHex: '#ff425c',
    ascentStyle: 'standard',
    boomWeight: 1.0,
  },
  {
    id: 'chrysanthemum',
    name: 'Chrysanthemum',
    ptName: 'Crisântemo',
    tagline: 'Pétalas com longos rastros',
    shortcut: '2',
    accentHex: '#ff9642',
    ascentStyle: 'standard',
    boomWeight: 1.12,
  },
  {
    id: 'willow',
    name: 'Willow',
    ptName: 'Salgueiro',
    tagline: 'Arcos dourados lentos em cascata',
    shortcut: '3',
    accentHex: '#ffc55c',
    ascentStyle: 'standard',
    boomWeight: 1.05,
  },
  {
    id: 'brocade',
    name: 'Brocade Crown',
    ptName: 'Coroa de Brocado',
    tagline: 'Renda dourada cintilante de finale',
    shortcut: '4',
    accentHex: '#ffe18c',
    ascentStyle: 'thick-gold',
    boomWeight: 1.28,
  },
  {
    id: 'palm',
    name: 'Palm',
    ptName: 'Palmeira',
    tagline: 'Tronco denso e ramos largos',
    shortcut: '5',
    accentHex: '#ffb045',
    ascentStyle: 'thick-gold',
    boomWeight: 1.22,
  },
  {
    id: 'crossette',
    name: 'Crossette',
    ptName: 'Crossette',
    tagline: 'Estrelas que abrem em cruzes',
    shortcut: '6',
    accentHex: '#4da8ff',
    ascentStyle: 'silver-fine',
    boomWeight: 0.96,
  },
  {
    id: 'pistil',
    name: 'Pistil',
    ptName: 'Pistilo',
    tagline: 'Dupla esfera de duas cores',
    shortcut: '7',
    accentHex: '#3dff8c',
    ascentStyle: 'standard',
    boomWeight: 1.15,
  },
  {
    id: 'strobe',
    name: 'Strobe',
    ptName: 'Estrobo / Glitter',
    tagline: 'Nuvem cintilante de luz piscante',
    shortcut: '8',
    accentHex: '#d8eeff',
    ascentStyle: 'silver-fine',
    boomWeight: 0.88,
  },
  {
    id: 'crackling',
    name: 'Crackling',
    ptName: 'Crepitante (Dragon Eggs)',
    tagline: 'Micro-explosões estaladas',
    shortcut: '9',
    accentHex: '#ffd166',
    ascentStyle: 'crackling-tail',
    boomWeight: 1.08,
  },
  {
    id: 'kamuro',
    name: 'Kamuro',
    ptName: 'Kamuro',
    tagline: 'Cúpula japonesa de fios de ouro',
    shortcut: '0',
    accentHex: '#ffcf6b',
    ascentStyle: 'thick-gold',
    boomWeight: 1.38,
  },
  {
    id: 'falling-leaves',
    name: 'Falling Leaves',
    ptName: 'Folhas Cadentes',
    tagline: 'Brasas leves oscilando em queda lenta',
    shortcut: 'Q',
    accentHex: '#ff9e66',
    ascentStyle: 'silver-fine',
    boomWeight: 0.92,
  },
  {
    id: 'ring',
    name: 'Ring',
    ptName: 'Anel',
    tagline: 'Aro luminoso orientado para o público',
    shortcut: 'W',
    accentHex: '#5eead4',
    ascentStyle: 'standard',
    boomWeight: 0.95,
  },
  {
    id: 'heart',
    name: 'Heart',
    ptName: 'Coração',
    tagline: 'Silhueta paramétrica frontal vívida',
    shortcut: 'E',
    accentHex: '#ff4d88',
    ascentStyle: 'silver-fine',
    boomWeight: 1.0,
  },
  {
    id: 'saturn',
    name: 'Saturn',
    ptName: 'Saturno',
    tagline: 'Anel inclinado com núcleo complementar',
    shortcut: 'R',
    accentHex: '#fbbf24',
    ascentStyle: 'standard',
    boomWeight: 1.12,
  },
  {
    id: 'multibreak',
    name: 'Multi-Break',
    ptName: 'Múltiplas Quebras',
    tagline: '2–3 estágios verticais com salute final',
    shortcut: 'T',
    accentHex: '#f59e0b',
    ascentStyle: 'thick-gold',
    boomWeight: 1.15,
  },
  {
    id: 'timerain',
    name: 'Time Rain',
    ptName: 'Chuva com Retardo',
    tagline: 'Subida apitada e estalos em sequência',
    shortcut: 'Y',
    accentHex: '#fde047',
    ascentStyle: 'whistle',
    boomWeight: 1.05,
  },
  {
    id: 'mine',
    name: 'Mine',
    ptName: 'Mina de Solo',
    tagline: 'Jato cônico instantâneo a partir da base',
    shortcut: 'U',
    accentHex: '#fb7185',
    ascentStyle: 'none',
    boomWeight: 0.95,
  },
];

export const COLOR_OPTIONS: ColorOption[] = [
  {
    id: 'authentic',
    label: 'Autêntica',
    chemical: 'Paleta real por bomba',
    swatchCss:
      'conic-gradient(from 40deg, #ff3850, #ffbe55, #38ff7a, #3b96ff, #c25cff, #ff3850)',
  },
  {
    id: 'gold',
    label: 'Ouro',
    chemical: 'Carvão & Titânio',
    swatchCss: '#ffbe55',
    rgb: { r: 1.0, g: 0.72, b: 0.28 },
  },
  {
    id: 'strontium',
    label: 'Vermelho',
    chemical: 'Estrôncio (Sr)',
    swatchCss: '#ff2b45',
    rgb: { r: 1.0, g: 0.08, b: 0.16 },
  },
  {
    id: 'barium',
    label: 'Verde',
    chemical: 'Bário (Ba)',
    swatchCss: '#2eff75',
    rgb: { r: 0.08, g: 1.0, b: 0.34 },
  },
  {
    id: 'copper',
    label: 'Azul',
    chemical: 'Cobre (Cu)',
    swatchCss: '#3296ff',
    rgb: { r: 0.1, g: 0.44, b: 1.0 },
  },
  {
    id: 'sodium',
    label: 'Âmbar',
    chemical: 'Sódio (Na)',
    swatchCss: '#ff8a24',
    rgb: { r: 1.0, g: 0.42, b: 0.06 },
  },
  {
    id: 'violet',
    label: 'Violeta',
    chemical: 'Sr + Cu',
    swatchCss: '#bd52ff',
    rgb: { r: 0.68, g: 0.16, b: 1.0 },
  },
  {
    id: 'silver',
    label: 'Prata',
    chemical: 'Magnésio (Mg)',
    swatchCss: '#e8f3ff',
    rgb: { r: 0.9, g: 0.95, b: 1.0 },
  },
  {
    id: 'multicolor',
    label: 'Show Multi',
    chemical: 'Mistura pirotécnica',
    swatchCss:
      'linear-gradient(135deg, #ff3250 0%, #ffd24c 33%, #2eff78 66%, #3494ff 100%)',
  },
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
  const j = () => (Math.random() * 2 - 1) * amount;
  return {
    r: Math.min(1.0, Math.max(0.03, base.r + j())),
    g: Math.min(1.0, Math.max(0.03, base.g + j())),
    b: Math.min(1.0, Math.max(0.03, base.b + j())),
  };
}

export function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function pickVivid(): RGB {
  return pick(VIVID_CHEMICALS);
}

export function resolveShellColors(
  type: FireworkTypeId,
  palette: ColorPaletteId
): { primary: RGB; secondary: RGB } {
  if (palette === 'multicolor') {
    const a = pick(VIVID_CHEMICALS);
    return { primary: a, secondary: getComplementary(a) };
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
