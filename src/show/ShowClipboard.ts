/**
 * PyroLab clipboard envelope v1 (text/plain) — pure serialization/deserialization.
 *
 * Contract: specs/012-clipboard-layer-tabs/contracts/clipboard-envelope-v1.md
 * Data model: data-model.md §4 (`ShowClipboardEnvelope`).
 *
 * Scope of this revision: `format: "cues"` (timeline selection copy/paste)
 * AND `format: "layer"` (full-layer copy/paste, FR-019 — T024/US3).
 *
 * Rules honored here:
 * - `app` must be the literal `"pyrolab"`; mismatch → atomic rejection.
 * - `version` must be an integer; only `1` is accepted. `version > 1` →
 *   "payload de versão futura — atualize o PyroLab".
 * - Unknown extra fields (envelope- and cue-level) are ignored (evolution tolerance).
 * - Rejection is ATOMIC: a single invalid cue rejects the whole payload; the
 *   parser never returns partial results.
 * - Cue payloads never carry `id`/`trackId`: ids are ALWAYS regenerated at paste
 *   time by the store (T007), so cross-window pastes can collide freely.
 * - Per-cue validation mirrors the contract table: membership enums, seed range,
 *   `startTime >= 0` with NO upper bound (FR-025 — the store clamps to the show
 *   duration downstream), x/y CLAMPED at paste time, optional numeric fields
 *   rejected when present outside project ranges.
 * - `customColorHex` is required for the `custom` palette, validated as
 *   `#rgb`/`#rrggbb`, then normalized and passed through the luminance floor of
 *   `normalizeCustomFireworkRgb` (the same guarantee rendering applies).
 */

import { ColorPaletteId, FireworkTypeId } from '../types';
import {
  COLOR_PALETTE_ORDER,
  FIREWORK_TYPE_ORDER,
  SHOW_LIMITS,
  ShowCue,
  ShowLayer,
  ShowTrack,
} from './ShowTypes';
import { isValidLaunchDepthCm, LAUNCH_DEPTH_LIMITS } from './LaunchDepth';
import {
  normalizeCustomColorHex,
  normalizeCustomFireworkRgb,
  rgbToHex,
} from './SeededRandom';

export const CLIPBOARD_APP_ID = 'pyrolab';
export const CLIPBOARD_ENVELOPE_VERSION = 1;

/** Serializable subset of `ShowCue` carried in the clipboard (no id/trackId). */
export interface ShowClipboardCuePayload {
  type: FireworkTypeId;
  colorPalette: ColorPaletteId;
  /** Present only when `colorPalette === 'custom'`; lowercase #rrggbb, floor applied. */
  customColorHex?: string;
  seed: number;
  /** No upper bound (FR-025); the store clamps to the show duration on paste. */
  startTime: number;
  x: number;
  y: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
  launchX?: number;
  launchAngleDeg?: number;
  swayIntensity?: number;
}

export interface ShowClipboardCuesEnvelope {
  app: typeof CLIPBOARD_APP_ID;
  format: 'cues';
  version: typeof CLIPBOARD_ENVELOPE_VERSION;
  cues: ShowClipboardCuePayload[];
}

/** Track entry of the "layer" payload — local ref + display name only. */
export interface ShowClipboardLayerTrackPayload {
  /** Local reference used by `cues[].trackRef` (e.g. "t0"); never a real id. */
  ref: string;
  name: string;
}

/** Cue entry of the "layer" payload — cue fields + local track reference. */
export interface ShowClipboardLayerCuePayload extends ShowClipboardCuePayload {
  trackRef: string;
}

/**
 * Full-layer payload (FR-019 / Q2): faithful clone of ABSOLUTE times — no
 * re-anchoring to the playhead. `collapsed` is intentionally NOT carried
 * (pure view state); `launchDepthCm` omitted = inherit from the project.
 */
export interface ShowClipboardLayerPayload {
  name: string;
  visible: boolean;
  launchDepthCm?: number;
  tracks: ShowClipboardLayerTrackPayload[];
  cues: ShowClipboardLayerCuePayload[];
}

export interface ShowClipboardLayerEnvelope {
  app: typeof CLIPBOARD_APP_ID;
  format: 'layer';
  version: typeof CLIPBOARD_ENVELOPE_VERSION;
  layer: ShowClipboardLayerPayload;
}

/** Union of supported envelope formats. */
export type ShowClipboardEnvelope =
  | ShowClipboardCuesEnvelope
  | ShowClipboardLayerEnvelope;

export type ClipboardRejectionReason =
  | 'INVALID_JSON'
  | 'NOT_PYROLAB'
  | 'INVALID_ENVELOPE'
  | 'FUTURE_VERSION'
  | 'UNSUPPORTED_FORMAT'
  | 'INVALID_CUE';

export interface ClipboardRejectionDetail {
  /** 0-based index of the offending cue when the failure is cue-level. */
  cueIndex?: number;
  /** Field name involved in the violation, when applicable. */
  field?: string;
}

export interface ClipboardParseSuccess {
  ok: true;
  envelope: ShowClipboardEnvelope;
}

export interface ClipboardParseFailure {
  ok: false;
  reason: ClipboardRejectionReason;
  /** pt-BR message, ready to surface in a toast. */
  message: string;
  detail?: ClipboardRejectionDetail;
}

export type ClipboardParseResult = ClipboardParseSuccess | ClipboardParseFailure;

// ---------------------------------------------------------------------------
// Serialization (Ctrl+C path)
// ---------------------------------------------------------------------------

/**
 * Serialize the current selection into the v1 `text/plain` envelope.
 * Inputs are expected to come from the store (already valid); ids and trackIds
 * are intentionally dropped — they are regenerated at paste time.
 */
export function serializeCuesToClipboard(cues: readonly ShowCue[]): string {
  const payload: ShowClipboardCuePayload[] = cues.map((cue) =>
    serializeCueFields(cue)
  );

  const envelope: ShowClipboardCuesEnvelope = {
    app: CLIPBOARD_APP_ID,
    format: 'cues',
    version: CLIPBOARD_ENVELOPE_VERSION,
    cues: payload,
  };
  return JSON.stringify(envelope);
}

/**
 * Serialize a full layer into the v1 `text/plain` envelope (FR-019 / T024).
 * Inputs come from the store (layer + its tracks + its cues); track ids are
 * replaced by local refs ("t0", "t1", …) in array order — real ids NEVER
 * cross the wire, they are regenerated at paste time. Absolute `startTime`
 * values are preserved verbatim (Q2 — no playhead re-anchoring). `collapsed`
 * is pure view state and intentionally not carried.
 */
export function serializeLayerToClipboard(
  layer: ShowLayer,
  tracks: readonly ShowTrack[],
  cues: readonly ShowCue[]
): string {
  const trackRefById = new Map<string, string>();
  const trackPayloads: ShowClipboardLayerTrackPayload[] = tracks.map((track, i) => {
    const ref = `t${i}`;
    trackRefById.set(track.id, ref);
    return { ref, name: track.name };
  });

  const cuePayloads: ShowClipboardLayerCuePayload[] = [];
  for (const cue of cues) {
    const trackRef = trackRefById.get(cue.trackId);
    // Defensive: a cue whose track is not part of the layer cannot be
    // expressed in the payload — skip it rather than emit an orphan ref.
    if (trackRef === undefined) continue;
    cuePayloads.push({ ...serializeCueFields(cue), trackRef });
  }

  const payload: ShowClipboardLayerPayload = {
    name: layer.name.slice(0, SHOW_LIMITS.MAX_LAYER_NAME_LEN),
    visible: layer.visible,
    ...(layer.launchDepthCm !== undefined &&
    isValidLaunchDepthCm(layer.launchDepthCm)
      ? { launchDepthCm: layer.launchDepthCm }
      : {}),
    tracks: trackPayloads,
    cues: cuePayloads,
  };

  const envelope: ShowClipboardLayerEnvelope = {
    app: CLIPBOARD_APP_ID,
    format: 'layer',
    version: CLIPBOARD_ENVELOPE_VERSION,
    layer: payload,
  };
  return JSON.stringify(envelope);
}

/** Shared cue-field extraction (id/trackId intentionally dropped). */
function serializeCueFields(cue: ShowCue): ShowClipboardCuePayload {
  const item: ShowClipboardCuePayload = {
    type: cue.type,
    colorPalette: cue.colorPalette,
    seed: cue.seed,
    startTime: cue.startTime,
    x: cue.x,
    y: cue.y,
  };
  if (cue.colorPalette === 'custom' && cue.customColorHex) {
    item.customColorHex = cue.customColorHex;
  }
  if (cue.customAscentSec !== undefined) {
    item.customAscentSec = cue.customAscentSec;
  }
  if (cue.customAfterglowSec !== undefined) {
    item.customAfterglowSec = cue.customAfterglowSec;
  }
  if (cue.launchX !== undefined) {
    item.launchX = cue.launchX;
  }
  if (cue.launchAngleDeg !== undefined) {
    item.launchAngleDeg = cue.launchAngleDeg;
  }
  if (cue.swayIntensity !== undefined) {
    item.swayIntensity = cue.swayIntensity;
  }
  return item;
}

// ---------------------------------------------------------------------------
// Parsing (Ctrl+V path) — atomic validation
// ---------------------------------------------------------------------------

/** Accepts `#rgb` and `#rrggbb` (any case); normalized right after. */
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fail(
  reason: ClipboardRejectionReason,
  message: string,
  detail?: ClipboardRejectionDetail
): ClipboardParseFailure {
  return detail ? { ok: false, reason, message, detail } : { ok: false, reason, message };
}

function cueFail(index: number, field: string, message: string): ClipboardParseFailure {
  return fail('INVALID_CUE', `fogo ${index + 1}: ${message}`, {
    cueIndex: index,
    field,
  });
}

/**
 * Parse the `layer` payload (FR-019 / T024) atomically. Structural problems
 * reject with INVALID_ENVELOPE; a cue whose `trackRef` does not point to a
 * declared track rejects as INVALID_CUE (field "trackRef"); every other cue
 * field goes through the SAME validation as the "cues" format.
 */
function parseLayerPayload(raw: unknown):
  | { ok: true; layer: ShowClipboardLayerPayload }
  | ClipboardParseFailure {
  if (!isPlainObject(raw)) {
    return fail('INVALID_ENVELOPE', 'o envelope de camada não contém um objeto "layer".');
  }

  // Name: required string, truncated to the project limit (never rejected —
  // a too-long name from an older/newer writer stays pasteable).
  if (typeof raw.name !== 'string' || raw.name.trim() === '') {
    return fail('INVALID_ENVELOPE', 'camada colada sem "name" válido.');
  }
  const name = raw.name.trim().slice(0, SHOW_LIMITS.MAX_LAYER_NAME_LEN);

  // Visibility: required boolean (pure authorial state — unlike `collapsed`).
  if (typeof raw.visible !== 'boolean') {
    return fail('INVALID_ENVELOPE', 'camada colada sem "visible" booleano.');
  }

  // Own launch depth: optional; when present must be a valid cm value.
  let launchDepthCm: number | undefined;
  if (raw.launchDepthCm !== undefined) {
    if (!isValidLaunchDepthCm(raw.launchDepthCm)) {
      return fail(
        'INVALID_ENVELOPE',
        `launchDepthCm da camada colada fora do intervalo ${LAUNCH_DEPTH_LIMITS.MIN_CM}..${LAUNCH_DEPTH_LIMITS.MAX_CM} cm.`
      );
    }
    launchDepthCm = raw.launchDepthCm;
  }

  // Tracks: non-empty array of { ref, name } with unique local refs.
  if (!Array.isArray(raw.tracks) || raw.tracks.length === 0) {
    return fail(
      'INVALID_ENVELOPE',
      'a camada colada não contém faixas ("tracks" vazio ou ausente).'
    );
  }
  const trackRefs = new Set<string>();
  const tracks: ShowClipboardLayerTrackPayload[] = [];
  for (let i = 0; i < raw.tracks.length; i += 1) {
    const t = raw.tracks[i];
    if (!isPlainObject(t)) {
      return fail('INVALID_ENVELOPE', `faixa ${i + 1} da camada colada deve ser um objeto.`);
    }
    if (typeof t.ref !== 'string' || t.ref === '') {
      return fail('INVALID_ENVELOPE', `faixa ${i + 1} da camada colada sem "ref" de referência.`);
    }
    if (trackRefs.has(t.ref)) {
      return fail(
        'INVALID_ENVELOPE',
        `reference duplicada "${t.ref}" na camada colada.`
      );
    }
    if (typeof t.name !== 'string') {
      return fail('INVALID_ENVELOPE', `faixa ${i + 1} da camada colada sem "name".`);
    }
    trackRefs.add(t.ref);
    tracks.push({ ref: t.ref, name: t.name.slice(0, SHOW_LIMITS.MAX_TRACK_NAME_LEN) });
  }

  // Cues: array (possibly empty — an empty layer is pasteable); every cue
  // shares the "cues"-format field validation plus a valid trackRef.
  if (!Array.isArray(raw.cues)) {
    return fail('INVALID_ENVELOPE', 'a camada colada não contém a lista "cues".');
  }
  const cues: ShowClipboardLayerCuePayload[] = [];
  for (let i = 0; i < raw.cues.length; i += 1) {
    const cueRaw = raw.cues[i];
    if (!isPlainObject(cueRaw)) {
      return fail('INVALID_CUE', `fogo ${i + 1}: cada item de "cues" deve ser um objeto.`, {
        cueIndex: i,
        field: '',
      });
    }
    const trackRef = cueRaw.trackRef;
    if (typeof trackRef !== 'string' || !trackRefs.has(trackRef)) {
      return fail(
        'INVALID_CUE',
        `fogo ${i + 1}: "trackRef" aponta para uma faixa inexistente da camada.`,
        { cueIndex: i, field: 'trackRef' }
      );
    }
    const parsed = parseCuePayload(cueRaw, i);
    if (!parsed.ok) return parsed; // Atomic: first violation rejects everything.
    cues.push({ ...parsed.cue, trackRef });
  }

  const layer: ShowClipboardLayerPayload = {
    name,
    visible: raw.visible,
    tracks,
    cues,
  };
  if (launchDepthCm !== undefined) layer.launchDepthCm = launchDepthCm;
  return { ok: true, layer };
}

type CueParseOutcome =
  | { ok: true; cue: ShowClipboardCuePayload }
  | ClipboardParseFailure;

function parseCuePayload(raw: unknown, index: number): CueParseOutcome {
  if (!isPlainObject(raw)) {
    return cueFail(index, '', 'cada item de "cues" deve ser um objeto.');
  }

  const type = raw.type;
  if (
    typeof type !== 'string' ||
    !(FIREWORK_TYPE_ORDER as readonly string[]).includes(type)
  ) {
    return cueFail(index, 'type', 'campo "type" ausente ou fora dos 17 tipos do PyroLab.');
  }

  const colorPalette = raw.colorPalette;
  if (
    typeof colorPalette !== 'string' ||
    !(COLOR_PALETTE_ORDER as readonly string[]).includes(colorPalette)
  ) {
    return cueFail(
      index,
      'colorPalette',
      'campo "colorPalette" ausente ou fora dos 11 modos de cor.'
    );
  }

  let customColorHex: string | undefined;
  if (colorPalette === 'custom') {
    const hex = raw.customColorHex;
    if (typeof hex !== 'string' || !HEX_COLOR_RE.test(hex.trim())) {
      return cueFail(
        index,
        'customColorHex',
        'a paleta "custom" exige "customColorHex" em #rrggbb.'
      );
    }
    // Normalize format (#rgb → #rrggbb, lowercase) and apply the same luminance
    // floor rendering guarantees, so dark picks stay visible against #000000.
    const normalized = normalizeCustomColorHex(hex.trim());
    customColorHex = rgbToHex(normalizeCustomFireworkRgb(normalized));
  }

  const seed = raw.seed;
  if (
    !isFiniteNumber(seed) ||
    !Number.isInteger(seed) ||
    !inRange(seed, SHOW_LIMITS.MIN_SEED, SHOW_LIMITS.MAX_SEED)
  ) {
    return cueFail(
      index,
      'seed',
      `seed deve ser um inteiro entre ${SHOW_LIMITS.MIN_SEED} e ${SHOW_LIMITS.MAX_SEED}.`
    );
  }

  const startTime = raw.startTime;
  if (!isFiniteNumber(startTime) || startTime < 0) {
    return cueFail(index, 'startTime', 'startTime deve ser um número maior ou igual a 0.');
  }
  // No upper bound here (FR-025): the store clamps/extends the show duration.

  const x = raw.x;
  const y = raw.y;
  if (!isFiniteNumber(x)) {
    return cueFail(index, 'x', 'campo "x" deve ser um número.');
  }
  if (!isFiniteNumber(y)) {
    return cueFail(index, 'y', 'campo "y" deve ser um número.');
  }

  const cue: ShowClipboardCuePayload = {
    type: type as FireworkTypeId,
    colorPalette: colorPalette as ColorPaletteId,
    seed,
    startTime,
    // x/y are clamped at paste time per the contract (never rejected on range).
    x: clamp(x, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X),
    y: clamp(y, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y),
  };
  if (customColorHex !== undefined) {
    cue.customColorHex = customColorHex;
  }

  // Optional fields: when present they must be finite numbers within ranges.
  const ascent = raw.customAscentSec;
  if (ascent !== undefined) {
    if (!isFiniteNumber(ascent)) {
      return cueFail(index, 'customAscentSec', 'customAscentSec deve ser um número.');
    }
    if (cue.type === 'mine') {
      // Mine has no rocket ascent — mirrors ShowStore.addCue normalization.
      cue.customAscentSec = 0;
    } else if (!inRange(ascent, SHOW_LIMITS.MIN_ASCENT_SEC, SHOW_LIMITS.MAX_ASCENT_SEC)) {
      return cueFail(
        index,
        'customAscentSec',
        `customAscentSec fora do intervalo ${SHOW_LIMITS.MIN_ASCENT_SEC}..${SHOW_LIMITS.MAX_ASCENT_SEC}s.`
      );
    } else {
      cue.customAscentSec = ascent;
    }
  }

  const afterglow = raw.customAfterglowSec;
  if (afterglow !== undefined) {
    if (!isFiniteNumber(afterglow)) {
      return cueFail(index, 'customAfterglowSec', 'customAfterglowSec deve ser um número.');
    }
    if (
      !inRange(afterglow, SHOW_LIMITS.MIN_AFTERGLOW_SEC, SHOW_LIMITS.MAX_AFTERGLOW_SEC)
    ) {
      return cueFail(
        index,
        'customAfterglowSec',
        `customAfterglowSec fora do intervalo ${SHOW_LIMITS.MIN_AFTERGLOW_SEC}..${SHOW_LIMITS.MAX_AFTERGLOW_SEC}s.`
      );
    }
    cue.customAfterglowSec = afterglow;
  }

  const launchX = raw.launchX;
  if (launchX !== undefined) {
    if (!isFiniteNumber(launchX)) {
      return cueFail(index, 'launchX', 'launchX deve ser um número.');
    }
    if (!inRange(launchX, SHOW_LIMITS.MIN_LAUNCH_X, SHOW_LIMITS.MAX_LAUNCH_X)) {
      return cueFail(
        index,
        'launchX',
        `launchX fora do intervalo ${SHOW_LIMITS.MIN_LAUNCH_X}..${SHOW_LIMITS.MAX_LAUNCH_X}.`
      );
    }
    cue.launchX = launchX;
  }

  const launchAngleDeg = raw.launchAngleDeg;
  if (launchAngleDeg !== undefined) {
    if (!isFiniteNumber(launchAngleDeg)) {
      return cueFail(index, 'launchAngleDeg', 'launchAngleDeg deve ser um número.');
    }
    if (
      !inRange(
        launchAngleDeg,
        SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG,
        SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG
      )
    ) {
      return cueFail(
        index,
        'launchAngleDeg',
        `launchAngleDeg fora do intervalo ${SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG}..+${SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG}.`
      );
    }
    cue.launchAngleDeg = launchAngleDeg;
  }

  const swayIntensity = raw.swayIntensity;
  if (swayIntensity !== undefined) {
    if (!isFiniteNumber(swayIntensity)) {
      return cueFail(index, 'swayIntensity', 'swayIntensity deve ser um número.');
    }
    if (
      !inRange(
        swayIntensity,
        SHOW_LIMITS.MIN_SWAY_INTENSITY,
        SHOW_LIMITS.MAX_SWAY_INTENSITY
      )
    ) {
      return cueFail(index, 'swayIntensity', 'swayIntensity fora do intervalo 0..1.');
    }
    cue.swayIntensity = swayIntensity;
  }

  // Unknown extra fields are intentionally ignored (evolution tolerance).
  return { ok: true, cue };
}

/**
 * Parse clipboard text into a validated v1 envelope. Any violation rejects the
 * WHOLE payload atomically (no partial results); `message` is pt-BR and ready
 * for a toast, `detail` pinpoints cue index/field when applicable.
 */
export function parseClipboardText(text: string): ClipboardParseResult {
  if (typeof text !== 'string' || text.trim() === '') {
    return fail('INVALID_JSON', 'não há texto para colar na área de transferência.');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail(
      'INVALID_JSON',
      'não foi possível ler o payload da área de transferência (JSON inválido).'
    );
  }

  if (!isPlainObject(raw)) {
    return fail('INVALID_ENVELOPE', 'o payload colado não é um envelope PyroLab válido.');
  }

  if (raw.app !== CLIPBOARD_APP_ID) {
    return fail('NOT_PYROLAB', 'o payload na área de transferência não é do PyroLab.');
  }

  const version = raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return fail('INVALID_ENVELOPE', 'envelope sem "version" inteira válida.');
  }
  if (version > CLIPBOARD_ENVELOPE_VERSION) {
    return fail('FUTURE_VERSION', 'payload de versão futura — atualize o PyroLab.');
  }
  if (version < CLIPBOARD_ENVELOPE_VERSION) {
    return fail('INVALID_ENVELOPE', 'envelope de versão antiga não suportada.');
  }

  const format = raw.format;
  if (format === 'layer') {
    // Full-layer paste (FR-019 / T024): the whole payload validates or rejects
    // atomically — layer structure first, then each cue through the shared
    // "cues" field rules plus its trackRef.
    const parsed = parseLayerPayload(raw.layer);
    if (!parsed.ok) {
      return parsed;
    }
    return {
      ok: true,
      envelope: {
        app: CLIPBOARD_APP_ID,
        format: 'layer',
        version: CLIPBOARD_ENVELOPE_VERSION,
        layer: parsed.layer,
      },
    };
  }
  if (format !== 'cues') {
    return fail('INVALID_ENVELOPE', 'envelope sem "format" válido (use "cues").');
  }

  const cues = raw.cues;
  if (!Array.isArray(cues) || cues.length === 0) {
    return fail('INVALID_ENVELOPE', 'o envelope não contém fogos para colar.');
  }

  const parsedCues: ShowClipboardCuePayload[] = [];
  for (let i = 0; i < cues.length; i += 1) {
    const result = parseCuePayload(cues[i], i);
    if (!result.ok) {
      return result; // Atomic: first violation rejects the entire envelope.
    }
    parsedCues.push(result.cue);
  }

  return {
    ok: true,
    envelope: {
      app: CLIPBOARD_APP_ID,
      format: 'cues',
      version: CLIPBOARD_ENVELOPE_VERSION,
      cues: parsedCues,
    },
  };
}