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
  size: number;
}

function findBox(bytes: Uint8Array, start: number, end: number, type: string, depth: number): BoxHit | null {
  if (depth > 8) return null;
  let offset = start;
  while (offset + 8 <= end) {
    const size = u32be(bytes, offset);
    if (size < 8 || offset + size > end) return null; // invalid/truncated box
    const id = fourcc(bytes, offset + 4);
    if (id === type) return { payload: offset + 8, size };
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
      const mvhd = findBox(bytes, moov.payload, moov.payload + moov.size, 'mvhd', 1);
      if (mvhd) {
        const duration = mediaHeaderDuration(bytes, mvhd);
        if (duration) return duration;
      }
      const mdhd = findBox(bytes, moov.payload, moov.payload + moov.size, 'mdhd', 1);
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
// OGG (Vorbis/Opus) and MP3 — parsers land in T026b
// ---------------------------------------------------------------------------

function notYetImplemented(format: string): AudioMetadataErr {
  return err(
    `análise offline de ${format.toUpperCase()} ainda não está disponível nesta etapa do build.`
  );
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
      return notYetImplemented('ogg');
    case 'mp3':
      return notYetImplemented('mp3');
    default:
      return err();
  }
}