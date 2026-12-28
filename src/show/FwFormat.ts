import {
  CameraPose,
  validateCameraPoseValues,
} from './CameraState';
import { isValidLaunchDepthCm } from './LaunchDepth';
import { buildSaveFilename } from './SaveFormat';
import {
  DEFAULT_SCENARIO_ID,
  SCENARIO_ORDER,
  ScenarioId,
} from './ScenarioCatalog';
import {
  AudioAsset,
  AudioCue,
  AudioFormatId,
  COLOR_PALETTE_ORDER,
  FIREWORK_TYPE_ORDER,
  SHOW_LIMITS,
  VisualGradeSettings,
  isDefaultVisualGrade,
  sanitizeShowOffsetSec,
  sanitizeVisualGrade,
  ShowCue,
  ShowLayer,
  ShowProject,
  ShowTrack,
} from './ShowTypes';
import { hasRocketAscent } from './FireworkTiming';
import {
  deriveLegacyCueSeed,
  isValidHexColor,
  normalizeCustomColorHex,
} from './SeededRandom';

const MAGIC = [0x50, 0x59, 0x46, 0x57] as const; // "PYFW"
const SENTINEL = [0x46, 0x57, 0x45, 0x4e] as const; // "FWEN"
const FORMAT_VERSION_V1 = 1;
const FORMAT_VERSION_V2 = 2;
const FORMAT_VERSION_V3 = 3;
const FORMAT_VERSION_V4 = 4;
const FORMAT_VERSION_V5 = 5;
const FORMAT_VERSION_V6 = 6;
const FORMAT_VERSION_V7 = 7;
const FORMAT_VERSION_V8 = 8;
const FORMAT_VERSION_V9 = 9;
const FORMAT_VERSION_V10 = 10;
const FORMAT_VERSION_V11 = 11;
const FORMAT_VERSION_V12 = 12;
const FORMAT_VERSION_V13 = 13;
const FORMAT_VERSION_V14 = 14;
// v10 (feature 019 / T011): presentation flags appendix byte — bits 0x01/0x02,
// reserved bits must be 0 on encode and are tolerated on decode.
const PRESENTATION_FLAG_HIDE_ASCENT_VISUALS = 0x01;
const PRESENTATION_FLAG_MUTE_LAUNCH_AUDIO = 0x02;
const PRESENTATION_FLAG_MUTE_BURST_AUDIO = 0x04;
const AUDIO_FORMAT_ORDER: readonly AudioFormatId[] = ['mp3', 'wav', 'ogg', 'm4a', 'flac'];
const LEGACY_MAX_COLOR_CODE = 8;
const HEADER_SIZE = 16;
const SENTINEL_SIZE = 4;
const MIN_FILE_SIZE = HEADER_SIZE + SENTINEL_SIZE;

const FLAG_WATER = 0x01;
const FLAG_LOOP = 0x02;
const FLAG_MUTED = 0x04;
const FLAG_SNAP = 0x08;
const FLAG_CUSTOM_CAMERA = 0x10;
const FLAG_CUSTOM_LAUNCH_DEPTH = 0x20;
const FLAG_CUSTOM_BURST_DEPTH = 0x40;
const FLAGS_V5_MASK =
  FLAG_WATER | FLAG_LOOP | FLAG_MUTED | FLAG_SNAP | FLAG_CUSTOM_CAMERA;
const FLAGS_V6_MASK = FLAGS_V5_MASK | FLAG_CUSTOM_LAUNCH_DEPTH;
// v9 (feature 015 / T024): project-level burst depth override.
const FLAGS_V9_MASK = FLAGS_V6_MASK | FLAG_CUSTOM_BURST_DEPTH;

const LAYER_FLAG_COLLAPSED = 0x01;
const LAYER_FLAG_VISIBLE = 0x02;
const LAYER_FLAG_CUSTOM_LAUNCH_DEPTH = 0x04;
const LAYER_FLAG_KIND_AUDIO = 0x08;
// v9: per-layer burst depth override — never emitted for audio layers.
const LAYER_FLAG_CUSTOM_BURST_DEPTH = 0x10;
// Feature 023 (contracts/fw-format-v12.md §2): presence bit for the tri-state
// ascent byte (hideAscentVisuals / muteLaunchAudio). Never emitted for audio layers.
const LAYER_FLAG_APEX_EXT = 0x20;
const LAYER_FLAGS_V6_MASK =
  LAYER_FLAG_COLLAPSED | LAYER_FLAG_VISIBLE | LAYER_FLAG_CUSTOM_LAUNCH_DEPTH;
const LAYER_FLAGS_V8_MASK = LAYER_FLAGS_V6_MASK | LAYER_FLAG_KIND_AUDIO;
const LAYER_FLAGS_V9_MASK = LAYER_FLAGS_V8_MASK | LAYER_FLAG_CUSTOM_BURST_DEPTH;

const CUE_FLAG_CUSTOM_ASCENT = 0x01;
const CUE_FLAG_CUSTOM_AFTERGLOW = 0x02;
const CUE_FLAG_CUSTOM_COLOR = 0x04;
const CUE_FLAG_CUSTOM_LAUNCH_X = 0x08;
const CUE_FLAG_CUSTOM_LAUNCH_ANGLE = 0x10;
const CUE_FLAG_CUSTOM_SWAY = 0x20;
// v9: manual explosion scale factor (integer percent, 25..400).
const CUE_FLAG_EXPLOSION_SCALE = 0x40;
// Feature 023 (§2): same scheme at cue level.
const CUE_FLAG_APEX_EXT = 0x80;
const CUE_FLAGS_V3_MASK =
  CUE_FLAG_CUSTOM_ASCENT | CUE_FLAG_CUSTOM_AFTERGLOW | CUE_FLAG_CUSTOM_COLOR;
const CUE_FLAGS_V4_MASK =
  CUE_FLAGS_V3_MASK |
  CUE_FLAG_CUSTOM_LAUNCH_X |
  CUE_FLAG_CUSTOM_LAUNCH_ANGLE |
  CUE_FLAG_CUSTOM_SWAY;
const CUE_FLAGS_V9_MASK = CUE_FLAGS_V4_MASK | CUE_FLAG_EXPLOSION_SCALE;
// Feature 023: reserved pair 11 decodes as undefined (inherit), symmetric to the
// reserved-bit tolerance of the v10 global presentation byte.
function encodeApexByte(
  hideVisuals: boolean | undefined,
  muteAudio: boolean | undefined
): number {
  let byte = 0;
  if (hideVisuals === true) byte |= 0b01;
  else if (hideVisuals === false) byte |= 0b10;
  if (muteAudio === true) byte |= 0b0100;
  else if (muteAudio === false) byte |= 0b1000;
  return byte;
}

function decodeApexByte(byte: number): {
  hideVisuals: boolean | undefined;
  muteAudio: boolean | undefined;
} {
  const visBits = byte & 0b11;
  const audBits = (byte >> 2) & 0b11;
  return {
    hideVisuals: visBits === 0b01 ? true : visBits === 0b10 ? false : undefined,
    muteAudio: audBits === 0b01 ? true : audBits === 0b10 ? false : undefined,
  };
}

export type FwFileErrorCode =
  | 'INVALID_SIZE'
  | 'INVALID_MAGIC'
  | 'UNSUPPORTED_VERSION'
  | 'TRUNCATED_OR_EXTRA'
  | 'CHECKSUM_MISMATCH'
  | 'INVALID_DATA';

export class FwFileError extends Error {
  public readonly code: FwFileErrorCode;

  constructor(code: FwFileErrorCode, message: string) {
    super(message);
    this.name = 'FwFileError';
    this.code = code;
  }
}

// IEEE 802.3 CRC-32 lookup table (256 entries, initialized once)
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function computeCrc32(chunks: readonly Uint8Array[]): number {
  let crc = 0xffffffff;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      crc = CRC32_TABLE[(crc ^ chunk[i]) & 0xff] ^ (crc >>> 8);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

class BinaryWriter {
  private buf: Uint8Array;
  private view: DataView;
  private offset = 0;

  constructor(initialCapacity = 512) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number): void {
    const required = this.offset + extra;
    if (required <= this.buf.length) return;
    let nextLen = this.buf.length * 2;
    while (nextLen < required) nextLen *= 2;
    const next = new Uint8Array(nextLen);
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  public writeUint8(v: number): void {
    this.ensure(1);
    this.view.setUint8(this.offset, v);
    this.offset += 1;
  }

  public writeUint16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.offset, v, true);
    this.offset += 2;
  }

  public writeUint32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.offset, v, true);
    this.offset += 4;
  }

  public writeFloat64(v: number): void {
    this.ensure(8);
    this.view.setFloat64(this.offset, v, true);
    this.offset += 8;
  }

  public writeString(str: string): void {
    const encoded = textEncoder.encode(str);
    if (encoded.length > 0xffff) {
      throw new FwFileError(
        'INVALID_DATA',
        'Texto excede o tamanho máximo suportado pelo formato .fw.'
      );
    }
    this.writeUint16(encoded.length);
    this.ensure(encoded.length);
    this.buf.set(encoded, this.offset);
    this.offset += encoded.length;
  }

  public writeBytes(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buf.set(bytes, this.offset);
    this.offset += bytes.length;
  }

  public toUint8Array(): Uint8Array {
    return this.buf.subarray(0, this.offset);
  }
}

class BinaryReader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private offset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  public remaining(): number {
    return this.bytes.length - this.offset;
  }

  private requireBytes(n: number): void {
    if (this.offset + n > this.bytes.length) {
      throw new FwFileError(
        'INVALID_DATA',
        'Dados internos do arquivo .fw inválidos ou incompatíveis.'
      );
    }
  }

  public readUint8(): number {
    this.requireBytes(1);
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  public readUint16(): number {
    this.requireBytes(2);
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  public readUint32(): number {
    this.requireBytes(4);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  public readFloat64(): number {
    this.requireBytes(8);
    const v = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return v;
  }

  public readBytes(len: number): Uint8Array {
    this.requireBytes(len);
    const slice = this.bytes.slice(this.offset, this.offset + len);
    this.offset += len;
    return slice;
  }

  public readString(): string {
    const len = this.readUint16();
    this.requireBytes(len);
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    try {
      return textDecoder.decode(slice);
    } catch {
      throw new FwFileError(
        'INVALID_DATA',
        'Dados internos do arquivo .fw inválidos ou incompatíveis.'
      );
    }
  }
}

function assertData(condition: boolean): void {
  if (!condition) {
    throw new FwFileError(
      'INVALID_DATA',
      'Dados internos do arquivo .fw inválidos ou incompatíveis.'
    );
  }
}

function validateCustomCueTiming(
  type: ShowCue['type'],
  customAscentSec?: number,
  customAfterglowSec?: number
): void {
  if (customAscentSec !== undefined) {
    assertData(Number.isFinite(customAscentSec));
    if (!hasRocketAscent(type)) {
      assertData(customAscentSec === 0);
    } else {
      assertData(
        customAscentSec >= SHOW_LIMITS.MIN_ASCENT_SEC &&
          customAscentSec <= SHOW_LIMITS.MAX_ASCENT_SEC
      );
    }
  }
  if (customAfterglowSec !== undefined) {
    assertData(
      Number.isFinite(customAfterglowSec) &&
        customAfterglowSec >= SHOW_LIMITS.MIN_AFTERGLOW_SEC &&
        customAfterglowSec <= SHOW_LIMITS.MAX_AFTERGLOW_SEC
    );
  }
}

function validateCustomCueTrajectory(
  type: ShowCue['type'],
  launchX?: number,
  launchAngleDeg?: number,
  swayIntensity?: number
): void {
  const hasAscent = hasRocketAscent(type);
  if (launchX !== undefined) {
    assertData(
      hasAscent &&
        Number.isFinite(launchX) &&
        launchX >= SHOW_LIMITS.MIN_LAUNCH_X &&
        launchX <= SHOW_LIMITS.MAX_LAUNCH_X
    );
  }
  if (launchAngleDeg !== undefined) {
    assertData(
      hasAscent &&
        Number.isFinite(launchAngleDeg) &&
        launchAngleDeg >= SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG &&
        launchAngleDeg <= SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG
    );
  }
  if (swayIntensity !== undefined) {
    assertData(
      hasAscent &&
        Number.isFinite(swayIntensity) &&
        swayIntensity >= SHOW_LIMITS.MIN_SWAY_INTENSITY &&
        swayIntensity <= SHOW_LIMITS.MAX_SWAY_INTENSITY
    );
  }
}

export function encodeFwFile(
  project: ShowProject,
  audioBlobs?: ReadonlyMap<string, Uint8Array>
): ArrayBuffer {
  assertData(
    project.title.trim().length > 0 && project.title.length <= SHOW_LIMITS.MAX_TITLE_LEN
  );
  assertData(project.createdAt.length > 0 && project.updatedAt.length > 0);
  assertData(
    Number.isFinite(project.durationSec) &&
      project.durationSec >= SHOW_LIMITS.MIN_DURATION_SEC &&
      project.durationSec <= SHOW_LIMITS.MAX_DURATION_SEC
  );
  assertData(
    project.layers.length >= SHOW_LIMITS.MIN_LAYERS &&
      project.layers.length <= SHOW_LIMITS.MAX_LAYERS_BINARY
  );
  assertData(
    project.tracks.length >= project.layers.length &&
      project.tracks.length <= SHOW_LIMITS.MAX_TRACKS_BINARY
  );

  const rawHeight = Math.round(
    Number.isFinite(project.view.timelineHeightPx)
      ? project.view.timelineHeightPx
      : SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX
  );
  const timelineHeightPx = Math.max(
    SHOW_LIMITS.MIN_TIMELINE_HEIGHT_PX,
    Math.min(SHOW_LIMITS.MAX_TIMELINE_HEIGHT_PX, rawHeight)
  );

  const layerIndexById = new Map<string, number>();
  const trackCountByLayer = new Uint32Array(project.layers.length);
  project.layers.forEach((layer, idx) => {
    assertData(layer.id.length > 0 && !layerIndexById.has(layer.id));
    assertData(
      layer.name.trim().length > 0 && layer.name.length <= SHOW_LIMITS.MAX_LAYER_NAME_LEN
    );
    layerIndexById.set(layer.id, idx);
  });

  const trackIndexById = new Map<string, number>();
  project.tracks.forEach((track, idx) => {
    assertData(track.id.length > 0 && !trackIndexById.has(track.id));
    assertData(
      track.name.trim().length > 0 && track.name.length <= SHOW_LIMITS.MAX_TRACK_NAME_LEN
    );
    const layerIdx = layerIndexById.get(track.layerId);
    assertData(layerIdx !== undefined);
    trackCountByLayer[layerIdx!] += 1;
    trackIndexById.set(track.id, idx);
  });

  for (let i = 0; i < trackCountByLayer.length; i++) {
    assertData(trackCountByLayer[i] >= SHOW_LIMITS.MIN_TRACKS_PER_LAYER);
  }

  const audioAssets = project.audioAssets ?? [];
  const audioCues = project.audioCues ?? [];
  let audioByteEstimate = 16;
  for (const asset of audioAssets) {
    const raw = audioBlobs?.get(asset.blobId);
    audioByteEstimate += 64 + (raw ? raw.byteLength : 0);
  }
  audioByteEstimate += audioCues.length * 64;

  const payload = new BinaryWriter(
    520 +
      project.layers.length * 40 +
      project.tracks.length * 32 +
      project.cues.length * 72 +
      audioByteEstimate
  );

  // 1. Show Metadata
  payload.writeString(project.title);
  payload.writeString(project.createdAt);
  payload.writeString(project.updatedAt);
  payload.writeFloat64(project.durationSec);

  // 2. Settings & Editor View State (v6)
  const scenario: ScenarioId = project.settings.scenario ?? DEFAULT_SCENARIO_ID;
  const scenarioCode = SCENARIO_ORDER.indexOf(scenario);
  assertData(scenarioCode >= 0);

  const customCamera = project.settings.camera;
  if (customCamera !== undefined) {
    assertData(validateCameraPoseValues(customCamera));
  }

  const customProjectDepth = project.settings.launchDepthCm;
  if (customProjectDepth !== undefined) {
    assertData(isValidLaunchDepthCm(customProjectDepth));
  }

  // v9 (feature 015 / T024): project-level burst depth override. Same limits
  // and sanitization as launch depth — the two planes stay identical by construction.
  const customProjectBurstDepth = project.settings.burstDepthCm;
  if (customProjectBurstDepth !== undefined) {
    assertData(isValidLaunchDepthCm(customProjectBurstDepth));
  }

  let flags = 0;
  if (project.settings.waterEnabled) flags |= FLAG_WATER;
  if (project.settings.loopShow) flags |= FLAG_LOOP;
  if (project.settings.muted) flags |= FLAG_MUTED;
  if (project.view.snapEnabled) flags |= FLAG_SNAP;
  if (customCamera !== undefined) flags |= FLAG_CUSTOM_CAMERA;
  if (customProjectDepth !== undefined) flags |= FLAG_CUSTOM_LAUNCH_DEPTH;
  if (customProjectBurstDepth !== undefined) flags |= FLAG_CUSTOM_BURST_DEPTH;
  payload.writeUint8(flags);
  payload.writeFloat64(project.view.playheadSec);
  payload.writeFloat64(project.view.zoomPxPerSec);
  payload.writeUint16(timelineHeightPx);
  // v7 (feature 012 / T023): the single `selectedCueId` string is replaced IN
  // PLACE (contracts/fw-format-v7.md) by `activeLayerId` ('' = undefined →
  // runtime fallback: first canonical layer) + a uint16 count + N cue id
  // strings (multi-selection, FR-013). Unknown selection ids are tolerated —
  // they are filtered at render time, not here.
  payload.writeString(project.view.activeLayerId ?? '');
  const selectedCount = project.view.selectedCueIds.length;
  assertData(selectedCount <= 0xffff);
  payload.writeUint16(selectedCount);
  for (const cueId of project.view.selectedCueIds) {
    payload.writeString(cueId);
  }
  payload.writeUint8(scenarioCode);
  if (customCamera !== undefined) {
    payload.writeFloat64(customCamera.x);
    payload.writeFloat64(customCamera.y);
    payload.writeFloat64(customCamera.z);
    payload.writeFloat64(customCamera.yawDeg);
    payload.writeFloat64(customCamera.pitchDeg);
  }
  if (customProjectDepth !== undefined) {
    payload.writeFloat64(customProjectDepth);
  }
  if (customProjectBurstDepth !== undefined) {
    payload.writeFloat64(customProjectBurstDepth);
  }

  // 3. Layers (v6)
  payload.writeUint16(project.layers.length);
  for (const layer of project.layers) {
    if (layer.launchDepthCm !== undefined) {
      assertData(isValidLaunchDepthCm(layer.launchDepthCm));
    }
    if (layer.burstDepthCm !== undefined) {
      assertData(isValidLaunchDepthCm(layer.burstDepthCm));
    }
    payload.writeString(layer.id);
    payload.writeString(layer.name);
    const isAudioLayer = layer.kind === 'audio';
    let layerFlags = 0;
    if (layer.collapsed) layerFlags |= LAYER_FLAG_COLLAPSED;
    if (layer.visible) layerFlags |= LAYER_FLAG_VISIBLE;
    if (!isAudioLayer && layer.launchDepthCm !== undefined) {
      layerFlags |= LAYER_FLAG_CUSTOM_LAUNCH_DEPTH;
    }
    // Burst depth is never emitted for audio layers (parity with launch depth).
    if (!isAudioLayer && layer.burstDepthCm !== undefined) {
      layerFlags |= LAYER_FLAG_CUSTOM_BURST_DEPTH;
    }
    if (isAudioLayer) layerFlags |= LAYER_FLAG_KIND_AUDIO;
    // Feature 023 (§3): never emitted for audio layers.
    const hasLayerApexExt =
      !isAudioLayer &&
      (layer.hideAscentVisuals !== undefined || layer.muteLaunchAudio !== undefined);
    if (hasLayerApexExt) layerFlags |= LAYER_FLAG_APEX_EXT;
    payload.writeUint8(layerFlags);
    if (!isAudioLayer && layer.launchDepthCm !== undefined) {
      payload.writeFloat64(layer.launchDepthCm);
    }
    if (!isAudioLayer && layer.burstDepthCm !== undefined) {
      payload.writeFloat64(layer.burstDepthCm);
    }
    // Feature 023 (§2): tri-state apex byte right after the record's conditionals.
    if (hasLayerApexExt) {
      payload.writeUint8(
        encodeApexByte(layer.hideAscentVisuals, layer.muteLaunchAudio)
      );
    }
  }

  // 4. Tracks
  payload.writeUint16(project.tracks.length);
  for (const track of project.tracks) {
    const layerIndex = layerIndexById.get(track.layerId)!;
    payload.writeString(track.id);
    payload.writeUint16(layerIndex);
    payload.writeString(track.name);
  }

  // 5. Cues (v4)
  payload.writeUint32(project.cues.length);
  const seenCueIds = new Set<string>();
  for (const cue of project.cues) {
    assertData(cue.id.length > 0 && !seenCueIds.has(cue.id));
    seenCueIds.add(cue.id);

    const trackIndex = trackIndexById.get(cue.trackId);
    assertData(trackIndex !== undefined);

    const typeCode = FIREWORK_TYPE_ORDER.indexOf(cue.type);
    const colorCode = COLOR_PALETTE_ORDER.indexOf(cue.colorPalette);
    assertData(typeCode >= 0 && colorCode >= 0);

    assertData(
      Number.isInteger(cue.seed) &&
        cue.seed >= SHOW_LIMITS.MIN_SEED &&
        cue.seed <= SHOW_LIMITS.MAX_SEED
    );

    const isCustomColor = cue.colorPalette === 'custom';
    if (isCustomColor) {
      assertData(isValidHexColor(cue.customColorHex));
    }

    validateCustomCueTiming(cue.type, cue.customAscentSec, cue.customAfterglowSec);
    validateCustomCueTrajectory(
      cue.type,
      cue.launchX,
      cue.launchAngleDeg,
      cue.swayIntensity
    );

    // v9 (feature 015): manual explosion scale — validated at the encode edge
    // (out-of-range is refused atomically, never silently clamped here).
    if (cue.explosionScalePct !== undefined) {
      assertData(
        Number.isFinite(cue.explosionScalePct) &&
          cue.explosionScalePct >= SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT &&
          cue.explosionScalePct <= SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT
      );
    }

    payload.writeString(cue.id);
    payload.writeUint16(trackIndex!);
    payload.writeUint8(typeCode);
    payload.writeUint8(colorCode);
    payload.writeFloat64(cue.startTime);
    payload.writeFloat64(cue.x);
    payload.writeFloat64(cue.y);
    payload.writeUint32(cue.seed);

    let cueFlags = 0;
    if (cue.customAscentSec !== undefined) cueFlags |= CUE_FLAG_CUSTOM_ASCENT;
    if (cue.customAfterglowSec !== undefined) cueFlags |= CUE_FLAG_CUSTOM_AFTERGLOW;
    if (isCustomColor) cueFlags |= CUE_FLAG_CUSTOM_COLOR;
    if (cue.launchX !== undefined) cueFlags |= CUE_FLAG_CUSTOM_LAUNCH_X;
    if (cue.launchAngleDeg !== undefined) cueFlags |= CUE_FLAG_CUSTOM_LAUNCH_ANGLE;
    if (cue.swayIntensity !== undefined) cueFlags |= CUE_FLAG_CUSTOM_SWAY;
    if (cue.explosionScalePct !== undefined) {
      cueFlags |= CUE_FLAG_EXPLOSION_SCALE;
    }
    // Feature 023 (§2/§3): mines MAY persist decisions (no simulation effect);
    // the decoder preserves the round-trip.
    const hasCueApexExt =
      cue.hideAscentVisuals !== undefined || cue.muteLaunchAudio !== undefined;
    if (hasCueApexExt) cueFlags |= CUE_FLAG_APEX_EXT;
    payload.writeUint8(cueFlags);

    if (cue.customAscentSec !== undefined) {
      payload.writeFloat64(cue.customAscentSec);
    }
    if (cue.customAfterglowSec !== undefined) {
      payload.writeFloat64(cue.customAfterglowSec);
    }
    if (isCustomColor) {
      const normalized = normalizeCustomColorHex(cue.customColorHex);
      payload.writeUint8(parseInt(normalized.slice(1, 3), 16));
      payload.writeUint8(parseInt(normalized.slice(3, 5), 16));
      payload.writeUint8(parseInt(normalized.slice(5, 7), 16));
    }
    if (cue.launchX !== undefined) {
      payload.writeFloat64(cue.launchX);
    }
    if (cue.launchAngleDeg !== undefined) {
      payload.writeFloat64(cue.launchAngleDeg);
    }
    if (cue.swayIntensity !== undefined) {
      payload.writeFloat64(cue.swayIntensity);
    }
    // v9: explosion scale float64 goes AFTER the trajectory conditionals (§3.3).
    if (cue.explosionScalePct !== undefined) {
      payload.writeFloat64(cue.explosionScalePct);
    }
    // Feature 023 (§2): tri-state apex byte after the cue's conditionals.
    if (hasCueApexExt) {
      payload.writeUint8(encodeApexByte(cue.hideAscentVisuals, cue.muteLaunchAudio));
    }
  }

  // 6. Audio Assets table (v8 appended — contracts/fw-format-v8.md §3.1)
  payload.writeUint32(audioAssets.length);
  const audioAssetDurationById = new Map<string, number>();
  for (const asset of audioAssets) {
    assertData(asset.id.length > 0 && !audioAssetDurationById.has(asset.id));
    assertData(
      asset.name.trim().length > 0 && asset.name.length <= SHOW_LIMITS.MAX_AUDIO_NAME_LEN
    );
    const formatCode = AUDIO_FORMAT_ORDER.indexOf(asset.format);
    assertData(formatCode >= 0);
    assertData(Number.isFinite(asset.durationSec) && asset.durationSec > 0);
    const rawBytes = audioBlobs?.get(asset.blobId) ?? new Uint8Array(0);
    payload.writeString(asset.id);
    payload.writeString(asset.name);
    payload.writeUint8(formatCode);
    payload.writeFloat64(asset.durationSec);
    payload.writeUint32(rawBytes.byteLength);
    payload.writeBytes(rawBytes);
    audioAssetDurationById.set(asset.id, asset.durationSec);
  }

  // 7. Audio Cues table (v8 appended — contracts/fw-format-v8.md §3.2)
  payload.writeUint32(audioCues.length);
  const seenAudioCueIds = new Set<string>();
  const layerById = new Map(project.layers.map((l) => [l.id, l]));
  const trackById = new Map(project.tracks.map((t) => [t.id, t]));
  for (const acue of audioCues) {
    assertData(acue.id.length > 0 && !seenAudioCueIds.has(acue.id));
    seenAudioCueIds.add(acue.id);
    const track = trackById.get(acue.trackId);
    assertData(track !== undefined && layerById.get(track!.layerId)?.kind === 'audio');
    const assetDur = audioAssetDurationById.get(acue.assetId);
    assertData(assetDur !== undefined);
    assertData(Number.isFinite(acue.startTime) && acue.startTime >= 0);
    assertData(
      Number.isFinite(acue.trimStartSec) &&
        Number.isFinite(acue.trimEndSec) &&
        acue.trimStartSec >= 0 &&
        acue.trimEndSec <= assetDur! + 1e-6 &&
        acue.trimEndSec - acue.trimStartSec >= SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC - 1e-6
    );
    payload.writeString(acue.id);
    payload.writeString(acue.trackId);
    payload.writeString(acue.assetId);
    payload.writeFloat64(acue.startTime);
    payload.writeFloat64(acue.trimStartSec);
    payload.writeFloat64(acue.trimEndSec);
  }

  // 8. Presentation flags appendix (v10 appended — contracts/fw-format-v10.md §2):
  // a single uint8 written AFTER the Audio Cues table; non-boolean values are
  // sanitized to false at the domain edge, reserved bits stay 0.
  let presentationFlags = 0;
  if (project.settings.hideAscentVisuals === true) {
    presentationFlags |= PRESENTATION_FLAG_HIDE_ASCENT_VISUALS;
  }
  if (project.settings.muteLaunchAudio === true) {
    presentationFlags |= PRESENTATION_FLAG_MUTE_LAUNCH_AUDIO;
  }
  if (project.settings.muteBurstAudio === true) {
    presentationFlags |= PRESENTATION_FLAG_MUTE_BURST_AUDIO;
  }
  payload.writeUint8(presentationFlags);

  // 9. Volume appendix (v11 appended — contracts/fw-format-v11.md): a single
  // uint8 written AFTER the presentation flags byte, ALWAYS present in v11+
  // (the version gate decides presence). Classic default (absent) is encoded
  // as 100; out-of-range values are refused atomically at this edge.
  const rawVolumePct = project.settings.volumePct;
  assertData(
    rawVolumePct === undefined ||
      (Number.isInteger(rawVolumePct) &&
        rawVolumePct >= SHOW_LIMITS.MIN_VOLUME_PCT &&
        rawVolumePct <= SHOW_LIMITS.MAX_VOLUME_PCT)
  );
  payload.writeUint8(rawVolumePct ?? SHOW_LIMITS.DEFAULT_VOLUME_PCT);

  // 10. Light-stack gain appendix (v13): single uint8 [0..100] controlling
  // soft-max stacking of firework illumination on beach/water (default 75).
  const rawLightStackPct = project.settings.lightStackPct;
  assertData(
    rawLightStackPct === undefined ||
      (Number.isInteger(rawLightStackPct) &&
        rawLightStackPct >= SHOW_LIMITS.MIN_LIGHT_STACK_PCT &&
        rawLightStackPct <= SHOW_LIMITS.MAX_LIGHT_STACK_PCT)
  );
  payload.writeUint8(rawLightStackPct ?? SHOW_LIMITS.DEFAULT_LIGHT_STACK_PCT);

  // 11. Visual grade appendix (v13): 6 uint8 bytes [0..200] for rocket and firework
  // brightness/contrast/saturation (default: rocket 35/60/40, firework 120/40/120).
  const rg = sanitizeVisualGrade(
    project.settings.rocketGrade,
    SHOW_LIMITS.DEFAULT_ROCKET_GRADE
  );
  const fg = sanitizeVisualGrade(
    project.settings.fireworkGrade,
    SHOW_LIMITS.DEFAULT_FIREWORK_GRADE
  );
  payload.writeUint8(rg.brightnessPct);
  payload.writeUint8(rg.contrastPct);
  payload.writeUint8(rg.saturationPct);
  payload.writeUint8(fg.brightnessPct);
  payload.writeUint8(fg.contrastPct);
  payload.writeUint8(fg.saturationPct);

  // 12. Show start offset appendix (v14): float64 in seconds (millisecond precision).
  // Negative delays the show start; positive advances into the show; 0 = default.
  const rawShowOffset = project.settings.showOffsetSec;
  assertData(
    rawShowOffset === undefined ||
      (Number.isFinite(rawShowOffset) &&
        rawShowOffset >= SHOW_LIMITS.MIN_SHOW_OFFSET_SEC &&
        rawShowOffset <= SHOW_LIMITS.MAX_SHOW_OFFSET_SEC)
  );
  payload.writeFloat64(
    rawShowOffset !== undefined ? sanitizeShowOffsetSec(rawShowOffset) : 0
  );

  const payloadBytes = payload.toUint8Array();
  const totalBytes = HEADER_SIZE + payloadBytes.length + SENTINEL_SIZE;
  const out = new Uint8Array(totalBytes);
  const headerView = new DataView(out.buffer);

  // Magic "PYFW"
  out[0] = MAGIC[0];
  out[1] = MAGIC[1];
  out[2] = MAGIC[2];
  out[3] = MAGIC[3];

  // Header metadata bytes 4..11 — the writer always emits v14.
  headerView.setUint16(4, FORMAT_VERSION_V14, true);
  headerView.setUint16(6, 0, true);
  headerView.setUint32(8, payloadBytes.length, true);

  // Copy payload at 16..16+N-1
  out.set(payloadBytes, HEADER_SIZE);

  // CRC-32 over header bytes [4..11] + payload bytes [16..16+N-1]
  const crc = computeCrc32([
    out.subarray(4, 12),
    out.subarray(HEADER_SIZE, HEADER_SIZE + payloadBytes.length),
  ]);
  headerView.setUint32(12, crc, true);

  // EOF Sentinel "FWEN"
  const sentinelStart = HEADER_SIZE + payloadBytes.length;
  out[sentinelStart] = SENTINEL[0];
  out[sentinelStart + 1] = SENTINEL[1];
  out[sentinelStart + 2] = SENTINEL[2];
  out[sentinelStart + 3] = SENTINEL[3];

  return out.buffer;
}

function decodePayloadV1(reader: BinaryReader): ShowProject {
  const title = reader.readString();
  const createdAt = reader.readString();
  const updatedAt = reader.readString();
  const durationSec = reader.readFloat64();

  assertData(title.trim().length > 0 && title.length <= SHOW_LIMITS.MAX_TITLE_LEN);
  assertData(createdAt.length > 0 && updatedAt.length > 0);
  assertData(
    Number.isFinite(durationSec) &&
      durationSec >= SHOW_LIMITS.MIN_DURATION_SEC &&
      durationSec <= SHOW_LIMITS.MAX_DURATION_SEC
  );

  const boolFlags = reader.readUint8();
  const playheadSec = reader.readFloat64();
  const zoomPxPerSec = reader.readFloat64();
  const selectedCueRaw = reader.readString();

  assertData(Number.isFinite(playheadSec) && playheadSec >= 0 && playheadSec <= durationSec);
  assertData(
    Number.isFinite(zoomPxPerSec) &&
      zoomPxPerSec >= SHOW_LIMITS.MIN_ZOOM_PX_PER_SEC &&
      zoomPxPerSec <= SHOW_LIMITS.MAX_ZOOM_PX_PER_SEC
  );

  const defaultLayer: ShowLayer = {
    id: 'layer-1',
    name: 'Camada 1',
    collapsed: false,
    visible: true,
  };

  const trackCount = reader.readUint16();
  assertData(
    trackCount >= SHOW_LIMITS.MIN_TRACKS && trackCount <= SHOW_LIMITS.MAX_TRACKS_BINARY
  );

  const tracks: ShowTrack[] = [];
  const trackIds = new Set<string>();
  for (let i = 0; i < trackCount; i++) {
    const id = reader.readString();
    const name = reader.readString();
    assertData(id.length > 0 && !trackIds.has(id));
    assertData(name.trim().length > 0 && name.length <= SHOW_LIMITS.MAX_TRACK_NAME_LEN);
    trackIds.add(id);
    tracks.push({ id, layerId: defaultLayer.id, name });
  }

  const cueCount = reader.readUint32();

  const cues: ShowCue[] = [];
  const cueIds = new Set<string>();
  for (let i = 0; i < cueCount; i++) {
    const id = reader.readString();
    const trackIndex = reader.readUint16();
    const typeCode = reader.readUint8();
    const colorCode = reader.readUint8();
    const startTime = reader.readFloat64();
    const x = reader.readFloat64();
    const y = reader.readFloat64();

    assertData(id.length > 0 && !cueIds.has(id));
    assertData(trackIndex < tracks.length);
    assertData(typeCode < FIREWORK_TYPE_ORDER.length);
    assertData(colorCode <= LEGACY_MAX_COLOR_CODE);
    assertData(
      Number.isFinite(startTime) &&
        startTime >= 0 &&
        startTime <= SHOW_LIMITS.MAX_DURATION_SEC
    );
    assertData(
      Number.isFinite(x) && x >= SHOW_LIMITS.MIN_NORM_X && x <= SHOW_LIMITS.MAX_NORM_X
    );
    assertData(
      Number.isFinite(y) && y >= SHOW_LIMITS.MIN_NORM_Y && y <= SHOW_LIMITS.MAX_NORM_Y
    );

    cueIds.add(id);
    cues.push({
      id,
      trackId: tracks[trackIndex].id,
      type: FIREWORK_TYPE_ORDER[typeCode],
      colorPalette: COLOR_PALETTE_ORDER[colorCode],
      seed: deriveLegacyCueSeed(id, i),
      startTime,
      x,
      y,
    });
  }

  assertData(reader.remaining() === 0);

  // T003 adapter: v6 stores a single selected cue id → [raw] or [] (wire bytes unchanged).
  const selectedCueIds: string[] = [];
  if (selectedCueRaw.length > 0) {
    assertData(cueIds.has(selectedCueRaw));
    selectedCueIds.push(selectedCueRaw);
  }

  return {
    title,
    createdAt,
    updatedAt,
    durationSec,
    settings: {
      waterEnabled: (boolFlags & FLAG_WATER) !== 0,
      loopShow: (boolFlags & FLAG_LOOP) !== 0,
      muted: (boolFlags & FLAG_MUTED) !== 0,
      scenario: DEFAULT_SCENARIO_ID,
    },
    layers: [defaultLayer],
    tracks,
    cues,
    view: {
      playheadSec,
      zoomPxPerSec,
      snapEnabled: (boolFlags & FLAG_SNAP) !== 0,
      selectedCueIds,
      timelineHeightPx: SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX,
    },
  };
}

function decodePayloadV2OrHigher(
  reader: BinaryReader,
  version:
    | typeof FORMAT_VERSION_V2
    | typeof FORMAT_VERSION_V3
    | typeof FORMAT_VERSION_V4
    | typeof FORMAT_VERSION_V5
    | typeof FORMAT_VERSION_V6
    | typeof FORMAT_VERSION_V7
    | typeof FORMAT_VERSION_V8
    | typeof FORMAT_VERSION_V9
    | typeof FORMAT_VERSION_V10
    | typeof FORMAT_VERSION_V11
    | typeof FORMAT_VERSION_V12
    | typeof FORMAT_VERSION_V13
    | typeof FORMAT_VERSION_V14,
  audioBlobsOut: Map<string, Uint8Array>
): ShowProject {
  const hasV3Fields = version >= FORMAT_VERSION_V3;
  const hasV4Fields = version >= FORMAT_VERSION_V4;
  const hasV5Fields = version >= FORMAT_VERSION_V5;
  const hasV6Fields = version >= FORMAT_VERSION_V6;
  const hasV7Fields = version >= FORMAT_VERSION_V7;
  const hasV8Fields = version >= FORMAT_VERSION_V8;
  const hasV9Fields = version >= FORMAT_VERSION_V9;
  const hasV10Fields = version >= FORMAT_VERSION_V10;
  const hasV11Fields = version >= FORMAT_VERSION_V11;
  const hasV12Fields = version >= FORMAT_VERSION_V12;
  const hasV13Fields = version >= FORMAT_VERSION_V13;
  const hasV14Fields = version >= FORMAT_VERSION_V14;
  const title = reader.readString();
  const createdAt = reader.readString();
  const updatedAt = reader.readString();
  const durationSec = reader.readFloat64();

  assertData(title.trim().length > 0 && title.length <= SHOW_LIMITS.MAX_TITLE_LEN);
  assertData(createdAt.length > 0 && updatedAt.length > 0);
  assertData(
    Number.isFinite(durationSec) &&
      durationSec >= SHOW_LIMITS.MIN_DURATION_SEC &&
      durationSec <= SHOW_LIMITS.MAX_DURATION_SEC
  );

  const boolFlags = reader.readUint8();
  const playheadSec = reader.readFloat64();
  const zoomPxPerSec = reader.readFloat64();
  const timelineHeightPx = reader.readUint16();
  // v7 replaces the single selection string IN PLACE (contracts/fw-format-v7.md):
  // `activeLayerId` ('' = undefined) + uint16 count + N cue id strings.
  // Versions 2–6 keep reading one legacy `selectedCueId` string at this slot.
  let legacySelectedCueRaw = '';
  let wireActiveLayerId: string | null = null;
  const wireSelectedCueIds: string[] = [];
  if (hasV7Fields) {
    wireActiveLayerId = reader.readString();
    const selectionCount = reader.readUint16();
    for (let i = 0; i < selectionCount; i++) {
      wireSelectedCueIds.push(reader.readString());
    }
  } else {
    legacySelectedCueRaw = reader.readString();
  }

  let scenario: ScenarioId = DEFAULT_SCENARIO_ID;
  let camera: CameraPose | undefined;
  let projectLaunchDepthCm: number | undefined;
  let projectBurstDepthCm: number | undefined;
  if (hasV5Fields) {
    assertData(
      (boolFlags &
        ~(hasV9Fields
          ? FLAGS_V9_MASK
          : hasV6Fields
            ? FLAGS_V6_MASK
            : FLAGS_V5_MASK)) === 0
    );
    const scenarioCode = reader.readUint8();
    assertData(scenarioCode < SCENARIO_ORDER.length);
    scenario = SCENARIO_ORDER[scenarioCode];

    if ((boolFlags & FLAG_CUSTOM_CAMERA) !== 0) {
      camera = {
        x: reader.readFloat64(),
        y: reader.readFloat64(),
        z: reader.readFloat64(),
        yawDeg: reader.readFloat64(),
        pitchDeg: reader.readFloat64(),
      };
      assertData(validateCameraPoseValues(camera));
    }
    if (hasV6Fields && (boolFlags & FLAG_CUSTOM_LAUNCH_DEPTH) !== 0) {
      projectLaunchDepthCm = reader.readFloat64();
      assertData(isValidLaunchDepthCm(projectLaunchDepthCm));
    }
    // v9 (§3.1): project burst depth float64 follows the launch-depth slot.
    if (hasV9Fields && (boolFlags & FLAG_CUSTOM_BURST_DEPTH) !== 0) {
      projectBurstDepthCm = reader.readFloat64();
      assertData(isValidLaunchDepthCm(projectBurstDepthCm));
    }
  }

  assertData(Number.isFinite(playheadSec) && playheadSec >= 0 && playheadSec <= durationSec);
  assertData(
    Number.isFinite(zoomPxPerSec) &&
      zoomPxPerSec >= SHOW_LIMITS.MIN_ZOOM_PX_PER_SEC &&
      zoomPxPerSec <= SHOW_LIMITS.MAX_ZOOM_PX_PER_SEC
  );
  assertData(
    timelineHeightPx >= SHOW_LIMITS.MIN_TIMELINE_HEIGHT_PX &&
      timelineHeightPx <= SHOW_LIMITS.MAX_TIMELINE_HEIGHT_PX
  );

  const layerCount = reader.readUint16();
  assertData(
    layerCount >= SHOW_LIMITS.MIN_LAYERS && layerCount <= SHOW_LIMITS.MAX_LAYERS_BINARY
  );

  const layers: ShowLayer[] = [];
  const layerIds = new Set<string>();
  const trackCountByLayer = new Uint32Array(layerCount);
  for (let i = 0; i < layerCount; i++) {
    const id = reader.readString();
    const name = reader.readString();
    const layerFlags = reader.readUint8();
    assertData(id.length > 0 && !layerIds.has(id));
    assertData(name.trim().length > 0 && name.length <= SHOW_LIMITS.MAX_LAYER_NAME_LEN);
    let layerLaunchDepthCm: number | undefined;
    let layerBurstDepthCm: number | undefined;
    const isAudioLayer = hasV8Fields && (layerFlags & LAYER_FLAG_KIND_AUDIO) !== 0;
    // Feature 023 (§2/§4): the APEX_EXT bit is presence-driven, not version-gated
    // beyond "writer only emits it in v12" — tolerate-and-read for v12+.
    const hasLayerApexBit =
      hasV12Fields && (layerFlags & LAYER_FLAG_APEX_EXT) !== 0;
    if (hasV9Fields) {
      assertData(
        (layerFlags &
          ~(LAYER_FLAGS_V9_MASK | (hasLayerApexBit ? LAYER_FLAG_APEX_EXT : 0))) ===
          0
      );
      if ((layerFlags & LAYER_FLAG_CUSTOM_LAUNCH_DEPTH) !== 0) {
        const readDepth = reader.readFloat64();
        // Per contract §2: audio layer + CUSTOM_LAUNCH_DEPTH ignores depth.
        if (!isAudioLayer) {
          assertData(isValidLaunchDepthCm(readDepth));
          layerLaunchDepthCm = readDepth;
        }
      }
      if ((layerFlags & LAYER_FLAG_CUSTOM_BURST_DEPTH) !== 0) {
        // Contract §4.3: burst bit on an audio layer is invalid-but-harmless —
        // ignored tolerantly (no float64 is ever emitted for audio layers).
        const readBurst = reader.readFloat64();
        if (!isAudioLayer) {
          assertData(isValidLaunchDepthCm(readBurst));
          layerBurstDepthCm = readBurst;
        }
      }
    } else if (hasV8Fields) {
      assertData((layerFlags & ~LAYER_FLAGS_V8_MASK) === 0);
      if ((layerFlags & LAYER_FLAG_CUSTOM_LAUNCH_DEPTH) !== 0) {
        const readDepth = reader.readFloat64();
        // Per contract §2: audio layer + CUSTOM_LAUNCH_DEPTH ignores depth.
        if (!isAudioLayer) {
          assertData(isValidLaunchDepthCm(readDepth));
          layerLaunchDepthCm = readDepth;
        }
      }
    } else if (hasV6Fields) {
      assertData((layerFlags & ~LAYER_FLAGS_V6_MASK) === 0);
      if ((layerFlags & LAYER_FLAG_CUSTOM_LAUNCH_DEPTH) !== 0) {
        layerLaunchDepthCm = reader.readFloat64();
        assertData(isValidLaunchDepthCm(layerLaunchDepthCm));
      }
    }
    // Feature 023 (§3): audio layers tolerate-and-discard the apex byte.
    let layerHideAscentVisuals: boolean | undefined;
    let layerMuteLaunchAudio: boolean | undefined;
    if (hasLayerApexBit) {
      const apex = decodeApexByte(reader.readUint8());
      if (!isAudioLayer) {
        layerHideAscentVisuals = apex.hideVisuals;
        layerMuteLaunchAudio = apex.muteAudio;
      }
    }
    layerIds.add(id);
    layers.push({
      id,
      name,
      ...(isAudioLayer ? { kind: 'audio' as const } : {}),
      collapsed: (layerFlags & LAYER_FLAG_COLLAPSED) !== 0,
      visible: (layerFlags & LAYER_FLAG_VISIBLE) !== 0,
      ...(layerLaunchDepthCm !== undefined
        ? { launchDepthCm: layerLaunchDepthCm }
        : {}),
      ...(layerBurstDepthCm !== undefined
        ? { burstDepthCm: layerBurstDepthCm }
        : {}),
      ...(layerHideAscentVisuals !== undefined
        ? { hideAscentVisuals: layerHideAscentVisuals }
        : {}),
      ...(layerMuteLaunchAudio !== undefined
        ? { muteLaunchAudio: layerMuteLaunchAudio }
        : {}),
    });
  }

  const trackCount = reader.readUint16();
  assertData(
    trackCount >= layerCount && trackCount <= SHOW_LIMITS.MAX_TRACKS_BINARY
  );

  const tracks: ShowTrack[] = [];
  const trackIds = new Set<string>();
  for (let i = 0; i < trackCount; i++) {
    const id = reader.readString();
    const layerIndex = reader.readUint16();
    const name = reader.readString();
    assertData(id.length > 0 && !trackIds.has(id));
    assertData(layerIndex < layers.length);
    assertData(name.trim().length > 0 && name.length <= SHOW_LIMITS.MAX_TRACK_NAME_LEN);
    trackIds.add(id);
    trackCountByLayer[layerIndex] += 1;
    tracks.push({ id, layerId: layers[layerIndex].id, name });
  }

  for (let i = 0; i < layerCount; i++) {
    assertData(trackCountByLayer[i] >= SHOW_LIMITS.MIN_TRACKS_PER_LAYER);
  }

  const cueCount = reader.readUint32();

  const cues: ShowCue[] = [];
  const cueIds = new Set<string>();
  for (let i = 0; i < cueCount; i++) {
    const id = reader.readString();
    const trackIndex = reader.readUint16();
    const typeCode = reader.readUint8();
    const colorCode = reader.readUint8();
    const startTime = reader.readFloat64();
    const x = reader.readFloat64();
    const y = reader.readFloat64();
    const seed = hasV3Fields ? reader.readUint32() : deriveLegacyCueSeed(id, i);
    const cueFlags = reader.readUint8();

    assertData(id.length > 0 && !cueIds.has(id));
    assertData(trackIndex < tracks.length);
    assertData(typeCode < FIREWORK_TYPE_ORDER.length);
    assertData(
      hasV3Fields
        ? colorCode < COLOR_PALETTE_ORDER.length
        : colorCode <= LEGACY_MAX_COLOR_CODE
    );
    assertData(
      Number.isFinite(startTime) &&
        startTime >= 0 &&
        startTime <= SHOW_LIMITS.MAX_DURATION_SEC
    );
    assertData(
      Number.isFinite(x) && x >= SHOW_LIMITS.MIN_NORM_X && x <= SHOW_LIMITS.MAX_NORM_X
    );
    assertData(
      Number.isFinite(y) && y >= SHOW_LIMITS.MIN_NORM_Y && y <= SHOW_LIMITS.MAX_NORM_Y
    );
    assertData(seed >= SHOW_LIMITS.MIN_SEED && seed <= SHOW_LIMITS.MAX_SEED);
    // Feature 023 (§4): APEX_EXT tolerated in the mask for v12+.
    const hasCueApexBit =
      hasV12Fields && (cueFlags & CUE_FLAG_APEX_EXT) !== 0;
    if (hasV4Fields) {
      assertData(
        (cueFlags &
          ~(
            (hasV9Fields ? CUE_FLAGS_V9_MASK : CUE_FLAGS_V4_MASK) |
            (hasCueApexBit ? CUE_FLAG_APEX_EXT : 0)
          )) ===
          0
      );
    } else if (hasV3Fields) {
      assertData((cueFlags & ~CUE_FLAGS_V3_MASK) === 0);
    }

    const type = FIREWORK_TYPE_ORDER[typeCode];
    const colorPalette = COLOR_PALETTE_ORDER[colorCode];
    let customAscentSec: number | undefined;
    let customAfterglowSec: number | undefined;
    let customColorHex: string | undefined;
    let launchX: number | undefined;
    let launchAngleDeg: number | undefined;
    let swayIntensity: number | undefined;
    let explosionScalePct: number | undefined;

    if ((cueFlags & CUE_FLAG_CUSTOM_ASCENT) !== 0) {
      customAscentSec = reader.readFloat64();
    }
    if ((cueFlags & CUE_FLAG_CUSTOM_AFTERGLOW) !== 0) {
      customAfterglowSec = reader.readFloat64();
    }

    if (hasV3Fields) {
      const hasCustomColor = (cueFlags & CUE_FLAG_CUSTOM_COLOR) !== 0;
      assertData(hasCustomColor === (colorPalette === 'custom'));
      if (hasCustomColor) {
        const r = reader.readUint8().toString(16).padStart(2, '0');
        const g = reader.readUint8().toString(16).padStart(2, '0');
        const b = reader.readUint8().toString(16).padStart(2, '0');
        customColorHex = `#${r}${g}${b}`;
      }
    }

    if (hasV4Fields) {
      if ((cueFlags & CUE_FLAG_CUSTOM_LAUNCH_X) !== 0) {
        launchX = reader.readFloat64();
      }
      if ((cueFlags & CUE_FLAG_CUSTOM_LAUNCH_ANGLE) !== 0) {
        launchAngleDeg = reader.readFloat64();
      }
      if ((cueFlags & CUE_FLAG_CUSTOM_SWAY) !== 0) {
        swayIntensity = reader.readFloat64();
      }
    }

    // v9 (§3.3): explosion scale float64 after the trajectory conditionals.
    // Out-of-range/non-finite is refused atomically — never silently clamped;
    // in-range values are rounded to integer (the writer sanitizes first).
    if (hasV9Fields && (cueFlags & CUE_FLAG_EXPLOSION_SCALE) !== 0) {
      const rawScale = reader.readFloat64();
      if (
        !Number.isFinite(rawScale) ||
        rawScale < SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT ||
        rawScale > SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT
      ) {
        throw new FwFileError(
          'INVALID_DATA',
          'Escala de explosão fora da faixa segura (25%–400%) no arquivo .fw.'
        );
      }
      explosionScalePct = Math.round(rawScale);
    }

    // Feature 023 (§2): reserved pair (11) decodes as undefined (inherit).
    let cueHideAscentVisuals: boolean | undefined;
    let cueMuteLaunchAudio: boolean | undefined;
    if (hasCueApexBit) {
      const apex = decodeApexByte(reader.readUint8());
      cueHideAscentVisuals = apex.hideVisuals;
      cueMuteLaunchAudio = apex.muteAudio;
    }

    validateCustomCueTiming(type, customAscentSec, customAfterglowSec);
    validateCustomCueTrajectory(type, launchX, launchAngleDeg, swayIntensity);

    cueIds.add(id);
    const cue: ShowCue = {
      id,
      trackId: tracks[trackIndex].id,
      type,
      colorPalette,
      seed,
      startTime,
      x,
      y,
    };
    if (customColorHex !== undefined) cue.customColorHex = customColorHex;
    if (customAscentSec !== undefined) cue.customAscentSec = customAscentSec;
    if (customAfterglowSec !== undefined) cue.customAfterglowSec = customAfterglowSec;
    if (launchX !== undefined) cue.launchX = launchX;
    if (launchAngleDeg !== undefined) cue.launchAngleDeg = launchAngleDeg;
    if (swayIntensity !== undefined) cue.swayIntensity = swayIntensity;
    if (explosionScalePct !== undefined) cue.explosionScalePct = explosionScalePct;
    if (cueHideAscentVisuals !== undefined) cue.hideAscentVisuals = cueHideAscentVisuals;
    if (cueMuteLaunchAudio !== undefined) cue.muteLaunchAudio = cueMuteLaunchAudio;
    cues.push(cue);
  }

  // 6 & 7. Audio Assets + Audio Cues (v8 appended only; v1–v7 never read)
  let audioAssets: AudioAsset[] | undefined;
  let audioCues: AudioCue[] | undefined;
  if (hasV8Fields) {
    const assetCount = reader.readUint32();
    const decodedAssets: AudioAsset[] = [];
    const assetById = new Map<string, AudioAsset>();
    for (let i = 0; i < assetCount; i++) {
      const id = reader.readString();
      const name = reader.readString();
      const formatCode = reader.readUint8();
      const durationSec = reader.readFloat64();
      const byteLength = reader.readUint32();
      const rawBytes = reader.readBytes(byteLength);
      if (formatCode >= AUDIO_FORMAT_ORDER.length) {
        throw new FwFileError(
          'INVALID_DATA',
          'Formato de áudio inválido no arquivo .fw.'
        );
      }
      assertData(id.length > 0 && !assetById.has(id));
      assertData(
        name.trim().length > 0 && name.length <= SHOW_LIMITS.MAX_AUDIO_NAME_LEN
      );
      assertData(Number.isFinite(durationSec) && durationSec > 0);
      const blobId = `blob-fw-${i + 1}-${id}`;
      audioBlobsOut.set(blobId, rawBytes);
      const asset: AudioAsset = {
        id,
        name,
        format: AUDIO_FORMAT_ORDER[formatCode],
        durationSec,
        blobId,
      };
      decodedAssets.push(asset);
      assetById.set(id, asset);
    }

    const audioCueCount = reader.readUint32();
    const decodedAudioCues: AudioCue[] = [];
    const seenAudioCueIds = new Set<string>();
    const layerById = new Map(layers.map((l) => [l.id, l]));
    const trackById = new Map(tracks.map((t) => [t.id, t]));
    for (let i = 0; i < audioCueCount; i++) {
      const id = reader.readString();
      const trackId = reader.readString();
      const assetId = reader.readString();
      const startTime = reader.readFloat64();
      const trimStartSec = reader.readFloat64();
      const trimEndSec = reader.readFloat64();

      assertData(id.length > 0 && !seenAudioCueIds.has(id));
      seenAudioCueIds.add(id);
      const asset = assetById.get(assetId);
      if (!asset) {
        throw new FwFileError(
          'INVALID_DATA',
          'Bloco de áudio referencia uma música ausente no arquivo .fw.'
        );
      }
      const track = trackById.get(trackId);
      if (!track || layerById.get(track.layerId)?.kind !== 'audio') {
        throw new FwFileError(
          'INVALID_DATA',
          'Bloco de áudio referencia uma faixa que não é de áudio no arquivo .fw.'
        );
      }
      if (
        !Number.isFinite(startTime) ||
        startTime < 0 ||
        !Number.isFinite(trimStartSec) ||
        !Number.isFinite(trimEndSec) ||
        trimStartSec < 0 ||
        trimEndSec > asset.durationSec + 1e-6 ||
        trimEndSec - trimStartSec < SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC - 1e-6
      ) {
        throw new FwFileError(
          'INVALID_DATA',
          'Trecho de áudio aparado inválido no arquivo .fw.'
        );
      }
      decodedAudioCues.push({
        id,
        trackId,
        assetId,
        startTime,
        trimStartSec,
        trimEndSec,
      });
    }

    if (decodedAssets.length > 0) audioAssets = decodedAssets;
    if (decodedAudioCues.length > 0) audioCues = decodedAudioCues;
  }

  // 8. Presentation flags appendix (v10 — contracts/fw-format-v10.md §3): read
  // the trailing uint8 only for v10+; reserved bits (3..7) are tolerated on
  // decode per contract. A truncated byte fails structurally via requireBytes.
  let hideAscentVisuals: boolean | undefined;
  let muteLaunchAudio: boolean | undefined;
  let muteBurstAudio: boolean | undefined;
  if (hasV10Fields) {
    const presentationFlags = reader.readUint8();
    hideAscentVisuals = (presentationFlags & PRESENTATION_FLAG_HIDE_ASCENT_VISUALS) !== 0;
    muteLaunchAudio = (presentationFlags & PRESENTATION_FLAG_MUTE_LAUNCH_AUDIO) !== 0;
    muteBurstAudio = (presentationFlags & PRESENTATION_FLAG_MUTE_BURST_AUDIO) !== 0;
  }

  // 9. Volume appendix (v11 — contracts/fw-format-v11.md): read the trailing
  // uint8 only for v11+; values > 100 (corrupt/manual file) clamp defensively
  // to 100 without a structural failure. A truncated byte fails via requireBytes.
  let volumePct: number | undefined;
  if (hasV11Fields) {
    const rawVolume = reader.readUint8();
    volumePct = Math.min(rawVolume, SHOW_LIMITS.MAX_VOLUME_PCT);
  }

  // 10. Light-stack gain appendix (v13): trailing uint8 clamped to [0..100].
  let lightStackPct: number | undefined;
  let rocketGrade: VisualGradeSettings | undefined;
  let fireworkGrade: VisualGradeSettings | undefined;
  if (hasV13Fields) {
    const rawLightStack = reader.readUint8();
    lightStackPct = Math.min(rawLightStack, SHOW_LIMITS.MAX_LIGHT_STACK_PCT);
    const maxG = SHOW_LIMITS.MAX_VISUAL_GRADE_PCT;
    rocketGrade = {
      brightnessPct: Math.min(reader.readUint8(), maxG),
      contrastPct: Math.min(reader.readUint8(), maxG),
      saturationPct: Math.min(reader.readUint8(), maxG),
    };
    fireworkGrade = {
      brightnessPct: Math.min(reader.readUint8(), maxG),
      contrastPct: Math.min(reader.readUint8(), maxG),
      saturationPct: Math.min(reader.readUint8(), maxG),
    };
  }

  // 11. Show start offset appendix (v14): trailing float64 in seconds.
  let showOffsetSec: number | undefined;
  if (hasV14Fields) {
    const rawOffset = reader.readFloat64();
    assertData(
      Number.isFinite(rawOffset) &&
        rawOffset >= SHOW_LIMITS.MIN_SHOW_OFFSET_SEC &&
        rawOffset <= SHOW_LIMITS.MAX_SHOW_OFFSET_SEC
    );
    showOffsetSec = sanitizeShowOffsetSec(rawOffset);
  }

  // Must consume payload completely with zero trailing junk bytes
  assertData(reader.remaining() === 0);

  // Selection resolution (v7 wire read above): multi-selection ids are taken
  // verbatim — unknown ids are tolerated and filtered at render time, never
  // rejected here. Legacy versions 2–6 keep the single-id adapter: [raw] or
  // [], with existence still asserted (unchanged semantics).
  let selectedCueIds: string[];
  if (hasV7Fields) {
    selectedCueIds = wireSelectedCueIds;
  } else {
    selectedCueIds = [];
    if (legacySelectedCueRaw.length > 0) {
      assertData(cueIds.has(legacySelectedCueRaw));
      selectedCueIds.push(legacySelectedCueRaw);
    }
  }

  // v7 active tab: '' or an id that does not exist in the decoded layer set
  // stays undefined — the runtime fallback (ShowStore.getActiveLayerId /
  // TimelineView.resolveActiveLayer) resolves it to the FIRST canonical
  // layer, exactly as the spec edge case requires.
  let activeLayerId: string | undefined;
  if (hasV7Fields && wireActiveLayerId !== null && wireActiveLayerId.length > 0) {
    if (layerIds.has(wireActiveLayerId)) activeLayerId = wireActiveLayerId;
  }

  return {
    title,
    createdAt,
    updatedAt,
    durationSec,
    settings: {
      waterEnabled: (boolFlags & FLAG_WATER) !== 0,
      loopShow: (boolFlags & FLAG_LOOP) !== 0,
      muted: (boolFlags & FLAG_MUTED) !== 0,
      scenario,
      ...(camera !== undefined ? { camera } : {}),
      ...(projectLaunchDepthCm !== undefined
        ? { launchDepthCm: projectLaunchDepthCm }
        : {}),
      ...(projectBurstDepthCm !== undefined
        ? { burstDepthCm: projectBurstDepthCm }
        : {}),
      // Feature 019 (v10): ascent presentation flags — absent on legacy files.
      ...(hasV10Fields && hideAscentVisuals === true
        ? { hideAscentVisuals: true }
        : {}),
      ...(hasV10Fields && muteLaunchAudio === true
        ? { muteLaunchAudio: true }
        : {}),
      ...(hasV10Fields && muteBurstAudio === true
        ? { muteBurstAudio: true }
        : {}),
      // Feature 021 (v11): master volume — absent on legacy files; wire 100 is
      // semantically identical to absent (classic default), so the field is only
      // re-emitted for values below 100 (byte-stable round-trip).
      ...(hasV11Fields && volumePct !== undefined && volumePct < SHOW_LIMITS.MAX_VOLUME_PCT
        ? { volumePct }
        : {}),
      // v13: stacked firework illumination gain — omitted on legacy files and
      // when equal to the default (75) for byte-stable round-trips.
      ...(hasV13Fields &&
      lightStackPct !== undefined &&
      lightStackPct !== SHOW_LIMITS.DEFAULT_LIGHT_STACK_PCT
        ? { lightStackPct }
        : {}),
      ...(hasV13Fields &&
      rocketGrade !== undefined &&
      !isDefaultVisualGrade(rocketGrade, SHOW_LIMITS.DEFAULT_ROCKET_GRADE)
        ? { rocketGrade }
        : {}),
      ...(hasV13Fields &&
      fireworkGrade !== undefined &&
      !isDefaultVisualGrade(fireworkGrade, SHOW_LIMITS.DEFAULT_FIREWORK_GRADE)
        ? { fireworkGrade }
        : {}),
      ...(hasV14Fields && showOffsetSec !== undefined && showOffsetSec !== 0
        ? { showOffsetSec }
        : {}),
    },
    layers,
    tracks,
    cues,
    ...(audioAssets !== undefined ? { audioAssets } : {}),
    ...(audioCues !== undefined ? { audioCues } : {}),
    view: {
      playheadSec,
      zoomPxPerSec,
      snapEnabled: (boolFlags & FLAG_SNAP) !== 0,
      selectedCueIds,
      ...(activeLayerId !== undefined ? { activeLayerId } : {}),
      timelineHeightPx,
    },
  };
}

export function decodeFwFile(buffer: ArrayBuffer): ShowProject {
  return decodeFwFileWithBlobs(buffer).project;
}

export function decodeFwFileWithBlobs(buffer: ArrayBuffer): {
  project: ShowProject;
  audioBlobs: Map<string, Uint8Array>;
} {
  if (buffer.byteLength < MIN_FILE_SIZE) {
    throw new FwFileError(
      'INVALID_SIZE',
      'Arquivo inválido ou incompleto: não é um arquivo de show .fw válido.'
    );
  }

  const bytes = new Uint8Array(buffer);
  if (
    bytes[0] !== MAGIC[0] ||
    bytes[1] !== MAGIC[1] ||
    bytes[2] !== MAGIC[2] ||
    bytes[3] !== MAGIC[3]
  ) {
    throw new FwFileError(
      'INVALID_MAGIC',
      'Formato não reconhecido: este arquivo não possui a assinatura .fw do PyroLab.'
    );
  }

  const headerView = new DataView(buffer);
  const version = headerView.getUint16(4, true);
  if (
    version !== FORMAT_VERSION_V1 &&
    version !== FORMAT_VERSION_V2 &&
    version !== FORMAT_VERSION_V3 &&
    version !== FORMAT_VERSION_V4 &&
    version !== FORMAT_VERSION_V5 &&
    version !== FORMAT_VERSION_V6 &&
    version !== FORMAT_VERSION_V7 &&
    version !== FORMAT_VERSION_V8 &&
    version !== FORMAT_VERSION_V9 &&
    version !== FORMAT_VERSION_V10 &&
    version !== FORMAT_VERSION_V11 &&
    version !== FORMAT_VERSION_V12 &&
    version !== FORMAT_VERSION_V13 &&
    version !== FORMAT_VERSION_V14
  ) {
    throw new FwFileError(
      'UNSUPPORTED_VERSION',
      'Versão do arquivo .fw não suportada por esta versão do PyroLab.'
    );
  }

  const payloadLength = headerView.getUint32(8, true);
  if (HEADER_SIZE + payloadLength + SENTINEL_SIZE !== buffer.byteLength) {
    throw new FwFileError(
      'TRUNCATED_OR_EXTRA',
      'Arquivo .fw corrompido ou truncado.'
    );
  }

  const sentinelStart = HEADER_SIZE + payloadLength;
  if (
    bytes[sentinelStart] !== SENTINEL[0] ||
    bytes[sentinelStart + 1] !== SENTINEL[1] ||
    bytes[sentinelStart + 2] !== SENTINEL[2] ||
    bytes[sentinelStart + 3] !== SENTINEL[3]
  ) {
    throw new FwFileError(
      'TRUNCATED_OR_EXTRA',
      'Arquivo .fw corrompido ou truncado.'
    );
  }

  const storedCrc = headerView.getUint32(12, true);
  const computedCrc = computeCrc32([
    bytes.subarray(4, 12),
    bytes.subarray(HEADER_SIZE, HEADER_SIZE + payloadLength),
  ]);
  if (storedCrc !== computedCrc) {
    throw new FwFileError(
      'CHECKSUM_MISMATCH',
      'Falha na verificação de integridade: o arquivo .fw foi corrompido ou adulterado.'
    );
  }

  const reader = new BinaryReader(bytes.subarray(HEADER_SIZE, HEADER_SIZE + payloadLength));
  const audioBlobs = new Map<string, Uint8Array>();

  if (version === FORMAT_VERSION_V1) {
    return { project: decodePayloadV1(reader), audioBlobs };
  }
  return {
    project: decodePayloadV2OrHigher(reader, version, audioBlobs),
    audioBlobs,
  };
}

export function buildFwFilename(title: string): string {
  // Feature 016 (T009): the slug logic moved to SaveFormat.ts so both save
  // formats share it; kept exported (delegating) because legacy tests in
  // tests/unit/fw-format.test.ts call it directly.
  return buildSaveFilename(title, 'fw');
}
