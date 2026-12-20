export type FireworkTypeId =
  | 'peony'
  | 'chrysanthemum'
  | 'willow'
  | 'brocade'
  | 'palm'
  | 'crossette'
  | 'pistil'
  | 'strobe'
  | 'crackling'
  | 'kamuro';

export type ColorPaletteId =
  | 'authentic'
  | 'gold'
  | 'strontium'
  | 'barium'
  | 'copper'
  | 'sodium'
  | 'violet'
  | 'silver'
  | 'multicolor';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface FireworkPreset {
  id: FireworkTypeId;
  name: string;
  ptName: string;
  tagline: string;
  shortcut: string;
  accentHex: string;
  ascentStyle: 'standard' | 'thick-gold' | 'silver-fine' | 'crackling-tail';
  boomWeight: number; // 0.7 - 1.4 audio & flash scale
}

export interface ColorOption {
  id: ColorPaletteId;
  label: string;
  chemical: string;
  swatchCss: string;
  rgb?: RGB;
}
