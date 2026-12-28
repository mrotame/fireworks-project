import { ColorPaletteId, FireworkTypeId } from '../types';
import { CameraPose } from './CameraState';
import { ScenarioId } from './ScenarioCatalog';
import { DEFAULT_CUSTOM_COLOR_HEX, SEED_MAX, SEED_MIN } from './SeededRandom';

export type { CameraPose, CameraViewMode, ResolvedCameraView } from './CameraState';
export type {
  LaunchDepthLandmark,
  LaunchDepthSource,
  LayerLaunchDepthMode,
  ProjectLaunchDepthMode,
  ResolvedLayerLaunchDepth,
  ResolvedProjectLaunchDepth,
} from './LaunchDepth';
export type { ScenarioDefinition, ScenarioId } from './ScenarioCatalog';

export type AppMode = 'builder' | 'sandbox' | 'play-show';

/** Layer category: fireworks (default) or music/audio track layers. Immutable after creation (FR-002). */
export type LayerKind = 'fireworks' | 'audio';

/** Allowed audio import formats (v1 allowlist — clarify Q10). */
export type AudioFormatId = 'mp3' | 'wav' | 'ogg' | 'm4a' | 'flac';

/** Stable enum order for binary .fw v8 encoding/decoding (0=mp3..4=flac) */
export const AUDIO_FORMAT_ORDER: readonly AudioFormatId[] = [
  'mp3',
  'wav',
  'ogg',
  'm4a',
  'flac',
];

/** Default effective layer kind when `ShowLayer.kind` is absent (legacy .fw v1–v7). */
export const DEFAULT_LAYER_KIND: LayerKind = 'fireworks';

export type PlaybackState =
  | 'stopped'
  | 'playing'
  | 'paused'
  | 'waiting-clear'
  | 'finished-dark'
  | 'waiting-loop-delay';

export interface ShowSettings {
  waterEnabled: boolean;
  loopShow: boolean;
  muted: boolean;
  scenario: ScenarioId;
  /** Optional custom 3D camera pose; undefined = default frontal framing */
  camera?: CameraPose;
  /** Optional custom project launch depth in cm (1:10 scale, 250..100000); undefined = automatic per scenario */
  launchDepthCm?: number;
  /** Optional default project burst (detonation) depth in cm (1:10 scale, 250..100000); undefined = automatic (burst on the effective launch plane) — feature 015 */
  burstDepthCm?: number;
  /** When true, playback suppresses ALL ascent presentation effects (rocket body/trail sparks, launch smoke, surface launch flash, ascending rocket dynamic light); simulation and detonation stay intact — feature 019 */
  hideAscentVisuals?: boolean;
  /** When true, launches emit no mortar/whistle ascent audio (`audio.onLaunch`); bursts and the Mine continuous jet remain untouched — feature 019 */
  muteLaunchAudio?: boolean;
  /** When true, firework explosion audio (burst, salute, mine detonation, crossette snap, crackle pop) is muted; ascent audio and music tracks remain untouched */
  muteBurstAudio?: boolean;
  /** Master volume level in integer percent [0, 100]; undefined = 100 (classic behavior). Muted remains an orthogonal gate — feature 021 */
  volumePct?: number;
  /** Stacked firework illumination gain on beach/water in integer percent [0, 100]; undefined = 75 (-25% excess sum over single strongest light) — .fw v13 */
  lightStackPct?: number;
  /** Optional per-project visual grade for ascending rockets [0..200%]; undefined = default (35/60/40) — .fw v13 */
  rocketGrade?: VisualGradeSettings;
  /** Optional per-project visual grade for bursts & effects [0..200%]; undefined = default (120/40/120) — .fw v13 */
  fireworkGrade?: VisualGradeSettings;
  /** Optional show start offset in seconds (millisecond precision, [-3600, 3600]). Negative delays the show start (e.g. -20.5 waits 20s 500ms); positive advances into the show (e.g. 20 starts at 20s); undefined or 0 = no offset — .fw v14 */
  showOffsetSec?: number;
}

export interface VisualGradeSettings {
  brightnessPct: number;
  contrastPct: number;
  saturationPct: number;
}

export interface ShowLayer {
  id: string;
  name: string;
  /** Layer category; absent = 'fireworks' (legacy projects). Immutable after creation (FR-002). */
  kind?: LayerKind;
  /** Visual collapse state in timeline UI (does NOT affect playback) */
  collapsed: boolean;
  /** Visibility/active toggle (when false, cues do not fire and sky markers stay hidden) */
  visible: boolean;
  /** Optional per-layer launch depth override in cm (1:10 scale, 250..100000); undefined = inherit from project. Ignored for audio layers (FR-013). */
  launchDepthCm?: number;
  /** Optional per-layer burst (detonation) depth override in cm (1:10 scale, 250..100000); undefined = inherit from project. Ignored for audio layers — feature 015. */
  burstDepthCm?: number;
  /** When true, ascent presentation of this layer's rockets is hidden (body/trail/flash/light); false = explicit local override vs. the project decision; absent = inherit — feature 023. Ignored for audio layers. */
  hideAscentVisuals?: boolean;
  /** When true, launches of this layer's rockets emit no mortar/whistle ascent audio; false = explicit local override; absent = inherit — feature 023. Ignored for audio layers. */
  muteLaunchAudio?: boolean;
}

/** Audio stash item metadata; binary content lives OUTSIDE the project in a parallel non-undo registry keyed by `blobId` (R2). */
export interface AudioAsset {
  /** Unique project-wide id, format `audio-N` */
  id: string;
  /** Original file name — import identity (Q9); <= SHOW_LIMITS.MAX_AUDIO_NAME_LEN */
  name: string;
  /** Format code within the v1 allowlist */
  format: AudioFormatId;
  /** Decoded duration in seconds (> 0, finite; never estimated) */
  durationSec: number;
  /** Immutable key in the parallel `Map<blobId, Uint8Array>` registry */
  blobId: string;
}

/** Audio timeline block; parallels ShowCue but carries NO fireworks-only fields. */
export interface AudioCue {
  /** Unique project-wide id, format `acue-N` */
  id: string;
  /** Must reference a track of an audio-kind layer (FR-012) */
  trackId: string;
  /** Must reference an existing asset in the stash */
  assetId: string;
  /** Block start on the global timeline axis in seconds (>= 0) */
  startTime: number;
  /** Trimmed segment start in asset-local seconds, in [0, durationSec] */
  trimStartSec: number;
  /** Trimmed segment end in asset-local seconds, in [trimStartSec + MIN_AUDIO_BLOCK_SEC, durationSec] (FR-009) */
  trimEndSec: number;
}

export interface ShowTrack {
  id: string;
  layerId: string;
  name: string;
}

export interface ShowCue {
  id: string;
  trackId: string;
  type: FireworkTypeId;
  colorPalette: ColorPaletteId;
  /** Required lowercase #rrggbb hex when colorPalette === 'custom'; omitted otherwise */
  customColorHex?: string;
  /** Deterministic integer seed in [SHOW_LIMITS.MIN_SEED, SHOW_LIMITS.MAX_SEED] */
  seed: number;
  startTime: number;
  /** Normalized sky X coordinate in [0.04, 0.96] (0 = left, 1 = right) */
  x: number;
  /** Normalized sky Y coordinate in [0.06, 0.82] (0 = top, 1 = bottom) */
  y: number;
  /** Optional custom rocket ascent duration in seconds (0 for mine, [0.25, 29.65] for rockets) */
  customAscentSec?: number;
  /** Optional custom post-burst afterglow duration in seconds ([0.35, 30.0]) */
  customAfterglowSec?: number;
  /** Optional fixed horizontal launch origin on the ground line in [0.04, 0.96]; undefined = automatic from seed */
  launchX?: number;
  /** Optional fixed departure angle in degrees from vertical in [-60, +60] (0 = straight up); undefined = automatic from seed */
  launchAngleDeg?: number;
  /** Optional fixed lateral sway intensity in [0, 1] (0 = completely straight, 1 = max sway); undefined = automatic from seed */
  swayIntensity?: number;
  /** Optional explosion scale factor in percent [SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT..MAX_EXPLOSION_SCALE_PCT]; undefined = 100%. Applies only to the detonation (never ascent/trail/mouth flash/audio) — feature 015 */
  explosionScalePct?: number;
  /** When true, this rocket's ascent presentation is hidden; false = explicit local override vs. layer/project decision; absent = inherit — feature 023. No simulation effect for `mine`. */
  hideAscentVisuals?: boolean;
  /** When true, this launch emits no mortar/whistle ascent audio; false = explicit local override; absent = inherit — feature 023. No effect for `mine` (continuous jet untouched). */
  muteLaunchAudio?: boolean;
}

export interface TimelineViewState {
  playheadSec: number;
  zoomPxPerSec: number;
  snapEnabled: boolean;
  /** Selected cue ids in stable order; last element = primary selection; empty = no selection (FR-013). */
  selectedCueIds: string[];
  /** Active layer tab id; undefined/unknown falls back to the first canonical layer; never part of undo (R2/FR-024). */
  activeLayerId?: string;
  timelineHeightPx: number;
}

export interface ShowProject {
  title: string;
  createdAt: string;
  updatedAt: string;
  durationSec: number;
  settings: ShowSettings;
  layers: ShowLayer[];
  tracks: ShowTrack[];
  cues: ShowCue[];
  /** Shared audio stash metadata (single project-wide stash — FR-008); empty/absent = no audio */
  audioAssets?: AudioAsset[];
  /** Audio timeline blocks, parallel to `cues`; stable canonical order for serialize/undo */
  audioCues?: AudioCue[];
  view: TimelineViewState;
}

export interface BurstPeak {
  offsetSec: number;
  amplitude: number;
}

export interface CueTimingProfile {
  ascentSec: number;
  totalDurationSec: number;
  burstPeaks: BurstPeak[];
  waveform: Float32Array;
}

export interface ResolvedCueTiming {
  hasAscent: boolean;
  ascentSec: number;
  defaultAscentSec: number;
  afterglowSec: number;
  defaultAfterglowSec: number;
  totalDurationSec: number;
  defaultTotalDurationSec: number;
  particleTimeScale: number;
  isCustomized: boolean;
}

/** Stable enum order for binary .fw encoding/decoding */
export const FIREWORK_TYPE_ORDER: readonly FireworkTypeId[] = [
  'peony',
  'chrysanthemum',
  'willow',
  'brocade',
  'palm',
  'crossette',
  'pistil',
  'strobe',
  'crackling',
  'kamuro',
  'falling-leaves',
  'ring',
  'heart',
  'saturn',
  'multibreak',
  'timerain',
  'mine',
];

/** Stable enum order for binary .fw encoding/decoding */
export const COLOR_PALETTE_ORDER: readonly ColorPaletteId[] = [
  'authentic',
  'gold',
  'strontium',
  'barium',
  'copper',
  'sodium',
  'violet',
  'silver',
  'multicolor',
  'random',
  'custom',
];

/**
 * Precise description of WHAT changed in a ShowStore emission (feature 022 / FR-001..FR-003).
 * Consumers (UI panels) react only to the flags relevant to them, avoiding full rebuilds on
 * purely visual changes. Never persisted (.fw/.fwc), never part of UndoHistory or clipboard.
 */
export interface ShowChangeFlags {
  /** Authorial firework changes (cues, timings, seeds, trajectories, colors). */
  authorial: boolean;
  /** Structural changes (layers, tracks, order, load/reset, duration). */
  structure: boolean;
  /** Project settings changes (scenario, camera, water, volume, mute, loop, depths, ascent). */
  settings: boolean;
  /** Audio layer/asset/cue changes. */
  audio: boolean;
  /** Block selection change (`view.selectedCueIds`). */
  selection: boolean;
  /** Playhead position change (`view.playheadSec`). */
  playhead: boolean;
  /** Timeline zoom or snap change. */
  zoomOrSnap: boolean;
  /** Active layer tab change (`view.activeLayerId`). */
  activeLayer: boolean;
  /** Timeline dock height change (`view.timelineHeightPx`). */
  timelineHeight: boolean;
  /** Explicit flag for changes that require recomputing the burst heatmap (scope-dependent). */
  heatmap: boolean;
}

/** Safe default used whenever a mutator does not pass specific flags (structural/load/undo paths). */
export const ALL_SHOW_CHANGES: ShowChangeFlags = {
  authorial: true,
  structure: true,
  settings: true,
  audio: true,
  selection: true,
  playhead: true,
  zoomOrSnap: true,
  activeLayer: true,
  timelineHeight: true,
  heatmap: true,
};

/** No-op baseline for OR accumulation. */
export const NO_SHOW_CHANGES: ShowChangeFlags = {
  authorial: false,
  structure: false,
  settings: false,
  audio: false,
  selection: false,
  playhead: false,
  zoomOrSnap: false,
  activeLayer: false,
  timelineHeight: false,
  heatmap: false,
};

/** Logical OR merge of two flag sets (used inside `batch()` accumulation). */
export function mergeShowChangeFlags(
  a: ShowChangeFlags,
  b: ShowChangeFlags
): ShowChangeFlags {
  return {
    authorial: a.authorial || b.authorial,
    structure: a.structure || b.structure,
    settings: a.settings || b.settings,
    audio: a.audio || b.audio,
    selection: a.selection || b.selection,
    playhead: a.playhead || b.playhead,
    zoomOrSnap: a.zoomOrSnap || b.zoomOrSnap,
    activeLayer: a.activeLayer || b.activeLayer,
    timelineHeight: a.timelineHeight || b.timelineHeight,
    heatmap: a.heatmap || b.heatmap,
  };
}

export const SHOW_LIMITS = {
  MIN_DURATION_SEC: 5,
  MAX_DURATION_SEC: 3600,
  DEFAULT_DURATION_SEC: 30,
  MIN_LAYERS: 1,
  MAX_LAYERS_BINARY: 65535,
  MIN_TRACKS_PER_LAYER: 1,
  MIN_TRACKS: 1,
  MAX_TRACKS_BINARY: 65535,
  MAX_TITLE_LEN: 120,
  MAX_LAYER_NAME_LEN: 40,
  MAX_TRACK_NAME_LEN: 40,
  MAX_AUDIO_NAME_LEN: 120,
  MIN_AUDIO_BLOCK_SEC: 0.1,
  MIN_ZOOM_PX_PER_SEC: 16,
  MAX_ZOOM_PX_PER_SEC: 240,
  DEFAULT_ZOOM_PX_PER_SEC: 64,
  MIN_TIMELINE_HEIGHT_PX: 176,
  MAX_TIMELINE_HEIGHT_PX: 900,
  DEFAULT_TIMELINE_HEIGHT_PX: 256,
  MIN_NORM_X: 0.04,
  MAX_NORM_X: 0.96,
  MIN_NORM_Y: 0.06,
  MAX_NORM_Y: 0.82,
  MIN_LAUNCH_X: 0.04,
  MAX_LAUNCH_X: 0.96,
  MIN_LAUNCH_ANGLE_DEG: -60,
  MAX_LAUNCH_ANGLE_DEG: 60,
  MIN_SWAY_INTENSITY: 0,
  MAX_SWAY_INTENSITY: 1,
  AUTO_LAUNCH_X_SPREAD: 0.06,
  AUTO_LAUNCH_ANGLE_JITTER_DEG: 8,
  AUTO_LAUNCH_ANGLE_MAX_DEG: 18,
  AUTO_SWAY_MIN: 0.14,
  AUTO_SWAY_MAX: 0.38,
  MIN_ASCENT_SEC: 0.25,
  MAX_ASCENT_SEC: 29.65,
  MIN_AFTERGLOW_SEC: 0.35,
  MAX_AFTERGLOW_SEC: 30.0,
  MIN_CUE_DURATION_SEC: 0.6,
  MAX_CUE_DURATION_SEC: 30.0,
  DEFAULT_CUE_DURATION_FALLBACK: 6.0,
  MIN_SEED: SEED_MIN,
  MAX_SEED: SEED_MAX,
  DEFAULT_CUSTOM_COLOR_HEX,
  /** Minimum per-cue explosion scale factor in percent (safe lower clamp for radial drag) */
  MIN_EXPLOSION_SCALE_PCT: 25,
  /** Maximum per-cue explosion scale factor in percent (safe upper clamp for radial drag) */
  MAX_EXPLOSION_SCALE_PCT: 400,
  /** Default/restore explosion scale factor in percent (one-click restore / double-click) */
  DEFAULT_EXPLOSION_SCALE_PCT: 100,
  /** Minimum master volume level in percent (feature 021) */
  MIN_VOLUME_PCT: 0,
  /** Maximum master volume level in percent (feature 021) */
  MAX_VOLUME_PCT: 100,
  /** Default master volume level when `ShowSettings.volumePct` is absent (classic behavior) */
  DEFAULT_VOLUME_PCT: 100,
  /** Minimum stacked firework illumination gain in percent (.fw v13) */
  MIN_LIGHT_STACK_PCT: 0,
  /** Maximum stacked firework illumination gain in percent (.fw v13) */
  MAX_LIGHT_STACK_PCT: 100,
  /** Default stacked firework illumination gain when `ShowSettings.lightStackPct` is absent */
  DEFAULT_LIGHT_STACK_PCT: 75,
  /** Visual grade slider range in percent (.fw v13) */
  MIN_VISUAL_GRADE_PCT: 0,
  MAX_VISUAL_GRADE_PCT: 200,
  DEFAULT_ROCKET_GRADE: { brightnessPct: 35, contrastPct: 60, saturationPct: 40 },
  DEFAULT_FIREWORK_GRADE: { brightnessPct: 120, contrastPct: 40, saturationPct: 120 },
  /** Show start offset range in seconds (millisecond precision) — .fw v14 */
  MIN_SHOW_OFFSET_SEC: -3600,
  MAX_SHOW_OFFSET_SEC: 3600,
  DEFAULT_SHOW_OFFSET_SEC: 0,
} as const;

/**
 * Clamp and round a raw show start offset to millisecond precision within
 * [MIN_SHOW_OFFSET_SEC, MAX_SHOW_OFFSET_SEC]. Non-finite values fall back to 0,
 * and -0 is normalized to 0.
 */
export function sanitizeShowOffsetSec(value: number): number {
  if (!Number.isFinite(value)) return SHOW_LIMITS.DEFAULT_SHOW_OFFSET_SEC;
  const clamped = Math.min(
    SHOW_LIMITS.MAX_SHOW_OFFSET_SEC,
    Math.max(SHOW_LIMITS.MIN_SHOW_OFFSET_SEC, value)
  );
  const rounded = Math.round(clamped * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Clamp a raw volume level to an integer in [MIN_VOLUME_PCT, MAX_VOLUME_PCT];
 * non-finite values fall back to the default (100). Feature 021 / FR-007.
 */
export function sanitizeVolumePct(value: number): number {
  if (!Number.isFinite(value)) return SHOW_LIMITS.DEFAULT_VOLUME_PCT;
  return Math.round(
    Math.min(
      SHOW_LIMITS.MAX_VOLUME_PCT,
      Math.max(SHOW_LIMITS.MIN_VOLUME_PCT, value)
    )
  );
}

/**
 * Clamp a raw stacked-lighting gain to an integer in [MIN_LIGHT_STACK_PCT, MAX_LIGHT_STACK_PCT];
 * non-finite values fall back to the default (75).
 */
export function sanitizeLightStackPct(value: number): number {
  if (!Number.isFinite(value)) return SHOW_LIMITS.DEFAULT_LIGHT_STACK_PCT;
  return Math.round(
    Math.min(
      SHOW_LIMITS.MAX_LIGHT_STACK_PCT,
      Math.max(SHOW_LIMITS.MIN_LIGHT_STACK_PCT, value)
    )
  );
}

export function sanitizeVisualGradePct(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.round(
    Math.min(
      SHOW_LIMITS.MAX_VISUAL_GRADE_PCT,
      Math.max(SHOW_LIMITS.MIN_VISUAL_GRADE_PCT, value)
    )
  );
}

export function sanitizeVisualGrade(
  grade: Partial<VisualGradeSettings> | undefined,
  defaults: Readonly<VisualGradeSettings>
): VisualGradeSettings {
  return {
    brightnessPct: sanitizeVisualGradePct(
      grade?.brightnessPct ?? defaults.brightnessPct,
      defaults.brightnessPct
    ),
    contrastPct: sanitizeVisualGradePct(
      grade?.contrastPct ?? defaults.contrastPct,
      defaults.contrastPct
    ),
    saturationPct: sanitizeVisualGradePct(
      grade?.saturationPct ?? defaults.saturationPct,
      defaults.saturationPct
    ),
  };
}

export function isDefaultVisualGrade(
  grade: VisualGradeSettings | undefined,
  defaults: Readonly<VisualGradeSettings>
): boolean {
  if (!grade) return true;
  return (
    grade.brightnessPct === defaults.brightnessPct &&
    grade.contrastPct === defaults.contrastPct &&
    grade.saturationPct === defaults.saturationPct
  );
}
