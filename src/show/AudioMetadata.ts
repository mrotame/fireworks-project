import { AudioFormatId } from './ShowTypes';

/**
 * Feature 016 (T026/R4): pure, dependency-free structural parsers that derive
 * the REAL audio duration offline (Node.js, MCP import path) — never trusting
 * an agent-provided value. Each parser validates container structure and
 * rejects corrupted/truncated/empty input with pt-BR messages following the
 * DECODE_FAILURE_MESSAGE pattern (`src/audio/MusicPlayer.ts`).
 *
 * Consumed ONLY by `src/mcp/` (the web bundle never imports this module, so
 * Vite tree-shakes it away). Precision may diverge from `decodeAudioData` in
 * rare VBR edge cases — acceptable because the value is only initial stash
 * metadata; the browser decode remains authoritative when opening in the UI.
 */

export interface AudioMetadataOk {
  ok: true;
  durationSec: number;
}

export interface AudioMetadataErr {
  ok: false;
  /** pt-BR message ready for toast / MCP error formatting. */
  message: string;
}

export type AudioMetadata = AudioMetadataOk | AudioMetadataErr;

const CORRUPT_MESSAGE =
  'arquivo de áudio corrompido ou em formato não decodificável.';

function err(message: string = CORRUPT_MESSAGE): AudioMetadataErr {
  return { ok: false, message };
}

// ---------------------------------------------------------------------------
// Shared little helpers (no allocations beyond the returned result)
// ---------------------------------------------------------------------------

function u16le(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}

function u32le(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function u32be(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function fourcc(b: Uint8Array, o: number): string {
  return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
}

/** Duration must be a sane positive finite number or the parse failed. */
function okDuration(durationSec: number): AudioMetadata {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return err();
  return { ok: true, durationSec };
}

// ---------------------------------------------------------------------------
// WAV — RIFF/WAVE chunk walk (fmt + data), tolerating odd-size padding chunks
// ---------------------------------------------------------------------------

function parseWav(bytes: Uint8Array): AudioMetadata {
  if (bytes.length < 12) return err();
  if (fourcc(bytes, 0) !== 'RIFF' || fourcc(bytes, 8) !== 'WAVE') return err();

  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let bitsPerSample = 0;
  let dataBytes = -1;
  let sawFmt = false;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = fourcc(bytes, offset);
    const size = u32le(bytes, offset + 4);
    const payload = offset + 8;
    // RIFF pads odd-sized chunks with a single byte.
    const paddedEnd = payload + size + (size & 1);
    if (paddedEnd > bytes.length) return err(); // truncated chunk

    if (id === 'fmt ' && size >= 16) {
      channels = u16le(bytes, payload + 2);
      sampleRate = u32le(bytes, payload + 4);
      byteRate = u32le(bytes, payload + 8);
      bitsPerSample = u16le(bytes, payload + 14);
      sawFmt = true;
    } else if (id === 'data') {
      if (payload + size > bytes.length) return err(); // truncated audio data
      dataBytes = size;
    }

    offset = paddedEnd;
  }

  if (!sawFmt || dataBytes <= 0) return err();
  if (byteRate <= 0) {
    byteRate = (sampleRate * channels * bitsPerSample) / 8;
  }
  if (byteRate <= 0 || sampleRate <= 0) return err();
  return okDuration(dataBytes / byteRate);
}

// ---------------------------------------------------------------------------
// FLAC — fLaC magic + metadata blocks; STREAMINFO packs rate/samples in 64 bits
// ---------------------------------------------------------------------------

function parseFlac(bytes: Uint8Array): AudioMetadata {
  if (bytes.length < 8 || fourcc(bytes, 0) !== 'fLaC') return err();

  let offset = 4;
  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const size = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    const body = offset + 4;
    if (body + size > bytes.length) return err(); // truncated block

    if (blockType === 0) {
      // STREAMINFO: needs ≥18 bytes — min/max block (4) + frame sizes (6) + packed 8.
      if (size < 18) return err();
      const info = body + 10; // skip minBlockSize, maxBlockSize, min/maxFrameSize
      const high = BigInt(u32be(bytes, info));
      const low = BigInt(u32be(bytes, info + 4));
      const packed = (high << 32n) | low;
      const totalSamples = Number(packed & ((1n << 36n) - 1n));
      const sampleRate = Number(packed >> 44n); // top 20 bits
      if (sampleRate <= 0 || totalSamples <= 0) return err();
      return okDuration(totalSamples / sampleRate);
    }

    offset = body + size;
    if (isLast) break;
  }

  return err(); // no STREAMINFO block found
}

// ---------------------------------------------------------------------------
// M4A / AAC — ISO BMFF box tree (moov/mvhd/mdhd v0+v1) with ADTS fallback
// ---------------------------------------------------------------------------

/** ISO base media container types we recurse into while searching for headers. */
const BMFF_CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'udta']);

interface BoxHit {
  payload: number;
  end: number;
}

function findBox(bytes: Uint8Array, start: number, end: number, type: string, depth: number): BoxHit | null {
  if (depth > 8) return null;
  let offset = start;
  while (offset + 8 <= end) {
    const size = u32be(bytes, offset);
    if (size < 8 || offset + size > end) return null; // invalid/truncated box
    const id = fourcc(bytes, offset + 4);
    if (id === type) return { payload: offset + 8, end: offset + size };
    if (BMFF_CONTAINERS.has(id)) {
      const hit = findBox(bytes, offset + 8, offset + size, type, depth + 1);
      if (hit) return hit;
    }
    offset += size;
  }
  return null;
}

/** Reads timescale/duration from an mvhd/mdhd payload honoring version 0/1. */
function mediaHeaderDuration(bytes: Uint8Array, hit: BoxHit): AudioMetadata | null {
  const p = hit.payload;
  if (p + 4 > bytes.length) return null;
  const version = bytes[p];
  if (version === 0) {
    // creation(4) modification(4) timescale(4) duration(4)
    if (p + 20 > bytes.length) return null;
    const timescale = u32be(bytes, p + 12);
    const duration = u32be(bytes, p + 16);
    if (timescale <= 0) return null;
    return okDuration(duration / timescale);
  }
  if (version === 1) {
    // creation(8) modification(8) timescale(4) duration(8)
    if (p + 32 > bytes.length) return null;
    const timescale = u32be(bytes, p + 20);
    const hi = BigInt(u32be(bytes, p + 24));
    const lo = BigInt(u32be(bytes, p + 28));
    const duration = Number((hi << 32n) | lo);
    if (timescale <= 0) return null;
    return okDuration(duration / timescale);
  }
  return null;
}

/** ADTS sampling frequency table (index → Hz). */
const ADTS_SAMPLE_RATES: readonly number[] = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

/** Counts valid ADTS frames (AAC samples per frame = 1024) from raw bytes. */
function parseAdts(bytes: Uint8Array): AudioMetadata | null {
  let frames = 0;
  let sampleRate = 0;
  let i = 0;
  while (i + 7 <= bytes.length) {
    if (bytes[i] !== 0xff || (bytes[i + 1] & 0xf6) !== 0xf0) {
      i += 1;
      continue;
    }
    const freqIndex = (bytes[i + 2] >> 2) & 0x0f;
    if (freqIndex >= ADTS_SAMPLE_RATES.length) {
      i += 1;
      continue;
    }
    // frame_length occupies bits 30..42: byte+3 low 2 bits, byte+4 (8 bits),
    // byte+5 top 3 bits.
    const frameLength =
      ((bytes[i + 3] & 0x03) << 11) | (bytes[i + 4] << 3) | (bytes[i + 5] >> 5);
    if (frameLength < 7 || i + frameLength > bytes.length) {
      i += 1;
      continue;
    }
    if (frames === 0) sampleRate = ADTS_SAMPLE_RATES[freqIndex];
    else if (sampleRate !== ADTS_SAMPLE_RATES[freqIndex]) return null; // mixed rates
    frames += 1;
    i += frameLength;
  }
  if (frames === 0 || sampleRate <= 0) return null;
  return okDuration((frames * 1024) / sampleRate);
}

function parseM4a(bytes: Uint8Array): AudioMetadata {
  if (bytes.length >= 8) {
    const moov = findBox(bytes, 0, bytes.length, 'moov', 0);
    if (moov) {
      const mvhd = findBox(bytes, moov.payload, moov.end, 'mvhd', 1);
      if (mvhd) {
        const duration = mediaHeaderDuration(bytes, mvhd);
        if (duration) return duration;
      }
      const mdhd = findBox(bytes, moov.payload, moov.end, 'mdhd', 1);
      if (mdhd) {
        const duration = mediaHeaderDuration(bytes, mdhd);
        if (duration) return duration;
      }
    }
  }
  // Raw AAC (ADTS) fallback — no BMFF structure at all.
  const adts = parseAdts(bytes);
  if (adts) return adts;
  return err();
}

// ---------------------------------------------------------------------------
// OGG (Vorbis / Opus) — OggS page walk; duration from last granule position
// ---------------------------------------------------------------------------

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset < 0 || offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function parseOgg(bytes: Uint8Array): AudioMetadata {
  // Minimum sane page: 27-byte header + at least one segment-table entry.
  if (bytes.length < 28 || fourcc(bytes, 0) !== 'OggS' || bytes[4] !== 0) return err();

  let sampleRate = 0;
  let preSkip = 0; // Opus identification header only
  let isOpus = false;
  let lastGranule = -1;
  let offset = 0;

  while (
    offset + 27 <= bytes.length &&
    fourcc(bytes, offset) === 'OggS' &&
    bytes[offset + 4] === 0
  ) {
    const granuleLo = u32le(bytes, offset + 6);
    const granuleHi = u32le(bytes, offset + 10);
    const isUnsetGranule = granuleLo === 0xffffffff && granuleHi === 0xffffffff;
    const granule = granuleLo + granuleHi * 4294967296;
    const segmentCount = bytes[offset + 26];
    const tableEnd = offset + 27 + segmentCount;
    if (tableEnd > bytes.length) return err();
    let payloadLength = 0;
    for (let s = 0; s < segmentCount; s += 1) payloadLength += bytes[offset + 27 + s];
    const payloadStart = tableEnd;
    if (payloadStart + payloadLength > bytes.length) return err();

    // Codec identification lives in the first packet of the BOS page.
    if ((bytes[offset + 5] & 0x02) !== 0 && sampleRate === 0 && payloadLength > 0) {
      const p = payloadStart;
      if (bytes[p] === 0x01 && asciiAt(bytes, p + 1, 'vorbis') && payloadStart + 16 <= bytes.length) {
        sampleRate = u32le(bytes, p + 12);
      } else if (asciiAt(bytes, p, 'OpusHead') && payloadStart + 12 <= bytes.length) {
        isOpus = true;
        preSkip = u16le(bytes, p + 10);
        sampleRate = 48000; // Opus playback rate is fixed at 48 kHz
      }
    }

    if (!isUnsetGranule) {
      lastGranule = granule;
    }
    offset = payloadStart + payloadLength;
  }

  if (sampleRate <= 0 || lastGranule < 0) return err();
  const audibleSamples = isOpus ? lastGranule - preSkip : lastGranule;
  return okDuration(audibleSamples / sampleRate);
}

// ---------------------------------------------------------------------------
// MP3 — MPEG frame headers with Xing/Info + VBRI tags and frame-count fallback
// ---------------------------------------------------------------------------

/** MPEG-1 Layer III bitrate table (kbps), index 1..14. */
const MP3_BITRATES_L3_MPEG1: readonly number[] = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];

/** MPEG-2/2.5 Layer III bitrate table (kbps), index 1..14. */
const MP3_BITRATES_L3_MPEG2: readonly number[] = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

interface Mp3FrameInfo {
  frameLength: number;
  sampleRate: number;
  samplesPerFrame: number;
  sideInfoSize: number;
}

function parseMp3FrameHeader(bytes: Uint8Array, offset: number): Mp3FrameInfo | null {
  if (offset + 4 > bytes.length) return null;
  if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) return null;
  const versionBits = (bytes[offset + 1] >> 3) & 0x03; // 11=MPEG1, 10=MPEG2, 00=2.5, 01=reserved
  if (versionBits === 0b01) return null;
  const layerBits = (bytes[offset + 1] >> 1) & 0x03; // 01 = Layer III
  if (layerBits !== 0b01) return null;
  const bitrateIdx = (bytes[offset + 2] >> 4) & 0x0f;
  const freqIdx = (bytes[offset + 2] >> 2) & 0x03; // 11 = invalid
  const paddingBit = (bytes[offset + 2] >> 1) & 0x01;
  if (bitrateIdx === 0 || bitrateIdx === 0x0f || freqIdx === 0b11) return null;

  const isMpeg1 = versionBits === 0b11;
  const table = isMpeg1 ? MP3_BITRATES_L3_MPEG1 : MP3_BITRATES_L3_MPEG2;
  const bitrateKbps = table[bitrateIdx];
  if (bitrateKbps <= 0) return null;

  let sampleRate = [44100, 48000, 32000][freqIdx];
  if (!isMpeg1) sampleRate = freqIdx === 0b11 ? sampleRate : sampleRate / (versionBits === 0b10 ? 2 : 4);

  const samplesPerFrame = isMpeg1 ? 1152 : 576;
  const kSample = isMpeg1 ? 144 : 72;
  const frameLength = Math.floor((kSample * bitrateKbps * 1000) / sampleRate) + paddingBit;

  const mono = (bytes[offset + 3] >> 6) === 0b11;
  const sideInfoSize = isMpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17;
  return { frameLength, sampleRate, samplesPerFrame, sideInfoSize };
}

function parseMp3(bytes: Uint8Array): AudioMetadata {
  if (bytes.length < 4) return err();

  let offset = 0;
  // Skip a leading ID3v2 tag using its synchsafe size (byte 3 is the version,
  // so only the first 3 bytes identify the tag).
  if (asciiAt(bytes, 0, 'ID3')) {
    if (bytes.length < 10) return err();
    const synchsafe =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);
    const tagEnd = 10 + synchsafe;
    if (tagEnd > bytes.length) return err(); // truncated ID3v2
    offset = tagEnd;
  }

  const first = parseMp3FrameHeader(bytes, offset);
  if (!first || first.frameLength <= 4 || offset + first.frameLength > bytes.length) return err();

  // Xing/Info header: right after the side information of the first frame.
  const xingOffset = offset + 4 + first.sideInfoSize;
  if (
    (asciiAt(bytes, xingOffset, 'Xing') || asciiAt(bytes, xingOffset, 'Info')) &&
    xingOffset + 8 <= bytes.length
  ) {
    const flags = u32be(bytes, xingOffset + 4);
    if ((flags & 0x01) !== 0 && xingOffset + 12 <= bytes.length) {
      const frames = u32be(bytes, xingOffset + 8);
      return okDuration((frames * first.samplesPerFrame) / first.sampleRate);
    }
  }

  // VBRI header: always at the fixed frame offset +36 (Fraunhofer).
  const vbriOffset = offset + 36;
  if (asciiAt(bytes, vbriOffset, 'VBRI') && vbriOffset + 18 <= bytes.length) {
    const frames = u32be(bytes, vbriOffset + 14);
    return okDuration((frames * first.samplesPerFrame) / first.sampleRate);
  }

  // Fallback: count ≥3 consecutive valid frames of a consistent stream.
  let count = 0;
  let cursor = offset;
  while (cursor < bytes.length) {
    const frame = parseMp3FrameHeader(bytes, cursor);
    if (!frame || frame.frameLength <= 4) break;
    if (count > 0 && frame.sampleRate !== first.sampleRate) break;
    if (cursor + frame.frameLength > bytes.length) break;
    count += 1;
    cursor += frame.frameLength;
  }
  if (count < 3) return err();
  return okDuration((count * first.samplesPerFrame) / first.sampleRate);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function parseAudioMetadata(
  bytes: Uint8Array,
  format: AudioFormatId
): AudioMetadata {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return err();
  switch (format) {
    case 'wav':
      return parseWav(bytes);
    case 'flac':
      return parseFlac(bytes);
    case 'm4a':
      return parseM4a(bytes);
    case 'ogg':
      return parseOgg(bytes);
    case 'mp3':
      return parseMp3(bytes);
    default:
      return err();
  }
}