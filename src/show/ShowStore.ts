import { ColorPaletteId, FireworkTypeId } from '../types';
import {
  MAX_CUE_DURATION_SEC,
  MIN_AFTERGLOW_SEC,
  MIN_ASCENT_SEC,
  MIN_CUE_DURATION_SEC,
  getMinCueDuration,
  hasRocketAscent,
  resolveCueTiming,
} from './FireworkTiming';
import {
  DEFAULT_CUSTOM_COLOR_HEX,
  deriveLegacyCueSeed,
  generateRandomSeed,
  normalizeCustomColorHex,
  sanitizeSeed,
} from './SeededRandom';
import {
  sanitizeLaunchAngleDeg,
  sanitizeLaunchX,
  sanitizeSwayIntensity,
} from './RocketTrajectory';
import {
  CameraPose,
  areCameraPosesEqual,
  clampCameraPose,
  isDefaultCameraPose,
} from './CameraState';
import {
  ResolvedLayerLaunchDepth,
  ResolvedProjectLaunchDepth,
  resolveCueLaunchDepth,
  resolveLayerLaunchDepth,
  resolveProjectLaunchDepth,
  sanitizeLaunchDepthCm,
} from './LaunchDepth';
import {
  ResolvedCueBurstDepth,
  ResolvedLayerBurstDepth,
  resolveCueBurstDepth,
  resolveLayerBurstDepth,
  resolveProjectBurstDepth,
  sanitizeExplosionScalePct,
} from './BurstDepth';
import {
  DEFAULT_SCENARIO_ID,
  ScenarioId,
  isValidScenarioId,
} from './ScenarioCatalog';
import {
  COLOR_PALETTE_ORDER,
  FIREWORK_TYPE_ORDER,
  AUDIO_FORMAT_ORDER,
  ALL_SHOW_CHANGES,
  NO_SHOW_CHANGES,
  ShowChangeFlags,
  mergeShowChangeFlags,
  AudioAsset,
  AudioCue,
  AudioFormatId,
  LayerKind,
  SHOW_LIMITS,
  ShowCue,
  ShowLayer,
  ShowProject,
  ShowTrack,
  TimelineViewState,
  VisualGradeSettings,
  isDefaultVisualGrade,
  sanitizeLightStackPct,
  sanitizeShowOffsetSec,
  sanitizeVisualGrade,
  sanitizeVolumePct,
} from './ShowTypes';
import {
  clampTrimSegment,
  generateCopyName,
  purgeAssetReferences,
} from './AudioStash';
import {
  ClipboardRejectionReason,
  ShowClipboardAudioCuesEnvelope,
  ShowClipboardCuesEnvelope,
  ShowClipboardLayerEnvelope,
  parseClipboardText,
} from './ShowClipboard';

export interface UpdateSettingsPatch {
  waterEnabled?: boolean;
  loopShow?: boolean;
  muted?: boolean;
  scenario?: ScenarioId;
  /** Pass CameraPose to set custom framing, or null to reset to default framing */
  camera?: CameraPose | null;
  /** Pass depth in cm (1:10 scale, 250..100000) to override project launch depth, or null for scenario automatic default */
  launchDepthCm?: number | null;
  /** Pass burst (detonation) depth in cm (1:10 scale, 250..100000) to override project burst depth, or null for automatic (= effective launch plane) — feature 015 */
  burstDepthCm?: number | null;
  /** Toggle ascent visual suppression (undefined = leave unchanged) — feature 019 */
  hideAscentVisuals?: boolean;
  /** Toggle ascent/mortar audio muting (undefined = leave unchanged) — feature 019 */
  muteLaunchAudio?: boolean;
  /** Toggle firework explosion audio muting (undefined = leave unchanged) */
  muteBurstAudio?: boolean;
  /** Master volume in integer percent [0, 100] (undefined = leave unchanged) — feature 021 */
  volumePct?: number;
  /** Stacked firework illumination gain in integer percent [0, 100] (undefined = leave unchanged) — .fw v13 */
  lightStackPct?: number;
  /** Optional visual grade for ascending rockets (null restores default) — .fw v13 */
  rocketGrade?: Partial<VisualGradeSettings> | null;
  /** Optional visual grade for bursts & effects (null restores default) — .fw v13 */
  fireworkGrade?: Partial<VisualGradeSettings> | null;
  /** Optional show start offset in seconds (negative = delay, positive = advance, null/0 = reset) — .fw v14 */
  showOffsetSec?: number | null;
}

export type ShowStoreListener = (
  project: ShowProject,
  isDirty: boolean,
  changes: ShowChangeFlags
) => void;

export interface CueInterval {
  startTime: number;
  endTime: number;
  durationSec: number;
}

export interface AddCueInput {
  trackId: string;
  type: FireworkTypeId;
  colorPalette: ColorPaletteId;
  customColorHex?: string;
  seed?: number;
  startTime: number;
  x?: number;
  y?: number;
  cueDurationSec?: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
  launchX?: number;
  launchAngleDeg?: number;
  swayIntensity?: number;
  /** Optional explosion scale factor in percent (sanitized/clamped to SHOW_LIMITS bounds) — feature 015 */
  explosionScalePct?: number;
  /** Feature 023: per-cue ascent-presentation overrides (undefined = inherit). */
  hideAscentVisuals?: boolean;
  muteLaunchAudio?: boolean;
}

export interface UpdateCuePatch {
  trackId?: string;
  type?: FireworkTypeId;
  colorPalette?: ColorPaletteId;
  customColorHex?: string;
  seed?: number;
  startTime?: number;
  x?: number;
  y?: number;
  cueDurationSec?: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
  launchX?: number | null;
  launchAngleDeg?: number | null;
  swayIntensity?: number | null;
  /** Number clamps into [MIN..MAX_EXPLOSION_SCALE_PCT]; null removes the field (=> 100%) — feature 015 */
  explosionScalePct?: number | null;
  /** Feature 023: ascent-presentation overrides; null removes the field (=> inherit) */
  hideAscentVisuals?: boolean | null;
  muteLaunchAudio?: boolean | null;
}

export interface SkyDropTrackAllocation {
  layerId: string;
  trackId: string;
  createdNewTrack: boolean;
  fellBackToHiddenLayer: boolean;
}

/** Result of `pasteCuesEnvelope` — counts feed the discrete toast (FR-006). */
export interface PasteCuesResult {
  ok: boolean;
  /** pt-BR message ready for the toast when `ok` is false. */
  message?: string;
  reason?: ClipboardRejectionReason;
  /** Cues actually pasted (0 on rejection). */
  pastedCount: number;
  /** Distinct tracks that received pasted cues ("em M faixas"). */
  trackCount: number;
  /** Target layer (active layer with fallback); null when the show has none. */
  layerId: string | null;
  /** Created cues in paste order (ascending original startTime). */
  cues: ShowCue[];
}

/** Result of `pasteLayerEnvelope` — name/counts feed the toast (FR-006/FR-019). */
export interface PasteLayerResult {
  ok: boolean;
  /** pt-BR message ready for the toast when `ok` is false. */
  message?: string;
  reason?: ClipboardRejectionReason;
  /** Newly created layer id (null on rejection). */
  layerId: string | null;
  /** Display name of the created layer (feeds "Camada 'X' criada"). */
  layerName: string | null;
  /** Cues pasted into the new layer. */
  pastedCount: number;
  /** Tracks recreated in the new layer. */
  trackCount: number;
}

export interface ImportAudioAssetInput {
  /** Original file name — stash identity (Q9); must be unique within the project. */
  name: string;
  format: AudioFormatId;
  /** Decoded duration in seconds (> 0, finite) obtained by MusicPlayer.decode. */
  durationSec: number;
  /** Raw file bytes; registered in the parallel non-undo registry (R2). */
  bytes: Uint8Array;
}

export interface AudioAssetMutationResult {
  ok: boolean;
  /** pt-BR message ready for the toast when `ok` is false. */
  message?: string;
  asset?: AudioAsset;
}

/** Input of `addAudioCue` — places an audio block on a specific track. */
export interface AddAudioCueInput {
  /** Must belong to an audio-kind layer (FR-012). */
  trackId: string;
  /** Must exist in the stash. */
  assetId: string;
  /** Clamped to >= 0; snap/flush placement is the caller's job. */
  startTime: number;
  /** Defaults to the full asset duration `[0, durationSec]` (FR-009). */
  trimStartSec?: number;
  trimEndSec?: number;
}

/** Result of `findAudioTrackForDrop` — mirrors SkyDropTrackAllocation. */
export interface AudioDropTrackAllocation {
  layerId: string;
  trackId: string;
  createdNewTrack: boolean;
}

/** Result of `pasteAudioCuesEnvelope` — counts feed the discrete toast. */
export interface PasteAudioCuesResult {
  ok: boolean;
  /** pt-BR message ready for the toast when `ok` is false. */
  message?: string;
  reason?: ClipboardRejectionReason;
  pastedCount: number;
  trackCount: number;
  layerId: string | null;
  cues: AudioCue[];
}

const OVERLAP_EPS = 0.005;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function roundTime(t: number): number {
  return Math.round(t * 1000) / 1000;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function getSnapStepSec(zoomPxPerSec: number): number {
  if (zoomPxPerSec >= 130) return 0.1;
  if (zoomPxPerSec >= 75) return 0.25;
  if (zoomPxPerSec >= 36) return 0.5;
  return 1.0;
}

export function snapTime(
  timeSec: number,
  snapEnabled: boolean,
  zoomPxPerSec: number,
  bypassSnap = false
): number {
  const clamped = clamp(timeSec, 0, SHOW_LIMITS.MAX_DURATION_SEC);
  if (!snapEnabled || bypassSnap) {
    return roundTime(clamped);
  }
  const step = getSnapStepSec(zoomPxPerSec);
  return roundTime(
    clamp(Math.round(clamped / step) * step, 0, SHOW_LIMITS.MAX_DURATION_SEC)
  );
}

export function sanitizeTitle(raw: string, fallback = 'Novo Show'): string {
  const trimmed = raw.trim().slice(0, SHOW_LIMITS.MAX_TITLE_LEN);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeLayerName(raw: string, fallback: string): string {
  const trimmed = raw.trim().slice(0, SHOW_LIMITS.MAX_LAYER_NAME_LEN);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeTrackName(raw: string, fallback: string): string {
  const trimmed = raw.trim().slice(0, SHOW_LIMITS.MAX_TRACK_NAME_LEN);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function isValidFireworkType(v: string): v is FireworkTypeId {
  return (FIREWORK_TYPE_ORDER as readonly string[]).includes(v);
}

export function isValidColorPalette(v: string): v is ColorPaletteId {
  return (COLOR_PALETTE_ORDER as readonly string[]).includes(v);
}

export function isValidLayerKind(v: unknown): v is LayerKind {
  return v === 'fireworks' || v === 'audio';
}

export function getCueInterval(cue: ShowCue): CueInterval {
  const durationSec = resolveCueTiming(cue).totalDurationSec;
  return {
    startTime: cue.startTime,
    endTime: roundTime(cue.startTime + durationSec),
    durationSec,
  };
}

export function createDefaultShowProject(
  nowIso = new Date().toISOString()
): ShowProject {
  return {
    title: 'Novo Show',
    createdAt: nowIso,
    updatedAt: nowIso,
    durationSec: SHOW_LIMITS.DEFAULT_DURATION_SEC,
    settings: {
      waterEnabled: false,
      loopShow: false,
      muted: false,
      scenario: DEFAULT_SCENARIO_ID,
    },
    layers: [
      {
        id: 'layer-1',
        name: 'Camada 1',
        collapsed: false,
        visible: true,
      },
    ],
    tracks: [{ id: 'track-1', layerId: 'layer-1', name: 'Faixa 1' }],
    cues: [],
    view: {
      playheadSec: 0,
      zoomPxPerSec: SHOW_LIMITS.DEFAULT_ZOOM_PX_PER_SEC,
      snapEnabled: true,
      selectedCueIds: [],
      timelineHeightPx: SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX,
    },
  };
}

export function cloneShowProject(project: ShowProject): ShowProject {
  return {
    title: project.title,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    durationSec: project.durationSec,
    settings: {
      waterEnabled: project.settings.waterEnabled,
      loopShow: project.settings.loopShow,
      muted: project.settings.muted,
      scenario: isValidScenarioId(project.settings.scenario)
        ? project.settings.scenario
        : DEFAULT_SCENARIO_ID,
      ...(project.settings.camera
        ? { camera: { ...project.settings.camera } }
        : {}),
      ...(project.settings.launchDepthCm !== undefined &&
      Number.isFinite(project.settings.launchDepthCm)
        ? { launchDepthCm: sanitizeLaunchDepthCm(project.settings.launchDepthCm) }
        : {}),
      ...(project.settings.burstDepthCm !== undefined &&
      Number.isFinite(project.settings.burstDepthCm)
        ? { burstDepthCm: sanitizeLaunchDepthCm(project.settings.burstDepthCm) }
        : {}),
      // Feature 019: ascent presentation flags travel with the structural snapshot (undo/clone).
      ...(typeof project.settings.hideAscentVisuals === 'boolean'
        ? { hideAscentVisuals: project.settings.hideAscentVisuals }
        : {}),
      ...(typeof project.settings.muteLaunchAudio === 'boolean'
        ? { muteLaunchAudio: project.settings.muteLaunchAudio }
        : {}),
      ...(typeof project.settings.muteBurstAudio === 'boolean'
        ? { muteBurstAudio: project.settings.muteBurstAudio }
        : {}),
      // Feature 021: master volume travels with the structural snapshot (undo/clone).
      ...(project.settings.volumePct !== undefined &&
      Number.isFinite(project.settings.volumePct)
        ? { volumePct: sanitizeVolumePct(project.settings.volumePct) }
        : {}),
      ...(project.settings.lightStackPct !== undefined &&
      Number.isFinite(project.settings.lightStackPct)
        ? { lightStackPct: sanitizeLightStackPct(project.settings.lightStackPct) }
        : {}),
      ...(project.settings.rocketGrade !== undefined
        ? (() => {
            const g = sanitizeVisualGrade(
              project.settings.rocketGrade,
              SHOW_LIMITS.DEFAULT_ROCKET_GRADE
            );
            return isDefaultVisualGrade(g, SHOW_LIMITS.DEFAULT_ROCKET_GRADE)
              ? {}
              : { rocketGrade: g };
          })()
        : {}),
      ...(project.settings.fireworkGrade !== undefined
        ? (() => {
            const g = sanitizeVisualGrade(
              project.settings.fireworkGrade,
              SHOW_LIMITS.DEFAULT_FIREWORK_GRADE
            );
            return isDefaultVisualGrade(g, SHOW_LIMITS.DEFAULT_FIREWORK_GRADE)
              ? {}
              : { fireworkGrade: g };
          })()
        : {}),
    },
    layers: project.layers.map((l) => ({
      id: l.id,
      name: l.name,
      // Layer kind is immutable authorial state (FR-002); absent stays absent.
      ...(isValidLayerKind(l.kind) ? { kind: l.kind } : {}),
      collapsed: l.collapsed,
      visible: l.visible,
      ...(l.launchDepthCm !== undefined && Number.isFinite(l.launchDepthCm)
        ? { launchDepthCm: sanitizeLaunchDepthCm(l.launchDepthCm) }
        : {}),
      // Audio layers never carry an authorial burst depth (parity with launch depth guard).
      ...(l.kind !== 'audio' && l.burstDepthCm !== undefined && Number.isFinite(l.burstDepthCm)
        ? { burstDepthCm: sanitizeLaunchDepthCm(l.burstDepthCm) }
        : {}),
      // Feature 023: ascent-presentation overrides travel with the structural snapshot (undo/clone).
      ...(l.kind !== 'audio' && typeof l.hideAscentVisuals === 'boolean'
        ? { hideAscentVisuals: l.hideAscentVisuals }
        : {}),
      ...(l.kind !== 'audio' && typeof l.muteLaunchAudio === 'boolean'
        ? { muteLaunchAudio: l.muteLaunchAudio }
        : {}),
    })),
    tracks: project.tracks.map((t) => ({ ...t })),
    cues: project.cues.map((c) => ({ ...c })),
    ...(Array.isArray(project.audioAssets)
      ? { audioAssets: project.audioAssets.map((a) => ({ ...a })) }
      : {}),
    ...(Array.isArray(project.audioCues)
      ? { audioCues: project.audioCues.map((c) => ({ ...c })) }
      : {}),
    view: {
      ...project.view,
      // Defensive normalization: legacy/remote projects may lack the array (T003 migration).
      selectedCueIds: Array.isArray(project.view.selectedCueIds)
        ? [...project.view.selectedCueIds]
        : [],
    },
  };
}

export class ShowStore {
  private project: ShowProject;
  private dirty = false;
  // Monotonic authorial revision (feature 017): advanced ONLY by touch() from
  // authorial mutators. Purely visual emits (updateView markDirty=false,
  // toggleLayerCollapsed) never advance it, so the session autosave scheduler
  // can distinguish real edits from transient UI state (research D3/D4).
  private authorialRevision = 0;
  private idCounter = 1;
  private dropSpawnIndex = 0;
  private batchDepth = 0;
  // Feature 022: OR-accumulated flags of all inner emissions while batched.
  private pendingBatchFlags: ShowChangeFlags = NO_SHOW_CHANGES;
  private readonly listeners = new Set<ShowStoreListener>();

  constructor(initial?: ShowProject) {
    this.project = initial ? cloneShowProject(initial) : createDefaultShowProject();
  }

  public getProject(): ShowProject {
    return this.project;
  }

  public isDirty(): boolean {
    return this.dirty;
  }

  /** Monotonic counter of authorial mutations (feature 017; never visual-only). */
  public getAuthorialRevision(): number {
    return this.authorialRevision;
  }

  public markSaved(nowIso = new Date().toISOString()): void {
    this.project.updatedAt = nowIso;
    this.dirty = false;
    this.emit();
  }

  public subscribe(listener: ShowStoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(flags?: ShowChangeFlags): void {
    // Batch operations (FR-023) notify once with the final state instead of
    // firing per inner mutation — a single re-render / undo entry per batch.
    if (this.batchDepth > 0) {
      this.pendingBatchFlags = mergeShowChangeFlags(
        this.pendingBatchFlags,
        flags ?? ALL_SHOW_CHANGES
      );
      return;
    }
    // Feature 022: mutators that do not pass flags keep the safe full-rebuild
    // default (ALL_SHOW_CHANGES); explicit flags are OR-merged with whatever
    // accumulated inside an enclosing batch.
    const effective =
      flags === undefined
        ? this.pendingBatchFlags === NO_SHOW_CHANGES
          ? ALL_SHOW_CHANGES
          : this.pendingBatchFlags
        : mergeShowChangeFlags(flags, this.pendingBatchFlags);
    this.pendingBatchFlags = NO_SHOW_CHANGES;
    for (const listener of this.listeners) {
      listener(this.project, this.dirty, effective);
    }
  }

  private touch(): void {
    this.project.updatedAt = new Date().toISOString();
    this.dirty = true;
    this.authorialRevision += 1;
  }

  private generateUniqueId(prefix: string, existing: Set<string>): string {
    let candidate = '';
    do {
      candidate = `${prefix}-${Date.now().toString(36)}-${(this.idCounter++).toString(36)}`;
    } while (existing.has(candidate));
    return candidate;
  }

  private nextDefaultSkyPosition(): { x: number; y: number } {
    // Spread default drops gently across visible center sky so simultaneous cues don't stack on one pixel
    const slotsX = [0.52, 0.38, 0.66, 0.45, 0.59, 0.32, 0.72];
    const slotsY = [0.26, 0.31, 0.24, 0.34, 0.28, 0.22, 0.32];
    const idx = this.dropSpawnIndex++ % slotsX.length;
    return { x: slotsX[idx], y: slotsY[idx] };
  }

  private ensureDurationFits(startTime: number, cueDurationSec?: number): void {
    const dur =
      cueDurationSec !== undefined && Number.isFinite(cueDurationSec) && cueDurationSec > 0
        ? cueDurationSec
        : SHOW_LIMITS.DEFAULT_CUE_DURATION_FALLBACK;
    const needed = Math.min(
      SHOW_LIMITS.MAX_DURATION_SEC,
      Math.ceil(startTime + dur + 2)
    );
    if (needed > this.project.durationSec) {
      this.project.durationSec = needed;
    }
  }

  // =========================================================================
  // Lookups & Interval Helpers
  // =========================================================================

  public getLayerById(layerId: string): ShowLayer | null {
    return this.project.layers.find((l) => l.id === layerId) ?? null;
  }

  public getTrackById(trackId: string): ShowTrack | null {
    return this.project.tracks.find((t) => t.id === trackId) ?? null;
  }

  public getLayerForTrack(trackId: string): ShowLayer | null {
    const track = this.getTrackById(trackId);
    if (!track) return null;
    return this.getLayerById(track.layerId);
  }

  public getTracksInLayer(layerId: string): ShowTrack[] {
    return this.project.tracks.filter((t) => t.layerId === layerId);
  }

  public getTrackCueCount(trackId: string): number {
    let count = 0;
    for (const c of this.project.cues) {
      if (c.trackId === trackId) count++;
    }
    return count;
  }

  public getLayerCueCount(layerId: string): number {
    const trackIds = new Set(this.getTracksInLayer(layerId).map((t) => t.id));
    let count = 0;
    for (const c of this.project.cues) {
      if (trackIds.has(c.trackId)) count++;
    }
    return count;
  }

  public findNextCueOnTrack(
    trackId: string,
    afterStartTime: number,
    excludeCueId?: string
  ): ShowCue | null {
    let closest: ShowCue | null = null;
    for (const c of this.project.cues) {
      if (c.trackId !== trackId) continue;
      if (excludeCueId && c.id === excludeCueId) continue;
      if (c.startTime >= afterStartTime - OVERLAP_EPS) {
        if (!closest || c.startTime < closest.startTime) {
          closest = c;
        }
      }
    }
    return closest;
  }

  public hasTrackOverlap(
    trackId: string,
    startTime: number,
    durationSec: number,
    excludeCueId?: string
  ): boolean {
    const endTime = startTime + durationSec;
    for (const c of this.project.cues) {
      if (c.trackId !== trackId) continue;
      if (excludeCueId && c.id === excludeCueId) continue;
      const otherDur = resolveCueTiming(c).totalDurationSec;
      const otherEnd = c.startTime + otherDur;
      if (startTime < otherEnd - OVERLAP_EPS && endTime > c.startTime + OVERLAP_EPS) {
        return true;
      }
    }
    return false;
  }

  /**
   * Overlap check excluding a SET of cue ids. Batch selection operations
   * (FR-023 / R5) must ignore siblings that have not moved yet — they vacate
   * their old slots with the same delta — while already-moved siblings and
   * non-selected cues remain obstacles.
   */
  private hasTrackOverlapExcluding(
    trackId: string,
    startTime: number,
    durationSec: number,
    excludeIds: ReadonlySet<string>
  ): boolean {
    const endTime = startTime + durationSec;
    for (const c of this.project.cues) {
      if (c.trackId !== trackId) continue;
      if (excludeIds.has(c.id)) continue;
      const otherDur = resolveCueTiming(c).totalDurationSec;
      const otherEnd = c.startTime + otherDur;
      if (startTime < otherEnd - OVERLAP_EPS && endTime > c.startTime + OVERLAP_EPS) {
        return true;
      }
    }
    return false;
  }

  // =========================================================================
  // Project, Settings & View State
  // =========================================================================

  public resetNew(nowIso = new Date().toISOString()): void {
    this.project = createDefaultShowProject(nowIso);
    this.dirty = false;
    this.dropSpawnIndex = 0;
    // Fresh project ⇒ the parallel blob registry starts empty too (R2).
    this.audioBlobs.clear();
    this.emit();
  }

  public loadProject(
    loaded: ShowProject,
    audioBlobs?: ReadonlyMap<string, Uint8Array>
  ): void {
    if (audioBlobs) {
      this.audioBlobs = new Map(audioBlobs);
    }
    const cloned = cloneShowProject(loaded);
    if (!isValidScenarioId(cloned.settings.scenario)) {
      cloned.settings.scenario = DEFAULT_SCENARIO_ID;
    }
    if (cloned.settings.camera) {
      const clampedCam = clampCameraPose(
        cloned.settings.camera,
        cloned.settings.scenario
      );
      if (isDefaultCameraPose(clampedCam)) {
        delete cloned.settings.camera;
      } else {
        cloned.settings.camera = clampedCam;
      }
    }
    if (cloned.settings.launchDepthCm !== undefined) {
      if (Number.isFinite(cloned.settings.launchDepthCm)) {
        cloned.settings.launchDepthCm = sanitizeLaunchDepthCm(
          cloned.settings.launchDepthCm
        );
      } else {
        delete cloned.settings.launchDepthCm;
      }
    }
    if (cloned.settings.burstDepthCm !== undefined) {
      if (Number.isFinite(cloned.settings.burstDepthCm)) {
        cloned.settings.burstDepthCm = sanitizeLaunchDepthCm(
          cloned.settings.burstDepthCm
        );
      } else {
        delete cloned.settings.burstDepthCm;
      }
    }
    if (cloned.settings.volumePct !== undefined) {
      if (Number.isFinite(cloned.settings.volumePct)) {
        cloned.settings.volumePct = sanitizeVolumePct(
          cloned.settings.volumePct
        );
      } else {
        delete cloned.settings.volumePct;
      }
    }
    if (cloned.settings.lightStackPct !== undefined) {
      if (Number.isFinite(cloned.settings.lightStackPct)) {
        cloned.settings.lightStackPct = sanitizeLightStackPct(
          cloned.settings.lightStackPct
        );
      } else {
        delete cloned.settings.lightStackPct;
      }
    }
    if (cloned.settings.rocketGrade !== undefined) {
      const g = sanitizeVisualGrade(
        cloned.settings.rocketGrade,
        SHOW_LIMITS.DEFAULT_ROCKET_GRADE
      );
      if (isDefaultVisualGrade(g, SHOW_LIMITS.DEFAULT_ROCKET_GRADE)) {
        delete cloned.settings.rocketGrade;
      } else {
        cloned.settings.rocketGrade = g;
      }
    }
    if (cloned.settings.fireworkGrade !== undefined) {
      const g = sanitizeVisualGrade(
        cloned.settings.fireworkGrade,
        SHOW_LIMITS.DEFAULT_FIREWORK_GRADE
      );
      if (isDefaultVisualGrade(g, SHOW_LIMITS.DEFAULT_FIREWORK_GRADE)) {
        delete cloned.settings.fireworkGrade;
      } else {
        cloned.settings.fireworkGrade = g;
      }
    }
    cloned.layers.forEach((layer) => {
      if (layer.launchDepthCm !== undefined) {
        if (Number.isFinite(layer.launchDepthCm)) {
          layer.launchDepthCm = sanitizeLaunchDepthCm(layer.launchDepthCm);
        } else {
          delete layer.launchDepthCm;
        }
      }
      if (layer.burstDepthCm !== undefined) {
        if (layer.kind === 'audio' || !Number.isFinite(layer.burstDepthCm)) {
          delete layer.burstDepthCm;
        } else {
          layer.burstDepthCm = sanitizeLaunchDepthCm(layer.burstDepthCm);
        }
      }
    });
    cloned.cues.forEach((cue, idx) => {
      cue.seed = sanitizeSeed(cue.seed, deriveLegacyCueSeed(cue.id, idx));
      if (cue.colorPalette === 'custom') {
        cue.customColorHex = normalizeCustomColorHex(cue.customColorHex);
      } else {
        delete cue.customColorHex;
      }
      if (cue.explosionScalePct !== undefined) {
        if (Number.isFinite(cue.explosionScalePct)) {
          cue.explosionScalePct = sanitizeExplosionScalePct(cue.explosionScalePct);
        } else {
          delete cue.explosionScalePct;
        }
      }
    });
    this.project = cloned;
    this.dirty = false;
    this.dropSpawnIndex = cloned.cues.length;
    // FR-017 (feature 016): the blob registry is replaced ONLY when the caller
    // supplies decoded blobs (handled above, :586-588). Without the parameter
    // the live registry stays untouched — critical for bridge undo and remote
    // apply (`src/main.ts` calls loadProject without blobs). `resetNew` keeps
    // its explicit clear.
    this.emit();
  }

  public setTitle(rawTitle: string): void {
    const next = sanitizeTitle(rawTitle, 'Sem Título');
    if (next === this.project.title) return;
    this.project.title = next;
    this.touch();
    this.emit();
  }

  /**
   * Applies a structural undo patch (feature 012 / T011) preserving the LIVE
   * view state (FR-009): playhead, zoom, snap, selection and active layer tab
   * are never rewound. The playhead is clamped to the restored duration and
   * the selection keeps only ids that still exist among the restored cues.
   */
  public applyStructuralPatch(
    patch: Pick<
      ShowProject,
      | 'title'
      | 'durationSec'
      | 'settings'
      | 'layers'
      | 'tracks'
      | 'cues'
      | 'audioAssets'
      | 'audioCues'
    >
  ): void {
    const p = this.project;
    p.title = patch.title;
    p.durationSec = patch.durationSec;
    p.settings = patch.settings;
    p.layers = patch.layers;
    p.tracks = patch.tracks;
    p.cues = patch.cues;
    // Audio metadata/cues are part of the structural snapshot (R2); the blob
    // byte registry stays outside and is unaffected by undo.
    p.audioAssets = patch.audioAssets;
    p.audioCues = patch.audioCues;
    if (p.view.playheadSec > p.durationSec) {
      p.view.playheadSec = roundTime(p.durationSec);
    }
    const cueIdSet = new Set(p.cues.map((c) => c.id));
    p.view.selectedCueIds = p.view.selectedCueIds.filter((id) =>
      cueIdSet.has(id)
    );
    this.touch();
    this.emit();
  }

  public setDuration(durationSec: number): void {
    const clamped = Math.round(
      clamp(durationSec, SHOW_LIMITS.MIN_DURATION_SEC, SHOW_LIMITS.MAX_DURATION_SEC)
    );
    if (clamped === this.project.durationSec) return;
    this.project.durationSec = clamped;
    if (this.project.view.playheadSec > clamped) {
      this.project.view.playheadSec = clamped;
    }
    this.touch();
    this.emit();
  }

  public updateSettings(patch: UpdateSettingsPatch): void {
    let changed = false;
    if (
      patch.waterEnabled !== undefined &&
      patch.waterEnabled !== this.project.settings.waterEnabled
    ) {
      this.project.settings.waterEnabled = patch.waterEnabled;
      changed = true;
    }
    if (
      patch.loopShow !== undefined &&
      patch.loopShow !== this.project.settings.loopShow
    ) {
      this.project.settings.loopShow = patch.loopShow;
      changed = true;
    }
    if (patch.muted !== undefined && patch.muted !== this.project.settings.muted) {
      this.project.settings.muted = patch.muted;
      changed = true;
    }
    if (
      patch.scenario !== undefined &&
      isValidScenarioId(patch.scenario) &&
      patch.scenario !== this.project.settings.scenario
    ) {
      this.project.settings.scenario = patch.scenario;
      changed = true;
      // Ensure any active custom camera satisfies coastal surface clearance when entering night-beach
      if (this.project.settings.camera && patch.camera === undefined) {
        const lifted = clampCameraPose(
          this.project.settings.camera,
          this.project.settings.scenario
        );
        if (isDefaultCameraPose(lifted)) {
          delete this.project.settings.camera;
        } else if (!areCameraPosesEqual(this.project.settings.camera, lifted)) {
          this.project.settings.camera = lifted;
        }
      }
    }
    if (patch.camera !== undefined) {
      if (patch.camera === null) {
        if (this.project.settings.camera !== undefined) {
          delete this.project.settings.camera;
          changed = true;
        }
      } else {
        const clamped = clampCameraPose(
          patch.camera,
          this.project.settings.scenario
        );
        const nextCam = isDefaultCameraPose(clamped) ? undefined : clamped;
        if (!areCameraPosesEqual(this.project.settings.camera, nextCam)) {
          if (nextCam === undefined) {
            delete this.project.settings.camera;
          } else {
            this.project.settings.camera = nextCam;
          }
          changed = true;
        }
      }
    }
    if (patch.launchDepthCm !== undefined) {
      if (patch.launchDepthCm === null) {
        if (this.project.settings.launchDepthCm !== undefined) {
          delete this.project.settings.launchDepthCm;
          changed = true;
        }
      } else if (Number.isFinite(patch.launchDepthCm)) {
        const nextDepth = sanitizeLaunchDepthCm(patch.launchDepthCm);
        if (this.project.settings.launchDepthCm !== nextDepth) {
          this.project.settings.launchDepthCm = nextDepth;
          changed = true;
        }
      }
    }
    if (patch.burstDepthCm !== undefined) {
      if (patch.burstDepthCm === null) {
        if (this.project.settings.burstDepthCm !== undefined) {
          delete this.project.settings.burstDepthCm;
          changed = true;
        }
      } else if (Number.isFinite(patch.burstDepthCm)) {
        const nextDepth = sanitizeLaunchDepthCm(patch.burstDepthCm);
        if (this.project.settings.burstDepthCm !== nextDepth) {
          this.project.settings.burstDepthCm = nextDepth;
          changed = true;
        }
      }
    }
    // Feature 019: ascent presentation options — strict equality, independent per field.
    if (
      patch.hideAscentVisuals !== undefined &&
      patch.hideAscentVisuals !== this.project.settings.hideAscentVisuals
    ) {
      this.project.settings.hideAscentVisuals = patch.hideAscentVisuals;
      changed = true;
    }
    if (
      patch.muteLaunchAudio !== undefined &&
      patch.muteLaunchAudio !== this.project.settings.muteLaunchAudio
    ) {
      this.project.settings.muteLaunchAudio = patch.muteLaunchAudio;
      changed = true;
    }
    if (
      patch.muteBurstAudio !== undefined &&
      patch.muteBurstAudio !== this.project.settings.muteBurstAudio
    ) {
      this.project.settings.muteBurstAudio = patch.muteBurstAudio;
      changed = true;
    }
    // Feature 021: master volume — integer clamp [0, 100] + strict equality.
    if (patch.volumePct !== undefined && Number.isFinite(patch.volumePct)) {
      const nextVolume = sanitizeVolumePct(patch.volumePct);
      if (this.project.settings.volumePct !== nextVolume) {
        this.project.settings.volumePct = nextVolume;
        changed = true;
      }
    }
    if (patch.lightStackPct !== undefined && Number.isFinite(patch.lightStackPct)) {
      const nextStack = sanitizeLightStackPct(patch.lightStackPct);
      if (this.project.settings.lightStackPct !== nextStack) {
        this.project.settings.lightStackPct = nextStack;
        changed = true;
      }
    }
    if (patch.showOffsetSec !== undefined) {
      if (patch.showOffsetSec === null) {
        if (this.project.settings.showOffsetSec !== undefined) {
          delete this.project.settings.showOffsetSec;
          changed = true;
        }
      } else if (Number.isFinite(patch.showOffsetSec)) {
        const nextOffset = sanitizeShowOffsetSec(patch.showOffsetSec);
        if (nextOffset === 0) {
          if (this.project.settings.showOffsetSec !== undefined) {
            delete this.project.settings.showOffsetSec;
            changed = true;
          }
        } else if (this.project.settings.showOffsetSec !== nextOffset) {
          this.project.settings.showOffsetSec = nextOffset;
          changed = true;
        }
      }
    }
    if (patch.rocketGrade !== undefined) {
      if (patch.rocketGrade === null) {
        if (this.project.settings.rocketGrade !== undefined) {
          delete this.project.settings.rocketGrade;
          changed = true;
        }
      } else {
        const next = sanitizeVisualGrade(
          { ...this.project.settings.rocketGrade, ...patch.rocketGrade },
          SHOW_LIMITS.DEFAULT_ROCKET_GRADE
        );
        if (isDefaultVisualGrade(next, SHOW_LIMITS.DEFAULT_ROCKET_GRADE)) {
          if (this.project.settings.rocketGrade !== undefined) {
            delete this.project.settings.rocketGrade;
            changed = true;
          }
        } else {
          const prev = this.project.settings.rocketGrade;
          if (
            !prev ||
            prev.brightnessPct !== next.brightnessPct ||
            prev.contrastPct !== next.contrastPct ||
            prev.saturationPct !== next.saturationPct
          ) {
            this.project.settings.rocketGrade = next;
            changed = true;
          }
        }
      }
    }
    if (patch.fireworkGrade !== undefined) {
      if (patch.fireworkGrade === null) {
        if (this.project.settings.fireworkGrade !== undefined) {
          delete this.project.settings.fireworkGrade;
          changed = true;
        }
      } else {
        const next = sanitizeVisualGrade(
          { ...this.project.settings.fireworkGrade, ...patch.fireworkGrade },
          SHOW_LIMITS.DEFAULT_FIREWORK_GRADE
        );
        if (isDefaultVisualGrade(next, SHOW_LIMITS.DEFAULT_FIREWORK_GRADE)) {
          if (this.project.settings.fireworkGrade !== undefined) {
            delete this.project.settings.fireworkGrade;
            changed = true;
          }
        } else {
          const prev = this.project.settings.fireworkGrade;
          if (
            !prev ||
            prev.brightnessPct !== next.brightnessPct ||
            prev.contrastPct !== next.contrastPct ||
            prev.saturationPct !== next.saturationPct
          ) {
            this.project.settings.fireworkGrade = next;
            changed = true;
          }
        }
      }
    }
    if (!changed) return;
    this.touch();
    this.emit();
  }

  public updateView(patch: Partial<TimelineViewState>, markDirty = false): void {
    let changed = false;
    // Feature 022: precise per-field change flags so UI consumers can take
    // fast paths instead of full rebuilds.
    let viewFlags: ShowChangeFlags | undefined;
    const orViewFlag = (key: keyof ShowChangeFlags): void => {
      if (!viewFlags) viewFlags = { ...NO_SHOW_CHANGES };
      viewFlags[key] = true;
    };
    if (patch.playheadSec !== undefined) {
      const next = roundTime(clamp(patch.playheadSec, 0, this.project.durationSec));
      if (next !== this.project.view.playheadSec) {
        this.project.view.playheadSec = next;
        changed = true;
        orViewFlag('playhead');
      }
    }
    if (patch.zoomPxPerSec !== undefined) {
      const next = clamp(
        patch.zoomPxPerSec,
        SHOW_LIMITS.MIN_ZOOM_PX_PER_SEC,
        SHOW_LIMITS.MAX_ZOOM_PX_PER_SEC
      );
      if (next !== this.project.view.zoomPxPerSec) {
        this.project.view.zoomPxPerSec = next;
        changed = true;
        orViewFlag('zoomOrSnap');
      }
    }
    if (
      patch.snapEnabled !== undefined &&
      patch.snapEnabled !== this.project.view.snapEnabled
    ) {
      this.project.view.snapEnabled = patch.snapEnabled;
      changed = true;
      orViewFlag('zoomOrSnap');
    }
    if (patch.selectedCueIds !== undefined) {
      const cueIdSet = new Set(this.project.cues.map((c) => c.id));
      const next = patch.selectedCueIds.filter((id) => cueIdSet.has(id));
      const current = this.project.view.selectedCueIds;
      if (
        next.length !== current.length ||
        next.some((id, idx) => id !== current[idx])
      ) {
        this.project.view.selectedCueIds = next;
        changed = true;
        orViewFlag('selection');
      }
    }
    if ('activeLayerId' in patch) {
      const requested = patch.activeLayerId;
      const nextActive =
        requested !== undefined &&
        this.project.layers.some((l) => l.id === requested)
          ? requested
          : undefined;
      if (nextActive !== this.project.view.activeLayerId) {
        if (nextActive === undefined) {
          delete this.project.view.activeLayerId;
        } else {
          this.project.view.activeLayerId = nextActive;
        }
        changed = true;
        orViewFlag('activeLayer');
      }
    }
    if (patch.timelineHeightPx !== undefined) {
      const next = Math.round(
        clamp(
          patch.timelineHeightPx,
          SHOW_LIMITS.MIN_TIMELINE_HEIGHT_PX,
          SHOW_LIMITS.MAX_TIMELINE_HEIGHT_PX
        )
      );
      if (next !== this.project.view.timelineHeightPx) {
        this.project.view.timelineHeightPx = next;
        changed = true;
        orViewFlag('timelineHeight');
      }
    }
    if (!changed) return;
    if (markDirty) {
      this.touch();
      // A dirty view change still carries authorial weight for consumers.
      if (!viewFlags) viewFlags = { ...NO_SHOW_CHANGES };
      viewFlags.authorial = true;
    }
    this.emit(viewFlags);
  }

  // =========================================================================
  // Layer & Track Management (Unlimited Layers & Unlimited Tracks per Layer)
  // =========================================================================

  public addLayer(
    name?: string,
    options?: { launchDepthCm?: number; burstDepthCm?: number; kind?: LayerKind }
  ): { layer: ShowLayer; track: ShowTrack } | null {
    if (
      this.project.layers.length >= SHOW_LIMITS.MAX_LAYERS_BINARY ||
      this.project.tracks.length >= SHOW_LIMITS.MAX_TRACKS_BINARY
    ) {
      return null;
    }

    const existingLayerIds = new Set(this.project.layers.map((l) => l.id));
    const nextLayerNum = this.project.layers.length + 1;
    const layerId = existingLayerIds.has(`layer-${nextLayerNum}`)
      ? this.generateUniqueId('layer', existingLayerIds)
      : `layer-${nextLayerNum}`;

    const layer: ShowLayer = {
      id: layerId,
      name: sanitizeLayerName(name ?? `Camada ${nextLayerNum}`, `Camada ${nextLayerNum}`),
      // Fireworks stays absent (retro-compat/identity); audio is explicit (FR-001/FR-002).
      ...(options?.kind === 'audio' ? { kind: 'audio' as const } : {}),
      collapsed: false,
      visible: true,
      ...(options?.launchDepthCm !== undefined &&
      Number.isFinite(options.launchDepthCm)
        ? { launchDepthCm: sanitizeLaunchDepthCm(options.launchDepthCm) }
        : {}),
      // Feature 015: burst depth override rides the same path (fireworks only —
      // callers guard kind === 'audio' before passing it, mirroring launch depth).
      ...(options?.kind !== 'audio' &&
      options?.burstDepthCm !== undefined &&
      Number.isFinite(options.burstDepthCm)
        ? { burstDepthCm: sanitizeLaunchDepthCm(options.burstDepthCm) }
        : {}),
    };

    const existingTrackIds = new Set(this.project.tracks.map((t) => t.id));
    const nextTrackIdx = this.project.tracks.length + 1;
    const trackId = existingTrackIds.has(`track-${nextTrackIdx}`)
      ? this.generateUniqueId('track', existingTrackIds)
      : `track-${nextTrackIdx}`;

    const track: ShowTrack = {
      id: trackId,
      layerId: layer.id,
      name: 'Faixa 1',
    };

    this.project.layers.push(layer);
    this.project.tracks.push(track);
    this.touch();
    this.emit();
    return { layer, track };
  }

  public renameLayer(layerId: string, rawName: string): boolean {
    const layer = this.getLayerById(layerId);
    if (!layer) return false;
    const next = sanitizeLayerName(rawName, layer.name);
    if (next === layer.name) return false;
    layer.name = next;
    this.touch();
    this.emit();
    return true;
  }

  /**
   * Canonical layer reordering (FR-026 / R8): `ShowProject.layers` is BOTH
   * the data order and the visual tab order — there is no separate ordering
   * structure. `toIndex` is the position the layer occupies in the RESULTING
   * array (final-index semantics). Returns false without mutating or emitting
   * when the id is unknown, the index is out of bounds / non-integer, or the
   * move would be a no-op (drop at the same position cancels silently). One
   * successful reorder emits exactly once → one undo entry per drop.
   */
  public moveLayer(layerId: string, toIndex: number): boolean {
    const layers = this.project.layers;
    const fromIdx = layers.findIndex((l) => l.id === layerId);
    if (fromIdx < 0) return false;
    if (
      !Number.isInteger(toIndex) ||
      toIndex < 0 ||
      toIndex >= layers.length ||
      toIndex === fromIdx
    ) {
      return false;
    }
    const [layer] = layers.splice(fromIdx, 1);
    layers.splice(toIndex, 0, layer);
    this.touch();
    this.emit();
    return true;
  }

  public toggleLayerCollapsed(layerId: string): boolean {
    const layer = this.getLayerById(layerId);
    if (!layer) return false;
    // Transient visual state (research D4 / FR-001): collapse/expand never marks
    // dirty, updates updatedAt nor advances the authorial revision — the
    // autosave must not persist or schedule a write for it.
    // T033 / FR-001: scoped emit — `collapsed` has no rendering consumer in
    // the builder (timeline rows are tracks only since feature 020/T020), so
    // a pure-view NO_SHOW_CHANGES emission replaces the ALL default and
    // skips every rebuild path.
    layer.collapsed = !layer.collapsed;
    this.emit(NO_SHOW_CHANGES);
    return layer.collapsed;
  }

  public toggleLayerVisible(layerId: string): boolean {
    const layer = this.getLayerById(layerId);
    if (!layer) return false;
    layer.visible = !layer.visible;
    this.touch();
    this.emit();
    return layer.visible;
  }

  public setLayerLaunchDepth(
    layerId: string,
    launchDepthCm: number | null
  ): boolean {
    const layer = this.getLayerById(layerId);
    if (!layer) return false;

    if (launchDepthCm === null) {
      if (layer.launchDepthCm === undefined) return false;
      delete layer.launchDepthCm;
      this.touch();
      this.emit();
      return true;
    }

    if (!Number.isFinite(launchDepthCm)) return false;
    const next = sanitizeLaunchDepthCm(launchDepthCm);
    if (layer.launchDepthCm === next) return false;
    layer.launchDepthCm = next;
    this.touch();
    this.emit();
    return true;
  }

  /** Per-layer burst (detonation) depth override — mirrors setLayerLaunchDepth; audio layers refuse (FR-002 parity). */
  public setLayerBurstDepth(layerId: string, burstDepthCm: number | null): boolean {
    const layer = this.getLayerById(layerId);
    if (!layer || layer.kind === 'audio') return false;

    if (burstDepthCm === null) {
      if (layer.burstDepthCm === undefined) return false;
      delete layer.burstDepthCm;
      this.touch();
      this.emit();
      return true;
    }

    if (!Number.isFinite(burstDepthCm)) return false;
    const next = sanitizeLaunchDepthCm(burstDepthCm);
    if (layer.burstDepthCm === next) return false;
    layer.burstDepthCm = next;
    this.touch();
    this.emit();
    return true;
  }

  /**
   * Feature 023 — per-layer ascent-presentation overrides (FR-001/FR-009):
   * strict-equality patch, one undo entry per mutation session. `null` removes
   * the override (back to "herdar"); `undefined` leaves the channel unchanged.
   * Audio layers refuse (parity with setLayerBurstDepth).
   */
  public setLayerAscent(
    layerId: string,
    patch: { hideAscentVisuals?: boolean | null; muteLaunchAudio?: boolean | null }
  ): boolean {
    const layer = this.getLayerById(layerId);
    if (!layer || layer.kind === 'audio') return false;

    let changed = false;
    if (patch.hideAscentVisuals !== undefined) {
      if (patch.hideAscentVisuals === null) {
        if (layer.hideAscentVisuals !== undefined) {
          delete layer.hideAscentVisuals;
          changed = true;
        }
      } else if (typeof patch.hideAscentVisuals === 'boolean') {
        if (layer.hideAscentVisuals !== patch.hideAscentVisuals) {
          layer.hideAscentVisuals = patch.hideAscentVisuals;
          changed = true;
        }
      }
    }
    if (patch.muteLaunchAudio !== undefined) {
      if (patch.muteLaunchAudio === null) {
        if (layer.muteLaunchAudio !== undefined) {
          delete layer.muteLaunchAudio;
          changed = true;
        }
      } else if (typeof patch.muteLaunchAudio === 'boolean') {
        if (layer.muteLaunchAudio !== patch.muteLaunchAudio) {
          layer.muteLaunchAudio = patch.muteLaunchAudio;
          changed = true;
        }
      }
    }
    if (!changed) return false;
    this.touch();
    this.emit();
    return true;
  }

  public getEffectiveProjectLaunchDepth(): ResolvedProjectLaunchDepth {
    return resolveProjectLaunchDepth(this.project.settings);
  }

  public getEffectiveLayerLaunchDepth(
    layerId: string
  ): ResolvedLayerLaunchDepth {
    const layer = this.getLayerById(layerId);
    return resolveLayerLaunchDepth(this.project, layer);
  }

  public getEffectiveCueLaunchDepth(
    cueId: string
  ): ResolvedLayerLaunchDepth | null {
    const cue = this.project.cues.find((c) => c.id === cueId);
    if (!cue) return null;
    return resolveCueLaunchDepth(this.project, cue);
  }

  public getEffectiveProjectBurstDepth() {
    return resolveProjectBurstDepth(this.project.settings);
  }

  public getEffectiveLayerBurstDepth(
    layerId: string
  ): ResolvedLayerBurstDepth | null {
    const layer = this.getLayerById(layerId);
    if (!layer) return null;
    return resolveLayerBurstDepth(this.project, layer);
  }

  public getEffectiveCueBurstDepth(
    cueId: string
  ): ResolvedCueBurstDepth | null {
    const cue = this.project.cues.find((c) => c.id === cueId);
    if (!cue) return null;
    return resolveCueBurstDepth(this.project, cue);
  }

  public removeLayer(layerId: string, force = false): boolean {
    if (this.project.layers.length <= SHOW_LIMITS.MIN_LAYERS) return false;
    const layerIdx = this.project.layers.findIndex((l) => l.id === layerId);
    if (layerIdx < 0) return false;

    const cueCount = this.getLayerCueCount(layerId);
    if (cueCount > 0 && !force) return false;

    const removedTrackIds = new Set(
      this.project.tracks.filter((t) => t.layerId === layerId).map((t) => t.id)
    );

    if (cueCount > 0) {
      const removedCueIds = new Set<string>();
      this.project.cues = this.project.cues.filter((c) => {
        if (removedTrackIds.has(c.trackId)) {
          removedCueIds.add(c.id);
          return false;
        }
        return true;
      });
      if (removedCueIds.size > 0) {
        this.project.view.selectedCueIds = this.project.view.selectedCueIds.filter(
          (id) => !removedCueIds.has(id)
        );
      }
    }

    this.project.tracks = this.project.tracks.filter((t) => t.layerId !== layerId);
    this.project.layers.splice(layerIdx, 1);
    this.touch();
    this.emit();
    return true;
  }

  public addTrack(layerId?: string, name?: string): ShowTrack | null {
    const targetLayer =
      (layerId ? this.getLayerById(layerId) : null) ?? this.project.layers[0];
    if (!targetLayer) return null;
    if (this.project.tracks.length >= SHOW_LIMITS.MAX_TRACKS_BINARY) return null;

    const existingIds = new Set(this.project.tracks.map((t) => t.id));
    const layerTracks = this.getTracksInLayer(targetLayer.id);
    const nextNum = layerTracks.length + 1;
    const baseIndex = this.project.tracks.length + 1;
    const id = existingIds.has(`track-${baseIndex}`)
      ? this.generateUniqueId('track', existingIds)
      : `track-${baseIndex}`;
    const track: ShowTrack = {
      id,
      layerId: targetLayer.id,
      name: sanitizeTrackName(name ?? `Faixa ${nextNum}`, `Faixa ${nextNum}`),
    };

    // Insert right after the last track belonging to targetLayer for neat grouping
    let insertAt = this.project.tracks.length;
    for (let i = this.project.tracks.length - 1; i >= 0; i--) {
      if (this.project.tracks[i].layerId === targetLayer.id) {
        insertAt = i + 1;
        break;
      }
    }
    this.project.tracks.splice(insertAt, 0, track);

    // Auto-expand layer if user adds a track while collapsed
    if (targetLayer.collapsed) {
      targetLayer.collapsed = false;
    }

    this.touch();
    this.emit();
    return track;
  }

  public renameTrack(trackId: string, rawName: string): boolean {
    const track = this.getTrackById(trackId);
    if (!track) return false;
    const next = sanitizeTrackName(rawName, track.name);
    if (next === track.name) return false;
    track.name = next;
    this.touch();
    this.emit();
    return true;
  }

  /**
   * Unique layer name within MAX_LAYER_NAME_LEN: `base` when free, otherwise
   * an incrementing numeric suffix ("X cópia 2", "X cópia 3"…). Shared by
   * `duplicateLayer` and the future "layer" envelope paste (FR-019/R11).
   */
  private uniqueLayerName(base: string): string {
    const existing = new Set(this.project.layers.map((l) => l.name));
    if (!existing.has(base)) return base;
    for (let n = 2; ; n += 1) {
      const suffix = ` ${n}`;
      const candidate = `${base.slice(
        0,
        SHOW_LIMITS.MAX_LAYER_NAME_LEN - suffix.length
      )}${suffix}`;
      if (!existing.has(candidate)) return candidate;
    }
  }

  /**
   * Full immediate clone of a layer (R11/T027): new layer + tracks + cues with
   * regenerated ids, placed immediately AFTER the source layer in the canonical
   * order. Every authorial field is copied verbatim (visibility, collapsed,
   * own launch depth, seeds, custom timings, trajectory overrides); editing the
   * copy never touches the source. One mutation session → one undo entry.
   * Returns null for unknown ids or when the binary layer limit is reached.
   */
  public duplicateLayer(layerId: string): ShowLayer | null {
    const src = this.getLayerById(layerId);
    if (!src) return null;
    if (this.project.layers.length >= SHOW_LIMITS.MAX_LAYERS_BINARY) {
      return null;
    }

    const existingLayerIds = new Set(this.project.layers.map((l) => l.id));
    const nextLayerNum = this.project.layers.length + 1;
    const newLayerId = existingLayerIds.has(`layer-${nextLayerNum}`)
      ? this.generateUniqueId('layer', existingLayerIds)
      : `layer-${nextLayerNum}`;

    const newLayer: ShowLayer = {
      id: newLayerId,
      name: this.uniqueLayerName(
        sanitizeLayerName(`${src.name} cópia`, src.name)
      ),
      ...(src.kind === 'audio' ? { kind: 'audio' as const } : {}),
      collapsed: src.collapsed,
      visible: src.visible,
      ...(src.kind !== 'audio' &&
      src.launchDepthCm !== undefined &&
      Number.isFinite(src.launchDepthCm)
        ? { launchDepthCm: src.launchDepthCm }
        : {}),
      // Feature 015 (T025): duplication preserves the layer's burst depth
      // override — never for audio layers (parity with launch depth above).
      ...(src.kind !== 'audio' &&
      src.burstDepthCm !== undefined &&
      Number.isFinite(src.burstDepthCm)
        ? { burstDepthCm: src.burstDepthCm }
        : {}),
      // Feature 023 (T019/T028): ascent-presentation overrides travel with the
      // clone — never on audio layers (parity with launch/burst depth above).
      ...(src.kind !== 'audio' && typeof src.hideAscentVisuals === 'boolean'
        ? { hideAscentVisuals: src.hideAscentVisuals }
        : {}),
      ...(src.kind !== 'audio' && typeof src.muteLaunchAudio === 'boolean'
        ? { muteLaunchAudio: src.muteLaunchAudio }
        : {}),
    };

    // Insert immediately after the source layer (canonical order = tab order).
    const srcLayerIdx = this.project.layers.findIndex((l) => l.id === layerId);
    this.project.layers.splice(srcLayerIdx + 1, 0, newLayer);

    // Clone the source layer's tracks right after the source's own tracks so
    // per-layer grouping stays neat in the timeline order.
    const srcTracks = this.getTracksInLayer(layerId);
    const existingTrackIds = new Set(this.project.tracks.map((t) => t.id));
    const trackIdMap = new Map<string, string>();
    const clonedTracks: ShowTrack[] = [];
    for (const t of srcTracks) {
      // Generate one id per track, registering each candidate so the
      // `track-N` shortcut can never collide within the same clone.
      let newTrackId = '';
      do {
        const nextNum = this.project.tracks.length + clonedTracks.length + 1;
        newTrackId = existingTrackIds.has(`track-${nextNum}`)
          ? this.generateUniqueId('track', existingTrackIds)
          : `track-${nextNum}`;
      } while (existingTrackIds.has(newTrackId));
      existingTrackIds.add(newTrackId);
      trackIdMap.set(t.id, newTrackId);
      clonedTracks.push({ id: newTrackId, layerId: newLayer.id, name: t.name });
    }
    let lastSrcTrackIdx = -1;
    for (let i = this.project.tracks.length - 1; i >= 0; i -= 1) {
      if (srcTracks.some((t) => t.id === this.project.tracks[i].id)) {
        lastSrcTrackIdx = i;
        break;
      }
    }
    const insertAt =
      lastSrcTrackIdx >= 0 ? lastSrcTrackIdx + 1 : this.project.tracks.length;
    this.project.tracks.splice(insertAt, 0, ...clonedTracks);

    // Clone every cue of the cloned tracks verbatim (new ids, remapped track).
    const existingCueIds = new Set(this.project.cues.map((c) => c.id));
    const srcTrackIdSet = new Set(trackIdMap.keys());
    const clonedCues: ShowCue[] = [];
    for (const cue of this.project.cues) {
      if (!srcTrackIdSet.has(cue.trackId)) continue;
      const copy: ShowCue = {
        id: this.generateUniqueId('cue', existingCueIds),
        trackId: trackIdMap.get(cue.trackId)!,
        type: cue.type,
        colorPalette: cue.colorPalette,
        seed: cue.seed,
        startTime: cue.startTime,
        x: cue.x,
        y: cue.y,
      };
      if (cue.colorPalette === 'custom' && cue.customColorHex !== undefined) {
        copy.customColorHex = cue.customColorHex;
      }
      if (cue.customAscentSec !== undefined) {
        copy.customAscentSec = cue.customAscentSec;
      }
      if (cue.customAfterglowSec !== undefined) {
        copy.customAfterglowSec = cue.customAfterglowSec;
      }
      if (cue.launchX !== undefined) copy.launchX = cue.launchX;
      if (cue.launchAngleDeg !== undefined) {
        copy.launchAngleDeg = cue.launchAngleDeg;
      }
      if (cue.swayIntensity !== undefined) {
        copy.swayIntensity = cue.swayIntensity;
      }
      // Feature 023 (T019/T028): per-cue ascent overrides clone verbatim.
      if (cue.hideAscentVisuals !== undefined) {
        copy.hideAscentVisuals = cue.hideAscentVisuals;
      }
      if (cue.muteLaunchAudio !== undefined) {
        copy.muteLaunchAudio = cue.muteLaunchAudio;
      }
      clonedCues.push(copy);
    }
    // Append cloned cues after the last source cue to keep canonical order.
    let insertAfter = this.project.cues.length - 1;
    for (let i = this.project.cues.length - 1; i >= 0; i -= 1) {
      if (srcTrackIdSet.has(this.project.cues[i].trackId)) {
        insertAfter = i;
        break;
      }
    }
    this.project.cues.splice(insertAfter + 1, 0, ...clonedCues);

    // Clone audio cues when duplicating an audio layer (shared stash, NO binary clone).
    if (src.kind === 'audio' && (this.project.audioCues?.length ?? 0) > 0) {
      const existingAudioIds = new Set(
        (this.project.audioCues ?? []).map((c) => c.id)
      );
      const clonedAudioCues: AudioCue[] = [];
      for (const ac of this.project.audioCues ?? []) {
        if (!srcTrackIdSet.has(ac.trackId)) continue;
        const nextId = this.generateUniqueId('acue', existingAudioIds);
        existingAudioIds.add(nextId);
        clonedAudioCues.push({
          id: nextId,
          trackId: trackIdMap.get(ac.trackId)!,
          assetId: ac.assetId,
          startTime: ac.startTime,
          trimStartSec: ac.trimStartSec,
          trimEndSec: ac.trimEndSec,
        });
      }
      if (clonedAudioCues.length > 0) {
        this.ensureAudioArrays();
        this.project.audioCues!.push(...clonedAudioCues);
      }
    }

    this.touch();
    this.emit();
    return newLayer;
  }

  public removeTrack(trackId: string, force = false): boolean {
    const idx = this.project.tracks.findIndex((t) => t.id === trackId);
    if (idx < 0) return false;
    const track = this.project.tracks[idx];
    const siblingCount = this.getTracksInLayer(track.layerId).length;
    if (siblingCount <= SHOW_LIMITS.MIN_TRACKS_PER_LAYER) return false;

    const hasCues = this.project.cues.some((c) => c.trackId === trackId);
    if (hasCues && !force) return false;

    if (hasCues) {
      const removedIds = new Set<string>();
      this.project.cues = this.project.cues.filter((c) => {
        if (c.trackId === trackId) {
          removedIds.add(c.id);
          return false;
        }
        return true;
      });
      if (removedIds.size > 0) {
        this.project.view.selectedCueIds = this.project.view.selectedCueIds.filter(
          (id) => !removedIds.has(id)
        );
      }
    }

    this.project.tracks.splice(idx, 1);
    this.touch();
    this.emit();
    return true;
  }

  // =========================================================================
  // Audio Stash (feature 014) — metadata in project, bytes in a parallel
  // non-undo registry keyed by immutable `blobId` (R2). Entries are never
  // garbage-collected while the session lives (undo snapshots may still
  // reference old blobIds); the registry is reset only with the project.
  // =========================================================================

  private audioBlobs = new Map<string, Uint8Array>();

  public getAudioBlob(blobId: string): Uint8Array | null {
    return this.audioBlobs.get(blobId) ?? null;
  }

  /** Read-only view of the parallel blob registry for `.fw` v8 encoding (T025). */
  public getAudioBlobs(): ReadonlyMap<string, Uint8Array> {
    return this.audioBlobs;
  }

  /**
   * Registers raw bytes under `blobId` OUTSIDE the undoable project state.
   * Used by the import pipeline and (T026) by `.fw` v8 loading. Bytes of a
   * blobId are immutable once set: content changes always mint a new id.
   */
  public registerAudioBlob(blobId: string, bytes: Uint8Array): void {
    this.audioBlobs.set(blobId, bytes);
  }

  private nextAudioAssetId(): string {
    const assets = this.project.audioAssets ?? [];
    const existing = new Set(assets.map((a) => a.id));
    let candidate = '';
    do {
      candidate = `audio-${assets.length + 1}`;
      if (!existing.has(candidate)) return candidate;
      // Collision (ids removed out of order): fall back to the generator.
      return this.generateUniqueId('audio', existing);
    } while (existing.has(candidate));
    return candidate;
  }

  private nextBlobId(): string {
    const existing = new Set(this.audioBlobs.keys());
    let n = this.audioBlobs.size + 1;
    let candidate = `blob-${n}`;
    while (existing.has(candidate)) {
      n += 1;
      candidate = `blob-${n}`;
    }
    return candidate;
  }

  private ensureAudioArrays(): void {
    if (!Array.isArray(this.project.audioAssets)) this.project.audioAssets = [];
    if (!Array.isArray(this.project.audioCues)) this.project.audioCues = [];
  }

  private validateImportInput(input: ImportAudioAssetInput): string | null {
    const name = input.name.trim();
    if (name.length === 0) return 'nome de arquivo inválido.';
    if (name.length > SHOW_LIMITS.MAX_AUDIO_NAME_LEN) {
      return 'nome de arquivo muito longo.';
    }
    if (
      !(AUDIO_FORMAT_ORDER as readonly string[]).includes(input.format)
    ) {
      return 'formato não suportado — use MP3, WAV, OGG, M4A/AAC ou FLAC.';
    }
    if (!Number.isFinite(input.durationSec) || input.durationSec <= 0) {
      return 'duração do arquivo inválida.';
    }
    if (!input.bytes || input.bytes.length === 0) {
      return 'arquivo de áudio vazio ou corrompido.';
    }
    const taken = (this.project.audioAssets ?? []).some((a) => a.name === name);
    if (taken) {
      return `já existe uma música com o nome "${name}" no stash.`;
    }
    return null;
  }

  /**
   * Imports a decoded audio file into the shared stash (FR-008): metadata +
   * bytes in one mutation session (single emit → single undo entry). Rejection
   * is atomic: no mutation, no event. Name conflicts are decided by the UI
   * (Substituir/cópia — FR-017) BEFORE calling; a duplicate here is rejected.
   */
  public importAudioAsset(input: ImportAudioAssetInput): AudioAssetMutationResult {
    const invalid = this.validateImportInput(input);
    if (invalid) return { ok: false, message: invalid };

    this.ensureAudioArrays();
    const blobId = this.nextBlobId();
    this.registerAudioBlob(blobId, input.bytes);
    const asset: AudioAsset = {
      id: this.nextAudioAssetId(),
      name: input.name.trim(),
      format: input.format,
      durationSec: input.durationSec,
      blobId,
    };
    this.project.audioAssets!.push(asset);
    this.touch();
    this.emit();
    return { ok: true, asset };
  }

  /**
   * "Substituir" (FR-017): replaces an asset's CONTENT copy-on-write — new
   * `blobId` + new `durationSec`; previous bytes stay registered so undo
   * snapshots referencing the old id remain consistent (R2). Referencing
   * audio cues keep their trims clamped to the new duration. One emit.
   */
  public replaceAudioAssetContent(
    assetId: string,
    bytes: Uint8Array,
    durationSec: number
  ): AudioAssetMutationResult {
    const asset = (this.project.audioAssets ?? []).find((a) => a.id === assetId);
    if (!asset) return { ok: false, message: 'música não encontrada no stash.' };
    if (!bytes || bytes.length === 0) {
      return { ok: false, message: 'arquivo de áudio vazio ou corrompido.' };
    }
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      return { ok: false, message: 'duração do arquivo inválida.' };
    }

    const blobId = this.nextBlobId();
    this.registerAudioBlob(blobId, bytes);
    asset.blobId = blobId;
    asset.durationSec = durationSec;

    // Blocks survive with trims clamped to the new duration (FR-017).
    if (Array.isArray(this.project.audioCues)) {
      this.project.audioCues = this.project.audioCues.map((c) =>
        c.assetId !== assetId
          ? c
          : {
              ...c,
              ...clampTrimSegment(c.trimStartSec, c.trimEndSec, durationSec),
            }
      );
    }

    this.touch();
    this.emit();
    return { ok: true, asset };
  }

  /**
   * "Adicionar cópia" (FR-017): independent stash item with a "cópia N" name.
   * Bytes are shared through the same immutable `blobId` — safe by R2 and
   * avoids duplicating multi-MB content. One emit.
   */
  public copyAudioAsset(assetId: string): AudioAssetMutationResult {
    const assets = this.project.audioAssets ?? [];
    const src = assets.find((a) => a.id === assetId);
    if (!src) return { ok: false, message: 'música não encontrada no stash.' };

    this.ensureAudioArrays();
    const copy: AudioAsset = {
      id: this.nextAudioAssetId(),
      name: generateCopyName(
        src.name,
        new Set(this.project.audioAssets!.map((a) => a.name))
      ),
      format: src.format,
      durationSec: src.durationSec,
      blobId: src.blobId,
    };
    this.project.audioAssets!.push(copy);
    this.touch();
    this.emit();
    return { ok: true, asset: copy };
  }

  /**
   * Deletes an asset WITH the cascade of referencing audio cues as ONE
   * reversible operation (FR-014): single mutation session → a single undo
   * entry captures asset + cues together. Bytes stay registered (undo may
   * restore metadata referencing them). Returns false when unknown/atomic no-op.
   */
  public deleteAudioAsset(assetId: string): boolean {
    const assets = this.project.audioAssets ?? [];
    if (!assets.some((a) => a.id === assetId)) return false;

    const cascade = purgeAssetReferences(
      assetId,
      assets,
      this.project.audioCues ?? []
    );
    this.ensureAudioArrays();
    this.project.audioAssets = cascade.assets;
    this.project.audioCues = cascade.cues;
    this.touch();
    this.emit();
    return true;
  }

  // =========================================================================
  // Audio Cues (feature 014 — T015): CRUD with the same exclusive-occupancy
  // rules as ShowCue, cross-type guards (FR-012) and trim clamping (FR-009).
  // Block duration on the global axis = used segment (trimEnd - trimStart);
  // R6: show-duration expansion uses startTime + used segment.
  // =========================================================================

  private nextAudioCueId(): string {
    const cues = this.project.audioCues ?? [];
    const existing = new Set(cues.map((c) => c.id));
    let candidate = '';
    do {
      candidate = `acue-${cues.length + 1}`;
      if (!existing.has(candidate)) return candidate;
      // Collision (ids removed out of order): fall back to the generator.
      return this.generateUniqueId('acue', existing);
    } while (existing.has(candidate));
    return candidate;
  }

  public getAudioCueById(cueId: string): AudioCue | null {
    return (this.project.audioCues ?? []).find((c) => c.id === cueId) ?? null;
  }

  private getAudioAssetById(assetId: string): AudioAsset | null {
    return (this.project.audioAssets ?? []).find((a) => a.id === assetId) ?? null;
  }

  /** Used segment of an audio block on the global timeline axis. */
  private audioCueUsedSec(cue: AudioCue): number {
    return Math.max(0, cue.trimEndSec - cue.trimStartSec);
  }

  /** FR-012: a track only accepts audio blocks when its layer kind is 'audio'. */
  private isAudioTrack(trackId: string): boolean {
    const layer = this.getLayerForTrack(trackId);
    return layer !== null && layer.kind === 'audio';
  }

  private hasAudioTrackOverlap(
    trackId: string,
    startTime: number,
    durationSec: number,
    excludeCueId?: string
  ): boolean {
    const endTime = startTime + durationSec;
    for (const c of this.project.audioCues ?? []) {
      if (c.trackId !== trackId) continue;
      if (excludeCueId && c.id === excludeCueId) continue;
      const otherEnd = c.startTime + this.audioCueUsedSec(c);
      if (startTime < otherEnd - OVERLAP_EPS && endTime > c.startTime + OVERLAP_EPS) {
        return true;
      }
    }
    return false;
  }

  /**
   * Places an audio block on a specific track. Default trim = the full asset
   * duration `[0, durationSec]` (FR-009), clamped defensively. Rejects (null,
   * no mutation) when the track belongs to a fireworks layer, the asset is
   * missing or the ids are unknown (FR-012). Negative start times clamp to 0.
   */
  public addAudioCue(input: AddAudioCueInput): AudioCue | null {
    if (!this.isAudioTrack(input.trackId)) return null;
    const asset = this.getAudioAssetById(input.assetId);
    if (!asset) return null;

    this.ensureAudioArrays();
    const startTime = roundTime(clamp(input.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC));
    const segment = clampTrimSegment(
      input.trimStartSec ?? 0,
      input.trimEndSec ?? asset.durationSec,
      asset.durationSec
    );
    const cue: AudioCue = {
      id: this.nextAudioCueId(),
      trackId: input.trackId,
      assetId: asset.id,
      startTime,
      trimStartSec: segment.trimStartSec,
      trimEndSec: segment.trimEndSec,
    };
    this.project.audioCues!.push(cue);
    this.ensureDurationFits(startTime, this.audioCueUsedSec(cue));
    this.touch();
    this.emit();
    return cue;
  }

  /**
   * Feature 016 (T029b, FR-015) — non-mutating placement probe for the MCP
   * `manage_audio` handler. Resolves startTime/trim EXACTLY like
   * `addAudioCue` (same clamp + rounding) and reports whether the slot is
   * free, so callers can reject overlaps BEFORE mutating — the mutator
   * itself deliberately does not check exclusive occupancy.
   */
  public probeAudioCuePlacement(
    input: AddAudioCueInput
  ):
    | { ok: true; startTime: number; usedSec: number }
    | { ok: false; reason: 'wrong_layer' | 'unknown_asset' | 'overlap' } {
    if (!this.isAudioTrack(input.trackId)) return { ok: false, reason: 'wrong_layer' };
    const asset = this.getAudioAssetById(input.assetId);
    if (!asset) return { ok: false, reason: 'unknown_asset' };

    const startTime = roundTime(clamp(input.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC));
    const segment = clampTrimSegment(
      input.trimStartSec ?? 0,
      input.trimEndSec ?? asset.durationSec,
      asset.durationSec
    );
    const usedSec = Math.max(0, segment.trimEndSec - segment.trimStartSec);
    if (this.hasAudioTrackOverlap(input.trackId, startTime, usedSec)) {
      return { ok: false, reason: 'overlap' };
    }
    return { ok: true, startTime, usedSec };
  }

  /**
   * Allocates a free track for audio drops: scans the target layer's tracks
   * top-to-bottom (NEVER across layers — FR-012/parity with sky drops) and
   * creates a new track INSIDE that same layer when all of them collide.
   * Falls back to the first audio-kind layer when `layerId` is unknown or
   * fireworks; null only when the project has no audio layer at all.
   */
  public findAudioTrackForDrop(
    layerId: string,
    startTime: number,
    durationSec: number
  ): AudioDropTrackAllocation | null {
    let targetLayer = this.getLayerById(layerId);
    if (!targetLayer || targetLayer.kind !== 'audio') {
      targetLayer = this.project.layers.find((l) => l.kind === 'audio') ?? null;
    }
    if (!targetLayer) return null;

    for (const track of this.getTracksInLayer(targetLayer.id)) {
      if (!this.hasAudioTrackOverlap(track.id, startTime, durationSec)) {
        return {
          layerId: targetLayer.id,
          trackId: track.id,
          createdNewTrack: false,
        };
      }
    }
    const created = this.addTrack(targetLayer.id);
    if (created) {
      return {
        layerId: targetLayer.id,
        trackId: created.id,
        createdNewTrack: true,
      };
    }
    return null;
  }

  /**
   * Non-overlapping move for audio blocks — same flush-boundary rules as
   * `moveCueNonOverlapping` (left/right flush candidates around colliding
   * cues, closest within snapping distance, otherwise keep position).
   * Cross-type targets (fireworks tracks) reject with null, cue intact.
   */
  public moveAudioCue(
    cueId: string,
    targetTrackId: string,
    desiredStartTime: number
  ): AudioCue | null {
    const cue = this.getAudioCueById(cueId);
    if (!cue) return null;
    if (!this.isAudioTrack(targetTrackId)) return null;

    const dur = this.audioCueUsedSec(cue);
    const desiredStart = roundTime(
      clamp(desiredStartTime, 0, SHOW_LIMITS.MAX_DURATION_SEC)
    );

    let resolvedStart = desiredStart;
    if (this.hasAudioTrackOverlap(targetTrackId, desiredStart, dur, cueId)) {
      const candidates: number[] = [];
      for (const other of this.project.audioCues ?? []) {
        if (other.trackId !== targetTrackId || other.id === cueId) continue;
        const otherEnd = roundTime(other.startTime + this.audioCueUsedSec(other));
        if (
          desiredStart < otherEnd - OVERLAP_EPS &&
          desiredStart + dur > other.startTime + OVERLAP_EPS
        ) {
          const leftFlush = roundTime(other.startTime - dur);
          if (
            leftFlush >= 0 &&
            !this.hasAudioTrackOverlap(targetTrackId, leftFlush, dur, cueId)
          ) {
            candidates.push(leftFlush);
          }
          const rightFlush = otherEnd;
          if (
            rightFlush <= SHOW_LIMITS.MAX_DURATION_SEC &&
            !this.hasAudioTrackOverlap(targetTrackId, rightFlush, dur, cueId)
          ) {
            candidates.push(rightFlush);
          }
        }
      }

      let bestCand: number | null = null;
      let bestDist = Infinity;
      const maxClampDist = dur + 0.05;
      for (const cand of candidates) {
        const dist = Math.abs(cand - desiredStart);
        if (dist <= maxClampDist && dist < bestDist) {
          bestDist = dist;
          bestCand = cand;
        }
      }

      if (bestCand !== null) {
        resolvedStart = bestCand;
      } else {
        // Blocked: keep the cue at its last valid non-overlapping position.
        return cue;
      }
    }

    if (targetTrackId === cue.trackId && resolvedStart === cue.startTime) {
      return cue;
    }

    cue.trackId = targetTrackId;
    cue.startTime = resolvedStart;
    this.ensureDurationFits(resolvedStart, dur);
    this.touch();
    this.emit();
    return cue;
  }

  /**
   * Duplicates an audio block preserving asset reference and trim segment —
   * the stash is shared, so NO binary clone happens (FR-014 symmetry). The
   * copy is placed 0.5s after the original via `findAudioTrackForDrop`
   * (never overlapping the source, same rule as fireworks duplication).
   */
  public duplicateAudioCue(cueId: string): AudioCue | null {
    const src = this.getAudioCueById(cueId);
    if (!src) return null;
    const asset = this.getAudioAssetById(src.assetId);
    if (!asset) return null;
    const srcLayer = this.getLayerForTrack(src.trackId);
    if (!srcLayer) return null;

    const dur = this.audioCueUsedSec(src);
    const nextStart = Math.min(
      SHOW_LIMITS.MAX_DURATION_SEC,
      roundTime(src.startTime + 0.5)
    );
    const allocation = this.findAudioTrackForDrop(srcLayer.id, nextStart, dur);
    if (!allocation) return null;

    this.ensureAudioArrays();
    const cue: AudioCue = {
      id: this.nextAudioCueId(),
      trackId: allocation.trackId,
      assetId: src.assetId,
      startTime: nextStart,
      trimStartSec: src.trimStartSec,
      trimEndSec: src.trimEndSec,
    };
    this.project.audioCues!.push(cue);
    this.ensureDurationFits(nextStart, dur);
    this.touch();
    this.emit();
    return cue;
  }

  public removeAudioCue(cueId: string): boolean {
    const cues = this.project.audioCues ?? [];
    const idx = cues.findIndex((c) => c.id === cueId);
    if (idx < 0) return false;
    cues.splice(idx, 1);
    this.touch();
    this.emit();
    return true;
  }

  /**
   * Trim-handle resize (FR-009): clamps into `[0, durationSec]` guaranteeing
   * at least MIN_AUDIO_BLOCK_SEC of used segment — handles never cross,
   * invert or zero out. Unknown cue/asset rejects with null (no mutation).
   */
  public resizeAudioCueTrim(
    cueId: string,
    trimStartSec: number,
    trimEndSec: number
  ): AudioCue | null {
    const cue = this.getAudioCueById(cueId);
    if (!cue) return null;
    const asset = this.getAudioAssetById(cue.assetId);
    if (!asset) return null;

    const segment = clampTrimSegment(trimStartSec, trimEndSec, asset.durationSec);
    if (
      segment.trimStartSec === cue.trimStartSec &&
      segment.trimEndSec === cue.trimEndSec
    ) {
      return cue;
    }
    cue.trimStartSec = segment.trimStartSec;
    cue.trimEndSec = segment.trimEndSec;
    this.touch();
    this.emit();
    return cue;
  }

  /**
   * Pastes an `audio-cues` clipboard envelope into the ACTIVE layer (must be
   * audio-kind — FR-012 cross-type rejection). FR-011: every entry needs its
   * asset BY NAME in the destination stash; a missing song rejects the WHOLE
   * payload atomically with a re-import instruction. Anchoring mirrors the
   * fireworks `cues` paste: the smallest payload startTime is remapped onto
   * `anchorSec` (default: playhead), preserving relative intervals. Trims are
   * clamped to each asset's duration at paste time. One mutation session →
   * one undo entry; rejections never mutate and never emit.
   */
  public pasteAudioCuesEnvelope(
    envelope: ShowClipboardAudioCuesEnvelope | string,
    anchorSec?: number
  ): PasteAudioCuesResult {
    const reject = (
      reason: ClipboardRejectionReason,
      message: string
    ): PasteAudioCuesResult => ({
      ok: false,
      reason,
      message,
      pastedCount: 0,
      trackCount: 0,
      layerId: null,
      cues: [],
    });

    let parsed: ShowClipboardAudioCuesEnvelope;
    if (typeof envelope === 'string') {
      const result = parseClipboardText(envelope);
      if (!result.ok) return reject(result.reason, result.message);
      if (result.envelope.format !== 'audio-cues') {
        return reject(
          'INVALID_ENVELOPE',
          'o envelope não contém blocos de áudio para colar.'
        );
      }
      parsed = result.envelope;
    } else {
      parsed = envelope;
      if (parsed.format !== 'audio-cues') {
        return reject(
          'INVALID_ENVELOPE',
          'o envelope não contém blocos de áudio para colar.'
        );
      }
    }

    if (!Array.isArray(parsed.cues) || parsed.cues.length === 0) {
      return reject('INVALID_ENVELOPE', 'o envelope não contém blocos de áudio para colar.');
    }

    const activeLayerId = this.getActiveLayerId();
    const activeLayer = activeLayerId ? this.getLayerById(activeLayerId) : null;
    if (!activeLayer || activeLayer.kind !== 'audio') {
      return reject(
        'INVALID_ENVELOPE',
        'blocos de áudio só podem ser colados em uma camada de áudio.'
      );
    }

    // FR-011: resolve assets BY NAME before any mutation (atomic rejection).
    const stashAssets = this.project.audioAssets ?? [];
    const resolved: Array<{
      entry: ShowClipboardAudioCuesEnvelope['cues'][number];
      asset: AudioAsset;
    }> = [];
    for (const entry of parsed.cues) {
      const asset = stashAssets.find((a) => a.name === entry.assetName);
      if (!asset) {
        return reject(
          'INVALID_CUE',
          `a música "${entry.assetName}" não está no stash — reimporte o arquivo para colar os blocos.`
        );
      }
      resolved.push({ entry, asset });
    }

    const minStart = Math.min(...parsed.cues.map((c) => c.startTimeSec));
    const anchor =
      typeof anchorSec === 'number' && Number.isFinite(anchorSec)
        ? anchorSec
        : this.project.view.playheadSec;
    const offset = anchor - minStart;
    const ordered = [...resolved].sort(
      (a, b) => a.entry.startTimeSec - b.entry.startTimeSec
    );

    const created: AudioCue[] = [];
    const trackIds = new Set<string>();
    this.ensureAudioArrays();

    this.batchDepth += 1;
    try {
      for (const { entry, asset } of ordered) {
        const startTime = roundTime(
          clamp(entry.startTimeSec + offset, 0, SHOW_LIMITS.MAX_DURATION_SEC)
        );
        const segment = clampTrimSegment(
          entry.trimStartSec,
          entry.trimEndSec,
          asset.durationSec
        );
        const dur = segment.trimEndSec - segment.trimStartSec;
        const allocation = this.findAudioTrackForDrop(
          activeLayer.id,
          startTime,
          dur
        );
        if (!allocation) continue; // Defensive: layer vanished mid-paste.
        trackIds.add(allocation.trackId);
        const cue: AudioCue = {
          id: this.nextAudioCueId(),
          trackId: allocation.trackId,
          assetId: asset.id,
          startTime,
          trimStartSec: segment.trimStartSec,
          trimEndSec: segment.trimEndSec,
        };
        this.project.audioCues!.push(cue);
        created.push(cue);
        this.ensureDurationFits(startTime, dur);
      }
    } finally {
      this.batchDepth -= 1;
    }

    if (created.length === 0) {
      return reject('INVALID_CUE', 'nenhum bloco de áudio pôde ser colado.');
    }

    this.touch();
    this.emit();
    return {
      ok: true,
      pastedCount: created.length,
      trackCount: trackIds.size,
      layerId: activeLayer.id,
      cues: created,
    };
  }

  // =========================================================================
  // Exclusive-Occupancy Drop Allocation & Non-Overlapping Move
  // =========================================================================

  public findTrackInLayerForDrop(
    target: { trackId?: string; layerId?: string },
    startTime: number,
    durationSec: number
  ): string {
    const preferredTrack = target.trackId ? this.getTrackById(target.trackId) : null;
    const targetLayerId =
      preferredTrack?.layerId ??
      (target.layerId && this.getLayerById(target.layerId) ? target.layerId : null) ??
      this.project.layers[0].id;

    if (
      preferredTrack &&
      preferredTrack.layerId === targetLayerId &&
      !this.hasTrackOverlap(preferredTrack.id, startTime, durationSec)
    ) {
      return preferredTrack.id;
    }

    const layerTracks = this.getTracksInLayer(targetLayerId);
    for (const track of layerTracks) {
      if (!this.hasTrackOverlap(track.id, startTime, durationSec)) {
        return track.id;
      }
    }

    const created = this.addTrack(targetLayerId);
    if (created) return created.id;
    return preferredTrack?.id ?? layerTracks[0].id;
  }

  public findTrackForSimultaneousDrop(
    preferredTrackId: string,
    startTime: number,
    durationSec = SHOW_LIMITS.DEFAULT_CUE_DURATION_FALLBACK
  ): string {
    return this.findTrackInLayerForDrop(
      { trackId: preferredTrackId },
      startTime,
      durationSec
    );
  }

  /**
   * Allocates a free track for sky-drop / auto-track placement:
   * - Targets `preferredLayerId` if valid; otherwise the first visible layer
   *   (falling back to `layers[0]` with `fellBackToHiddenLayer = true` if all layers are hidden).
   * - Scans tracks top-to-bottom strictly inside that target layer (never jumps across layers).
   * - Automatically creates a new track inside that same layer when all its tracks collide.
   */
  public findTrackForSkyDrop(
    startTime: number,
    durationSec: number,
    preferredLayerId?: string
  ): SkyDropTrackAllocation {
    let targetLayer =
      preferredLayerId !== undefined
        ? this.getLayerById(preferredLayerId)
        : null;
    let fellBackToHiddenLayer = false;

    if (!targetLayer) {
      const firstVisible = this.project.layers.find((l) => l.visible) ?? null;
      if (firstVisible) {
        targetLayer = firstVisible;
      } else {
        targetLayer = this.project.layers[0];
        fellBackToHiddenLayer = true;
      }
    } else if (!targetLayer.visible) {
      fellBackToHiddenLayer = true;
    }

    const layerTracks = this.getTracksInLayer(targetLayer.id);
    for (const track of layerTracks) {
      if (!this.hasTrackOverlap(track.id, startTime, durationSec)) {
        return {
          layerId: targetLayer.id,
          trackId: track.id,
          createdNewTrack: false,
          fellBackToHiddenLayer,
        };
      }
    }

    const created = this.addTrack(targetLayer.id);
    if (created) {
      return {
        layerId: targetLayer.id,
        trackId: created.id,
        createdNewTrack: true,
        fellBackToHiddenLayer,
      };
    }

    return {
      layerId: targetLayer.id,
      trackId: layerTracks[0].id,
      createdNewTrack: false,
      fellBackToHiddenLayer,
    };
  }

  public moveCueNonOverlapping(
    cueId: string,
    targetTrackId: string,
    desiredStartTime: number
  ): ShowCue | null {
    const cue = this.project.cues.find((c) => c.id === cueId);
    if (!cue) return null;
    if (!this.getTrackById(targetTrackId)) return null;

    const dur = resolveCueTiming(cue).totalDurationSec;
    const desiredStart = roundTime(
      clamp(desiredStartTime, 0, SHOW_LIMITS.MAX_DURATION_SEC)
    );

    let resolvedTrackId = targetTrackId;
    let resolvedStart = desiredStart;

    if (this.hasTrackOverlap(targetTrackId, desiredStart, dur, cueId)) {
      // Collect flush-boundary candidates around colliding cues on targetTrackId
      const candidates: number[] = [];
      for (const other of this.project.cues) {
        if (other.trackId !== targetTrackId || other.id === cueId) continue;
        const otherDur = resolveCueTiming(other).totalDurationSec;
        const otherEnd = roundTime(other.startTime + otherDur);
        if (
          desiredStart < otherEnd - OVERLAP_EPS &&
          desiredStart + dur > other.startTime + OVERLAP_EPS
        ) {
          const leftFlush = roundTime(other.startTime - dur);
          if (
            leftFlush >= 0 &&
            !this.hasTrackOverlap(targetTrackId, leftFlush, dur, cueId)
          ) {
            candidates.push(leftFlush);
          }
          const rightFlush = otherEnd;
          if (
            rightFlush <= SHOW_LIMITS.MAX_DURATION_SEC &&
            !this.hasTrackOverlap(targetTrackId, rightFlush, dur, cueId)
          ) {
            candidates.push(rightFlush);
          }
        }
      }

      // Pick closest valid flush candidate within reasonable snapping distance
      let bestCand: number | null = null;
      let bestDist = Infinity;
      const maxClampDist = dur + 0.05;
      for (const cand of candidates) {
        const dist = Math.abs(cand - desiredStart);
        if (dist <= maxClampDist && dist < bestDist) {
          bestDist = dist;
          bestCand = cand;
        }
      }

      if (bestCand !== null) {
        resolvedStart = bestCand;
      } else {
        // Blocked: keep cue at its last valid non-overlapping position
        return cue;
      }
    }

    if (resolvedTrackId === cue.trackId && resolvedStart === cue.startTime) {
      return cue;
    }

    cue.trackId = resolvedTrackId;
    cue.startTime = resolvedStart;
    this.ensureDurationFits(resolvedStart, dur);
    this.touch();
    this.emit();
    return cue;
  }

  // =========================================================================
  // Cue CRUD & Direct-Manipulation Timing (Peak Drag & Duration Stretch)
  // =========================================================================

  public addCue(input: AddCueInput): ShowCue | null {
    if (!isValidFireworkType(input.type) || !isValidColorPalette(input.colorPalette)) {
      return null;
    }
    const trackExists = this.project.tracks.some((t) => t.id === input.trackId);
    if (!trackExists) return null;
    // FR-012: fireworks never land on audio-layer tracks (cross-type guard).
    const targetLayer = this.getLayerForTrack(input.trackId);
    if (targetLayer?.kind === 'audio') return null;

    const existingIds = new Set(this.project.cues.map((c) => c.id));
    const defaults = this.nextDefaultSkyPosition();
    const startTime = roundTime(clamp(input.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC));

    const cue: ShowCue = {
      id: this.generateUniqueId('cue', existingIds),
      trackId: input.trackId,
      type: input.type,
      colorPalette: input.colorPalette,
      seed:
        input.seed !== undefined
          ? sanitizeSeed(input.seed, generateRandomSeed())
          : generateRandomSeed(),
      startTime,
      x: clamp(input.x ?? defaults.x, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X),
      y: clamp(input.y ?? defaults.y, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y),
    };

    if (cue.colorPalette === 'custom') {
      cue.customColorHex = normalizeCustomColorHex(input.customColorHex);
    }

    if (input.customAscentSec !== undefined && Number.isFinite(input.customAscentSec)) {
      cue.customAscentSec =
        cue.type === 'mine'
          ? 0
          : round2(
              clamp(input.customAscentSec, MIN_ASCENT_SEC, SHOW_LIMITS.MAX_ASCENT_SEC)
            );
    }
    if (
      input.customAfterglowSec !== undefined &&
      Number.isFinite(input.customAfterglowSec)
    ) {
      cue.customAfterglowSec = round2(
        clamp(input.customAfterglowSec, MIN_AFTERGLOW_SEC, SHOW_LIMITS.MAX_AFTERGLOW_SEC)
      );
    }

    if (hasRocketAscent(cue.type)) {
      if (input.launchX !== undefined && Number.isFinite(input.launchX)) {
        cue.launchX = sanitizeLaunchX(input.launchX);
      }
      if (
        input.launchAngleDeg !== undefined &&
        Number.isFinite(input.launchAngleDeg)
      ) {
        cue.launchAngleDeg = sanitizeLaunchAngleDeg(input.launchAngleDeg);
      }
      if (
        input.swayIntensity !== undefined &&
        Number.isFinite(input.swayIntensity)
      ) {
        cue.swayIntensity = sanitizeSwayIntensity(input.swayIntensity);
      }
    }

    // Feature 015: explosion scale is per-cue authorial state, independent of ascent style.
    if (input.explosionScalePct !== undefined && Number.isFinite(input.explosionScalePct)) {
      cue.explosionScalePct = sanitizeExplosionScalePct(input.explosionScalePct);
    }

    // Feature 023: per-cue ascent-presentation overrides (strict booleans only).
    if (typeof input.hideAscentVisuals === 'boolean') {
      cue.hideAscentVisuals = input.hideAscentVisuals;
    }
    if (typeof input.muteLaunchAudio === 'boolean') {
      cue.muteLaunchAudio = input.muteLaunchAudio;
    }

    const resolvedDuration = input.cueDurationSec ?? resolveCueTiming(cue).totalDurationSec;
    this.project.cues.push(cue);
    this.ensureDurationFits(cue.startTime, resolvedDuration);
    this.project.view.selectedCueIds = [cue.id];
    this.touch();
    this.emit();
    return cue;
  }

  public updateCue(cueId: string, patch: UpdateCuePatch): ShowCue | null {
    const cue = this.project.cues.find((c) => c.id === cueId);
    if (!cue) return null;

    let changed = false;

    if (patch.trackId !== undefined || patch.startTime !== undefined) {
      const targetTrackId = patch.trackId ?? cue.trackId;
      const targetStart = patch.startTime ?? cue.startTime;
      const beforeTrack = cue.trackId;
      const beforeStart = cue.startTime;
      this.moveCueNonOverlapping(cueId, targetTrackId, targetStart);
      if (cue.trackId !== beforeTrack || cue.startTime !== beforeStart) {
        // moveCueNonOverlapping already touched & emitted; check remaining fields
        changed = false;
      }
    }

    if (
      patch.type !== undefined &&
      patch.type !== cue.type &&
      isValidFireworkType(patch.type)
    ) {
      const nextType = patch.type;
      const switchingMine = nextType === 'mine' || cue.type === 'mine';
      let nextAscent = switchingMine ? undefined : cue.customAscentSec;
      let nextAfterglow = cue.customAfterglowSec;
      const targetY =
        patch.y !== undefined
          ? clamp(patch.y, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y)
          : cue.y;

      const nextNeighbor = this.findNextCueOnTrack(
        cue.trackId,
        cue.startTime + OVERLAP_EPS,
        cue.id
      );
      if (nextNeighbor) {
        const availableGap = round2(nextNeighbor.startTime - cue.startTime);
        if (availableGap < MIN_CUE_DURATION_SEC - OVERLAP_EPS) {
          return null;
        }
        const candTiming = resolveCueTiming({
          type: nextType,
          y: targetY,
          customAscentSec: nextAscent,
          customAfterglowSec: nextAfterglow,
        });
        if (candTiming.totalDurationSec > availableGap + OVERLAP_EPS) {
          if (hasRocketAscent(nextType)) {
            const maxAscent = Math.max(
              MIN_ASCENT_SEC,
              round2(availableGap - MIN_AFTERGLOW_SEC)
            );
            const fittedAscent = round2(
              clamp(candTiming.ascentSec, MIN_ASCENT_SEC, maxAscent)
            );
            const fittedAfterglow = Math.max(
              MIN_AFTERGLOW_SEC,
              round2(availableGap - fittedAscent)
            );
            if (fittedAscent + fittedAfterglow > availableGap + OVERLAP_EPS) {
              return null;
            }
            nextAscent = fittedAscent;
            nextAfterglow = fittedAfterglow;
          } else {
            const fittedAfterglow = round2(
              clamp(availableGap, MIN_AFTERGLOW_SEC, SHOW_LIMITS.MAX_AFTERGLOW_SEC)
            );
            if (fittedAfterglow > availableGap + OVERLAP_EPS) {
              return null;
            }
            nextAscent = undefined;
            nextAfterglow = fittedAfterglow;
          }
        }
      }

      cue.type = nextType;
      if (!hasRocketAscent(nextType)) {
        delete cue.launchX;
        delete cue.launchAngleDeg;
        delete cue.swayIntensity;
      }
      if (nextAscent === undefined) {
        delete cue.customAscentSec;
      } else {
        cue.customAscentSec = nextAscent;
      }
      if (nextAfterglow === undefined) {
        delete cue.customAfterglowSec;
      } else {
        cue.customAfterglowSec = nextAfterglow;
      }
      this.ensureDurationFits(cue.startTime, resolveCueTiming(cue).totalDurationSec);
      changed = true;
    }

    if (
      patch.colorPalette !== undefined &&
      isValidColorPalette(patch.colorPalette)
    ) {
      if (patch.colorPalette !== cue.colorPalette) {
        cue.colorPalette = patch.colorPalette;
        changed = true;
      }
      if (cue.colorPalette === 'custom') {
        const nextHex = normalizeCustomColorHex(
          patch.customColorHex ?? cue.customColorHex ?? DEFAULT_CUSTOM_COLOR_HEX
        );
        if (cue.customColorHex !== nextHex) {
          cue.customColorHex = nextHex;
          changed = true;
        }
      } else if (cue.customColorHex !== undefined) {
        delete cue.customColorHex;
        changed = true;
      }
    } else if (patch.customColorHex !== undefined && cue.colorPalette === 'custom') {
      const nextHex = normalizeCustomColorHex(
        patch.customColorHex,
        cue.customColorHex ?? DEFAULT_CUSTOM_COLOR_HEX
      );
      if (cue.customColorHex !== nextHex) {
        cue.customColorHex = nextHex;
        changed = true;
      }
    }

    if (patch.seed !== undefined) {
      const nextSeed = sanitizeSeed(patch.seed, cue.seed);
      if (nextSeed !== cue.seed) {
        cue.seed = nextSeed;
        changed = true;
      }
    }
    if (patch.x !== undefined) {
      const nextX = clamp(patch.x, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X);
      if (nextX !== cue.x) {
        cue.x = nextX;
        changed = true;
      }
    }
    if (patch.y !== undefined) {
      const nextY = clamp(patch.y, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y);
      if (nextY !== cue.y) {
        const prevResolved = resolveCueTiming(cue);
        cue.y = nextY;
        // Guard uncustomized cues against overflowing into a right neighbor when height increases
        if (cue.customAscentSec === undefined && cue.customAfterglowSec === undefined) {
          const nextNeighbor = this.findNextCueOnTrack(
            cue.trackId,
            cue.startTime + OVERLAP_EPS,
            cue.id
          );
          if (nextNeighbor) {
            const maxSpan = nextNeighbor.startTime - cue.startTime;
            const nextTotal = resolveCueTiming(cue).totalDurationSec;
            if (nextTotal > maxSpan + OVERLAP_EPS) {
              cue.customAscentSec = prevResolved.ascentSec;
              cue.customAfterglowSec = prevResolved.afterglowSec;
            }
          }
        }
        changed = true;
      }
    }

    if (hasRocketAscent(cue.type)) {
      if (patch.launchX === null) {
        if (cue.launchX !== undefined) {
          delete cue.launchX;
          changed = true;
        }
      } else if (patch.launchX !== undefined && Number.isFinite(patch.launchX)) {
        const nextLaunchX = sanitizeLaunchX(patch.launchX);
        if (cue.launchX !== nextLaunchX) {
          cue.launchX = nextLaunchX;
          changed = true;
        }
      }

      if (patch.launchAngleDeg === null) {
        if (cue.launchAngleDeg !== undefined) {
          delete cue.launchAngleDeg;
          changed = true;
        }
      } else if (
        patch.launchAngleDeg !== undefined &&
        Number.isFinite(patch.launchAngleDeg)
      ) {
        const nextAngle = sanitizeLaunchAngleDeg(patch.launchAngleDeg);
        if (cue.launchAngleDeg !== nextAngle) {
          cue.launchAngleDeg = nextAngle;
          changed = true;
        }
      }

      if (patch.swayIntensity === null) {
        if (cue.swayIntensity !== undefined) {
          delete cue.swayIntensity;
          changed = true;
        }
      } else if (
        patch.swayIntensity !== undefined &&
        Number.isFinite(patch.swayIntensity)
      ) {
        const nextSway = sanitizeSwayIntensity(patch.swayIntensity);
        if (cue.swayIntensity !== nextSway) {
          cue.swayIntensity = nextSway;
          changed = true;
        }
      }
    }

    // Feature 015: explosion scale factor — clamped (never rejected), null removes the field.
    if (patch.explosionScalePct !== undefined) {
      if (patch.explosionScalePct === null) {
        if (cue.explosionScalePct !== undefined) {
          delete cue.explosionScalePct;
          changed = true;
        }
      } else if (Number.isFinite(patch.explosionScalePct)) {
        const nextScale = sanitizeExplosionScalePct(patch.explosionScalePct);
        if (cue.explosionScalePct !== nextScale) {
          cue.explosionScalePct = nextScale;
          changed = true;
        }
      }
    }

    // Feature 023: ascent-presentation overrides — strict equality, null removes (inherit).
    if (patch.hideAscentVisuals !== undefined) {
      if (patch.hideAscentVisuals === null) {
        if (cue.hideAscentVisuals !== undefined) {
          delete cue.hideAscentVisuals;
          changed = true;
        }
      } else if (cue.hideAscentVisuals !== patch.hideAscentVisuals) {
        cue.hideAscentVisuals = patch.hideAscentVisuals;
        changed = true;
      }
    }
    if (patch.muteLaunchAudio !== undefined) {
      if (patch.muteLaunchAudio === null) {
        if (cue.muteLaunchAudio !== undefined) {
          delete cue.muteLaunchAudio;
          changed = true;
        }
      } else if (cue.muteLaunchAudio !== patch.muteLaunchAudio) {
        cue.muteLaunchAudio = patch.muteLaunchAudio;
        changed = true;
      }
    }

    if (!changed) return cue;
    this.touch();
    this.emit();
    return cue;
  }

  public updateCuePeak(cueId: string, nextAscentSec: number): ShowCue | null {
    const cue = this.project.cues.find((c) => c.id === cueId);
    if (!cue) return null;

    const resolved = resolveCueTiming(cue);
    if (!resolved.hasAscent) {
      return cue;
    }

    const total = resolved.totalDurationSec;
    const maxAscent = Math.max(MIN_ASCENT_SEC, round2(total - MIN_AFTERGLOW_SEC));
    const clampedAscent = round2(clamp(nextAscentSec, MIN_ASCENT_SEC, maxAscent));
    const nextAfterglow = Math.max(MIN_AFTERGLOW_SEC, round2(total - clampedAscent));

    if (
      cue.customAscentSec === clampedAscent &&
      cue.customAfterglowSec === nextAfterglow
    ) {
      return cue;
    }

    cue.customAscentSec = clampedAscent;
    cue.customAfterglowSec = nextAfterglow;
    this.touch();
    this.emit();
    return cue;
  }

  public resizeCueDuration(
    cueId: string,
    nextTotalSec: number,
    peakRatio?: number
  ): ShowCue | null {
    const cue = this.project.cues.find((c) => c.id === cueId);
    if (!cue) return null;

    const resolved = resolveCueTiming(cue);
    const nextNeighbor = this.findNextCueOnTrack(
      cue.trackId,
      cue.startTime + OVERLAP_EPS,
      cue.id
    );
    const maxBeforeNeighbor = nextNeighbor
      ? Math.max(0, round2(nextNeighbor.startTime - cue.startTime))
      : Infinity;

    const minTotal = getMinCueDuration(cue.type, cue.y);
    const upperBound = Math.min(MAX_CUE_DURATION_SEC, maxBeforeNeighbor);
    const effectiveMin = Math.min(minTotal, upperBound);
    const targetTotal = round2(clamp(nextTotalSec, effectiveMin, upperBound));

    let nextAscent: number;
    let nextAfterglow: number;

    if (resolved.hasAscent) {
      const ratio =
        peakRatio !== undefined && Number.isFinite(peakRatio)
          ? clamp(peakRatio, 0.05, 0.95)
          : resolved.ascentSec / Math.max(0.1, resolved.totalDurationSec);
      const maxAscent = Math.max(MIN_ASCENT_SEC, round2(targetTotal - MIN_AFTERGLOW_SEC));
      nextAscent = round2(clamp(targetTotal * ratio, MIN_ASCENT_SEC, maxAscent));
      nextAfterglow = Math.max(MIN_AFTERGLOW_SEC, round2(targetTotal - nextAscent));
    } else {
      nextAscent = 0;
      nextAfterglow = Math.max(MIN_AFTERGLOW_SEC, targetTotal);
    }

    if (
      cue.customAscentSec === nextAscent &&
      cue.customAfterglowSec === nextAfterglow
    ) {
      return cue;
    }

    cue.customAscentSec = nextAscent;
    cue.customAfterglowSec = nextAfterglow;
    this.ensureDurationFits(cue.startTime, resolveCueTiming(cue).totalDurationSec);
    this.touch();
    this.emit();
    return cue;
  }

  public duplicateCue(cueId: string, cueDurationSec?: number): ShowCue | null {
    const src = this.project.cues.find((c) => c.id === cueId);
    if (!src) return null;

    const durationSec = cueDurationSec ?? resolveCueTiming(src).totalDurationSec;
    const nextStart = Math.min(SHOW_LIMITS.MAX_DURATION_SEC, roundTime(src.startTime + 0.5));
    const targetTrackId = this.findTrackInLayerForDrop(
      { trackId: src.trackId },
      nextStart,
      durationSec
    );

    return this.addCue({
      trackId: targetTrackId,
      type: src.type,
      colorPalette: src.colorPalette,
      customColorHex: src.customColorHex,
      seed: generateRandomSeed(src.seed),
      startTime: nextStart,
      x: clamp(src.x + 0.05, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X),
      y: src.y,
      cueDurationSec: durationSec,
      customAscentSec: src.customAscentSec,
      customAfterglowSec: src.customAfterglowSec,
      launchX: src.launchX,
      launchAngleDeg: src.launchAngleDeg,
      swayIntensity: src.swayIntensity,
      // Feature 015 (T025): duplication preserves the manual explosion scale.
      explosionScalePct: src.explosionScalePct,
      // Feature 023 (T033): duplication preserves the per-cue ascent overrides.
      hideAscentVisuals: src.hideAscentVisuals,
      muteLaunchAudio: src.muteLaunchAudio,
    });
  }

  public removeCue(cueId: string): boolean {
    const idx = this.project.cues.findIndex((c) => c.id === cueId);
    if (idx < 0) return false;
    this.project.cues.splice(idx, 1);
    this.project.view.selectedCueIds = this.project.view.selectedCueIds.filter(
      (id) => id !== cueId
    );
    this.touch();
    this.emit();
    return true;
  }

  // =========================================================================
  // Batch Selection Operations (FR-023 / feature 012)
  // =========================================================================

  /**
   * Removes every existing cue among `cueIds` in a single mutation session
   * (one touch/emit → one undo entry when wrapped by the UI). Returns how
   * many cues were actually removed; unknown ids are ignored. When nothing
   * is removed the project is not touched and no event fires.
   */
  public removeCues(cueIds: string[]): number {
    if (cueIds.length === 0) return 0;
    const idSet = new Set(cueIds);
    const before = this.project.cues.length;
    this.project.cues = this.project.cues.filter((c) => !idSet.has(c.id));
    const removed = before - this.project.cues.length;
    if (removed === 0) return 0;
    this.project.view.selectedCueIds = this.project.view.selectedCueIds.filter(
      (id) => !idSet.has(id)
    );
    this.touch();
    this.emit();
    return removed;
  }

  /**
   * Duplicates every existing cue among `cueIds` (first-occurrence order; an
   * id repeated in the input is processed once) by delegating to the tested
   * single-cue `duplicateCue`. The whole batch runs as one mutation session:
   * inner emits are suppressed and the selection ends up holding all created
   * copies — mirroring single-cue duplication, where the new cue is selected.
   * Returns the created cues in processing order.
   */
  public duplicateCues(cueIds: string[]): ShowCue[] {
    if (cueIds.length === 0) return [];
    const seen = new Set<string>();
    const uniqueIds: string[] = [];
    for (const id of cueIds) {
      if (!seen.has(id)) {
        seen.add(id);
        uniqueIds.push(id);
      }
    }

    const created: ShowCue[] = [];
    this.batchDepth += 1;
    try {
      for (const id of uniqueIds) {
        const dup = this.duplicateCue(id);
        if (dup) created.push(dup);
      }
    } finally {
      this.batchDepth -= 1;
    }

    if (created.length > 0) {
      this.project.view.selectedCueIds = created.map((c) => c.id);
      this.touch();
      this.emit();
    }
    return created;
  }

  /**
   * Rigid group move (FR-023 / R5): applies the same temporal delta to every
   * selected cue, processed in ascending original `startTime` order. Siblings
   * that have not moved yet are excluded from collision checks — they vacate
   * their old slots with the same delta — while already-moved siblings and
   * non-selected cues act as obstacles for the remaining ones.
   *
   * A cue conflicting at its destination keeps the exact delta time and is
   * accommodated in a distinct track inside the SAME layer (scanned
   * top-to-bottom like `findTrackInLayerForDrop`, created when necessary) —
   * never flushing in time, which would break relative spacing, and never
   * migrating across layers. Clamping/rounding mirrors `moveCueNonOverlapping`.
   * The whole batch is one mutation session: a single touch/emit (one undo
   * entry). Returns true when at least one cue actually changed track or
   * startTime; otherwise nothing is mutated and no event fires.
   */
  public moveCues(cueIds: string[], deltaSec: number): boolean {
    if (!Number.isFinite(deltaSec) || cueIds.length === 0) return false;

    const idSet = new Set(cueIds);
    const targets: ShowCue[] = [];
    for (const c of this.project.cues) {
      if (idSet.has(c.id)) targets.push(c);
    }
    if (targets.length === 0) return false;
    // Ascending original startTime (R5). Array#sort is stable, so ties keep
    // canonical project order.
    targets.sort((a, b) => a.startTime - b.startTime);

    const pending = new Set(targets.map((c) => c.id));
    let movedAny = false;

    this.batchDepth += 1;
    try {
      for (const cue of targets) {
        const track = this.getTrackById(cue.trackId);
        if (!track) {
          // Defensive: never happens in practice (cues always own a valid
          // track). Treat it as settled so it stays an obstacle for the rest.
          pending.delete(cue.id);
          continue;
        }

        const dur = resolveCueTiming(cue).totalDurationSec;
        const desiredStart = roundTime(
          clamp(cue.startTime + deltaSec, 0, SHOW_LIMITS.MAX_DURATION_SEC)
        );

        let targetTrackId: string | null = null;
        if (
          !this.hasTrackOverlapExcluding(cue.trackId, desiredStart, dur, pending)
        ) {
          targetTrackId = cue.trackId;
        } else {
          // Destination conflict: keep the exact delta time and accommodate
          // in a distinct track inside the same layer (FR-023). Pending
          // siblings are still excluded from the occupancy scan.
          for (const candidate of this.getTracksInLayer(track.layerId)) {
            if (candidate.id === cue.trackId) continue;
            if (
              !this.hasTrackOverlapExcluding(
                candidate.id,
                desiredStart,
                dur,
                pending
              )
            ) {
              targetTrackId = candidate.id;
              break;
            }
          }
          if (!targetTrackId) {
            const created = this.addTrack(track.layerId);
            targetTrackId =
              created?.id ??
              this.getTracksInLayer(track.layerId)[0]?.id ??
              cue.trackId;
          }
        }

        if (targetTrackId !== cue.trackId || desiredStart !== cue.startTime) {
          cue.trackId = targetTrackId;
          cue.startTime = desiredStart;
          this.ensureDurationFits(desiredStart, dur);
          movedAny = true;
        }
        // Settled (moved or intentionally kept): now counts as an obstacle
        // for the remaining cues.
        pending.delete(cue.id);
      }
    } finally {
      this.batchDepth -= 1;
    }

    if (movedAny) {
      this.touch();
      this.emit();
    }
    return movedAny;
  }

  /**
   * Pastes a clipboard envelope (`"cues"` format) into the ACTIVE layer
   * (FR-004/FR-005, R6). Accepts either an already-parsed envelope or raw
   * clipboard text (deserialized via `ShowClipboard` with atomic rejection).
   *
   * Anchoring: the payload's smallest `startTime` is remapped onto `anchorSec`
   * (default: the current playhead), preserving the relative intervals between
   * cues. Tracks are allocated via `findTrackForSkyDrop` with
   * `preferredLayerId = active layer`: when nothing fits, a new track is
   * created INSIDE that same layer — never jumping across layers. Duration
   * auto-expansion is inherited from `addCue`/`ensureDurationFits`.
   *
   * The whole paste runs as one mutation session (single touch/emit → one undo
   * entry, FR-006) and the pasted batch becomes the current selection. A
   * rejection (invalid/future envelope, empty cues, no layer to paste into)
   * is atomic: no mutation and no event fires.
   */
  public pasteCuesEnvelope(
    envelope: ShowClipboardCuesEnvelope | string,
    anchorSec?: number
  ): PasteCuesResult {
    const reject = (
      reason: ClipboardRejectionReason,
      message: string
    ): PasteCuesResult => ({
      ok: false,
      reason,
      message,
      pastedCount: 0,
      trackCount: 0,
      layerId: null,
      cues: [],
    });

    let parsed: ShowClipboardCuesEnvelope;
    if (typeof envelope === 'string') {
      const result = parseClipboardText(envelope);
      if (!result.ok) return reject(result.reason, result.message);
      parsed = result.envelope as ShowClipboardCuesEnvelope;
    } else {
      parsed = envelope;
    }

    if (
      !parsed ||
      parsed.format !== 'cues' ||
      !Array.isArray(parsed.cues) ||
      parsed.cues.length === 0
    ) {
      return reject('INVALID_ENVELOPE', 'o envelope não contém fogos para colar.');
    }

    const activeLayerId = this.getActiveLayerId();
    if (!activeLayerId) {
      return reject('INVALID_ENVELOPE', 'o show não possui camadas para colar.');
    }
    // FR-012: fireworks cues never paste into an audio layer.
    const targetLayer = this.getLayerById(activeLayerId);
    if (targetLayer?.kind === 'audio') {
      return reject(
        'INVALID_ENVELOPE',
        'fogos não podem ser colados em uma camada de áudio.'
      );
    }

    // R6: remap the smallest payload startTime onto the anchor, preserving
    // relative intervals; process ascending so spacing stays rigid.
    const minStart = Math.min(...parsed.cues.map((c) => c.startTime));
    const anchor =
      typeof anchorSec === 'number' && Number.isFinite(anchorSec)
        ? anchorSec
        : this.project.view.playheadSec;
    const offset = anchor - minStart;
    const ordered = [...parsed.cues].sort((a, b) => a.startTime - b.startTime);

    const created: ShowCue[] = [];
    const trackIds = new Set<string>();
    let layerId: string | null = activeLayerId;

    this.batchDepth += 1;
    try {
      for (const payload of ordered) {
        const startTime = roundTime(
          clamp(payload.startTime + offset, 0, SHOW_LIMITS.MAX_DURATION_SEC)
        );
        const dur = resolveCueTiming({
          type: payload.type,
          y: payload.y,
          customAscentSec: payload.customAscentSec,
          customAfterglowSec: payload.customAfterglowSec,
        }).totalDurationSec;
        // FR-005: first free track of the active layer; a new track is created
        // inside it when needed — never across layers.
        const allocation = this.findTrackForSkyDrop(
          startTime,
          dur,
          activeLayerId
        );
        layerId = allocation.layerId;
        trackIds.add(allocation.trackId);

        const cue = this.addCue({
          trackId: allocation.trackId,
          type: payload.type,
          colorPalette: payload.colorPalette,
          customColorHex: payload.customColorHex,
          seed: payload.seed,
          startTime,
          x: payload.x,
          y: payload.y,
          customAscentSec: payload.customAscentSec,
          customAfterglowSec: payload.customAfterglowSec,
          launchX: payload.launchX,
          launchAngleDeg: payload.launchAngleDeg,
          swayIntensity: payload.swayIntensity,
          // Feature 015 (T025): pasted cues carry the envelope's scale.
          explosionScalePct: payload.explosionScalePct,
          // Feature 023 (T032): pasted cues carry the envelope's ascent overrides.
          hideAscentVisuals: payload.hideAscentVisuals,
          muteLaunchAudio: payload.muteLaunchAudio,
        });
        if (cue) created.push(cue);
      }
    } finally {
      this.batchDepth -= 1;
    }

    if (created.length === 0) {
      return reject('INVALID_CUE', 'nenhum elemento pôde ser colado.');
    }

    // The pasted batch becomes the current selection (stable order).
    this.project.view.selectedCueIds = created.map((c) => c.id);
    this.touch();
    this.emit();
    return {
      ok: true,
      pastedCount: created.length,
      trackCount: trackIds.size,
      layerId,
      cues: created,
    };
  }

  /**
   * Pastes a `"layer"` clipboard envelope as a NEW independent layer
   * (FR-018/FR-019, T028): positioned immediately after the ACTIVE layer tab
   * (fallback: first canonical layer — same rule as `getActiveLayerId`), with
   * regenerated layer/track/cue ids and the SOURCE name (unique numeric
   * suffix on collision — shared `uniqueLayerName` helper from T027). Authorial
   * state is carried verbatim: visibility, own launch depth (when present) and
   * ABSOLUTE cue startTimes (Q2 faithful clone — no playhead re-anchoring);
   * `collapsed` is pure view state and never crosses the wire. The internal
   * track structure (which cue belongs to which track) is preserved via the
   * payload's local refs. Duration auto-expands when cues reach beyond the
   * show (`ensureDurationFits`). One mutation session → one undo entry; the
   * pasted layer becomes the active tab (data-model §7 "paste → vira ativa").
   * Rejections (invalid/future envelope, wrong format, layer limit) are
   * atomic: no mutation and no event fires.
   */
  public pasteLayerEnvelope(
    envelope: ShowClipboardLayerEnvelope | string
  ): PasteLayerResult {
    const reject = (
      reason: ClipboardRejectionReason,
      message: string
    ): PasteLayerResult => ({
      ok: false,
      reason,
      message,
      layerId: null,
      layerName: null,
      pastedCount: 0,
      trackCount: 0,
    });

    let parsed: ShowClipboardLayerEnvelope;
    if (typeof envelope === 'string') {
      const result = parseClipboardText(envelope);
      if (!result.ok) return reject(result.reason, result.message);
      if (result.envelope.format !== 'layer') {
        return reject(
          'INVALID_ENVELOPE',
          'o envelope não contém uma camada para colar.'
        );
      }
      parsed = result.envelope;
    } else {
      parsed = envelope;
    }

    const payload = parsed.layer;
    if (this.project.layers.length >= SHOW_LIMITS.MAX_LAYERS_BINARY) {
      return reject(
        'INVALID_ENVELOPE',
        'atingiu o limite máximo de camadas do show.'
      );
    }

    // Anchor: the ACTIVE tab layer (getActiveLayerId already falls back to
    // the first canonical layer — contract "sem camada ativa válida").
    const anchorId = this.getActiveLayerId();
    if (!anchorId) {
      return reject('INVALID_ENVELOPE', 'o show não possui camadas.');
    }
    const anchorIdx = this.project.layers.findIndex((l) => l.id === anchorId);

    // New layer right after the anchor, source name + unique suffix.
    const existingLayerIds = new Set(this.project.layers.map((l) => l.id));
    const nextLayerNum = this.project.layers.length + 1;
    const newLayerId = existingLayerIds.has(`layer-${nextLayerNum}`)
      ? this.generateUniqueId('layer', existingLayerIds)
      : `layer-${nextLayerNum}`;

    const newLayer: ShowLayer = {
      id: newLayerId,
      name: this.uniqueLayerName(
        sanitizeLayerName(payload.name, `Camada ${nextLayerNum}`)
      ),
      // `collapsed` never crosses the wire — a pasted layer starts expanded.
      collapsed: false,
      visible: payload.visible,
      ...(payload.launchDepthCm !== undefined &&
      Number.isFinite(payload.launchDepthCm)
        ? { launchDepthCm: sanitizeLaunchDepthCm(payload.launchDepthCm) }
        : {}),
      // Feature 015 (T025): pasted layer keeps its burst-depth override
      // (parser guarantees fireworks-only + valid range).
      ...(payload.burstDepthCm !== undefined &&
      Number.isFinite(payload.burstDepthCm)
        ? { burstDepthCm: sanitizeLaunchDepthCm(payload.burstDepthCm) }
        : {}),
      // Feature 023 (T018/T030): pasted layer keeps its ascent-presentation
      // decisions (parser guarantees fireworks-only + boolean values).
      ...(typeof payload.hideAscentVisuals === 'boolean'
        ? { hideAscentVisuals: payload.hideAscentVisuals }
        : {}),
      ...(typeof payload.muteLaunchAudio === 'boolean'
        ? { muteLaunchAudio: payload.muteLaunchAudio }
        : {}),
    };
    this.project.layers.splice(anchorIdx + 1, 0, newLayer);

    // Recreate the tracks from the payload refs, right after the anchor
    // layer's own tracks so per-layer grouping stays neat.
    const existingTrackIds = new Set(this.project.tracks.map((t) => t.id));
    const trackIdByRef = new Map<string, string>();
    const newTracks: ShowTrack[] = [];
    for (const tp of payload.tracks) {
      let newTrackId = '';
      do {
        const nextNum = this.project.tracks.length + newTracks.length + 1;
        newTrackId = existingTrackIds.has(`track-${nextNum}`)
          ? this.generateUniqueId('track', existingTrackIds)
          : `track-${nextNum}`;
      } while (existingTrackIds.has(newTrackId));
      existingTrackIds.add(newTrackId);
      trackIdByRef.set(tp.ref, newTrackId);
      newTracks.push({
        id: newTrackId,
        layerId: newLayer.id,
        name: sanitizeTrackName(tp.name, `Faixa ${newTracks.length + 1}`),
      });
    }
    let lastAnchorTrackIdx = -1;
    for (let i = this.project.tracks.length - 1; i >= 0; i -= 1) {
      if (this.project.tracks[i].layerId === anchorId) {
        lastAnchorTrackIdx = i;
        break;
      }
    }
    const trackInsertAt =
      lastAnchorTrackIdx >= 0
        ? lastAnchorTrackIdx + 1
        : this.project.tracks.length;
    this.project.tracks.splice(trackInsertAt, 0, ...newTracks);

    // Recreate every cue with regenerated ids and remapped tracks; absolute
    // startTimes preserved verbatim (Q2), clamped only to project limits.
    const existingCueIds = new Set(this.project.cues.map((c) => c.id));
    const newCues: ShowCue[] = [];
    for (const cp of payload.cues) {
      const trackId = trackIdByRef.get(cp.trackRef);
      // Parser guarantees refs resolve; defensive skip keeps atomicity anyway.
      if (!trackId) continue;
      const startTime = roundTime(
        clamp(cp.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC)
      );
      const cue: ShowCue = {
        id: this.generateUniqueId('cue', existingCueIds),
        trackId,
        type: cp.type,
        colorPalette: cp.colorPalette,
        seed: cp.seed,
        startTime,
        x: cp.x,
        y: cp.y,
      };
      if (cue.colorPalette === 'custom' && cp.customColorHex !== undefined) {
        cue.customColorHex = cp.customColorHex;
      }
      if (cp.customAscentSec !== undefined) cue.customAscentSec = cp.customAscentSec;
      if (cp.customAfterglowSec !== undefined) {
        cue.customAfterglowSec = cp.customAfterglowSec;
      }
      if (cp.launchX !== undefined) cue.launchX = cp.launchX;
      if (cp.launchAngleDeg !== undefined) cue.launchAngleDeg = cp.launchAngleDeg;
      if (cp.swayIntensity !== undefined) cue.swayIntensity = cp.swayIntensity;
      // Feature 015 (T025): layer-format paste preserves the explosion scale.
      if (cp.explosionScalePct !== undefined) {
        cue.explosionScalePct = cp.explosionScalePct;
      }
      // Feature 023 (T018/T030): layer-format paste preserves per-cue ascent
      // decisions (absent = herdar).
      if (cp.hideAscentVisuals !== undefined) {
        cue.hideAscentVisuals = cp.hideAscentVisuals;
      }
      if (cp.muteLaunchAudio !== undefined) {
        cue.muteLaunchAudio = cp.muteLaunchAudio;
      }
      newCues.push(cue);
      this.ensureDurationFits(
        startTime,
        resolveCueTiming(cue).totalDurationSec
      );
    }
    this.project.cues.push(...newCues);

    // Paste → the new layer becomes the active tab (view state; never part
    // of undo) and the pasted cues become the selection when any exist.
    this.project.view.activeLayerId = newLayer.id;
    if (newCues.length > 0) {
      this.project.view.selectedCueIds = newCues.map((c) => c.id);
    }

    this.touch();
    this.emit();
    return {
      ok: true,
      layerId: newLayer.id,
      layerName: newLayer.name,
      pastedCount: newCues.length,
      trackCount: newTracks.length,
    };
  }

  /** Primary selection = last existing selected id (stable order, FR-013). */
  public getPrimarySelectedCue(): ShowCue | null {
    const ids = this.project.view.selectedCueIds;
    if (ids.length === 0) return null;
    return this.project.cues.find((c) => c.id === ids[ids.length - 1]) ?? null;
  }

  public isSelected(cueId: string): boolean {
    return this.project.view.selectedCueIds.includes(cueId);
  }

  /** Active layer tab with first-canonical-layer fallback; never part of undo (R2). */
  public getActiveLayerId(): string | null {
    const active = this.project.view.activeLayerId;
    if (active !== undefined && this.project.layers.some((l) => l.id === active)) {
      return active;
    }
    return this.project.layers.length > 0 ? this.project.layers[0].id : null;
  }

  public getSelectedCue(): ShowCue | null {
    return this.getPrimarySelectedCue();
  }
}
