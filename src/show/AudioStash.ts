import {
  AUDIO_FORMAT_ORDER,
  AudioAsset,
  AudioCue,
  AudioFormatId,
  SHOW_LIMITS,
} from './ShowTypes';

/**
 * Pure audio-stash rules (feature 014 — T006/R3): format allowlist detection,
 * original-name identity with "cópia N" dedupe (Q9/FR-017), trim clamping
 * (FR-009) and the FR-014 deletion cascade helper. No DOM, no Web Audio —
 * fully testable in Vitest; integrity verification (decodeAudioData) lives in
 * `src/audio/MusicPlayer.ts` because it only exists in a browser.
 */

/** Extension → format mapping for the v1 allowlist (Q10). `.opus` maps to ogg. */
const EXTENSION_FORMAT_MAP: ReadonlyMap<string, AudioFormatId> = new Map([
  ['mp3', 'mp3'],
  ['wav', 'wav'],
  ['ogg', 'ogg'],
  ['opus', 'ogg'],
  ['m4a', 'm4a'],
  ['aac', 'm4a'],
  ['flac', 'flac'],
]);

/** MIME → format mapping for the v1 allowlist (fallback when extension misses). */
const MIME_FORMAT_MAP: ReadonlyMap<string, AudioFormatId> = new Map([
  ['audio/mpeg', 'mp3'],
  ['audio/mp3', 'mp3'],
  ['audio/wav', 'wav'],
  ['audio/x-wav', 'wav'],
  ['audio/ogg', 'ogg'],
  ['application/ogg', 'ogg'],
  ['audio/opus', 'ogg'],
  ['audio/mp4', 'm4a'],
  ['audio/m4a', 'm4a'],
  ['audio/aac', 'm4a'],
  ['audio/x-m4a', 'm4a'],
  ['audio/flac', 'flac'],
  ['audio/x-flac', 'flac'],
]);

/** `accept` attribute value for the file picker (FR-007), derived from the allowlist. */
export const AUDIO_ACCEPT_ATTRIBUTE: string = [
  ...AUDIO_FORMAT_ORDER.map((format) => `.${format}`),
  '.opus',
  '.aac',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/flac',
].join(',');

export type AudioDetectionReason = 'UNSUPPORTED_FORMAT' | 'INVALID_NAME';

export type AudioFileDetection =
  | { ok: true; format: AudioFormatId; name: string }
  | { ok: false; reason: AudioDetectionReason; message: string };

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return '';
  return fileName.slice(dot + 1).toLowerCase();
}

/** Splits `fileName` into base/extension preserving the original casing of the base. */
function splitName(fileName: string): { base: string; ext: string } {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return { base: fileName, ext: '' };
  return { base: fileName.slice(0, dot), ext: fileName.slice(dot) };
}

function unsupportedFormatMessage(): string {
  return 'formato não suportado — use MP3, WAV, OGG, M4A/AAC ou FLAC.';
}

/**
 * Detects the audio format of a dropped/picked file by extension first and
 * MIME fallback, sanitizes the display name (original identity, Q9) within
 * MAX_AUDIO_NAME_LEN preserving the extension, and produces pt-BR rejection
 * messages for out-of-allowlist files (FR-006).
 */
export function detectAudioFile(candidate: {
  fileName: string;
  mimeType?: string;
}): AudioFileDetection {
  const fileName = candidate.fileName.trim();
  const { base, ext } = splitName(fileName);

  // Name identity comes first: an empty base is never a valid file name (Q9).
  if (base.trim().length === 0) {
    return {
      ok: false,
      reason: 'INVALID_NAME',
      message: 'nome de arquivo inválido.',
    };
  }

  const format =
    EXTENSION_FORMAT_MAP.get(extensionOf(fileName)) ??
    (candidate.mimeType
      ? MIME_FORMAT_MAP.get(candidate.mimeType.toLowerCase().split(';')[0].trim())
      : undefined);

  if (!format) {
    return { ok: false, reason: 'UNSUPPORTED_FORMAT', message: unsupportedFormatMessage() };
  }

  // Identity <= MAX_AUDIO_NAME_LEN, preserving the extension suffix.
  const maxBase = Math.max(1, SHOW_LIMITS.MAX_AUDIO_NAME_LEN - ext.length);
  const name = base.trim().slice(0, maxBase) + ext;
  return { ok: true, format, name };
}

/** Import decision for an incoming name (FR-017/Q9): free ⇒ import, taken ⇒ conflict. */
export function resolveImportAction(
  existingNames: ReadonlySet<string>,
  name: string
): 'import' | 'conflict' {
  return existingNames.has(name) ? 'conflict' : 'import';
}

/**
 * Generates the independent-copy name for a name conflict (FR-017): inserts
 * " cópia N" before the extension, starting at N=2 and incrementing until
 * free, truncated to MAX_AUDIO_NAME_LEN.
 */
export function generateCopyName(
  name: string,
  existingNames: ReadonlySet<string>
): string {
  const { base, ext } = splitName(name);
  for (let n = 2; ; n += 1) {
    const suffix = ` cópia ${n}`;
    const maxBase = Math.max(1, SHOW_LIMITS.MAX_AUDIO_NAME_LEN - ext.length - suffix.length);
    const candidate = `${base.slice(0, maxBase)}${suffix}${ext}`;
    if (!existingNames.has(candidate)) return candidate;
  }
}

/** Clamped trim segment; always valid: 0 <= start < end <= durationSec. */
export interface TrimSegment {
  trimStartSec: number;
  trimEndSec: number;
}

/**
 * Clamps a trim segment into `[0, durationSec]` guaranteeing at least
 * MIN_AUDIO_BLOCK_SEC of used segment — handles never cross, invert or zero
 * out (FR-009/edge case). Files shorter than the minimum yield `[0, durationSec]`.
 */
export function clampTrimSegment(
  trimStartSec: number,
  trimEndSec: number,
  durationSec: number
): TrimSegment {
  const min = SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC;
  const duration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);

  let start = Number.isFinite(trimStartSec) ? trimStartSec : 0;
  let end = Number.isFinite(trimEndSec) ? trimEndSec : duration;

  start = Math.min(Math.max(start, 0), duration);
  end = Math.min(Math.max(end, 0), duration);

  if (duration <= min) {
    return { trimStartSec: 0, trimEndSec: round6(duration) };
  }

  // Enforce a positive, non-crossing segment inside the duration.
  if (end - start < min) {
    if (start + min <= duration) {
      end = start + min;
    } else if (end - min >= 0) {
      start = end - min;
    } else {
      start = 0;
      end = Math.min(min, duration);
    }
  }
  return { trimStartSec: round6(start), trimEndSec: round6(end) };
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

export interface AudioCueCascadeResult {
  assets: AudioAsset[];
  cues: AudioCue[];
  /** Ids of the audio cues removed by the cascade (feeds selection pruning). */
  removedCueIds: string[];
}

/**
 * FR-014 deletion cascade, pure: removes the asset and ONLY the audio cues
 * referencing it. Inputs are never mutated — the store applies the returned
 * arrays inside a single mutation session so the whole cascade undoes as ONE
 * entry (data-model §3).
 */
export function purgeAssetReferences(
  assetId: string,
  assets: readonly AudioAsset[],
  cues: readonly AudioCue[]
): AudioCueCascadeResult {
  const exists = assets.some((a) => a.id === assetId);
  if (!exists) {
    return { assets: [...assets], cues: [...cues], removedCueIds: [] };
  }
  const removedCueIds: string[] = [];
  return {
    assets: assets.filter((a) => a.id !== assetId),
    cues: cues.filter((c) => {
      if (c.assetId === assetId) {
        removedCueIds.push(c.id);
        return false;
      }
      return true;
    }),
    removedCueIds,
  };
}

/** Clamps every audio cue's trim to a (possibly new) asset duration (Substituir — FR-017). */
export function clampCuesToDuration(
  cues: readonly AudioCue[],
  durationSec: number
): AudioCue[] {
  return cues.map((c) => {
    const clamped = clampTrimSegment(c.trimStartSec, c.trimEndSec, durationSec);
    return { ...c, trimStartSec: clamped.trimStartSec, trimEndSec: clamped.trimEndSec };
  });
}