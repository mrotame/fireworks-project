import {
  AscentStyle,
  ColorOption,
  ColorPaletteId,
  FireworkPreset,
  FireworkTypeId,
  RGB,
} from '../types';
import {
  CAMERA_LIMITS,
  CameraPose,
  DEFAULT_CAMERA_POSE,
} from './CameraState';
import {
  LAUNCH_DEPTH_LANDMARKS,
  LAUNCH_DEPTH_LIMITS,
  LaunchDepthLandmark,
} from './LaunchDepth';
import { SCENARIO_CATALOG, ScenarioDefinition } from './ScenarioCatalog';
import { AUDIO_FORMAT_ORDER, SHOW_LIMITS } from './ShowTypes';

export type FireworkRole =
  | 'opener'
  | 'rhythm'
  | 'mid'
  | 'accent'
  | 'slow-motion'
  | 'finale'
  | 'ground';

export interface PostBurstSpec {
  afterglowSec: number;
  secondaryPeaks: ReadonlyArray<{ delaySec: number; amplitude: number }>;
}

export interface FireworkCatalogEntry {
  id: FireworkTypeId;
  name: string;
  ptName: string;
  tagline: string;
  shortcut: string;
  accentHex: string;
  ascentStyle: AscentStyle;
  hasAscent: boolean;
  boomWeight: number;
  defaultAscentSec: {
    lowSky: number;
    midSky: number;
    highSky: number;
  };
  defaultAfterglowSec: number;
  defaultTotalDurationSec: number;
  recommendedRoles: readonly FireworkRole[];
  artisticNotes: string;
}

export interface ColorCatalogEntry {
  id: ColorPaletteId;
  label: string;
  chemical: string;
  swatchCss: string;
  rgb?: RGB;
}

export interface PyroLabCatalog {
  fireworks: readonly FireworkCatalogEntry[];
  colors: readonly ColorCatalogEntry[];
  scenarios: readonly ScenarioDefinition[];
  limits: {
    minDurationSec: number;
    maxDurationSec: number;
    defaultDurationSec: number;
    minLayers: number;
    minTracksPerLayer: number;
    xRange: { min: number; max: number };
    yRange: { min: number; max: number };
    ascentRange: { min: number; max: number };
    afterglowRange: { min: number; max: number };
    totalCueDurationRange: { min: number; max: number };
    maxTitleLen: number;
    maxLayerNameLen: number;
    maxTrackNameLen: number;
    minSeed: number;
    maxSeed: number;
    launchX: { min: number; max: number; autoSpread: number };
    launchAngleDeg: {
      min: number;
      max: number;
      zeroMeaning: string;
      autoMaxAbsDeg: number;
    };
    swayIntensity: {
      min: number;
      max: number;
      zeroMeaning: string;
      autoRange: readonly [number, number];
    };
    camera: {
      defaultPose: CameraPose;
      x: { min: number; max: number };
      y: { min: number; max: number; surfaceClearance: number };
      z: { min: number; max: number };
      yawDeg: { min: number; max: number; zeroMeaning: string };
      pitchDeg: { min: number; max: number; zeroMeaning: string };
    };
    launchDepthCm: {
      min: number;
      max: number;
      unit: 'cm';
      scaleRatio: string;
      defaultsByScenario: Record<'black' | 'night-beach', number>;
      landmarks: readonly LaunchDepthLandmark[];
    };
    /** Feature 015 — project/layer burst (detonation) depth range, same cm scale as launch. */
    burstDepthRange: {
      min: number;
      max: number;
      step: number;
      note: string;
    };
    /** Feature 015 — per-firework manual explosion scale (percent). */
    explosionScaleRange: {
      min: number;
      max: number;
      default: number;
    };
  };
  /** Feature 016 — audio stash allowlist, block limits and name-conflict policies (manage_audio parity). */
  audio: {
    formats: readonly string[];
    extraExtensions: readonly string[];
    minBlockSec: number;
    conflictPolicies: readonly ('copy' | 'replace' | 'reject')[];
  };
  coordinateGuide: {
    x: string;
    y: string;
    zones: {
      left: { xMin: number; xMax: number };
      center: { xMin: number; xMax: number };
      right: { xMin: number; xMax: number };
      highSky: { yMin: number; yMax: number };
      midSky: { yMin: number; yMax: number };
      lowSky: { yMin: number; yMax: number };
    };
  };
  compositionGuidelines: readonly string[];
}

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
    id: 'random',
    label: 'Aleatório',
    chemical: 'Espectro completo aleatório',
    swatchCss: '#ffffff',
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
  {
    id: 'custom',
    label: 'Cor livre',
    chemical: 'Seletor de cor personalizada',
    swatchCss: SHOW_LIMITS.DEFAULT_CUSTOM_COLOR_HEX,
  },
];

export const POST_BURST_SPECS: Record<FireworkTypeId, PostBurstSpec> = {
  peony: { afterglowSec: 2.1, secondaryPeaks: [] },
  chrysanthemum: { afterglowSec: 2.9, secondaryPeaks: [] },
  willow: { afterglowSec: 4.5, secondaryPeaks: [] },
  brocade: {
    afterglowSec: 3.8,
    secondaryPeaks: [{ delaySec: 0.42, amplitude: 0.48 }],
  },
  palm: { afterglowSec: 3.5, secondaryPeaks: [] },
  crossette: {
    afterglowSec: 2.5,
    secondaryPeaks: [{ delaySec: 0.85, amplitude: 0.82 }],
  },
  pistil: {
    afterglowSec: 2.4,
    secondaryPeaks: [{ delaySec: 0.09, amplitude: 0.72 }],
  },
  strobe: {
    afterglowSec: 3.6,
    secondaryPeaks: [
      { delaySec: 0.85, amplitude: 0.38 },
      { delaySec: 1.55, amplitude: 0.34 },
      { delaySec: 2.25, amplitude: 0.28 },
    ],
  },
  crackling: {
    afterglowSec: 2.5,
    secondaryPeaks: [
      { delaySec: 0.78, amplitude: 0.64 },
      { delaySec: 1.08, amplitude: 0.76 },
      { delaySec: 1.38, amplitude: 0.58 },
    ],
  },
  kamuro: {
    afterglowSec: 4.4,
    secondaryPeaks: [{ delaySec: 0.5, amplitude: 0.44 }],
  },
  'falling-leaves': { afterglowSec: 4.2, secondaryPeaks: [] },
  ring: { afterglowSec: 2.2, secondaryPeaks: [] },
  heart: { afterglowSec: 2.4, secondaryPeaks: [] },
  saturn: { afterglowSec: 2.8, secondaryPeaks: [] },
  multibreak: {
    afterglowSec: 3.8,
    secondaryPeaks: [
      { delaySec: 0.58, amplitude: 0.86 },
      { delaySec: 1.16, amplitude: 1.0 },
    ],
  },
  timerain: {
    afterglowSec: 3.7,
    secondaryPeaks: [
      { delaySec: 1.2, amplitude: 0.58 },
      { delaySec: 1.72, amplitude: 0.7 },
      { delaySec: 2.22, amplitude: 0.52 },
    ],
  },
  mine: {
    afterglowSec: 2.5,
    secondaryPeaks: [{ delaySec: 0.26, amplitude: 0.72 }],
  },
};

const ARTISTIC_META: Record<
  FireworkTypeId,
  { roles: readonly FireworkRole[]; notes: string }
> = {
  peony: {
    roles: ['rhythm', 'mid', 'opener'],
    notes:
      'Esfera limpa sem rastro longo; ótima para marcações rítmicas rápidas, ondas coloridas e contrastes nítidos.',
  },
  chrysanthemum: {
    roles: ['mid', 'finale', 'opener'],
    notes:
      'Esfera ampla com caudas luminosas; excelente preenchimento de céu médio/alto e transição para clímax.',
  },
  willow: {
    roles: ['slow-motion', 'mid', 'finale'],
    notes:
      'Arcos dourados lentos de carvão que caem suavemente; brilha em atos calmos, câmera lenta (afterglow 6–10s) e sobre água.',
  },
  brocade: {
    roles: ['finale', 'mid', 'slow-motion'],
    notes:
      'Cúpula densa de ouro champanhe cintilante; assinatura clássica de clímax e gran finale.',
  },
  palm: {
    roles: ['opener', 'accent', 'mid'],
    notes:
      'Subida grossa dourada e 10 ramos espessos de alto impacto visual; ótima em pares simétricos e aberturas marcantes.',
  },
  crossette: {
    roles: ['rhythm', 'accent', 'mid'],
    notes:
      'Cometas que se partem em cruzes (+) com estalo secundário; excelente para dinamismo e textura geométrica.',
  },
  pistil: {
    roles: ['mid', 'accent', 'opener'],
    notes:
      'Dupla esfera concêntrica em duas cores complementares; ótimo ponto focal central ou em pares.',
  },
  strobe: {
    roles: ['slow-motion', 'mid', 'accent'],
    notes:
      'Nuvem flutuante piscante de magnésio; cria atmosfera etérea e contraste cintilante sobre efeitos dourados.',
  },
  crackling: {
    roles: ['rhythm', 'finale', 'accent'],
    notes:
      'Estalos intensos assíncronos (dragon eggs); aumenta drasticamente a energia sonora em acelerações e finais.',
  },
  kamuro: {
    roles: ['finale', 'slow-motion'],
    notes:
      'Cúpula japonesa ultra-densa (280 estrelas) de fios de ouro-prata; ideal para coroamento de gran finale no céu alto.',
  },
  'falling-leaves': {
    roles: ['slow-motion', 'mid'],
    notes:
      'Brasas multicoloridas leves que oscilam descendo devagar; cria respiros poéticos entre atos intensos.',
  },
  ring: {
    roles: ['accent', 'rhythm', 'opener'],
    notes:
      'Aro circular frontal limpo; ótima leitura visual em ondas horizontais e acentos espaciais.',
  },
  heart: {
    roles: ['accent', 'mid'],
    notes:
      'Silhueta de coração nítida voltada para o público; posicione no céu alto/médio com espaço livre ao redor.',
  },
  saturn: {
    roles: ['accent', 'mid'],
    notes:
      'Anel inclinado com núcleo azul complementar; ótimo destaque solo ou em dupla simétrica.',
  },
  multibreak: {
    roles: ['accent', 'finale', 'mid'],
    notes:
      '2–3 quebras verticais em sequência com salute final; funciona como minisseção dramática por si só.',
  },
  timerain: {
    roles: ['rhythm', 'finale', 'mid'],
    notes:
      'Subida com apito característico seguida por cortina dourada com estalos retardados; excelente ponte pré-finale.',
  },
  mine: {
    roles: ['ground', 'opener', 'rhythm', 'finale'],
    notes:
      'Disparo instantâneo a partir da base (sem fase de subida; customAscentSec não permitido). Excelente para aberturas em leque, ondas rápidas no horizonte e base de gran finale.',
  },
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Pure analytical ballistic flight time estimation shared by RocketSystem,
 * FireworkTiming, and the Node.js MCP server (zero Three.js dependency).
 */
export function estimateRocketFlightTime(height: number): number {
  return clamp(0.55 + Math.sqrt(Math.max(height, 8)) * 0.088, 0.62, 1.32);
}

export function estimateAscentForNormalizedY(
  ascentStyle: AscentStyle,
  normalizedY: number
): number {
  if (ascentStyle === 'none') return 0;
  const ny = clamp(normalizedY, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y);
  const approxHeight = 10 + (1 - ny) * 44;
  return round2(estimateRocketFlightTime(approxHeight));
}

let cachedCatalog: PyroLabCatalog | null = null;

export function getPyroLabCatalog(): PyroLabCatalog {
  if (cachedCatalog) return cachedCatalog;

  const fireworks: FireworkCatalogEntry[] = FIREWORK_PRESETS.map((preset) => {
    const hasAscent = preset.ascentStyle !== 'none';
    const lowSky = estimateAscentForNormalizedY(preset.ascentStyle, 0.68);
    const midSky = estimateAscentForNormalizedY(preset.ascentStyle, 0.28);
    const highSky = estimateAscentForNormalizedY(preset.ascentStyle, 0.12);
    const defaultAfterglowSec = POST_BURST_SPECS[preset.id].afterglowSec;
    const defaultTotalDurationSec = round2(midSky + defaultAfterglowSec);
    const meta = ARTISTIC_META[preset.id];

    return {
      id: preset.id,
      name: preset.name,
      ptName: preset.ptName,
      tagline: preset.tagline,
      shortcut: preset.shortcut,
      accentHex: preset.accentHex,
      ascentStyle: preset.ascentStyle,
      hasAscent,
      boomWeight: preset.boomWeight,
      defaultAscentSec: { lowSky, midSky, highSky },
      defaultAfterglowSec,
      defaultTotalDurationSec,
      recommendedRoles: meta.roles,
      artisticNotes: meta.notes,
    };
  });

  const colors: ColorCatalogEntry[] = COLOR_OPTIONS.map((c) => ({
    id: c.id,
    label: c.label,
    chemical: c.chemical,
    swatchCss: c.swatchCss,
    ...(c.rgb ? { rgb: { ...c.rgb } } : {}),
  }));

  cachedCatalog = {
    fireworks,
    colors,
    scenarios: SCENARIO_CATALOG.map((s) => ({ ...s })),
    limits: {
      minDurationSec: SHOW_LIMITS.MIN_DURATION_SEC,
      maxDurationSec: SHOW_LIMITS.MAX_DURATION_SEC,
      defaultDurationSec: SHOW_LIMITS.DEFAULT_DURATION_SEC,
      minLayers: SHOW_LIMITS.MIN_LAYERS,
      minTracksPerLayer: SHOW_LIMITS.MIN_TRACKS_PER_LAYER,
      xRange: { min: SHOW_LIMITS.MIN_NORM_X, max: SHOW_LIMITS.MAX_NORM_X },
      yRange: { min: SHOW_LIMITS.MIN_NORM_Y, max: SHOW_LIMITS.MAX_NORM_Y },
      ascentRange: {
        min: SHOW_LIMITS.MIN_ASCENT_SEC,
        max: SHOW_LIMITS.MAX_ASCENT_SEC,
      },
      afterglowRange: {
        min: SHOW_LIMITS.MIN_AFTERGLOW_SEC,
        max: SHOW_LIMITS.MAX_AFTERGLOW_SEC,
      },
      totalCueDurationRange: {
        min: SHOW_LIMITS.MIN_CUE_DURATION_SEC,
        max: SHOW_LIMITS.MAX_CUE_DURATION_SEC,
      },
      maxTitleLen: SHOW_LIMITS.MAX_TITLE_LEN,
      maxLayerNameLen: SHOW_LIMITS.MAX_LAYER_NAME_LEN,
      maxTrackNameLen: SHOW_LIMITS.MAX_TRACK_NAME_LEN,
      minSeed: SHOW_LIMITS.MIN_SEED,
      maxSeed: SHOW_LIMITS.MAX_SEED,
      launchX: {
        min: SHOW_LIMITS.MIN_LAUNCH_X,
        max: SHOW_LIMITS.MAX_LAUNCH_X,
        autoSpread: SHOW_LIMITS.AUTO_LAUNCH_X_SPREAD,
      },
      launchAngleDeg: {
        min: SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG,
        max: SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG,
        zeroMeaning: 'vertical upward',
        autoMaxAbsDeg: SHOW_LIMITS.AUTO_LAUNCH_ANGLE_MAX_DEG,
      },
      swayIntensity: {
        min: SHOW_LIMITS.MIN_SWAY_INTENSITY,
        max: SHOW_LIMITS.MAX_SWAY_INTENSITY,
        zeroMeaning: 'completely straight (0%)',
        autoRange: [
          SHOW_LIMITS.AUTO_SWAY_MIN,
          SHOW_LIMITS.AUTO_SWAY_MAX,
        ],
      },
      camera: {
        defaultPose: { ...DEFAULT_CAMERA_POSE },
        x: { min: CAMERA_LIMITS.MIN_X, max: CAMERA_LIMITS.MAX_X },
        y: {
          min: CAMERA_LIMITS.MIN_Y,
          max: CAMERA_LIMITS.MAX_Y,
          surfaceClearance: CAMERA_LIMITS.SURFACE_CLEARANCE,
        },
        z: { min: CAMERA_LIMITS.MIN_Z, max: CAMERA_LIMITS.MAX_Z },
        yawDeg: {
          min: CAMERA_LIMITS.MIN_YAW_DEG,
          max: CAMERA_LIMITS.MAX_YAW_DEG,
          zeroMeaning:
            '0° olha de frente para o mar/palco (-Z), +90° direita, -90° esquerda, ±180° costas',
        },
        pitchDeg: {
          min: CAMERA_LIMITS.MIN_PITCH_DEG,
          max: CAMERA_LIMITS.MAX_PITCH_DEG,
          zeroMeaning: '0° horizontal; positivo olha para cima, negativo olha para baixo',
        },
      },
      launchDepthCm: {
        min: LAUNCH_DEPTH_LIMITS.MIN_CM,
        max: LAUNCH_DEPTH_LIMITS.MAX_CM,
        unit: 'cm',
        scaleRatio: '1:10 (1 cm configurado = 10 cm no cenário 3D)',
        defaultsByScenario: {
          black: LAUNCH_DEPTH_LIMITS.DEFAULT_BLACK_CM,
          'night-beach': LAUNCH_DEPTH_LIMITS.DEFAULT_NIGHT_BEACH_CM,
        },
        landmarks: LAUNCH_DEPTH_LANDMARKS.map((lm) => ({ ...lm })),
      },
      burstDepthRange: {
        min: LAUNCH_DEPTH_LIMITS.MIN_CM,
        max: LAUNCH_DEPTH_LIMITS.MAX_CM,
        step: LAUNCH_DEPTH_LIMITS.STEP_CM,
        note: 'Escala 1:10 em cm; modo automático = explosão no plano de partida efetivo',
      },
      explosionScaleRange: {
        min: SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT,
        max: SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT,
        default: SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT,
      },
    },
    audio: {
      formats: [...AUDIO_FORMAT_ORDER],
      // Extension aliases accepted on import beyond the canonical format ids
      // (Q10): `.opus` maps to ogg, `.aac` maps to m4a — same allowlist as the UI stash.
      extraExtensions: ['.opus', '.aac'],
      minBlockSec: SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC,
      conflictPolicies: ['copy', 'replace', 'reject'],
    },
    coordinateGuide: {
      x: '0.04 (extrema esquerda) → 0.50 (centro do céu) → 0.96 (extrema direita)',
      y: '0.06 (topo mais alto do céu) → 0.28 (altura clássica de explosão) → 0.82 (baixo / próximo ao horizonte)',
      zones: {
        left: { xMin: 0.08, xMax: 0.36 },
        center: { xMin: 0.36, xMax: 0.64 },
        right: { xMin: 0.64, xMax: 0.92 },
        highSky: { yMin: 0.10, yMax: 0.22 },
        midSky: { yMin: 0.22, yMax: 0.42 },
        lowSky: { yMin: 0.42, yMax: 0.72 },
      },
    },
    compositionGuidelines: [
      'Organize o espetáculo em camadas temáticas claras (ex.: "Abertura", "Ato Calmo", "Aceleração", "Gran Finale").',
      'Use burstTime em add_cues ou syncByBurstTime em compose_choreography quando quiser que várias bombas estourem exatamente no mesmo instante.',
      'Sincronia piromusical (definição canônica): um fogo sincronizado com a música significa o SOM da explosão acontecendo junto com o momento exato da batida no Play Show. Como há ~116 ms entre burstTime e o pico sonoro no Play Show (100 ms de ACOUSTIC_MAX_DELAY em camadas distantes + ~8 ms da quantização 60 Hz + ~8 ms de ataque, coincidindo com a abertura visual plena), para cravar o som da explosão em uma batida t_beat posicione burstTime = t_beat - 0.116s (em camadas muito próximas < 98 m, compense apenas computeDelay(dist) + 0.016s).',
      'Mine (Mina de Solo) dispara instantaneamente da base (hasAscent = false); nunca informe customAscentSec > 0 para mine.',
      'Equilibre o céu entre esquerda, centro e direita e varie alturas (y alto para kamuro/brocade, médio para peony/heart, baixo/solo para mines).',
      'Para efeito dramático em câmera lenta, aumente customAfterglowSec (ex.: 6s–10s em willow, kamuro ou falling-leaves) e opcionalmente customAscentSec (ex.: 2.0s–3.5s).',
      'Antes de finalizar, execute diagnose_show para detectar lacunas longas, acúmulo espacial, desequilíbrio horizontal ou camadas ocultas com fogos.',
      'Para trajetórias coreografadas em foguetes (leques, arcos curvos, disparos retos), informe launchX (0.04..0.96), launchAngleDeg (-60..60, onde 0 = vertical para cima) e swayIntensity (0 = totalmente reto até 1 = balanço máximo). Omitir mantém automático pela seed; em update_cues use null para voltar à seed.',
      'Use update_show_settings ou create_show com scenario ("black" ou "night-beach") e camera ({ x, y, z, yawDeg, pitchDeg } ou null para redefinir) para escolher o cenário 3D e o enquadramento do palco.',
      'Defina a profundidade da linha de disparo em centímetros na escala 1:10 (250..100000 cm, onde 1 cm = 10 cm no cenário 3D): use launchDepthCm em create_show/update_show_settings para o projeto (null volta ao automático: 660 cm em "black", 1500 cm sobre o mar em "night-beach") e manage_layer (action="set_launch_depth") ou layerLaunchDepthCm em compose_choreography para camadas em planos distintos (ex.: minas a 920 cm na beira-mar, atos principais a 5000 cm ou finale a 35000–60000 cm surgindo de trás da curvatura do horizonte).',
      'Separe partida e explosão: burstDepthCm em create_show/update_show_settings (projeto; null volta ao automático = explosão no plano de partida efetivo) e manage_layer action="set_burst_depth" definem a profundidade de detonação por projeto/camada na mesma escala 1:10 (250..100000 cm); o foguete voa em 3D entre os dois planos dentro do tempo de subida já definido.',
      'Ajuste o tamanho da explosão por fogo com explosionScalePct em add_cues/update_cues (inteiro 25..400, padrão 100; null volta ao automático) — afeta apenas a detonação, nunca a subida ou o áudio.',
    ],
  };

  return cachedCatalog;
}
