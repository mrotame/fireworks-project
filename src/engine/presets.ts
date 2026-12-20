import { ColorOption, ColorPaletteId, FireworkPreset, RGB } from '../types';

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
  if (rgb.r > 0.8 && rgb.g > 0.6 && rgb.b < 0.45) {
    return { r: 0.2, g: 0.58, b: 1.0 }; // Gold/Amber -> Sapphire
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
