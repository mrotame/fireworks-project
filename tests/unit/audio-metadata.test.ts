import { describe, expect, it } from 'vitest';
import { parseAudioMetadata } from '../../src/show/AudioMetadata';

/**
 * Feature 016 (T022/R4): structural offline parsers for `parseAudioMetadata`
 * with SYNTHETIC buffers per format — no external audio assets. Each builder
 * below produces the minimum realistic container bytes so the parser proves it
 * reads real structure (chunk sizes, granule positions, synchsafe IDs, box
 * trees), not magic strings only. Corrupted/truncated/empty inputs must fail
 * with a pt-BR message following DECODE_FAILURE_MESSAGE (`src/audio/…`).
 */

// ---------------------------------------------------------------------------
// Byte helpers
// ---------------------------------------------------------------------------

const ascii = (s: string): Uint8Array => new TextEncoder().encode(s);

function cat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16le(v: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v, true);
  return b;
}

function u32le(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
}

function u16be(v: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v, false);
  return b;
}

function u32be(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, false);
  return b;
}

/** Packs a list of bit values (0/1) into bytes, MSB first. */
function bitsToBytes(bits: number[]): Uint8Array {
  const padded = [...bits];
  while (padded.length % 8 !== 0) padded.push(0);
  const out = new Uint8Array(padded.length / 8);
  for (let i = 0; i < padded.length; i += 1) {
    out[i >> 3] |= padded[i] << (7 - (i & 7));
  }
  return out;
}

// ---------------------------------------------------------------------------
// WAV builder — RIFF/WAVE with fmt + data, optional odd-sized JUNK before fmt
// ---------------------------------------------------------------------------

function riffChunk(id: string, payload: Uint8Array): Uint8Array {
  const pad = payload.length % 2 === 1 ? new Uint8Array(1) : new Uint8Array(0);
  return cat(ascii(id), u32le(payload.length), payload, pad);
}

function buildWav(opts: {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataBytes: number;
  junkBytes?: number;
}): Uint8Array {
  const byteRate = (opts.sampleRate * opts.channels * opts.bitsPerSample) / 8;
  const fmtPayload = cat(
    u16le(1), // PCM
    u16le(opts.channels),
    u32le(opts.sampleRate),
    u32le(byteRate),
    u16le((opts.channels * opts.bitsPerSample) / 8),
    u16le(opts.bitsPerSample)
  );
  const junk =
    opts.junkBytes && opts.junkBytes > 0
      ? riffChunk('JUNK', new Uint8Array(opts.junkBytes))
      : new Uint8Array(0);
  const dataChunk = riffChunk('data', new Uint8Array(opts.dataBytes));
  const body = cat(riffChunk('fmt ', fmtPayload), junk, dataChunk);
  return cat(ascii('RIFF'), u32le(4 + body.length), ascii('WAVE'), body);
}

// ---------------------------------------------------------------------------
// FLAC builder — fLaC magic + one STREAMINFO block (36-bit total samples)
// ---------------------------------------------------------------------------

function buildFlac(opts: {
  sampleRate: number;
  channels?: number;
  bitsPerSample?: number;
  totalSamples: number;
}): Uint8Array {
  const channels = opts.channels ?? 2;
  const bitsPerSample = opts.bitsPerSample ?? 16;
  const info = new Uint8Array(34);
  const dv = new DataView(info.buffer);
  dv.setUint16(0, 4096); // min block size
  dv.setUint16(2, 4096); // max block size
  // offsets 4..9: min/max frame size (24-bit BE) — left zero on purpose.
  const packed =
    (BigInt(opts.sampleRate) << 44n) |
    (BigInt(channels - 1) << 41n) |
    (BigInt(bitsPerSample - 1) << 36n) |
    BigInt(opts.totalSamples);
  for (let i = 0; i < 8; i += 1) {
    info[10 + i] = Number((packed >> BigInt(56 - 8 * i)) & 0xffn);
  }
  // Block header: last-block flag + type 0 (STREAMINFO) + 24-bit BE length.
  const header = new Uint8Array(4);
  header[0] = 0x80 | 0x00;
  header[1] = (34 >> 16) & 0xff;
  header[2] = (34 >> 8) & 0xff;
  header[3] = 34 & 0xff;
  return cat(ascii('fLaC'), header, info);
}

// ---------------------------------------------------------------------------
// ISO BMFF (M4A/AAC) builders — boxes with versioned mvhd/mdhd
// ---------------------------------------------------------------------------

function bmffBox(id: string, payload: Uint8Array): Uint8Array {
  // ISO BMFF: box size FIRST (4 bytes BE), then the 4-char type.
  return cat(u32be(payload.length + 8), ascii(id), payload);
}

function buildMvhd(version: 0 | 1, timescale: number, duration: number): Uint8Array {
  if (version === 0) {
    return cat(
      new Uint8Array([0, 0, 0, 0]), // version + flags
      u32be(0), // creation time
      u32be(0), // modification time
      u32be(timescale),
      u32be(duration)
    );
  }
  const hi = Math.floor(duration / 2 ** 32);
  const lo = duration % 2 ** 32;
  return cat(
    new Uint8Array([1, 0, 0, 0]), // version 1 + flags
    u32be(hi), // creation time (64-bit, high word first)
    u32be(lo),
    u32be(0), // modification time (64-bit low half is zero)
    u32be(0),
    u32be(timescale),
    u32be(hi), // duration (64-bit)
    u32be(lo)
  );
}

function buildMdhd(version: 0 | 1, timescale: number, duration: number): Uint8Array {
  if (version === 0) {
    return cat(
      new Uint8Array([0, 0, 0, 0]),
      u32be(0),
      u32be(0),
      u32be(timescale),
      u32be(duration)
    );
  }
  const hi = Math.floor(duration / 2 ** 32);
  const lo = duration % 2 ** 32;
  return cat(
    new Uint8Array([1, 0, 0, 0]),
    u32be(hi),
    u32be(lo),
    u32be(0),
    u32be(0),
    u32be(timescale),
    u32be(hi),
    u32be(lo)
  );
}

function buildM4a(opts: {
  moovAtEnd?: boolean;
  mvhdVersion?: 0 | 1;
  timescale?: number;
  duration?: number;
  mdhdOnly?: boolean;
}): Uint8Array {
  const ftyp = bmffBox('ftyp', cat(ascii('M4A '), ascii('m4a '), u32be(0)));
  const mdhd = bmffBox(
    'mdhd',
    buildMdhd(opts.mvhdVersion ?? 0, opts.timescale ?? 44100, opts.duration ?? 44100 * 2)
  );
  const trakWithMdhd = bmffBox('trak', bmffBox('mdia', mdhd));
  const moovBody = opts.mdhdOnly ? trakWithMdhd : cat(bmffBox('mvhd', buildMvhd(opts.mvhdVersion ?? 0, opts.timescale ?? 1000, opts.duration ?? 5000)), trakWithMdhd);
  const moov = bmffBox('moov', moovBody);
  const mdat = bmffBox('mdat', new Uint8Array(64));
  return opts.moovAtEnd ? cat(ftyp, mdat, moov) : cat(ftyp, moov, mdat);
}

// ---------------------------------------------------------------------------
// ADTS (raw AAC) builder — frames with AAC-LC profile @ 44100 Hz
// ---------------------------------------------------------------------------

const ADTS_FREQ_INDEX = 4; // 44100 Hz

function buildAdtsFrame(payloadBytes: number): Uint8Array {
  const frameLength = 7 + payloadBytes; // protection_absent=1 → no CRC bytes
  const bits: number[] = [
    1, 1, 1, 1, 1, 1, 1, 1, // syncword high
    1, 1, 1, 1, // syncword low (12 bits total)
    0, // ID: MPEG-4
    0, 0, // layer: LSP
    1, // protection_absent: no CRC
    0, 1, // profile: AAC LC (1)
    ...[(ADTS_FREQ_INDEX >> 3) & 1, (ADTS_FREQ_INDEX >> 2) & 1, (ADTS_FREQ_INDEX >> 1) & 1, ADTS_FREQ_INDEX & 1], // freq index (4 bits)
    0, // private
    0, 0, 1, // channel configuration: 1 (mono)
    0, // original/copying
    0, // home
    0, 0, // copyright_id_aac + copyright_start (2 bits — keep frame_length aligned to bit 30)
    ...[
      (frameLength >> 12) & 1,
      (frameLength >> 11) & 1,
      (frameLength >> 10) & 1,
      (frameLength >> 9) & 1,
      (frameLength >> 8) & 1,
      (frameLength >> 7) & 1,
      (frameLength >> 6) & 1,
      (frameLength >> 5) & 1,
      (frameLength >> 4) & 1,
      (frameLength >> 3) & 1,
      (frameLength >> 2) & 1,
      (frameLength >> 1) & 1,
      frameLength & 1,
    ], // aac_frame_length: 13 bits
    ...new Array(11).fill(0), // adts_buffer_fullness: 11 bits (VBR-ish placeholder)
    0, 0, // number_of_frames: 2 bits (unknown)
  ];
  const header = bitsToBytes(bits);
  return cat(header, new Uint8Array(payloadBytes));
}

function buildAdts(frames: number, payloadBytes = 32): Uint8Array {
  const frame = buildAdtsFrame(payloadBytes);
  const parts: Uint8Array[] = [];
  for (let i = 0; i < frames; i += 1) parts.push(frame);
  return cat(...parts);
}

// ---------------------------------------------------------------------------
// OGG builders — OggS pages (Vorbis identification header + last-page granule)
// ---------------------------------------------------------------------------

function u64le(v: number): Uint8Array {
  return cat(u32le(v % 2 ** 32), u32le(Math.floor(v / 2 ** 32)));
}

/** Builds one Ogg page; packets are chunked into ≤255-byte segments. */
function oggPage(opts: {
  htype: number;
  granule: number;
  serial?: number;
  seq?: number;
  packets: Uint8Array[];
}): Uint8Array {
  const segments: number[] = [];
  for (const packet of opts.packets) {
    let remaining = packet.length;
    while (remaining >= 255) {
      segments.push(255);
      remaining -= 255;
    }
    segments.push(remaining);
  }
  const segmentTable = Uint8Array.from(segments);
  const payload = cat(...opts.packets);
  const header = cat(
    ascii('OggS'),
    new Uint8Array([0]), // version
    new Uint8Array([opts.htype & 0xff]),
    u64le(opts.granule),
    u32le(opts.serial ?? 1),
    u32le(opts.seq ?? 0),
    u32le(0), // CRC — structural parse, ignored by the parser under test
    new Uint8Array([segmentTable.length]),
    segmentTable
  );
  return cat(header, payload);
}

/** Vorbis identification header packet (0x01 'vorbis' … sampleRate u32 LE). */
function vorbisIdHeader(sampleRate: number, channels = 2): Uint8Array {
  return cat(
    new Uint8Array([0x01]),
    ascii('vorbis'),
    u32le(0), // stream structure version
    new Uint8Array([channels]),
    u32le(sampleRate),
    u32le(0), // bitrate maximum
    u32le(128000), // bitrate nominal
    u32le(0), // bitrate minimum
    new Uint8Array([0x08, 0x01]) // blocksize + framing
  );
}

/** OpusHead identification packet (pre-skip is subtracted at 48 kHz). */
function opusIdHeader(preSkip: number, channels = 2): Uint8Array {
  return cat(
    ascii('OpusHead'),
    new Uint8Array([1]), // version
    new Uint8Array([channels]),
    u16le(preSkip),
    u32le(48000), // input sample rate (playback is always 48 kHz)
    u16le(0), // output gain
    new Uint8Array([0]) // mapping family
  );
}

// ---------------------------------------------------------------------------
// MP3 builders — MPEG-1 Layer III frame headers + Xing/VBRI/ID3v2 tags
// ---------------------------------------------------------------------------

/** MPEG-1 Layer III @ 128 kbps / 48 kHz: 384-byte frames (1152 samples). */
const MP3_FRAME_LEN = 384;

function mpegFrameHeader(stereo: boolean): Uint8Array {
  // byte1: sync(3) version=11 (MPEG-1) layer=01 (III) protection=1 (no CRC)
  const b1 = 0xe0 | (0b11 << 3) | (0b01 << 1) | 1; // 0xFB
  // byte2: bitrate idx 9 (128 kbps) << 4 | freq idx 1 (48 kHz) << 2
  const b2 = (0b1001 << 4) | (0b01 << 2); // 0x94
  // byte3: channel mode (00 stereo / 11 mono) << 6
  const b3 = stereo ? 0b00_000000 : 0b11_000000;
  return new Uint8Array([0xff, b1, b2, b3]);
}

/** MPEG-1 stereo side information is 32 bytes → Xing tag sits at frame+36. */
function xingTag(frames: number): Uint8Array {
  // 'Xing' + flags(bit0=frames) + frames u32 BE, padded to the frame body.
  const tag = cat(
    ascii('Xing'),
    u32be(0x01),
    u32be(frames)
  );
  // Frame = 4 header + 32 side info + tag ⇒ pad fills the rest of 384 B.
  const padding = new Uint8Array(Math.max(0, MP3_FRAME_LEN - 4 - 32 - tag.length));
  return cat(tag, padding);
}

/** VBRI header at the FIXED frame offset +36 (Fraunhofer), big-endian. */
function vbriTag(frames: number): Uint8Array {
  const tag = cat(
    ascii('VBRI'),
    u16be(1), // version
    u16be(0), // encoder delay
    u16be(0), // quality
    u32be(MP3_FRAME_LEN * (frames + 1)), // stream bytes (incl. header frame)
    u32be(frames), // frame count
    u16be(0), // TOC entries
    u16be(0), // scale
    u16be(1), // entry size
    u16be(0) // frames per entry
  );
  const padding = new Uint8Array(Math.max(0, MP3_FRAME_LEN - 4 - 32 - tag.length));
  return cat(tag, padding);
}

/** ID3v2.4 tag with synchsafe size wrapping `tagBytes` zero bytes. */
function id3v2Prefix(tagBytes: number): Uint8Array {
  const synchsafe = [
    (tagBytes >> 21) & 0x7f,
    (tagBytes >> 14) & 0x7f,
    (tagBytes >> 7) & 0x7f,
    tagBytes & 0x7f,
  ];
  return cat(ascii('ID3'), new Uint8Array([4, 0, 0]), Uint8Array.from(synchsafe), new Uint8Array(tagBytes));
}

/** Mono MPEG-1 L3 frame (17-byte side info) at 128 kbps / 48 kHz. */
function mp3MonoFrame(): Uint8Array {
  const b1 = 0xe0 | (0b11 << 3) | (0b01 << 1) | 1;
  const b2 = (0b1001 << 4) | (0b01 << 2);
  const b3 = 0b11_000000; // mono
  const sideInfoAndBody = new Uint8Array(MP3_FRAME_LEN - 4);
  return cat(new Uint8Array([0xff, b1, b2, b3]), sideInfoAndBody);
}

// ---------------------------------------------------------------------------
// OGG (Vorbis + Opus)
// ---------------------------------------------------------------------------

describe('parseAudioMetadata — OGG', () => {
  it('reads Vorbis duration from identification header rate + last-page granule', () => {
    // 48 kHz; final page granule = 96000 samples ⇒ exactly 2.0 s.
    const ogg = cat(
      oggPage({ htype: 0x02, granule: 0, seq: 0, packets: [vorbisIdHeader(48000)] }),
      oggPage({ htype: 0x04, granule: 96000, seq: 1, packets: [new Uint8Array(4)] })
    );
    const result = parseAudioMetadata(ogg, 'ogg');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBe(2);
  });

  it('handles a 44.1 kHz stream and large granule positions', () => {
    const sampleRate = 44100;
    const seconds = 600; // 10 minutes — granule beyond 2^32 not required, but > 25 bits
    const granule = sampleRate * seconds;
    const ogg = cat(
      oggPage({ htype: 0x02, granule: 0, seq: 0, packets: [vorbisIdHeader(sampleRate)] }),
      oggPage({ htype: 0x00, granule, seq: 1, packets: [new Uint8Array(6)] })
    );
    const result = parseAudioMetadata(ogg, 'ogg');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(seconds, 3);
  });

  it('subtracts Opus pre-skip at the fixed 48 kHz playback rate', () => {
    // Granule counts decoded samples INCLUDING pre-skip: granule = 48000 + 312
    // ⇒ (granule - preSkip) / 48000 = exactly 1.0 s of audible audio.
    const ogg = cat(
      oggPage({ htype: 0x02, granule: 0, seq: 0, packets: [opusIdHeader(312)] }),
      oggPage({ htype: 0x04, granule: 48312, seq: 1, packets: [new Uint8Array(2)] })
    );
    const result = parseAudioMetadata(ogg, 'ogg');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(1, 6);
  });

  it('rejects garbage, empty input and streams without granule', () => {
    expectErr(parseAudioMetadata(new Uint8Array(0), 'ogg'));
    expectErr(parseAudioMetadata(ascii('OggS garbage without structure'), 'ogg'));
    // Identification page only — no final granule to derive duration from.
    const headerOnly = oggPage({ htype: 0x02, granule: 0, seq: 0, packets: [vorbisIdHeader(48000)] });
    expectErr(parseAudioMetadata(headerOnly, 'ogg'));
  });
});

// ---------------------------------------------------------------------------
// MP3 (Xing/VBRI with and without ID3v2; frame-count fallback)
// ---------------------------------------------------------------------------

describe('parseAudioMetadata — MP3', () => {
  it('reads Xing frame count with an ID3v2 prefix (exact duration)', () => {
    // MPEG-1 L3 @ 48 kHz: 384-byte frames, 1152 samples each.
    const frames = 96; // 96 * 1152 / 48000 = 2.304 s
    const id3 = id3v2Prefix(64);
    const firstFrame = cat(mpegFrameHeader(true), new Uint8Array(32), xingTag(frames));
    expect(firstFrame.length).toBe(MP3_FRAME_LEN);
    const mp3 = cat(id3, firstFrame, mp3MonoFrame(), mp3MonoFrame());
    const result = parseAudioMetadata(mp3, 'mp3');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo((frames * 1152) / 48000, 6);
  });

  it('reads the VBRI header at its fixed +36 offset (big-endian)', () => {
    const frames = 200; // 200 * 1152 / 48000 = 4.8 s
    const firstFrame = cat(mpegFrameHeader(true), new Uint8Array(32), vbriTag(frames));
    expect(firstFrame.length).toBe(MP3_FRAME_LEN);
    const mp3 = cat(firstFrame, mp3MonoFrame(), mp3MonoFrame());
    const result = parseAudioMetadata(mp3, 'mp3');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo((frames * 1152) / 48000, 6);
  });

  it('falls back to counting ≥3 consecutive valid frames without Xing/VBRI', () => {
    const frames = [mp3MonoFrame(), mp3MonoFrame(), mp3MonoFrame(), mp3MonoFrame()];
    const mp3 = cat(...frames);
    const result = parseAudioMetadata(mp3, 'mp3');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo((4 * 1152) / 48000, 6);
  });

  it('rejects fewer than 3 consecutive frames and garbage', () => {
    expectErr(parseAudioMetadata(new Uint8Array(0), 'mp3'));
    // Only two valid frames — below the ≥3 threshold.
    const short = cat(mp3MonoFrame(), mp3MonoFrame());
    expectErr(parseAudioMetadata(short, 'mp3'));
    // ID3v2 with synchsafe size claiming more bytes than exist (truncated).
    const truncated = cat(id3v2Prefix(500), new Uint8Array(40));
    expectErr(parseAudioMetadata(truncated, 'mp3'));
    expectErr(parseAudioMetadata(ascii('this is definitely not an mp3'), 'mp3'));
  });
});

// ---------------------------------------------------------------------------
// Shared failure assertions
// ---------------------------------------------------------------------------

function expectErr(result: ReturnType<typeof parseAudioMetadata>): void {
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(typeof result.message).toBe('string');
    expect(result.message.trim().length).toBeGreaterThan(0);
    // pt-BR pattern shared with DECODE_FAILURE_MESSAGE semantics.
    expect(result.message).toMatch(/corrompid|inválid|decodific|amostras|estrutura/i);
  }
}

// ---------------------------------------------------------------------------
// WAV
// ---------------------------------------------------------------------------

describe('parseAudioMetadata — WAV', () => {
  it('computes the exact duration from fmt byteRate and data size', () => {
    // 8000 Hz mono 16-bit → byteRate 16000; 32000 bytes = 2.0 s exactly.
    const wav = buildWav({ sampleRate: 8000, channels: 1, bitsPerSample: 16, dataBytes: 32000 });
    const result = parseAudioMetadata(wav, 'wav');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBe(2);
  });

  it('handles stereo 44.1 kHz 16-bit and odd-sized JUNK padding before fmt', () => {
    // 44100 Hz stereo 16-bit → byteRate 176400; 88200 bytes = 0.5 s.
    const wav = buildWav({
      sampleRate: 44100,
      channels: 2,
      bitsPerSample: 16,
      dataBytes: 88200,
      junkBytes: 7, // odd → RIFF pads it; parser must skip chunk + pad byte
    });
    const result = parseAudioMetadata(wav, 'wav');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(0.5, 6);
  });

  it('rejects empty, truncated and non-RIFF inputs', () => {
    expectErr(parseAudioMetadata(new Uint8Array(0), 'wav'));
    const full = buildWav({ sampleRate: 8000, channels: 1, bitsPerSample: 16, dataBytes: 3200 });
    expectErr(parseAudioMetadata(full.slice(0, full.length - 40), 'wav')); // data truncated
    expectErr(parseAudioMetadata(ascii('not a wav file at all'), 'wav'));
  });
});

// ---------------------------------------------------------------------------
// FLAC
// ---------------------------------------------------------------------------

describe('parseAudioMetadata — FLAC', () => {
  it('reads 36-bit totalSamples/sampleRate from STREAMINFO (exact)', () => {
    // 44100 Hz, 132300 samples = 3.0 s exactly.
    const flac = buildFlac({ sampleRate: 44100, totalSamples: 132300 });
    const result = parseAudioMetadata(flac, 'flac');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBe(3);
  });

  it('handles sample counts beyond 2^32 without float drift', () => {
    // 48000 Hz, 5 * 2^32 samples ≈ 447392.426666… s — BigInt arithmetic path.
    const total = 5 * 2 ** 32 + 12345;
    const flac = buildFlac({ sampleRate: 48000, channels: 1, bitsPerSample: 24, totalSamples: total });
    const result = parseAudioMetadata(flac, 'flac');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(total / 48000, 3);
  });

  it('rejects garbage and truncated STREAMINFO', () => {
    expectErr(parseAudioMetadata(new Uint8Array(0), 'flac'));
    const full = buildFlac({ sampleRate: 44100, totalSamples: 44100 });
    expectErr(parseAudioMetadata(full.slice(0, 12), 'flac')); // STREAMINFO cut
    expectErr(parseAudioMetadata(ascii('ID3\x04\x00\x00\x00\x00\x00'), 'flac'));
  });
});

// ---------------------------------------------------------------------------
// M4A / AAC (BMFF boxes + ADTS)
// ---------------------------------------------------------------------------

describe('parseAudioMetadata — M4A/AAC', () => {
  it('reads mvhd v0 timescale/duration (moov before mdat)', () => {
    const m4a = buildM4a({ timescale: 1000, duration: 5000 });
    const result = parseAudioMetadata(m4a, 'm4a');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(5, 6);
  });

  it('supports non-faststart layout (moov at end of file)', () => {
    const m4a = buildM4a({ moovAtEnd: true, timescale: 48000, duration: 48000 * 7 });
    const result = parseAudioMetadata(m4a, 'm4a');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(7, 6);
  });

  it('supports mvhd version 1 (64-bit duration)', () => {
    const duration = 2 ** 33 + 1000; // exceeds 32-bit — exercises hi/lo words
    const m4a = buildM4a({ mvhdVersion: 1, timescale: 1000, duration });
    const result = parseAudioMetadata(m4a, 'm4a');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(duration / 1000, 3);
  });

  it('falls back to mdhd inside trak when mvhd is absent', () => {
    const m4a = buildM4a({ mdhdOnly: true, timescale: 44100, duration: 44100 * 2 });
    const result = parseAudioMetadata(m4a, 'm4a');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(2, 6);
  });

  it('counts ADTS frames at the sampled frequency index', () => {
    // 3 frames × 1024 samples @ 44100 Hz.
    const adts = buildAdts(3);
    const result = parseAudioMetadata(adts, 'm4a');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo((3 * 1024) / 44100, 6);
  });

  it('rejects empty and structureless inputs', () => {
    expectErr(parseAudioMetadata(new Uint8Array(0), 'm4a'));
    expectErr(parseAudioMetadata(ascii('RIFF....WAVEfmt '), 'm4a'));
    // ftyp present but no moov/mdhd/ADTS anywhere.
    const ftypOnly = bmffBox('ftyp', cat(ascii('M4A '), ascii('m4a '), u32be(0)));
    expectErr(parseAudioMetadata(ftypOnly, 'm4a'));
  });

  it('does not read past moov boundary when searching for mvhd/mdhd', () => {
    // moov contains no mvhd/mdhd, and is immediately followed by a decoy mvhd
    // box outside moov (within the old +8 overshoot window).
    const moov = bmffBox('moov', bmffBox('free', new Uint8Array(4)));
    const decoyMvhd = bmffBox('mvhd', cat(new Uint8Array(12), u32be(1000), u32be(9000)));
    const m4a = cat(moov, decoyMvhd);
    expectErr(parseAudioMetadata(m4a, 'm4a'));
  });

  it('ignores trailing OGG pages with unset granule (-1 / 0xFFFFFFFFFFFFFFFF)', () => {
    const bos = oggPage({ htype: 0x02, granule: 0, seq: 0, packets: [vorbisIdHeader(48000)] });
    const audio = oggPage({ htype: 0x00, granule: 48000 * 3, seq: 1, packets: [new Uint8Array(16)] });
    const unset = oggPage({ htype: 0x01, granule: 0, seq: 2, packets: [new Uint8Array(8)] });
    // Overwrite the 8-byte granule field (offset 6..13) on the trailing page with -1.
    unset.fill(0xff, 6, 14);
    const result = parseAudioMetadata(cat(bos, audio, unset), 'ogg');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.durationSec).toBeCloseTo(3, 6);
  });

  it('rejects truncated MP3 Xing tag cleanly instead of reading out of bounds', () => {
    const mono = mp3MonoFrame(); // MPEG-1 L3 mono (17-byte side info)
    const truncated = mono.slice(0, 4 + 17 + 6); // cut right after "Xing" + 2 bytes
    truncated.set(ascii('Xing'), 4 + 17);
    expectErr(parseAudioMetadata(truncated, 'mp3'));
  });
});