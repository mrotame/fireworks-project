import * as fs from 'node:fs/promises';
import { basename } from 'node:path';
import { ColorPaletteId, FireworkTypeId } from '../types';
import { parseAudioMetadata } from '../show/AudioMetadata';
import { detectAudioFile, generateCopyName } from '../show/AudioStash';
import {
  estimateAscentDuration,
  hasRocketAscent,
  resolveCueTiming,
} from '../show/FireworkTiming';
import {
  TrajectoryParamMode,
  resolveCueTrajectory,
  sanitizeLaunchAngleDeg,
  sanitizeLaunchX,
  sanitizeSwayIntensity,
} from '../show/RocketTrajectory';
import {
  CAMERA_LIMITS,
  CameraPose,
  DEFAULT_CAMERA_POSE,
  clampCameraPose,
  resolveCameraView,
} from '../show/CameraState';
import {
  LAUNCH_DEPTH_LIMITS,
  ResolvedLayerLaunchDepth,
  isValidLaunchDepthCm,
  resolveLayerLaunchDepth,
  sanitizeLaunchDepthCm,
} from '../show/LaunchDepth';
import {
  ResolvedLayerBurstDepth,
  resolveLayerBurstDepth,
  sanitizeExplosionScalePct,
} from '../show/BurstDepth';
import {
  SCENARIO_ORDER,
  ScenarioId,
  isValidScenarioId,
} from '../show/ScenarioCatalog';
import { decodeFwFile, encodeFwFile } from '../show/FwFormat';
import { computeBurstHeatmap } from '../show/BurstHeatmap';
import type { HeatmapResult } from '../show/BurstHeatmap';
import {
  ShowStore,
  UpdateSettingsPatch,
  cloneShowProject,
  isValidColorPalette,
  isValidFireworkType,
} from '../show/ShowStore';
import {
  AudioAsset,
  AudioCue,
  COLOR_PALETTE_ORDER,
  FIREWORK_TYPE_ORDER,
  SHOW_LIMITS,
  ShowCue,
  ShowLayer,
  ShowProject,
  ShowTrack,
} from '../show/ShowTypes';
import { McpDomainError } from './McpError';
import { DEFAULT_CUSTOM_COLOR_HEX, isValidHexColor, normalizeCustomColorHex } from '../show/SeededRandom';

export type MutationSource = 'mcp' | 'browser';

export interface McpCameraPatchInput {
  x?: number;
  y?: number;
  z?: number;
  yawDeg?: number;
  pitchDeg?: number;
}

export interface CreateShowInput {
  title?: string;
  durationSec?: number;
  settings?: {
    waterEnabled?: boolean;
    loopShow?: boolean;
    muted?: boolean;
    scenario?: string;
    camera?: McpCameraPatchInput;
    launchDepthCm?: number;
    /** Feature 015 — project burst depth override (cm, 250..100000); absent = auto. */
    burstDepthCm?: number;
    /** Feature 019 — suppress ALL ascent presentation effects (visuals only). */
    hideAscentVisuals?: boolean;
    /** Feature 019 — mute ONLY the mortar/whistle launch audio. */
    muteLaunchAudio?: boolean;
    /** Mute firework explosion audio (burst/salute/mine/crossette/crackle); ascent audio and music remain intact. */
    muteBurstAudio?: boolean;
    /** Feature 021 — persistent volume level (strict integer 0..100); absent = 100. */
    volumePct?: number;
  };
  initialLayers?: string[];
}

export interface UpdateShowSettingsInput {
  title?: string;
  durationSec?: number;
  waterEnabled?: boolean;
  loopShow?: boolean;
  muted?: boolean;
  scenario?: string;
  camera?: McpCameraPatchInput | null;
  launchDepthCm?: number | null;
  /** Feature 015 — number sets the project burst override; null restores automatic. */
  burstDepthCm?: number | null;
  /** Feature 019 — suppress ALL ascent presentation effects (visuals only); booleans only, no null. */
  hideAscentVisuals?: boolean;
  /** Feature 019 — mute ONLY the mortar/whistle launch audio; booleans only, no null. */
  muteLaunchAudio?: boolean;
  /** Mute firework explosion audio (burst/salute/mine/crossette/crackle); booleans only, no null. */
  muteBurstAudio?: boolean;
  /** Feature 021 — persistent volume level (strict integer 0..100); absent = unchanged. */
  volumePct?: number;
}

/**
 * Feature 019 (T013/R5) — strict boolean gate at the MCP edge: non-boolean
 * values are REFUSED with an actionable error (no silent coercion, unlike the
 * depth fields which accept null ⇒ automatic).
 */
export function validateAscentFlagOrThrow(
  value: unknown,
  field: 'hideAscentVisuals' | 'muteLaunchAudio' | 'muteBurstAudio'
): boolean {
  if (typeof value !== 'boolean') {
    throw new McpDomainError(
      'INVALID_INPUT',
      `${field} deve ser true ou false (recebido: ${JSON.stringify(value)}).`,
      field === 'hideAscentVisuals'
        ? 'Informe hideAscentVisuals: true para suprimir todos os efeitos visuais da subida, false para o comportamento clássico (omitir também = false).'
        : field === 'muteLaunchAudio'
          ? 'Informe muteLaunchAudio: true para silenciar apenas o áudio de subida/morteiro, false para o comportamento clássico (omitir também = false).'
          : 'Informe muteBurstAudio: true para silenciar apenas o som das explosões dos fogos, false para o comportamento clássico (omitir também = false).'
    );
  }
  return value;
}

/**
 * Feature 023 (T022) — strict tri-state gate for scoped ascent decisions at the
 * MCP edge: `true`/`false` set the override, `null`/omitted mean "herdar".
 * Anything else is REFUSED with an actionable error (parity 019's boolean gate,
 * extended with null).
 */
export function validateScopedAscentFlagOrThrow(
  value: unknown,
  field: 'hideAscentVisuals' | 'muteLaunchAudio'
): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') {
    throw new McpDomainError(
      'INVALID_INPUT',
      `${field} deve ser true, false ou null (recebido: ${JSON.stringify(value)}).`,
      field === 'hideAscentVisuals'
        ? 'Informe hideAscentVisuals: true/false para fixar a decisão local da subida ou null/omitir para herdar a camada/projeto.'
        : 'Informe muteLaunchAudio: true/false para fixar a decisão local de áudio da subida ou null/omitir para herdar a camada/projeto.'
    );
  }
  return value;
}

export type ManageLayerInput =
  | {
      action: 'create';
      name?: string;
      kind?: 'fireworks' | 'audio';
      visible?: boolean;
      collapsed?: boolean;
      launchDepthCm?: number | null;
      /** Feature 015 — burst depth override on creation (fireworks layers only). */
      burstDepthCm?: number | null;
      /** Feature 023 — ascent-presentation overrides on creation (fireworks layers only); null = herdar. */
      hideAscentVisuals?: boolean | null;
      /** Feature 023 — ascent-audio override on creation (fireworks layers only); null = herdar. */
      muteLaunchAudio?: boolean | null;
    }
  | { action: 'rename'; layerId: string; name: string }
  | { action: 'set_visibility'; layerId: string; visible: boolean }
  | { action: 'set_collapsed'; layerId: string; collapsed: boolean }
  | { action: 'set_launch_depth'; layerId: string; launchDepthCm: number | null }
  | {
      action: 'set_burst_depth';
      layerId: string;
      /** Feature 015 — number sets the override; null inherits from the project. */
      burstDepthCm: number | null;
    }
  | {
      action: 'set_ascent';
      layerId: string;
      /** Feature 023 — null | omitted = herdar; at least one field must be present. */
      hideAscentVisuals?: boolean | null;
      /** Feature 023 — null | omitted = herdar; at least one field must be present. */
      muteLaunchAudio?: boolean | null;
    }
  | { action: 'remove'; layerId: string; force?: boolean };

export type ManageTrackInput =
  | { action: 'create'; layerId: string; name?: string }
  | { action: 'rename'; trackId: string; name: string }
  | { action: 'remove'; trackId: string; force?: boolean };

/** Feature 016 — stash name-conflict policy mirroring the UI dialog (FR-017). */
export type ManageAudioNameConflictPolicy = 'copy' | 'replace' | 'reject';

/**
 * Feature 016 — actions of the composite `manage_audio` tool. Stash actions
 * (T029a) and cue-level actions on audio layers (T029b: add_cue/move_cue/
 * resize_trim/remove_cue). Duration is ALWAYS derived offline by the
 * structural parsers (`parseAudioMetadata`) — agent input never provides it.
 */
export type ManageAudioInput =
  | {
      action: 'import_asset';
      filePath: string;
      onNameConflict?: ManageAudioNameConflictPolicy;
    }
  | { action: 'delete_asset'; assetId: string }
  | {
      action: 'add_cue';
      trackId: string;
      assetId: string;
      startTime?: number;
      trimStartSec?: number;
      trimEndSec?: number;
    }
  | {
      action: 'move_cue';
      cueId: string;
      targetTrackId: string;
      desiredStartTime?: number;
    }
  | {
      action: 'resize_trim';
      cueId: string;
      trimStartSec?: number;
      trimEndSec?: number;
    }
  | { action: 'remove_cue'; cueId: string };

export interface McpAddCueItem {
  type: string;
  colorPalette?: string;
  customColorHex?: string;
  seed?: number;
  startTime?: number;
  burstTime?: number;
  x?: number;
  y?: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
  launchX?: number;
  launchAngleDeg?: number;
  swayIntensity?: number;
  /** Feature 015 — manual explosion scale in percent (25..400); absent = 100. */
  explosionScalePct?: number;
  /** Feature 023 — per-cue ascent overrides; null/omitted = herdar. */
  hideAscentVisuals?: boolean | null;
  /** Feature 023 — per-cue ascent-audio override; null/omitted = herdar. */
  muteLaunchAudio?: boolean | null;
  trackId?: string;
}

export interface McpAddCuesInput {
  layerId?: string;
  layerName?: string;
  createLayerIfMissing?: boolean;
  cues: McpAddCueItem[];
}

export interface McpCueFilter {
  layerId?: string;
  fromSec?: number;
  toSec?: number;
  type?: string;
}

export interface McpUpdateCuePatch {
  type?: string;
  colorPalette?: string;
  customColorHex?: string;
  seed?: number;
  startTime?: number;
  burstTime?: number;
  shiftTimeSec?: number;
  x?: number;
  y?: number;
  customAscentSec?: number | null;
  customAfterglowSec?: number | null;
  launchX?: number | null;
  launchAngleDeg?: number | null;
  swayIntensity?: number | null;
  /** Feature 015 — number sets the scale (25..400); null restores automatic (100%). */
  explosionScalePct?: number | null;
  /** Feature 023 — ascent overrides; boolean fixes, null restores "herdar". */
  hideAscentVisuals?: boolean | null;
  /** Feature 023 — ascent-audio override; boolean fixes, null restores "herdar". */
  muteLaunchAudio?: boolean | null;
  targetLayerId?: string;
}

/** Feature 024 (US3) — par heterogêneo `{cueId, patch}` do modo `updates` (≤500, atômico). */
export interface McpCueUpdateItem {
  cueId: string;
  patch: McpUpdateCuePatch;
}

export interface McpUpdateCuesInput {
  cueIds?: string[];
  filter?: McpCueFilter;
  patch?: McpUpdateCuePatch;
  /** Feature 024 — modo lista: alternativo a cueIds/filter+patch; mistura é recusada. */
  updates?: McpCueUpdateItem[];
}

export interface McpRemoveCuesInput {
  cueIds?: string[];
  filter?: McpCueFilter;
}

export interface AddedCueSummary {
  id: string;
  trackId: string;
  type: FireworkTypeId;
  colorPalette: ColorPaletteId;
  startTime: number;
  burstTime: number;
  endTime: number;
  x: number;
  y: number;
  launchX: number;
  launchAngleDeg: number;
  swayIntensity: number;
  launchXMode: TrajectoryParamMode;
  launchAngleMode: TrajectoryParamMode;
  swayMode: TrajectoryParamMode;
  /** Feature 015 — effective explosion scale after add (100 when absent). */
  explosionScalePct: number;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function validateFireworkTypeOrThrow(type: string): FireworkTypeId {
  if (!isValidFireworkType(type)) {
    throw new McpDomainError(
      'INVALID_FIREWORK_TYPE',
      `Tipo de fogo inválido: "${type}".`,
      `Use um dos 17 tipos válidos: ${FIREWORK_TYPE_ORDER.join(', ')}.`,
      { validTypes: FIREWORK_TYPE_ORDER }
    );
  }
  return type;
}

export function validateColorPaletteOrThrow(palette: string): ColorPaletteId {
  if (!isValidColorPalette(palette)) {
    throw new McpDomainError(
      'INVALID_COLOR_PALETTE',
      `Paleta de cor inválida: "${palette}".`,
      `Use uma das 11 paletas válidas: ${COLOR_PALETTE_ORDER.join(', ')}.`,
      { validPalettes: COLOR_PALETTE_ORDER }
    );
  }
  return palette;
}

export function validateSeedOrThrow(seed: number): number {
  if (
    !Number.isInteger(seed) ||
    seed < SHOW_LIMITS.MIN_SEED ||
    seed > SHOW_LIMITS.MAX_SEED
  ) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `Seed inválida (${seed}).`,
      `Use um inteiro entre ${SHOW_LIMITS.MIN_SEED} e ${SHOW_LIMITS.MAX_SEED}.`
    );
  }
  return seed;
}

export function validateCustomColorOrThrow(hex: string): string {
  if (!isValidHexColor(hex)) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `customColorHex inválido ("${hex}").`,
      'Use o formato #rrggbb (ex.: #00f5d4).'
    );
  }
  return normalizeCustomColorHex(hex);
}

export function validateLaunchDepthCmOrThrow(value: number): number {
  if (!isValidLaunchDepthCm(value)) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `launchDepthCm inválido (${String(value)} cm).`,
      `Informe launchDepthCm entre ${LAUNCH_DEPTH_LIMITS.MIN_CM} e ${LAUNCH_DEPTH_LIMITS.MAX_CM} cm (escala 1:10: 1 cm = 10 cm no cenário 3D), ou null para modo automático/herdar.`
    );
  }
  return sanitizeLaunchDepthCm(value);
}

export function validateScenarioOrThrow(scenario: string): ScenarioId {
  if (!isValidScenarioId(scenario)) {
    throw new McpDomainError(
      'INVALID_SCENARIO',
      `Cenário inválido: "${scenario}".`,
      `Use um dos cenários válidos: ${SCENARIO_ORDER.join(', ')}.`,
      { validScenarios: SCENARIO_ORDER }
    );
  }
  return scenario;
}

export function validateCameraPatchOrThrow(
  patch: McpCameraPatchInput,
  basePose: CameraPose,
  scenario: ScenarioId
): CameraPose {
  const checkRange = (
    name: keyof CameraPose,
    val: number | undefined,
    min: number,
    max: number
  ): void => {
    if (val === undefined) return;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
      throw new McpDomainError(
        'INVALID_INPUT',
        `Parâmetro de câmera "${name}" inválido (${String(val)}).`,
        `Informe camera.${name} entre ${min} e ${max}.`
      );
    }
  };

  checkRange('x', patch.x, CAMERA_LIMITS.MIN_X, CAMERA_LIMITS.MAX_X);
  checkRange('y', patch.y, CAMERA_LIMITS.MIN_Y, CAMERA_LIMITS.MAX_Y);
  checkRange('z', patch.z, CAMERA_LIMITS.MIN_Z, CAMERA_LIMITS.MAX_Z);
  checkRange('yawDeg', patch.yawDeg, CAMERA_LIMITS.MIN_YAW_DEG, CAMERA_LIMITS.MAX_YAW_DEG);
  checkRange(
    'pitchDeg',
    patch.pitchDeg,
    CAMERA_LIMITS.MIN_PITCH_DEG,
    CAMERA_LIMITS.MAX_PITCH_DEG
  );

  return clampCameraPose(
    {
      x: patch.x ?? basePose.x,
      y: patch.y ?? basePose.y,
      z: patch.z ?? basePose.z,
      yawDeg: patch.yawDeg ?? basePose.yawDeg,
      pitchDeg: patch.pitchDeg ?? basePose.pitchDeg,
    },
    scenario
  );
}

export function validateCoordinateOrThrow(
  coord: 'x' | 'y',
  value: number
): number {
  const min = coord === 'x' ? SHOW_LIMITS.MIN_NORM_X : SHOW_LIMITS.MIN_NORM_Y;
  const max = coord === 'x' ? SHOW_LIMITS.MAX_NORM_X : SHOW_LIMITS.MAX_NORM_Y;
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new McpDomainError(
      'COORDINATE_OUT_OF_RANGE',
      `Coordenada ${coord} fora dos limites seguros do céu (${value}).`,
      `Informe ${coord} entre ${min} e ${max}.`,
      { coord, value, min, max }
    );
  }
  return round3(value);
}

export function validateLaunchXOrThrow(value: number): number {
  if (
    !Number.isFinite(value) ||
    value < SHOW_LIMITS.MIN_LAUNCH_X ||
    value > SHOW_LIMITS.MAX_LAUNCH_X
  ) {
    throw new McpDomainError(
      'COORDINATE_OUT_OF_RANGE',
      `launchX fora dos limites válidos (${value}).`,
      `Informe launchX entre ${SHOW_LIMITS.MIN_LAUNCH_X} e ${SHOW_LIMITS.MAX_LAUNCH_X}.`
    );
  }
  return sanitizeLaunchX(value);
}

export function validateLaunchAngleDegOrThrow(value: number): number {
  if (
    !Number.isFinite(value) ||
    value < SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG ||
    value > SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG
  ) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `launchAngleDeg fora do intervalo permitido (${value}°).`,
      `Informe launchAngleDeg entre ${SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG} e ${SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG} graus.`
    );
  }
  return sanitizeLaunchAngleDeg(value);
}

export function validateSwayIntensityOrThrow(value: number): number {
  if (
    !Number.isFinite(value) ||
    value < SHOW_LIMITS.MIN_SWAY_INTENSITY ||
    value > SHOW_LIMITS.MAX_SWAY_INTENSITY
  ) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `swayIntensity fora do intervalo permitido (${value}).`,
      `Informe swayIntensity entre ${SHOW_LIMITS.MIN_SWAY_INTENSITY} (reto) e ${SHOW_LIMITS.MAX_SWAY_INTENSITY} (máximo).`
    );
  }
  return sanitizeSwayIntensity(value);
}

/**
 * Feature 015 — burst depth validator mirroring `validateLaunchDepthCmOrThrow`
 * (same cm scale/limits, pt-BR actionable message naming the burst field).
 */
export function validateBurstDepthCmOrThrow(value: number): number {
  if (!isValidLaunchDepthCm(value)) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `burstDepthCm inválido (${String(value)} cm).`,
      `Informe burstDepthCm entre ${LAUNCH_DEPTH_LIMITS.MIN_CM} e ${LAUNCH_DEPTH_LIMITS.MAX_CM} cm (escala 1:10), ou null para o modo automático (explosão no plano de partida efetivo).`
    );
  }
  return sanitizeLaunchDepthCm(value);
}

/**
 * Feature 021 (T012) — volume level validator. The MCP edge REFUSES non-integer
 * and out-of-range values with an actionable error citing the range (no silent
 * coercion, mirroring `validateExplosionScalePctOrThrow`).
 */
export function validateVolumePctOrThrow(value: number): number {
  if (
    !Number.isInteger(value) ||
    value < SHOW_LIMITS.MIN_VOLUME_PCT ||
    value > SHOW_LIMITS.MAX_VOLUME_PCT
  ) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `volumePct inválido (${JSON.stringify(value)}).`,
      `Informe volumePct inteiro entre ${SHOW_LIMITS.MIN_VOLUME_PCT}% e ${SHOW_LIMITS.MAX_VOLUME_PCT}% (padrão 100%).`
    );
  }
  return value;
}

/**
 * Feature 015 — explosion scale validator. The MCP edge REFUSES out-of-range
 * values with an actionable error citing the catalog range; clamping is a UI
 * drag behavior, never an API one. In-range values are rounded to integer.
 */
export function validateExplosionScalePctOrThrow(value: number): number {
  if (
    !Number.isFinite(value) ||
    value < SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT ||
    value > SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT
  ) {
    throw new McpDomainError(
      'INVALID_INPUT',
      `explosionScalePct fora da faixa segura (${value}%).`,
      `Informe explosionScalePct inteiro entre ${SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT}% e ${SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT}% (padrão 100%; use null para restaurar o automático).`
    );
  }
  return sanitizeExplosionScalePct(value);
}

export function validateCustomTimingOrThrow(
  type: FireworkTypeId,
  y: number,
  customAscentSec?: number,
  customAfterglowSec?: number
): { customAscentSec?: number; customAfterglowSec?: number } {
  const hasAscent = hasRocketAscent(type);

  if (customAscentSec !== undefined) {
    if (!Number.isFinite(customAscentSec)) {
      throw new McpDomainError(
        'INVALID_TIMING',
        'customAscentSec deve ser um número finito.'
      );
    }
    if (!hasAscent) {
      if (customAscentSec > 0) {
        throw new McpDomainError(
          'MINE_HAS_NO_ASCENT',
          `O fogo "${type}" (Mina de Solo) dispara instantaneamente da base e não possui fase de subida (customAscentSec=${customAscentSec}).`,
          'Remova customAscentSec (ou informe 0) e ajuste apenas customAfterglowSec se desejar alterar a duração.'
        );
      }
      if (customAscentSec < 0) {
        throw new McpDomainError(
          'INVALID_TIMING',
          'customAscentSec não pode ser negativo.'
        );
      }
    } else if (
      customAscentSec < SHOW_LIMITS.MIN_ASCENT_SEC ||
      customAscentSec > SHOW_LIMITS.MAX_ASCENT_SEC
    ) {
      throw new McpDomainError(
        'INVALID_TIMING',
        `customAscentSec (${customAscentSec}s) fora do intervalo permitido.`,
        `Informe customAscentSec entre ${SHOW_LIMITS.MIN_ASCENT_SEC}s e ${SHOW_LIMITS.MAX_ASCENT_SEC}s.`
      );
    }
  }

  if (customAfterglowSec !== undefined) {
    if (
      !Number.isFinite(customAfterglowSec) ||
      customAfterglowSec < SHOW_LIMITS.MIN_AFTERGLOW_SEC ||
      customAfterglowSec > SHOW_LIMITS.MAX_AFTERGLOW_SEC
    ) {
      throw new McpDomainError(
        'INVALID_TIMING',
        `customAfterglowSec (${customAfterglowSec}s) fora do intervalo permitido.`,
        `Informe customAfterglowSec entre ${SHOW_LIMITS.MIN_AFTERGLOW_SEC}s e ${SHOW_LIMITS.MAX_AFTERGLOW_SEC}s.`
      );
    }
  }

  const effectiveAscent = hasAscent
    ? (customAscentSec ?? estimateAscentDuration(type, y))
    : 0;
  const effectiveAfterglow =
    customAfterglowSec ??
    resolveCueTiming({ type, y }).defaultAfterglowSec;
  const total = round2(effectiveAscent + effectiveAfterglow);

  if (
    total < SHOW_LIMITS.MIN_CUE_DURATION_SEC ||
    total > SHOW_LIMITS.MAX_CUE_DURATION_SEC
  ) {
    throw new McpDomainError(
      'INVALID_TIMING',
      `Duração total do fogo (${total}s = ${round2(effectiveAscent)}s subida + ${round2(effectiveAfterglow)}s pós-explosão) fora do limite [${SHOW_LIMITS.MIN_CUE_DURATION_SEC}s, ${SHOW_LIMITS.MAX_CUE_DURATION_SEC}s].`,
      `Ajuste customAscentSec e/ou customAfterglowSec para que a soma fique entre ${SHOW_LIMITS.MIN_CUE_DURATION_SEC}s e ${SHOW_LIMITS.MAX_CUE_DURATION_SEC}s.`
    );
  }

  return {
    ...(customAscentSec !== undefined
      ? { customAscentSec: hasAscent ? round2(customAscentSec) : 0 }
      : {}),
    ...(customAfterglowSec !== undefined
      ? { customAfterglowSec: round2(customAfterglowSec) }
      : {}),
  };
}

export class McpShowSession {
  public readonly store: ShowStore;
  public revision = 0;
  public lastSavedPath: string | null = null;
  public lastMutationSource: MutationSource = 'mcp';

  constructor(initialProject?: ShowProject) {
    this.store = new ShowStore(initialProject);
  }

  public getProject(): ShowProject {
    return this.store.getProject();
  }

  public isDirty(): boolean {
    return this.store.isDirty();
  }

  public isUntouchedEmptyDraft(): boolean {
    // Feature 016: a music-only show (stash items/audio blocks) is NOT an
    // empty draft — otherwise the bridge would overwrite it as disposable.
    const project = this.store.getProject();
    return (
      this.revision === 0 &&
      project.cues.length === 0 &&
      (project.audioAssets?.length ?? 0) === 0 &&
      (project.audioCues?.length ?? 0) === 0
    );
  }

  public bumpRevision(source: MutationSource = 'mcp'): number {
    this.revision += 1;
    this.lastMutationSource = source;
    return this.revision;
  }

  public markSaved(filePath: string): void {
    this.lastSavedPath = filePath;
    this.store.markSaved();
  }

  public loadProjectFromDisk(
    project: ShowProject,
    filePath: string,
    audioBlobs?: ReadonlyMap<string, Uint8Array>
  ): number {
    // Feature 016 (FR-017): forward decoded audio blobs so opening a `.fwc`
    // (or legacy `.fw` with embedded audio) restores the stash content.
    this.store.loadProject(project, audioBlobs);
    this.lastSavedPath = filePath;
    return this.bumpRevision('mcp');
  }

  public loadProjectFromBrowser(project: ShowProject): number {
    this.store.loadProject(project);
    return this.bumpRevision('browser');
  }

  /** Full package WITH audio blobs — explicit use only (never the SSE bridge). */
  public encodeToFwBase64(): string {
    const buf = encodeFwFile(this.store.getProject(), this.store.getAudioBlobs());
    return Buffer.from(buf).toString('base64');
  }

  /**
   * Feature 016 (live-bridge contract §4): LIGHT package WITHOUT audio blob
   * bytes — the only encoding allowed in `syncToBrowser()` SSE events. Audio
   * crosses the bridge through the binary channel (`/audio-blob`) instead.
   */
  public encodeToFwBase64Light(): string {
    const buf = encodeFwFile(this.store.getProject());
    return Buffer.from(buf).toString('base64');
  }

  public static decodeFromFwBase64(fwBase64: string): ShowProject {
    const buf = Buffer.from(fwBase64, 'base64');
    const arrayBuffer = new ArrayBuffer(buf.byteLength);
    new Uint8Array(arrayBuffer).set(buf);
    return decodeFwFile(arrayBuffer);
  }

  public createShow(input: CreateShowInput): number {
    if (input.title !== undefined) {
      const trimmed = input.title.trim();
      if (trimmed.length === 0 || trimmed.length > SHOW_LIMITS.MAX_TITLE_LEN) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `Título inválido (deve ter entre 1 e ${SHOW_LIMITS.MAX_TITLE_LEN} caracteres).`
        );
      }
    }

    if (input.durationSec !== undefined) {
      if (
        !Number.isFinite(input.durationSec) ||
        input.durationSec < SHOW_LIMITS.MIN_DURATION_SEC ||
        input.durationSec > SHOW_LIMITS.MAX_DURATION_SEC
      ) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `Duração inválida (${input.durationSec}s).`,
          `Informe durationSec entre ${SHOW_LIMITS.MIN_DURATION_SEC}s e ${SHOW_LIMITS.MAX_DURATION_SEC}s.`
        );
      }
    }

    if (input.initialLayers !== undefined) {
      if (input.initialLayers.length === 0) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'initialLayers deve conter pelo menos 1 nome de camada quando informado.'
        );
      }
      for (const name of input.initialLayers) {
        const trimmed = name.trim();
        if (
          trimmed.length === 0 ||
          trimmed.length > SHOW_LIMITS.MAX_LAYER_NAME_LEN
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `Nome de camada inválido: "${name}" (1..${SHOW_LIMITS.MAX_LAYER_NAME_LEN} caracteres).`
          );
        }
      }
    }

    let validatedScenario: ScenarioId | undefined;
    let validatedCamera: CameraPose | undefined;
    let validatedLaunchDepthCm: number | undefined;
    let validatedBurstDepthCm: number | undefined;
    // Feature 019 (T013/R5): strict booleans, validated before any mutation.
    let validatedHideAscentVisuals: boolean | undefined;
    let validatedMuteLaunchAudio: boolean | undefined;
    let validatedMuteBurstAudio: boolean | undefined;
    if (input.settings?.hideAscentVisuals !== undefined) {
      validatedHideAscentVisuals = validateAscentFlagOrThrow(
        input.settings.hideAscentVisuals,
        'hideAscentVisuals'
      );
    }
    if (input.settings?.muteLaunchAudio !== undefined) {
      validatedMuteLaunchAudio = validateAscentFlagOrThrow(
        input.settings.muteLaunchAudio,
        'muteLaunchAudio'
      );
    }
    if (input.settings?.muteBurstAudio !== undefined) {
      validatedMuteBurstAudio = validateAscentFlagOrThrow(
        input.settings.muteBurstAudio,
        'muteBurstAudio'
      );
    }
    // Feature 021 — persistent volume level (strict integer 0..100).
    const validatedVolumePct =
      input.settings?.volumePct !== undefined
        ? validateVolumePctOrThrow(input.settings.volumePct)
        : undefined;
    if (input.settings?.scenario !== undefined) {
      validatedScenario = validateScenarioOrThrow(input.settings.scenario);
    }
    if (input.settings?.camera !== undefined) {
      validatedCamera = validateCameraPatchOrThrow(
        input.settings.camera,
        { ...DEFAULT_CAMERA_POSE },
        validatedScenario ?? 'black'
      );
    }
    if (input.settings?.launchDepthCm !== undefined) {
      validatedLaunchDepthCm = validateLaunchDepthCmOrThrow(
        input.settings.launchDepthCm
      );
    }
    // Feature 015 — project burst depth (fireworks presentation setting).
    if (input.settings?.burstDepthCm !== undefined) {
      validatedBurstDepthCm = validateBurstDepthCmOrThrow(
        input.settings.burstDepthCm
      );
    }

    this.store.resetNew();
    this.lastSavedPath = null;

    if (input.title !== undefined) {
      this.store.setTitle(input.title.trim());
    }
    if (input.durationSec !== undefined) {
      this.store.setDuration(input.durationSec);
    }
    if (input.settings) {
      const settingsPatch: UpdateSettingsPatch = {};
      if (input.settings.waterEnabled !== undefined) {
        settingsPatch.waterEnabled = input.settings.waterEnabled;
      }
      if (input.settings.loopShow !== undefined) {
        settingsPatch.loopShow = input.settings.loopShow;
      }
      if (input.settings.muted !== undefined) {
        settingsPatch.muted = input.settings.muted;
      }
      if (validatedScenario !== undefined) {
        settingsPatch.scenario = validatedScenario;
      }
      if (validatedCamera !== undefined) {
        settingsPatch.camera = validatedCamera;
      }
      if (validatedLaunchDepthCm !== undefined) {
        settingsPatch.launchDepthCm = validatedLaunchDepthCm;
      }
      if (validatedBurstDepthCm !== undefined) {
        settingsPatch.burstDepthCm = validatedBurstDepthCm;
      }
      // Feature 019: ascent presentation flags travel through the same patch.
      if (validatedHideAscentVisuals !== undefined) {
        settingsPatch.hideAscentVisuals = validatedHideAscentVisuals;
      }
      if (validatedMuteLaunchAudio !== undefined) {
        settingsPatch.muteLaunchAudio = validatedMuteLaunchAudio;
      }
      if (validatedMuteBurstAudio !== undefined) {
        settingsPatch.muteBurstAudio = validatedMuteBurstAudio;
      }
      // Feature 021 — volume level rides the same settings patch.
      if (validatedVolumePct !== undefined) {
        settingsPatch.volumePct = validatedVolumePct;
      }
      if (Object.keys(settingsPatch).length > 0) {
        this.store.updateSettings(settingsPatch);
      }
    }

    if (input.initialLayers && input.initialLayers.length > 0) {
      const firstLayer = this.store.getProject().layers[0];
      this.store.renameLayer(firstLayer.id, input.initialLayers[0].trim());
      for (let i = 1; i < input.initialLayers.length; i++) {
        this.store.addLayer(input.initialLayers[i].trim());
      }
    }

    return this.bumpRevision('mcp');
  }

  public updateSettings(input: UpdateShowSettingsInput): {
    revision: number;
    warnings: string[];
  } {
    if (input.title !== undefined) {
      const trimmed = input.title.trim();
      if (trimmed.length === 0 || trimmed.length > SHOW_LIMITS.MAX_TITLE_LEN) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `Título inválido (deve ter entre 1 e ${SHOW_LIMITS.MAX_TITLE_LEN} caracteres).`
        );
      }
      this.store.setTitle(trimmed);
    }

    if (input.durationSec !== undefined) {
      if (
        !Number.isFinite(input.durationSec) ||
        input.durationSec < SHOW_LIMITS.MIN_DURATION_SEC ||
        input.durationSec > SHOW_LIMITS.MAX_DURATION_SEC
      ) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `Duração inválida (${input.durationSec}s).`,
          `Informe durationSec entre ${SHOW_LIMITS.MIN_DURATION_SEC}s e ${SHOW_LIMITS.MAX_DURATION_SEC}s.`
        );
      }
      this.store.setDuration(input.durationSec);
    }

    const currentSettings = this.store.getProject().settings;
    const targetScenario =
      input.scenario !== undefined
        ? validateScenarioOrThrow(input.scenario)
        : currentSettings.scenario;

    const settingsPatch: UpdateSettingsPatch = {};
    if (input.waterEnabled !== undefined) {
      settingsPatch.waterEnabled = input.waterEnabled;
    }
    if (input.loopShow !== undefined) {
      settingsPatch.loopShow = input.loopShow;
    }
    if (input.muted !== undefined) {
      settingsPatch.muted = input.muted;
    }
    if (input.scenario !== undefined) {
      settingsPatch.scenario = targetScenario;
    }
    if (input.camera !== undefined) {
      if (input.camera === null) {
        settingsPatch.camera = null;
      } else {
        const basePose = resolveCameraView(
          currentSettings.camera,
          targetScenario
        ).pose;
        settingsPatch.camera = validateCameraPatchOrThrow(
          input.camera,
          basePose,
          targetScenario
        );
      }
    }
    if (input.launchDepthCm !== undefined) {
      settingsPatch.launchDepthCm =
        input.launchDepthCm === null
          ? null
          : validateLaunchDepthCmOrThrow(input.launchDepthCm);
    }
    // Feature 015 — project burst depth: number sets, null restores automatic.
    if (input.burstDepthCm !== undefined) {
      settingsPatch.burstDepthCm =
        input.burstDepthCm === null
          ? null
          : validateBurstDepthCmOrThrow(input.burstDepthCm);
    }
    // Feature 019 (T013/R5): strict booleans — no null, non-boolean refused.
    if (input.hideAscentVisuals !== undefined) {
      settingsPatch.hideAscentVisuals = validateAscentFlagOrThrow(
        input.hideAscentVisuals,
        'hideAscentVisuals'
      );
    }
    if (input.muteLaunchAudio !== undefined) {
      settingsPatch.muteLaunchAudio = validateAscentFlagOrThrow(
        input.muteLaunchAudio,
        'muteLaunchAudio'
      );
    }
    if (input.muteBurstAudio !== undefined) {
      settingsPatch.muteBurstAudio = validateAscentFlagOrThrow(
        input.muteBurstAudio,
        'muteBurstAudio'
      );
    }
    // Feature 021 — volume level (strict integer 0..100; absent = unchanged).
    if (input.volumePct !== undefined) {
      settingsPatch.volumePct = validateVolumePctOrThrow(input.volumePct);
    }

    if (Object.keys(settingsPatch).length > 0) {
      this.store.updateSettings(settingsPatch);
    }

    const warnings: string[] = [];
    if (input.waterEnabled === true && targetScenario === 'night-beach') {
      warnings.push(
        'O cenário "night-beach" já possui oceano 3D e reflexos integrados; waterEnabled foi preservado para uso caso volte ao cenário "black".'
      );
    }

    return {
      revision: this.bumpRevision('mcp'),
      warnings,
    };
  }

  public manageLayer(input: ManageLayerInput): {
    revision: number;
    layer?: ShowLayer;
    launchDepth?: ResolvedLayerLaunchDepth;
    burstDepth?: ResolvedLayerBurstDepth;
    layers: ShowLayer[];
  } {
    switch (input.action) {
      case 'create': {
        if (input.name !== undefined) {
          const trimmed = input.name.trim();
          if (
            trimmed.length === 0 ||
            trimmed.length > SHOW_LIMITS.MAX_LAYER_NAME_LEN
          ) {
            throw new McpDomainError(
              'INVALID_INPUT',
              `Nome de camada inválido (1..${SHOW_LIMITS.MAX_LAYER_NAME_LEN} caracteres).`
            );
          }
        }
        const kind = input.kind === 'audio' ? 'audio' : 'fireworks';
        if (
          kind === 'audio' &&
          input.launchDepthCm !== undefined &&
          input.launchDepthCm !== null
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'Profundidade de disparo é exclusiva de camadas de fogos e não se aplica a camadas de áudio.'
          );
        }
        // Feature 015 — burst depth guard mirroring the launch-depth rule above.
        if (
          kind === 'audio' &&
          input.burstDepthCm !== undefined &&
          input.burstDepthCm !== null
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'Profundidade de explosão é exclusiva de camadas de fogos e não se aplica a camadas de áudio.'
          );
        }
        const validatedDepth =
          kind !== 'audio' &&
          input.launchDepthCm !== undefined &&
          input.launchDepthCm !== null
            ? validateLaunchDepthCmOrThrow(input.launchDepthCm)
            : undefined;
        const validatedBurstDepth =
          kind !== 'audio' &&
          input.burstDepthCm !== undefined &&
          input.burstDepthCm !== null
            ? validateBurstDepthCmOrThrow(input.burstDepthCm)
            : undefined;
        // Feature 023 — ascent overrides on creation (fireworks layers only, parity burst 015).
        if (
          kind === 'audio' &&
          ((input.hideAscentVisuals !== undefined && input.hideAscentVisuals !== null) ||
            (input.muteLaunchAudio !== undefined && input.muteLaunchAudio !== null))
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'Decisões de subida (hideAscentVisuals/muteLaunchAudio) são exclusivas de camadas de fogos e não se aplica camadas de áudio.'
          );
        }
        const validatedHideAscent = validateScopedAscentFlagOrThrow(
          input.hideAscentVisuals,
          'hideAscentVisuals'
        );
        const validatedMuteAscent = validateScopedAscentFlagOrThrow(
          input.muteLaunchAudio,
          'muteLaunchAudio'
        );
        const created = this.store.addLayer(
          input.name?.trim(),
          {
            kind,
            ...(validatedDepth !== undefined ? { launchDepthCm: validatedDepth } : {}),
            ...(validatedBurstDepth !== undefined
              ? { burstDepthCm: validatedBurstDepth }
              : {}),
          }
        );
        if (!created) {
          throw new McpDomainError(
            'MAX_LAYERS_EXCEEDED',
            'Limite máximo de camadas atingido.'
          );
        }
        if (input.visible === false) {
          this.store.toggleLayerVisible(created.layer.id);
        }
        if (input.collapsed === true) {
          this.store.toggleLayerCollapsed(created.layer.id);
        }
        // Feature 023 — apply creation-time ascent decisions (one extra mutator call).
        if (validatedHideAscent !== undefined || validatedMuteAscent !== undefined) {
          this.store.setLayerAscent(created.layer.id, {
            hideAscentVisuals: validatedHideAscent ?? null,
            muteLaunchAudio: validatedMuteAscent ?? null,
          });
        }
        const revision = this.bumpRevision('mcp');
        const layer = this.store.getLayerById(created.layer.id)!;
        return {
          revision,
          layer: { ...layer },
          launchDepth: resolveLayerLaunchDepth(this.store.getProject(), layer),
          burstDepth: resolveLayerBurstDepth(this.store.getProject(), layer),
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }

      case 'rename': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`,
            'Use inspect_show para listar os IDs de camadas existentes.'
          );
        }
        const trimmed = input.name.trim();
        if (
          trimmed.length === 0 ||
          trimmed.length > SHOW_LIMITS.MAX_LAYER_NAME_LEN
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `Nome de camada inválido (1..${SHOW_LIMITS.MAX_LAYER_NAME_LEN} caracteres).`
          );
        }
        this.store.renameLayer(input.layerId, trimmed);
        const revision = this.bumpRevision('mcp');
        return {
          revision,
          layer: { ...this.store.getLayerById(input.layerId)! },
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }

      case 'set_visibility': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`
          );
        }
        if (layer.visible !== input.visible) {
          this.store.toggleLayerVisible(input.layerId);
        }
        const revision = this.bumpRevision('mcp');
        return {
          revision,
          layer: { ...this.store.getLayerById(input.layerId)! },
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }

      case 'set_collapsed': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`
          );
        }
        if (layer.collapsed !== input.collapsed) {
          this.store.toggleLayerCollapsed(input.layerId);
        }
        const revision = this.bumpRevision('mcp');
        const updated = this.store.getLayerById(input.layerId)!;
        return {
          revision,
          layer: { ...updated },
          launchDepth: resolveLayerLaunchDepth(this.store.getProject(), updated),
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }

      case 'set_launch_depth': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`,
            'Use inspect_show para listar os IDs de camadas existentes.'
          );
        }
        if (layer.kind === 'audio') {
          throw new McpDomainError(
            'INVALID_INPUT',
            'Profundidade de disparo é exclusiva de camadas de fogos e não se aplica a camadas de áudio.'
          );
        }
        const nextCm =
          input.launchDepthCm === null
            ? null
            : validateLaunchDepthCmOrThrow(input.launchDepthCm);
        this.store.setLayerLaunchDepth(input.layerId, nextCm);
        const revision = this.bumpRevision('mcp');
        const updated = this.store.getLayerById(input.layerId)!;
        return {
          revision,
          layer: { ...updated },
          launchDepth: resolveLayerLaunchDepth(this.store.getProject(), updated),
          burstDepth: resolveLayerBurstDepth(this.store.getProject(), updated),
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }

      case 'set_burst_depth': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`,
            'Use inspect_show para listar os IDs de camadas existentes.'
          );
        }
        if (layer.kind === 'audio') {
          throw new McpDomainError(
            'INVALID_INPUT',
            'Profundidade de explosão é exclusiva de camadas de fogos e não se aplica a camadas de áudio.'
          );
        }
        const nextBurstCm =
          input.burstDepthCm === null
            ? null
            : validateBurstDepthCmOrThrow(input.burstDepthCm);
        this.store.setLayerBurstDepth(input.layerId, nextBurstCm);
        const revision = this.bumpRevision('mcp');
        const updated = this.store.getLayerById(input.layerId)!;
        return {
          revision,
          layer: { ...updated },
          launchDepth: resolveLayerLaunchDepth(this.store.getProject(), updated),
          burstDepth: resolveLayerBurstDepth(this.store.getProject(), updated),
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }

      case 'set_ascent': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`,
            'Use inspect_show para listar os IDs de camadas existentes.'
          );
        }
        if (layer.kind === 'audio') {
          throw new McpDomainError(
            'INVALID_INPUT',
            'Decisões de subida (hideAscentVisuals/muteLaunchAudio) são exclusivas de camadas de fogos e não se aplicam a camadas de áudio.',
            'Use set_launch_depth/set_burst_depth ou as opções globais em update_show_settings para camadas de áudio.'
          );
        }
        const hasHide = input.hideAscentVisuals !== undefined;
        const hasMute = input.muteLaunchAudio !== undefined;
        if (!hasHide && !hasMute) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'A ação "set_ascent" exige ao menos um dos campos hideAscentVisuals ou muteLaunchAudio.',
            'Informe true/false para fixar a decisão local ou null/omitir por campo para voltar a herdar.'
          );
        }
        const nextHide = validateScopedAscentFlagOrThrow(
          input.hideAscentVisuals,
          'hideAscentVisuals'
        );
        const nextMute = validateScopedAscentFlagOrThrow(
          input.muteLaunchAudio,
          'muteLaunchAudio'
        );
        this.store.setLayerAscent(input.layerId, {
          hideAscentVisuals: hasHide ? (nextHide ?? null) : undefined,
          muteLaunchAudio: hasMute ? (nextMute ?? null) : undefined,
        });
        const revision = this.bumpRevision('mcp');
        const updated = this.store.getLayerById(input.layerId)!;
        return {
          revision,
          layer: { ...updated },
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }

      case 'remove': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`
          );
        }
        if (this.store.getProject().layers.length <= SHOW_LIMITS.MIN_LAYERS) {
          throw new McpDomainError(
            'LAST_LAYER_PROTECTED',
            'Não é possível remover a última camada do show (mínimo obrigatório: 1 camada).'
          );
        }
        const cueCount = this.store.getLayerCueCount(input.layerId);
        if (cueCount > 0 && !input.force) {
          throw new McpDomainError(
            'NON_EMPTY_TARGET',
            `A camada "${layer.name}" contém ${cueCount} fogo(s).`,
            'Passe force: true para remover a camada junto com seus fogos.'
          );
        }
        this.store.removeLayer(input.layerId, Boolean(input.force));
        const revision = this.bumpRevision('mcp');
        return {
          revision,
          layers: this.store.getProject().layers.map((l) => ({ ...l })),
        };
      }
    }
  }

  /**
   * Full-layer duplication (FR-022 / Q3 / R11): a single atomic call over
   * `ShowStore.duplicateLayer` — the same pure domain operation used by the
   * UI layer paste. The copy lands immediately after the SOURCE layer in the
   * canonical order with regenerated ids and a "<original> cópia" name (unique
   * numeric suffix on collision). Throws LAYER_NOT_FOUND for unknown ids
   * (session untouched) or MAX_LAYERS_EXCEEDED at the binary limit.
   */
  public duplicateLayer(layerId: string): {
    revision: number;
    layer: ShowLayer;
    name: string;
    trackCount: number;
    cueCount: number;
    position: number;
  } {
    if (!this.store.getLayerById(layerId)) {
      throw new McpDomainError(
        'LAYER_NOT_FOUND',
        `Camada "${layerId}" não encontrada.`,
        'Use inspect_show para listar os IDs de camadas existentes.'
      );
    }
    const created = this.store.duplicateLayer(layerId);
    if (!created) {
      throw new McpDomainError(
        'MAX_LAYERS_EXCEEDED',
        'Limite máximo de camadas atingido.'
      );
    }
    const revision = this.bumpRevision('mcp');
    const layer = this.store.getLayerById(created.id)!;
    const position = this.store
      .getProject()
      .layers.findIndex((l) => l.id === created.id);
    return {
      revision,
      layer: { ...layer },
      name: layer.name,
      trackCount: this.store.getTracksInLayer(created.id).length,
      cueCount: this.store.getLayerCueCount(created.id),
      position,
    };
  }

  public manageTrack(input: ManageTrackInput): {
    revision: number;
    track?: ShowTrack;
    layerId: string;
  } {
    switch (input.action) {
      case 'create': {
        const layer = this.store.getLayerById(input.layerId);
        if (!layer) {
          throw new McpDomainError(
            'LAYER_NOT_FOUND',
            `Camada "${input.layerId}" não encontrada.`
          );
        }
        if (input.name !== undefined) {
          const trimmed = input.name.trim();
          if (
            trimmed.length === 0 ||
            trimmed.length > SHOW_LIMITS.MAX_TRACK_NAME_LEN
          ) {
            throw new McpDomainError(
              'INVALID_INPUT',
              `Nome de faixa inválido (1..${SHOW_LIMITS.MAX_TRACK_NAME_LEN} caracteres).`
            );
          }
        }
        const track = this.store.addTrack(input.layerId, input.name?.trim());
        if (!track) {
          throw new McpDomainError(
            'MAX_TRACKS_EXCEEDED',
            'Limite máximo de faixas atingido.'
          );
        }
        const revision = this.bumpRevision('mcp');
        return { revision, track: { ...track }, layerId: track.layerId };
      }

      case 'rename': {
        const track = this.store.getTrackById(input.trackId);
        if (!track) {
          throw new McpDomainError(
            'TRACK_NOT_FOUND',
            `Faixa "${input.trackId}" não encontrada.`
          );
        }
        const trimmed = input.name.trim();
        if (
          trimmed.length === 0 ||
          trimmed.length > SHOW_LIMITS.MAX_TRACK_NAME_LEN
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `Nome de faixa inválido (1..${SHOW_LIMITS.MAX_TRACK_NAME_LEN} caracteres).`
          );
        }
        this.store.renameTrack(input.trackId, trimmed);
        const revision = this.bumpRevision('mcp');
        return {
          revision,
          track: { ...this.store.getTrackById(input.trackId)! },
          layerId: track.layerId,
        };
      }

      case 'remove': {
        const track = this.store.getTrackById(input.trackId);
        if (!track) {
          throw new McpDomainError(
            'TRACK_NOT_FOUND',
            `Faixa "${input.trackId}" não encontrada.`
          );
        }
        const siblings = this.store.getTracksInLayer(track.layerId);
        if (siblings.length <= SHOW_LIMITS.MIN_TRACKS_PER_LAYER) {
          throw new McpDomainError(
            'LAST_TRACK_PROTECTED',
            'Não é possível remover a última faixa de uma camada (mínimo obrigatório: 1 faixa por camada).'
          );
        }
        const cueCount = this.store.getTrackCueCount(input.trackId);
        if (cueCount > 0 && !input.force) {
          throw new McpDomainError(
            'NON_EMPTY_TARGET',
            `A faixa "${track.name}" contém ${cueCount} fogo(s).`,
            'Passe force: true para remover a faixa junto com seus fogos.'
          );
        }
        this.store.removeTrack(input.trackId, Boolean(input.force));
        const revision = this.bumpRevision('mcp');
        return { revision, layerId: track.layerId };
      }
    }
  }

  /**
   * Feature 016 — actions of the `manage_audio` tool (FR-015). Stash:
   * `import_asset` measures the REAL duration offline via the structural
   * parsers (`parseAudioMetadata`) — agent input never provides it; name
   * conflicts mirror the UI dialog (copy/replace/reject); `delete_asset`
   * cascades referencing blocks in a single undo entry (FR-014). Cues (T029b,
   * audio layers only): `add_cue` probes exclusive occupancy BEFORE mutating
   * (overlap ⇒ TRACK_OVERLAP, contiguous placements accepted); `move_cue`
   * delegates to the store's flush-snap resolution and reports
   * {moved, snapped, blocked} honestly — when no valid snap exists the store
   * keeps the cue in place; `resize_trim` clamps into [0, durationSec] with
   * the MIN_AUDIO_BLOCK_SEC floor; `remove_cue` deletes a single block.
   * Mutations bump the revision (blocked/no-op moves do not).
   */
  public async manageAudio(input: ManageAudioInput): Promise<{
    revision: number;
    asset?: AudioAsset;
    deletedAssetId?: string;
    cue?: AudioCue;
    moved?: boolean;
    snapped?: boolean;
    blocked?: boolean;
    removedCueId?: string;
  }> {
    switch (input.action) {
      case 'import_asset': {
        const filePath =
          typeof input.filePath === 'string' ? input.filePath.trim() : '';
        if (!filePath) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'filePath é obrigatório para action "import_asset".'
          );
        }

        // Allowlist + identity by original name (Q9/Q10): .opus→ogg, .aac→m4a.
        const detection = detectAudioFile({ fileName: basename(filePath) });
        if (!detection.ok) {
          throw new McpDomainError('UNSUPPORTED_FORMAT', detection.message);
        }

        let bytes: Uint8Array;
        try {
          const raw = await fs.readFile(filePath);
          bytes = new Uint8Array(raw);
        } catch {
          throw new McpDomainError(
            'FILE_NOT_FOUND',
            `Arquivo de áudio não encontrado ou ilegível: "${filePath}".`,
            'Verifique o caminho informado em filePath.'
          );
        }

        // REAL duration via structural parsing — never agent-provided.
        const metadata = parseAudioMetadata(bytes, detection.format);
        if (!metadata.ok) {
          throw new McpDomainError('INVALID_AUDIO_FILE', metadata.message);
        }

        const policy = input.onNameConflict ?? 'copy';
        const assets = this.store.getProject().audioAssets ?? [];
        const existingNames = new Set(assets.map((a) => a.name));
        const taken = existingNames.has(detection.name);

        if (taken && policy === 'reject') {
          throw new McpDomainError(
            'AUDIO_NAME_CONFLICT',
            `Já existe uma música com o nome "${detection.name}" no stash.`,
            'Use onNameConflict: "copy" (importar como "<base> cópia N") ou "replace" (substituir o conteúdo mantendo o ID).'
          );
        }

        if (taken && policy === 'replace') {
          const existing = assets.find((a) => a.name === detection.name)!;
          const replaced = this.store.replaceAudioAssetContent(
            existing.id,
            bytes,
            metadata.durationSec
          );
          if (!replaced.ok || !replaced.asset) {
            throw new McpDomainError(
              'INVALID_INPUT',
              replaced.message ?? 'Não foi possível substituir o conteúdo da música.'
            );
          }
          return { revision: this.bumpRevision('mcp'), asset: replaced.asset };
        }

        const name =
          taken && policy === 'copy'
            ? generateCopyName(detection.name, existingNames)
            : detection.name;
        const imported = this.store.importAudioAsset({
          name,
          format: detection.format,
          durationSec: metadata.durationSec,
          bytes,
        });
        if (!imported.ok || !imported.asset) {
          throw new McpDomainError(
            'INVALID_INPUT',
            imported.message ?? 'Não foi possível importar o arquivo de áudio.'
          );
        }
        return { revision: this.bumpRevision('mcp'), asset: imported.asset };
      }

      case 'delete_asset': {
        const assetId =
          typeof input.assetId === 'string' ? input.assetId.trim() : '';
        if (!assetId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'assetId é obrigatório para action "delete_asset".'
          );
        }
        // FR-014: asset + referencing blocks vanish together (one undo entry).
        if (!this.store.deleteAudioAsset(assetId)) {
          throw new McpDomainError(
            'ASSET_NOT_FOUND',
            `Música "${assetId}" não encontrada no stash.`,
            'Use inspect_show para listar os itens de áudio (audioAssets) e seus IDs.'
          );
        }
        return { revision: this.bumpRevision('mcp'), deletedAssetId: assetId };
      }

      case 'add_cue': {
        const trackId =
          typeof input.trackId === 'string' ? input.trackId.trim() : '';
        if (!trackId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'trackId é obrigatório para action "add_cue".'
          );
        }
        const assetId =
          typeof input.assetId === 'string' ? input.assetId.trim() : '';
        if (!assetId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'assetId é obrigatório para action "add_cue".'
          );
        }

        // FR-015: probe exclusive occupancy BEFORE mutating — `addAudioCue`
        // deliberately does not check overlap (the UI allocates free tracks
        // instead); contiguity at block edges is accepted (OVERLAP_EPS).
        const probe = this.store.probeAudioCuePlacement({
          trackId,
          assetId,
          startTime: input.startTime ?? 0,
          trimStartSec: input.trimStartSec,
          trimEndSec: input.trimEndSec,
        });
        if (!probe.ok) {
          if (probe.reason === 'wrong_layer') {
            throw new McpDomainError(
              'INVALID_INPUT',
              `A faixa "${trackId}" não pertence a uma camada de áudio — blocos de música só podem ser criados em camadas de áudio.`,
              'Crie uma camada de áudio via manage_layer(action: "create", kind: "audio") e descubra suas faixas via inspect_show.'
            );
          }
          if (probe.reason === 'unknown_asset') {
            throw new McpDomainError(
              'ASSET_NOT_FOUND',
              `Música "${assetId}" não encontrada no stash.`,
              'Importe a música com import_asset ou liste o stash via inspect_show (audioAssets).'
            );
          }
          throw new McpDomainError(
            'TRACK_OVERLAP',
            `Já existe um bloco de música sobrepondo o horário solicitado na faixa "${trackId}" (ocupação exclusiva por faixa).`,
            'Escolha outro horário, mova o bloco conflitante com move_cue ou use outra faixa da mesma camada de áudio.'
          );
        }

        const cue = this.store.addAudioCue({
          trackId,
          assetId,
          startTime: input.startTime ?? 0,
          trimStartSec: input.trimStartSec,
          trimEndSec: input.trimEndSec,
        });
        if (!cue) {
          // Defensive: the probe passed moments ago with identical inputs.
          throw new McpDomainError(
            'INVALID_INPUT',
            'Não foi possível criar o bloco de música na faixa informada.'
          );
        }
        return { revision: this.bumpRevision('mcp'), cue };
      }

      case 'move_cue': {
        const cueId = typeof input.cueId === 'string' ? input.cueId.trim() : '';
        if (!cueId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'cueId é obrigatório para action "move_cue".'
          );
        }
        const targetTrackId =
          typeof input.targetTrackId === 'string'
            ? input.targetTrackId.trim()
            : '';
        if (!targetTrackId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'targetTrackId é obrigatório para action "move_cue".'
          );
        }
        if (
          typeof input.desiredStartTime !== 'number' ||
          !Number.isFinite(input.desiredStartTime)
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'desiredStartTime (número, em segundos da timeline global) é obrigatório para action "move_cue".'
          );
        }
        const cue = this.store.getAudioCueById(cueId);
        if (!cue) {
          throw new McpDomainError(
            'CUE_NOT_FOUND',
            `Bloco de música "${cueId}" não encontrado.`,
            'Liste os blocos via inspect_show (audioCues).'
          );
        }
        const targetLayer = this.store.getLayerForTrack(targetTrackId);
        if (!targetLayer) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `Faixa "${targetTrackId}" não encontrada.`,
            'Descubra as faixas via inspect_show (layers → tracks).'
          );
        }
        if (targetLayer.kind !== 'audio') {
          throw new McpDomainError(
            'INVALID_INPUT',
            `A faixa "${targetTrackId}" pertence à camada "${targetLayer.name}", que não é de áudio — blocos de música só podem existir em camadas de áudio.`,
            'Escolha como targetTrackId uma faixa de uma camada de áudio (kind: "audio").'
          );
        }

        // Snapshot scalars BEFORE the call — `getAudioCueById` returns the
        // LIVE object and `moveAudioCue` mutates it in place.
        const beforeStart = cue.startTime;
        const beforeTrack = cue.trackId;
        // Mirror of ShowStore.moveAudioCue resolution (clamp + ms rounding),
        // used to distinguish free moves from flush-snapped ones.
        const desiredResolved =
          Math.round(
            Math.min(Math.max(input.desiredStartTime, 0), SHOW_LIMITS.MAX_DURATION_SEC) *
              1000
          ) / 1000;

        const result = this.store.moveAudioCue(
          cueId,
          targetTrackId,
          input.desiredStartTime
        );
        if (!result) {
          // Defensive: cue and target track were validated above.
          throw new McpDomainError(
            'INVALID_INPUT',
            'Não foi possível mover o bloco de música.'
          );
        }
        const isMoved =
          result.trackId !== beforeTrack || result.startTime !== beforeStart;
        const isNoOp =
          !isMoved &&
          result.trackId === targetTrackId &&
          result.startTime === desiredResolved;
        return {
          revision: isMoved ? this.bumpRevision('mcp') : this.revision,
          cue: result,
          moved: isMoved,
          snapped: isMoved && result.startTime !== desiredResolved,
          blocked: !isMoved && !isNoOp,
        };
      }

      case 'resize_trim': {
        const cueId =
          typeof input.cueId === 'string' ? input.cueId.trim() : '';
        if (!cueId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'cueId é obrigatório para action "resize_trim".'
          );
        }
        if (
          typeof input.trimStartSec !== 'number' ||
          !Number.isFinite(input.trimStartSec) ||
          typeof input.trimEndSec !== 'number' ||
          !Number.isFinite(input.trimEndSec)
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'trimStartSec e trimEndSec (números, em segundos do arquivo de áudio) são obrigatórios para action "resize_trim".'
          );
        }
        if (!this.store.getAudioCueById(cueId)) {
          throw new McpDomainError(
            'CUE_NOT_FOUND',
            `Bloco de música "${cueId}" não encontrado.`,
            'Liste os blocos via inspect_show (audioCues).'
          );
        }
        // The store clamps into [0, durationSec] and enforces the
        // MIN_AUDIO_BLOCK_SEC floor (handles never cross, invert or zero out).
        const resized = this.store.resizeAudioCueTrim(
          cueId,
          input.trimStartSec,
          input.trimEndSec
        );
        if (!resized) {
          throw new McpDomainError(
            'ASSET_NOT_FOUND',
            `A música referenciada pelo bloco "${cueId}" não está mais no stash.`,
            'Reimportar a música ou remover o bloco com remove_cue.'
          );
        }
        return { revision: this.bumpRevision('mcp'), cue: resized };
      }

      case 'remove_cue': {
        const cueId =
          typeof input.cueId === 'string' ? input.cueId.trim() : '';
        if (!cueId) {
          throw new McpDomainError(
            'INVALID_INPUT',
            'cueId é obrigatório para action "remove_cue".'
          );
        }
        if (!this.store.removeAudioCue(cueId)) {
          throw new McpDomainError(
            'CUE_NOT_FOUND',
            `Bloco de música "${cueId}" não encontrado.`,
            'Liste os blocos via inspect_show (audioCues).'
          );
        }
        return { revision: this.bumpRevision('mcp'), removedCueId: cueId };
      }
    }
  }

  public resolveTargetLayer(
    layerId?: string,
    layerName?: string,
    createLayerIfMissing = true
  ): ShowLayer {
    if (layerId) {
      const found = this.store.getLayerById(layerId);
      if (!found) {
        throw new McpDomainError(
          'LAYER_NOT_FOUND',
          `Camada "${layerId}" não encontrada.`,
          'Use inspect_show para listar os IDs de camadas ou passe layerName.'
        );
      }
      return found;
    }

    if (layerName !== undefined) {
      const trimmed = layerName.trim();
      if (
        trimmed.length === 0 ||
        trimmed.length > SHOW_LIMITS.MAX_LAYER_NAME_LEN
      ) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `Nome de camada inválido: "${layerName}" (1..${SHOW_LIMITS.MAX_LAYER_NAME_LEN} caracteres).`
        );
      }
      const existing = this.store
        .getProject()
        .layers.find((l) => l.name.toLowerCase() === trimmed.toLowerCase());
      if (existing) return existing;
      if (!createLayerIfMissing) {
        throw new McpDomainError(
          'LAYER_NOT_FOUND',
          `Camada com nome "${trimmed}" não encontrada e createLayerIfMissing=false.`
        );
      }
      const created = this.store.addLayer(trimmed);
      if (!created) {
        throw new McpDomainError(
          'MAX_LAYERS_EXCEEDED',
          'Limite máximo de camadas atingido.'
        );
      }
      return created.layer;
    }

    const firstVisible = this.store.getProject().layers.find((l) => l.visible);
    return firstVisible ?? this.store.getProject().layers[0];
  }

  public addCues(input: McpAddCuesInput): {
    revision: number;
    layerId: string;
    createdCount: number;
    cues: AddedCueSummary[];
    warnings?: string[];
  } {
    if (!Array.isArray(input.cues) || input.cues.length === 0) {
      throw new McpDomainError(
        'INVALID_INPUT',
        'Informe pelo menos 1 fogo em cues.'
      );
    }
    if (input.cues.length > 500) {
      throw new McpDomainError(
        'INVALID_INPUT',
        `Máximo de 500 fogos por chamada de add_cues (recebido: ${input.cues.length}).`,
        'Divida a inserção em lotes menores de até 500 fogos.'
      );
    }

    // Pre-validate all cues before mutating state (atomic batch validation)
    const validated = input.cues.map((item, idx) => {
      const type = validateFireworkTypeOrThrow(item.type);
      const colorPalette = validateColorPaletteOrThrow(
        item.colorPalette ?? 'authentic'
      );
      const x =
        item.x !== undefined
          ? validateCoordinateOrThrow('x', item.x)
          : undefined;
      const y =
        item.y !== undefined
          ? validateCoordinateOrThrow('y', item.y)
          : undefined;
      const effectiveY = y ?? 0.28;
      const timing = validateCustomTimingOrThrow(
        type,
        effectiveY,
        item.customAscentSec,
        item.customAfterglowSec
      );

      if (item.startTime === undefined && item.burstTime === undefined) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `Fogo #${idx + 1} precisa informar startTime ou burstTime.`
        );
      }

      const resolvedPreview = resolveCueTiming({
        type,
        y: effectiveY,
        customAscentSec: timing.customAscentSec,
        customAfterglowSec: timing.customAfterglowSec,
      });

      let startTime: number;
      if (item.burstTime !== undefined) {
        if (
          !Number.isFinite(item.burstTime) ||
          item.burstTime < 0 ||
          item.burstTime > SHOW_LIMITS.MAX_DURATION_SEC
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `burstTime inválido (${item.burstTime}s) no fogo #${idx + 1}.`,
            `Informe burstTime entre 0 e ${SHOW_LIMITS.MAX_DURATION_SEC}s.`
          );
        }
        startTime = round3(Math.max(0, item.burstTime - resolvedPreview.ascentSec));
      } else {
        if (
          !Number.isFinite(item.startTime!) ||
          item.startTime! < 0 ||
          item.startTime! > SHOW_LIMITS.MAX_DURATION_SEC
        ) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `startTime inválido (${item.startTime}s) no fogo #${idx + 1}.`,
            `Informe startTime entre 0 e ${SHOW_LIMITS.MAX_DURATION_SEC}s.`
          );
        }
        startTime = round3(item.startTime!);
      }

      if (item.trackId !== undefined && !this.store.getTrackById(item.trackId)) {
        throw new McpDomainError(
          'TRACK_NOT_FOUND',
          `Faixa "${item.trackId}" informada no fogo #${idx + 1} não encontrada.`
        );
      }

      const hasAscent = hasRocketAscent(type);
      let launchX: number | undefined;
      let launchAngleDeg: number | undefined;
      let swayIntensity: number | undefined;
      const ignoredAscentFields: string[] = [];

      if (item.launchX !== undefined) {
        if (hasAscent) launchX = validateLaunchXOrThrow(item.launchX);
        else ignoredAscentFields.push('launchX');
      }
      if (item.launchAngleDeg !== undefined) {
        if (hasAscent) launchAngleDeg = validateLaunchAngleDegOrThrow(item.launchAngleDeg);
        else ignoredAscentFields.push('launchAngleDeg');
      }
      if (item.swayIntensity !== undefined) {
        if (hasAscent) swayIntensity = validateSwayIntensityOrThrow(item.swayIntensity);
        else ignoredAscentFields.push('swayIntensity');
      }

      // Feature 015 — explosion scale applies to ALL types (incl. mine, whose
      // instant jet detonates at the base); refused out-of-range at the edge.
      const explosionScalePct =
        item.explosionScalePct !== undefined
          ? validateExplosionScalePctOrThrow(item.explosionScalePct)
          : undefined;

      // Feature 023 — per-cue ascent overrides: accepted and persisted for ALL
      // types (mine included, FR-012: no simulation effect); non-blocking
      // warning when present on mine (parity 008's mine warnings).
      const hideAscentVisuals = validateScopedAscentFlagOrThrow(
        item.hideAscentVisuals,
        'hideAscentVisuals'
      );
      const muteLaunchAudio = validateScopedAscentFlagOrThrow(
        item.muteLaunchAudio,
        'muteLaunchAudio'
      );
      return {
        index: idx + 1,
        type,
        colorPalette,
        customColorHex:
          colorPalette === 'custom'
            ? validateCustomColorOrThrow(item.customColorHex ?? DEFAULT_CUSTOM_COLOR_HEX)
            : undefined,
        seed: item.seed !== undefined ? validateSeedOrThrow(item.seed) : undefined,
        startTime,
        x,
        y,
        customAscentSec: timing.customAscentSec,
        customAfterglowSec: timing.customAfterglowSec,
        launchX,
        launchAngleDeg,
        swayIntensity,
        explosionScalePct,
        hideAscentVisuals,
        muteLaunchAudio,
        ignoredAscentFields,
        trackId: item.trackId,
        totalDurationSec: resolvedPreview.totalDurationSec,
      };
    });

    const explicitLayerRequested =
      input.layerId !== undefined || input.layerName !== undefined;
    const targetLayer = this.resolveTargetLayer(
      input.layerId,
      input.layerName,
      input.createLayerIfMissing ?? true
    );
    if (targetLayer.kind === 'audio') {
      throw new McpDomainError(
        'INVALID_INPUT',
        'Conteúdo de camada de áudio é criado apenas via manage_audio ou pela interface web.',
        'Escolha uma camada de fogos (kind: "fireworks") para adicionar fogos.'
      );
    }

    const warnings: string[] = [];
    if (!explicitLayerRequested && !targetLayer.visible) {
      warnings.push(
        `Todas as camadas estavam ocultas; fogos inseridos na camada "${targetLayer.name}" (${targetLayer.id}).`
      );
    }

    const created: AddedCueSummary[] = [];
    for (const item of validated) {
      const preferredTrack = item.trackId
        ? this.store.getTrackById(item.trackId)
        : null;
      const trackId =
        preferredTrack && preferredTrack.layerId === targetLayer.id
          ? this.store.findTrackInLayerForDrop(
              { trackId: preferredTrack.id },
              item.startTime,
              item.totalDurationSec
            )
          : this.store.findTrackForSkyDrop(
              item.startTime,
              item.totalDurationSec,
              targetLayer.id
            ).trackId;

      const added = this.store.addCue({
        trackId,
        type: item.type,
        colorPalette: item.colorPalette,
        customColorHex: item.customColorHex,
        seed: item.seed,
        startTime: item.startTime,
        x: item.x,
        y: item.y,
        customAscentSec: item.customAscentSec,
        customAfterglowSec: item.customAfterglowSec,
        launchX: item.launchX,
        launchAngleDeg: item.launchAngleDeg,
        swayIntensity: item.swayIntensity,
        explosionScalePct: item.explosionScalePct,
        hideAscentVisuals: item.hideAscentVisuals ?? undefined,
        muteLaunchAudio: item.muteLaunchAudio ?? undefined,
      });

      if (!added) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'Não foi possível adicionar o fogo informado ao show.'
        );
      }

      if (item.ignoredAscentFields.length > 0) {
        warnings.push(
          `Fogo #${item.index} (${added.id}, tipo "${added.type}") não possui fase de subida: parâmetro(s) ${item.ignoredAscentFields.join(', ')} ignorado(s).`
        );
      }
      // Feature 023 (FR-012) — on mine the ascent decisions are ACCEPTED AND
      // PERSISTED but have no simulation effect (instant jet, no ascent phase).
      if (
        !hasRocketAscent(added.type) &&
        (item.hideAscentVisuals !== undefined || item.muteLaunchAudio !== undefined)
      ) {
        warnings.push(
          `Fogo #${item.index} (${added.id}, tipo "${added.type}") não possui fase de subida: decisões hideAscentVisuals/muteLaunchAudio gravadas mas sem efeito.`
        );
      }

      const resolved = resolveCueTiming(added);
      const traj = resolveCueTrajectory(added);
      created.push({
        id: added.id,
        trackId: added.trackId,
        type: added.type,
        colorPalette: added.colorPalette,
        startTime: added.startTime,
        burstTime: round3(added.startTime + resolved.ascentSec),
        endTime: round3(added.startTime + resolved.totalDurationSec),
        x: added.x,
        y: added.y,
        launchX: traj.launchX,
        launchAngleDeg: traj.launchAngleDeg,
        swayIntensity: traj.swayIntensity,
        launchXMode: traj.launchXMode,
        launchAngleMode: traj.launchAngleMode,
        swayMode: traj.swayMode,
        explosionScalePct:
          added.explosionScalePct ?? SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT,
      });
    }

    const revision = this.bumpRevision('mcp');
    return {
      revision,
      layerId: targetLayer.id,
      createdCount: created.length,
      cues: created,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  private selectCuesByIdsOrFilter(
    cueIds?: string[],
    filter?: McpCueFilter
  ): ShowCue[] {
    if ((!cueIds || cueIds.length === 0) && !filter) {
      throw new McpDomainError(
        'INVALID_INPUT',
        'Informe cueIds ou filter para selecionar os fogos alvo.'
      );
    }

    const project = this.store.getProject();

    if (cueIds && cueIds.length > 0) {
      const idSet = new Set(cueIds);
      const found = project.cues.filter((c) => idSet.has(c.id));
      const missing = cueIds.filter((id) => !found.some((c) => c.id === id));
      if (missing.length > 0) {
        throw new McpDomainError(
          'CUE_NOT_FOUND',
          `Fogo(s) não encontrado(s): ${missing.join(', ')}.`,
          'Use inspect_show com includeCues: true para verificar os IDs válidos.'
        );
      }
      return found;
    }

    const f = filter!;
    let allowedTrackIds: Set<string> | null = null;
    if (f.layerId !== undefined) {
      if (!this.store.getLayerById(f.layerId)) {
        throw new McpDomainError(
          'LAYER_NOT_FOUND',
          `Camada "${f.layerId}" informada no filtro não encontrada.`
        );
      }
      allowedTrackIds = new Set(
        this.store.getTracksInLayer(f.layerId).map((t) => t.id)
      );
    }

    let filterType: FireworkTypeId | undefined;
    if (f.type !== undefined) {
      filterType = validateFireworkTypeOrThrow(f.type);
    }

    return project.cues.filter((c) => {
      if (allowedTrackIds && !allowedTrackIds.has(c.trackId)) return false;
      if (filterType && c.type !== filterType) return false;
      if (f.fromSec !== undefined && c.startTime < f.fromSec - 1e-6) return false;
      if (f.toSec !== undefined && c.startTime > f.toSec + 1e-6) return false;
      return true;
    });
  }

  /**
   * Feature 024 (T012/R4) — validação de patch reutilizável (legado e modo updates).
   * Lança McpDomainError no primeiro campo inválido; não muta nada.
   */
  private validatePatchFields(patch: McpUpdateCuePatch): {
    patchType?: FireworkTypeId;
    patchColor?: ColorPaletteId;
    patchX?: number;
    patchSeed?: number;
    patchCustomHex?: string;
    patchY?: number;
    patchLaunchX: number | null | undefined;
    patchLaunchAngleDeg: number | null | undefined;
    patchSwayIntensity: number | null | undefined;
    patchExplosionScalePct: number | null | undefined;
    patchHideAscentVisuals: boolean | null | undefined;
    patchMuteLaunchAudio: boolean | null | undefined;
  } {
    const patchType =
      patch.type !== undefined ? validateFireworkTypeOrThrow(patch.type) : undefined;
    const patchColor =
      patch.colorPalette !== undefined
        ? validateColorPaletteOrThrow(patch.colorPalette)
        : undefined;
    const patchX =
      patch.x !== undefined ? validateCoordinateOrThrow('x', patch.x) : undefined;
    const patchSeed =
      patch.seed !== undefined ? validateSeedOrThrow(patch.seed) : undefined;
    const patchCustomHex =
      patch.customColorHex !== undefined
        ? validateCustomColorOrThrow(patch.customColorHex)
        : undefined;
    const patchY =
      patch.y !== undefined ? validateCoordinateOrThrow('y', patch.y) : undefined;

    const patchLaunchX =
      patch.launchX === null
        ? null
        : patch.launchX !== undefined
          ? validateLaunchXOrThrow(patch.launchX)
          : undefined;
    const patchLaunchAngleDeg =
      patch.launchAngleDeg === null
        ? null
        : patch.launchAngleDeg !== undefined
          ? validateLaunchAngleDegOrThrow(patch.launchAngleDeg)
          : undefined;
    const patchSwayIntensity =
      patch.swayIntensity === null
        ? null
        : patch.swayIntensity !== undefined
          ? validateSwayIntensityOrThrow(patch.swayIntensity)
          : undefined;
    // Feature 015 — explosion scale: number validates (no silent clamp at the
    // MCP edge), null removes the field (restores automatic 100%).
    const patchExplosionScalePct =
      patch.explosionScalePct === null
        ? null
        : patch.explosionScalePct !== undefined
          ? validateExplosionScalePctOrThrow(patch.explosionScalePct)
          : undefined;
    // Feature 023 — tri-state ascent overrides (null = herdar).
    const patchHideAscentVisuals =
      patch.hideAscentVisuals === null
        ? null
        : patch.hideAscentVisuals !== undefined
          ? validateScopedAscentFlagOrThrow(patch.hideAscentVisuals, 'hideAscentVisuals')
          : undefined;
    const patchMuteLaunchAudio =
      patch.muteLaunchAudio === null
        ? null
        : patch.muteLaunchAudio !== undefined
          ? validateScopedAscentFlagOrThrow(patch.muteLaunchAudio, 'muteLaunchAudio')
          : undefined;

    if (
      patch.targetLayerId !== undefined &&
      !this.store.getLayerById(patch.targetLayerId)
    ) {
      throw new McpDomainError(
        'LAYER_NOT_FOUND',
        `Camada destino "${patch.targetLayerId}" não encontrada.`
      );
    }

    const timeFieldsCount =
      (patch.startTime !== undefined ? 1 : 0) +
      (patch.burstTime !== undefined ? 1 : 0) +
      (patch.shiftTimeSec !== undefined ? 1 : 0);
    if (timeFieldsCount > 1) {
      throw new McpDomainError(
        'INVALID_INPUT',
        'Informe apenas um dentre startTime, burstTime ou shiftTimeSec em patch.'
      );
    }

    return {
      patchType,
      patchColor,
      patchX,
      patchSeed,
      patchCustomHex,
      patchY,
      patchLaunchX,
      patchLaunchAngleDeg,
      patchSwayIntensity,
      patchExplosionScalePct,
      patchHideAscentVisuals,
      patchMuteLaunchAudio,
    };
  }

  /** Feature 024 (T012) — computation per-cue extraída do caminho legado. */
  private computeCueUpdatePlan(
    cue: ShowCue,
    patch: McpUpdateCuePatch,
    v: ReturnType<McpShowSession['validatePatchFields']>
  ): {
    cueId: string;
    nextSeed: number | undefined;
    destLayerHint: string | undefined;
    [key: string]: unknown;
  } {
    const {
      patchType,
      patchColor,
      patchX,
      patchY,
      patchLaunchX,
      patchLaunchAngleDeg,
      patchSwayIntensity,
      patchExplosionScalePct,
      patchHideAscentVisuals,
      patchMuteLaunchAudio,
    } = v;

    const nextType = patchType ?? cue.type;
    const nextY = patchY ?? cue.y;
    const nextX = patchX ?? cue.x;
    const nextColor = patchColor ?? cue.colorPalette;

    let nextCustomAscent: number | undefined = cue.customAscentSec;
    if (patch.customAscentSec === null) {
      nextCustomAscent = undefined;
    } else if (patch.customAscentSec !== undefined) {
      nextCustomAscent = patch.customAscentSec;
    } else if (nextType === 'mine' && nextCustomAscent !== undefined) {
      nextCustomAscent = 0;
    }

    let nextCustomAfterglow: number | undefined = cue.customAfterglowSec;
    if (patch.customAfterglowSec === null) {
      nextCustomAfterglow = undefined;
    } else if (patch.customAfterglowSec !== undefined) {
      nextCustomAfterglow = patch.customAfterglowSec;
    }

    const validatedTiming = validateCustomTimingOrThrow(
      nextType,
      nextY,
      nextCustomAscent,
      nextCustomAfterglow
    );

    const resolved = resolveCueTiming({
      type: nextType,
      y: nextY,
      customAscentSec: validatedTiming.customAscentSec,
      customAfterglowSec: validatedTiming.customAfterglowSec,
    });

    let nextStartTime = cue.startTime;
    if (patch.startTime !== undefined) {
      if (
        !Number.isFinite(patch.startTime) ||
        patch.startTime < 0 ||
        patch.startTime > SHOW_LIMITS.MAX_DURATION_SEC
      ) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `startTime inválido (${patch.startTime}s).`
        );
      }
      nextStartTime = round3(patch.startTime);
    } else if (patch.burstTime !== undefined) {
      if (
        !Number.isFinite(patch.burstTime) ||
        patch.burstTime < 0 ||
        patch.burstTime > SHOW_LIMITS.MAX_DURATION_SEC
      ) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `burstTime inválido (${patch.burstTime}s).`
        );
      }
      nextStartTime = round3(Math.max(0, patch.burstTime - resolved.ascentSec));
    } else if (patch.shiftTimeSec !== undefined) {
      if (!Number.isFinite(patch.shiftTimeSec)) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'shiftTimeSec deve ser um número finito.'
        );
      }
      nextStartTime = round3(
        Math.max(
          0,
          Math.min(SHOW_LIMITS.MAX_DURATION_SEC, cue.startTime + patch.shiftTimeSec)
        )
      );
    }

    const hasAscent = hasRocketAscent(nextType);
    const ignoredAscentFields: string[] = [];
    let nextLaunchX: number | undefined = hasAscent ? cue.launchX : undefined;
    let nextLaunchAngleDeg: number | undefined = hasAscent ? cue.launchAngleDeg : undefined;
    let nextSwayIntensity: number | undefined = hasAscent ? cue.swayIntensity : undefined;

    if (patchLaunchX === null) {
      nextLaunchX = undefined;
    } else if (patchLaunchX !== undefined) {
      if (hasAscent) nextLaunchX = patchLaunchX;
      else ignoredAscentFields.push('launchX');
    }
    if (patchLaunchAngleDeg === null) {
      nextLaunchAngleDeg = undefined;
    } else if (patchLaunchAngleDeg !== undefined) {
      if (hasAscent) nextLaunchAngleDeg = patchLaunchAngleDeg;
      else ignoredAscentFields.push('launchAngleDeg');
    }
    if (patchSwayIntensity === null) {
      nextSwayIntensity = undefined;
    } else if (patchSwayIntensity !== undefined) {
      if (hasAscent) nextSwayIntensity = patchSwayIntensity;
      else ignoredAscentFields.push('swayIntensity');
    }

    // Feature 015 — explosion scale is NOT ascent-gated (mine included).
    let nextExplosionScalePct: number | undefined = cue.explosionScalePct;
    if (patchExplosionScalePct === null) {
      nextExplosionScalePct = undefined;
    } else if (patchExplosionScalePct !== undefined) {
      nextExplosionScalePct = patchExplosionScalePct;
    }

    // Feature 023 — ascent overrides ride with any type (mine included, FR-012).
    let nextHideAscentVisuals: boolean | undefined = cue.hideAscentVisuals;
    if (patchHideAscentVisuals === null) {
      nextHideAscentVisuals = undefined;
    } else if (patchHideAscentVisuals !== undefined) {
      nextHideAscentVisuals = patchHideAscentVisuals;
    }
    let nextMuteLaunchAudio: boolean | undefined = cue.muteLaunchAudio;
    if (patchMuteLaunchAudio === null) {
      nextMuteLaunchAudio = undefined;
    } else if (patchMuteLaunchAudio !== undefined) {
      nextMuteLaunchAudio = patchMuteLaunchAudio;
    }

    return {
      cueId: cue.id,
      originalTrackId: cue.trackId,
      nextType,
      nextColor,
      nextX,
      nextY,
      nextStartTime,
      customAscentSec: validatedTiming.customAscentSec,
      customAfterglowSec: validatedTiming.customAfterglowSec,
      nextLaunchX,
      nextLaunchAngleDeg,
      nextSwayIntensity,
      nextExplosionScalePct,
      nextHideAscentVisuals,
      nextMuteLaunchAudio,
      ignoredAscentFields,
      totalDurationSec: resolved.totalDurationSec,
      // Feature 024 — campos de patch carregados no plano (modo updates).
      nextSeed: v.patchSeed,
      nextCustomHex: v.patchCustomHex,
      destLayerHint: patch.targetLayerId,
    };
  }

  /**
   * Feature 024 (T012) — aplicação shared em project clonado com realocação de
   * faixas não sobrepostas; retorna ids atualizados + avisos. Nenhuma mutação
   * no store real até o chamador fazer loadProject.
   */
  private applyUpdatePlans(plans: Array<Record<string, any>>): {
    updatedCueIds: string[];
    warnings: string[];
    finalProject: ShowProject;
  } {
    const nextProject = cloneShowProject(this.store.getProject());
    const tempStore = new ShowStore(nextProject);
    const updatedCueIds: string[] = [];
    const warnings: string[] = [];

    for (const plan of plans) {
      const cue = tempStore.getProject().cues.find((c) => c.id === plan.cueId);
      if (!cue) continue;

      if ((plan.ignoredAscentFields as string[]).length > 0) {
        warnings.push(
          `Fogo "${cue.id}" (tipo "${plan.nextType}") não possui fase de subida: parâmetro(s) ${(plan.ignoredAscentFields as string[]).join(', ')} ignorado(s).`
        );
      }

      const currentTrack = tempStore.getTrackById(cue.trackId);
      const destLayerId =
        plan.destLayerHint ??
        currentTrack?.layerId ??
        tempStore.getProject().layers[0].id;

      cue.type = plan.nextType;
      cue.colorPalette = plan.nextColor;
      if (plan.nextSeed !== undefined) cue.seed = plan.nextSeed;
      if (cue.colorPalette === 'custom') {
        cue.customColorHex = plan.nextCustomHex ?? cue.customColorHex ?? DEFAULT_CUSTOM_COLOR_HEX;
      } else {
        delete cue.customColorHex;
      }
      cue.x = plan.nextX;
      cue.y = plan.nextY;
      cue.startTime = plan.nextStartTime;

      if (plan.customAscentSec !== undefined) {
        cue.customAscentSec = plan.customAscentSec;
      } else {
        delete cue.customAscentSec;
      }
      if (plan.customAfterglowSec !== undefined) {
        cue.customAfterglowSec = plan.customAfterglowSec;
      } else {
        delete cue.customAfterglowSec;
      }
      if (plan.nextLaunchX !== undefined) {
        cue.launchX = plan.nextLaunchX;
      } else {
        delete cue.launchX;
      }
      if (plan.nextLaunchAngleDeg !== undefined) {
        cue.launchAngleDeg = plan.nextLaunchAngleDeg;
      } else {
        delete cue.launchAngleDeg;
      }
      if (plan.nextSwayIntensity !== undefined) {
        cue.swayIntensity = plan.nextSwayIntensity;
      } else {
        delete cue.swayIntensity;
      }
      // Feature 015 — apply explosion scale (delete restores automatic).
      if (plan.nextExplosionScalePct !== undefined) {
        cue.explosionScalePct = plan.nextExplosionScalePct;
      } else {
        delete cue.explosionScalePct;
      }
      // Feature 023 — apply ascent overrides (delete restores "herdar").
      if (plan.nextHideAscentVisuals !== undefined) {
        cue.hideAscentVisuals = plan.nextHideAscentVisuals;
      } else {
        delete cue.hideAscentVisuals;
      }
      if (plan.nextMuteLaunchAudio !== undefined) {
        cue.muteLaunchAudio = plan.nextMuteLaunchAudio;
      } else {
        delete cue.muteLaunchAudio;
      }

      // Ensure non-overlapping track occupancy in destLayerId
      const currentLayerMatches = currentTrack?.layerId === destLayerId;
      const overlapsCurrent =
        !currentLayerMatches ||
        tempStore.hasTrackOverlap(
          cue.trackId,
          cue.startTime,
          plan.totalDurationSec,
          cue.id
        );

      if (overlapsCurrent) {
        // Temporarily detach from track check by checking other tracks in destLayerId
        const layerTracks = tempStore.getTracksInLayer(destLayerId);
        let freeTrackId: string | null = null;
        for (const t of layerTracks) {
          if (
            !tempStore.hasTrackOverlap(
              t.id,
              cue.startTime,
              plan.totalDurationSec,
              cue.id
            )
          ) {
            freeTrackId = t.id;
            break;
          }
        }
        if (!freeTrackId) {
          const createdTrack = tempStore.addTrack(destLayerId);
          freeTrackId = createdTrack?.id ?? layerTracks[0].id;
        }
        cue.trackId = freeTrackId;
      }

      const neededDuration = Math.min(
        SHOW_LIMITS.MAX_DURATION_SEC,
        Math.ceil(cue.startTime + plan.totalDurationSec + 2)
      );
      if (neededDuration > tempStore.getProject().durationSec) {
        tempStore.setDuration(neededDuration);
      }

      updatedCueIds.push(cue.id);
    }

    return { updatedCueIds, warnings, finalProject: tempStore.getProject() };
  }

  public updateCues(input: McpUpdateCuesInput): {
    revision: number;
    updatedCount: number;
    updatedCueIds: string[];
    warnings?: string[];
  } {
    // Feature 024 (US3) — modo lista heterogêneo `updates` (≤500, atômico).
    if (input.updates !== undefined) {
      if (
        input.cueIds !== undefined ||
        input.filter !== undefined ||
        input.patch !== undefined
      ) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'updates não pode ser misturado com cueIds, filter ou patch.',
          'Escolha um modo: updates (lista de {cueId, patch}) OU cueIds/filter + patch único.'
        );
      }
      const items = input.updates;
      if (!Array.isArray(items) || items.length === 0) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'Informe ao menos 1 par {cueId, patch} em updates.',
          'updates aceita de 1 a 500 itens.'
        );
      }
      if (items.length > 500) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `Máximo de 500 pares por chamada de update_cues updates (recebido: ${items.length}).`,
          'Divida a atualização em lotes menores de até 500 pares.'
        );
      }

      // Fase 1: validar TODOS os pares antes de qualquer mutação (atômico).
      const seenCueIds = new Map<string, number>();
      const plans: Array<Record<string, any>> = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || typeof item.cueId !== 'string' || item.cueId.length === 0) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `updates[${i}]: cueId deve ser uma string não vazia.`
          );
        }
        if (seenCueIds.has(item.cueId)) {
          throw new McpDomainError(
            'INVALID_INPUT',
            `cueId duplicado na lista updates: "${item.cueId}" (índices ${seenCueIds.get(item.cueId)} e ${i}).`,
            'Cada cueId deve aparecer uma única vez em updates.'
          );
        }
        seenCueIds.set(item.cueId, i);
        const cue = this.store.getProject().cues.find((c) => c.id === item.cueId);
        if (!cue) {
          throw new McpDomainError(
            'CUE_NOT_FOUND',
            `updates[${i}]: fogo "${item.cueId}" não encontrado.`,
            'Use inspect_show com includeCues: true para verificar os IDs válidos.'
          );
        }
        if (!item.patch || typeof item.patch !== 'object') {
          throw new McpDomainError(
            'INVALID_INPUT',
            `updates[${i}] (${item.cueId}): patch é obrigatório e deve ser um objeto.`
          );
        }
        try {
          const v = this.validatePatchFields(item.patch);
          plans.push(this.computeCueUpdatePlan(cue, item.patch, v));
        } catch (err) {
          if (err instanceof McpDomainError) {
            throw new McpDomainError(
              err.code,
              `updates[${i}] (${item.cueId}): ${err.message}`,
              err.hint,
              err.details
            );
          }
          throw err;
        }
      }

      // Fase 2: aplicar sobre clone (zero mutação em caso de falha na fase 1).
      const { updatedCueIds, warnings, finalProject } = this.applyUpdatePlans(plans);
      finalProject.updatedAt = new Date().toISOString();
      this.store.loadProject(finalProject);
      this.store.updateView({ playheadSec: finalProject.view.playheadSec }, false);
      const revision = this.bumpRevision('mcp');
      return {
        revision,
        updatedCount: updatedCueIds.length,
        updatedCueIds,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    }

    if (input.patch === undefined) {
      throw new McpDomainError(
        'INVALID_INPUT',
        'Informe patch (com cueIds/filter) ou a lista updates.',
        'update_cues aceita dois modos: cueIds/filter + patch único OU updates: [{cueId, patch}].'
      );
    }

    const targets = this.selectCuesByIdsOrFilter(input.cueIds, input.filter);
    const patch = input.patch;
    const v = this.validatePatchFields(patch);

    if (targets.length === 0) {
      return { revision: this.revision, updatedCount: 0, updatedCueIds: [] };
    }

    // Pre-validate every resulting cue before mutating (snapshot rollback safety)
    const computedPlan = targets.map((cue) =>
      this.computeCueUpdatePlan(cue, patch, v)
    );

    const { updatedCueIds, warnings, finalProject } = this.applyUpdatePlans(
      computedPlan as Array<Record<string, any>>
    );
    finalProject.updatedAt = new Date().toISOString();
    this.store.loadProject(finalProject);
    // loadProject resets dirty to false; touch via updateView to preserve dirty semantics.
    this.store.updateView({ playheadSec: finalProject.view.playheadSec }, false);
    const revision = this.bumpRevision('mcp');
    return {
      revision,
      updatedCount: updatedCueIds.length,
      updatedCueIds,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  public removeCues(input: McpRemoveCuesInput): {
    revision: number;
    removedCount: number;
    remainingCueCount: number;
  } {
    const targets = this.selectCuesByIdsOrFilter(input.cueIds, input.filter);
    let removedCount = 0;
    for (const cue of targets) {
      if (this.store.removeCue(cue.id)) {
        removedCount++;
      }
    }
    const revision = removedCount > 0 ? this.bumpRevision('mcp') : this.revision;
    return {
      revision,
      removedCount,
      remainingCueCount: this.store.getProject().cues.length,
    };
  }

  /**
   * Feature 020 (contracts/mcp-get-heatmap.md): read-only burst heatmap for the
   * active session. Delegates to the SAME pure `computeBurstHeatmap` used by the
   * web app (SC-002 bit-for-bit parity). Read-only: no revision bump, no undo.
   */
  public getHeatmap(input: {
    view?: 'front' | 'top';
    includeHiddenLayers?: boolean;
    cueIds?: string[];
    timeRangeSec?: { start: number; end: number };
  }): HeatmapResult {
    if (input.cueIds !== undefined) {
      if (!Array.isArray(input.cueIds) || input.cueIds.length === 0) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'cueIds vazio: use escopo global (omitir cueIds) ou informe ao menos um id de fogo válido.',
          'Descubra os ids via inspect_show → cues.'
        );
      }
      const known = new Set(this.store.getProject().cues.map((c) => c.id));
      const unknown = input.cueIds.filter((id) => !known.has(id));
      if (unknown.length > 0) {
        throw new McpDomainError(
          'INVALID_INPUT',
          `cueIds desconhecidos: ${unknown.join(', ')}.`,
          'Verifique os ids via inspect_show → cues.'
        );
      }
    }
    if (input.timeRangeSec !== undefined) {
      const { start, end } = input.timeRangeSec;
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start > end
      ) {
        throw new McpDomainError(
          'INVALID_INPUT',
          'timeRangeSec inválido: exige start e end numéricos finitos com start <= end.'
        );
      }
    }
    return computeBurstHeatmap(this.store.getProject(), {
      view: input.view,
      includeHiddenLayers: input.includeHiddenLayers,
      cueIds: input.cueIds,
      timeRangeSec: input.timeRangeSec,
    });
  }
}
