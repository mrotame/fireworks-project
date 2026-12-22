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
  | 'kamuro'
  | 'falling-leaves'
  | 'ring'
  | 'heart'
  | 'saturn'
  | 'multibreak'
  | 'timerain'
  | 'mine';

export type AscentStyle =
  | 'standard'
  | 'thick-gold'
  | 'silver-fine'
  | 'crackling-tail'
  | 'whistle'
  | 'none';

export type ColorPaletteId =
  | 'authentic'
  | 'gold'
  | 'strontium'
  | 'barium'
  | 'copper'
  | 'sodium'
  | 'violet'
  | 'silver'
  | 'multicolor'
  | 'random'
  | 'custom';

export type ThermalCurveId =
  | 0 // Pure chemical color (no thermal drift)
  | 1 // Charcoal / Kamuro blackbody (white-hot -> gold -> amber -> ember)
  | 2 // Titanium silver-gold
  | 3 // Brocade champagne-amber
  | 4 // Complementary chemical shift (used by Peony shiftTips)
  | 5 // Warm gold tail / Chrysanthemum ember fade
  | 6 // Cool silver fade
  | 7; // Dragon-egg / Crackle flash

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
  ascentStyle: AscentStyle;
  boomWeight: number; // 0.7 - 1.4 audio & flash scale
}

export interface ColorOption {
  id: ColorPaletteId;
  label: string;
  chemical: string;
  swatchCss: string;
  rgb?: RGB;
}

export interface FireworkAudioEvents {
  onLaunch(
    pan: number,
    style: AscentStyle,
    flightTimeSec?: number,
    dist3D?: number
  ): void;
  onBurst(
    pan: number,
    dist3D: number,
    weight: number,
    type: FireworkTypeId
  ): void;
  onCrossetteSnap(pan: number, dist3D?: number): void;
  onCracklePop(pan: number, dist3D?: number): void;
  onSalute(pan: number, dist3D: number, weight: number): void;
  onMineLaunch?(pan: number, dist3D: number, weight?: number): void;
}

export interface EngineStats {
  rockets: number;
  sparks: number;
  gpuSparks: number;
  ribbons: number;
  stateless: number;
  smoke: number;
  lodScale: number;
  emaDtMs: number;
  mode: 'cpu' | 'gpu-tf';
}

export interface LODState {
  emaDt: number;
  scale: number; // [LOD_MIN_SCALE, 1.0]
  sparkFillRatio: number;
}

export type {
  AppMode,
  BurstPeak,
  CameraPose,
  CameraViewMode,
  CueTimingProfile,
  LaunchDepthLandmark,
  LaunchDepthSource,
  LayerLaunchDepthMode,
  PlaybackState,
  ProjectLaunchDepthMode,
  ResolvedCameraView,
  ResolvedCueTiming,
  ResolvedLayerLaunchDepth,
  ResolvedProjectLaunchDepth,
  ScenarioDefinition,
  ScenarioId,
  ShowCue,
  ShowLayer,
  ShowProject,
  ShowSettings,
  ShowTrack,
  TimelineViewState,
} from './show/ShowTypes';
