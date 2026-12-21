import { describe, expect, it } from 'vitest';
import {
  FwFileError,
  buildFwFilename,
  computeCrc32,
  decodeFwFile,
  encodeFwFile,
} from '../../src/show/FwFormat';
import { deriveLegacyCueSeed } from '../../src/show/SeededRandom';
import { createDefaultShowProject } from '../../src/show/ShowStore';
import { SHOW_LIMITS, ShowProject } from '../../src/show/ShowTypes';

function makeRichV2Project(): ShowProject {
  const base = createDefaultShowProject('2026-12-20T17:00:00.000Z');
  base.title = 'Réveillon Copacabana 2026';
  base.updatedAt = '2026-12-20T17:15:30.000Z';
  base.durationSec = 95;
  base.settings = {
    waterEnabled: true,
    loopShow: true,
    muted: false,
  };
  base.layers = [
    { id: 'layer-1', name: 'minas-start-show', collapsed: true, visible: false },
    { id: 'layer-2', name: 'peony-start-show', collapsed: false, visible: true },
  ];
  base.tracks = [
    { id: 'track-1', layerId: 'layer-1', name: 'Mina Esquerda' },
    { id: 'track-2', layerId: 'layer-1', name: 'Mina Direita' },
    { id: 'track-3', layerId: 'layer-2', name: 'Peony Principal' },
    { id: 'track-4', layerId: 'layer-2', name: 'Finale Dourado' },
  ];
  base.cues = [
    {
      id: 'cue-1',
      trackId: 'track-1',
      type: 'mine',
      colorPalette: 'copper',
      seed: 1001,
      startTime: 0.5,
      x: 0.25123456789,
      y: 0.78,
      customAscentSec: 0,
      customAfterglowSec: 8.5,
    },
    {
      id: 'cue-2',
      trackId: 'track-2',
      type: 'mine',
      colorPalette: 'custom',
      customColorHex: '#00f5d4',
      seed: 999999,
      startTime: 0.5,
      x: 0.7487654321,
      y: 0.78,
    },
    {
      id: 'cue-3',
      trackId: 'track-3',
      type: 'heart',
      colorPalette: 'strontium',
      seed: 42019,
      startTime: 12.75,
      x: 0.5,
      y: 0.22,
      customAscentSec: 4.2,
      customAfterglowSec: 11.8,
    },
    {
      id: 'cue-4',
      trackId: 'track-4',
      type: 'multibreak',
      colorPalette: 'random',
      seed: 1,
      startTime: 88.25,
      x: 0.42,
      y: 0.18,
    },
  ];
  base.view = {
    playheadSec: 12.5,
    zoomPxPerSec: 96.25,
    snapEnabled: false,
    selectedCueId: 'cue-3',
    timelineHeightPx: 384,
  };
  return base;
}

/** Handcrafts a valid legacy .fw v1 binary buffer to verify full backwards compatibility */
function buildLegacyV1Buffer(): ArrayBuffer {
  const enc = new TextEncoder();
  const chunks: number[] = [];

  const writeU8 = (v: number) => chunks.push(v & 0xff);
  const writeU16 = (v: number) => {
    chunks.push(v & 0xff, (v >>> 8) & 0xff);
  };
  const writeU32 = (v: number) => {
    chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  };
  const writeF64 = (v: number) => {
    const tmp = new ArrayBuffer(8);
    new DataView(tmp).setFloat64(0, v, true);
    chunks.push(...new Uint8Array(tmp));
  };
  const writeStr = (s: string) => {
    const b = enc.encode(s);
    writeU16(b.length);
    chunks.push(...b);
  };

  // v1 Payload: Metadata
  writeStr('Show Legado v1');
  writeStr('2026-01-01T00:00:00.000Z');
  writeStr('2026-01-01T00:05:00.000Z');
  writeF64(45);

  // v1 Flags & View (water=1, loop=0, muted=1, snap=1 -> 0x0d)
  writeU8(0x0d);
  writeF64(3.25);
  writeF64(80);
  writeStr('cue-v1-1');

  // v1 Flat Tracks (2 tracks)
  writeU16(2);
  writeStr('track-a');
  writeStr('Faixa A');
  writeStr('track-b');
  writeStr('Faixa B');

  // v1 Cues (1 cue on track-b, type=1 chrysanthemum, color=1 gold)
  writeU32(1);
  writeStr('cue-v1-1');
  writeU16(1);
  writeU8(1);
  writeU8(1);
  writeF64(2.5);
  writeF64(0.45);
  writeF64(0.28);

  const payload = new Uint8Array(chunks);
  const out = new Uint8Array(16 + payload.length + 4);
  const view = new DataView(out.buffer);

  // Magic "PYFW"
  out.set([0x50, 0x59, 0x46, 0x57], 0);
  view.setUint16(4, 1, true); // version === 1
  view.setUint16(6, 0, true);
  view.setUint32(8, payload.length, true);
  out.set(payload, 16);

  const crc = computeCrc32([out.subarray(4, 12), out.subarray(16, 16 + payload.length)]);
  view.setUint32(12, crc, true);

  // Sentinel "FWEN"
  out.set([0x46, 0x57, 0x45, 0x4e], 16 + payload.length);
  return out.buffer;
}

describe('FwFormat (.fw binary v2 + v1 backwards compatibility)', () => {
  it('encodes v2 with PYFW magic and FWEN sentinel and round-trips bit-for-bit identically', () => {
    const original = makeRichV2Project();
    const buf = encodeFwFile(original);
    const bytes = new Uint8Array(buf);
    const headerView = new DataView(buf);

    expect(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])).toBe('PYFW');
    expect(headerView.getUint16(4, true)).toBe(4);
    const n = bytes.length;
    expect(
      String.fromCharCode(bytes[n - 4], bytes[n - 3], bytes[n - 2], bytes[n - 1])
    ).toBe('FWEN');

    const decoded = decodeFwFile(buf);
    expect(decoded).toEqual(original);
  });

  it('decodes legacy v1 .fw files cleanly into default visible Camada 1', () => {
    const v1Buf = buildLegacyV1Buffer();
    const decoded = decodeFwFile(v1Buf);

    expect(decoded.title).toBe('Show Legado v1');
    expect(decoded.durationSec).toBe(45);
    expect(decoded.settings).toEqual({
      waterEnabled: true,
      loopShow: false,
      muted: true,
    });
    expect(decoded.layers).toEqual([
      { id: 'layer-1', name: 'Camada 1', collapsed: false, visible: true },
    ]);
    expect(decoded.tracks).toEqual([
      { id: 'track-a', layerId: 'layer-1', name: 'Faixa A' },
      { id: 'track-b', layerId: 'layer-1', name: 'Faixa B' },
    ]);
    expect(decoded.cues).toHaveLength(1);
    expect(decoded.cues[0]).toEqual({
      id: 'cue-v1-1',
      trackId: 'track-b',
      type: 'chrysanthemum',
      colorPalette: 'gold',
      seed: deriveLegacyCueSeed('cue-v1-1', 0),
      startTime: 2.5,
      x: 0.45,
      y: 0.28,
    });
    expect(decoded.cues[0].customAscentSec).toBeUndefined();
    expect(decoded.cues[0].customAfterglowSec).toBeUndefined();
    expect(decoded.view).toEqual({
      playheadSec: 3.25,
      zoomPxPerSec: 80,
      snapEnabled: true,
      selectedCueId: 'cue-v1-1',
      timelineHeightPx: SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX,
    });

    // Re-saving upgrades cleanly to v4
    const reEncoded = encodeFwFile(decoded);
    expect(new DataView(reEncoded).getUint16(4, true)).toBe(4);
    expect(decodeFwFile(reEncoded)).toEqual(decoded);
  });

  it('rejects files smaller than header + sentinel', () => {
    const tiny = new ArrayBuffer(10);
    expect(() => decodeFwFile(tiny)).toThrowError(FwFileError);
    try {
      decodeFwFile(tiny);
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_SIZE');
    }
  });

  it('rejects plain text or foreign files with INVALID_MAGIC', () => {
    const txt = new TextEncoder().encode('{"title":"not a binary fw file"}').buffer;
    try {
      decodeFwFile(txt);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(FwFileError);
      expect((err as FwFileError).code).toBe('INVALID_MAGIC');
    }
  });

  it('rejects unsupported version numbers', () => {
    const buf = encodeFwFile(makeRichV2Project());
    const view = new DataView(buf);
    view.setUint16(4, 99, true);
    try {
      decodeFwFile(buf);
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('UNSUPPORTED_VERSION');
    }
  });

  it('rejects truncated files', () => {
    const buf = encodeFwFile(makeRichV2Project());
    const truncated = buf.slice(0, buf.byteLength - 5);
    try {
      decodeFwFile(truncated);
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('TRUNCATED_OR_EXTRA');
    }
  });

  it('detects single-bit corruption in payload via CRC-32 checksum', () => {
    const buf = encodeFwFile(makeRichV2Project());
    const bytes = new Uint8Array(buf);
    bytes[24] ^= 0x01; // Flip 1 bit inside payload
    try {
      decodeFwFile(buf);
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('CHECKSUM_MISMATCH');
    }
  });

  it('round-trips v3 seed, random and custom colors and rejects invalid seed/custom hex', () => {
    const p = makeRichV2Project();
    const decoded = decodeFwFile(encodeFwFile(p));
    expect(decoded.cues.map((c) => c.seed)).toEqual([1001, 999999, 42019, 1]);
    expect(decoded.cues[1].customColorHex).toBe('#00f5d4');
    expect(decoded.cues[3].colorPalette).toBe('random');
    expect(decoded.cues[3].customColorHex).toBeUndefined();

    const badSeed = makeRichV2Project();
    badSeed.cues[0].seed = 0;
    expect(() => encodeFwFile(badSeed)).toThrowError(FwFileError);

    const badHex = makeRichV2Project();
    badHex.cues[1].customColorHex = 'nope';
    expect(() => encodeFwFile(badHex)).toThrowError(FwFileError);
  });

  it('round-trips v4 trajectory and sway fields distinguishing explicit 0 from undefined auto mode and rejecting invalid values', () => {
    const p = makeRichV2Project();
    // Rocket cue-3 with explicit zero angle and zero sway (straight vertical) + fixed launchX
    p.cues[2].launchX = 0.22;
    p.cues[2].launchAngleDeg = 0;
    p.cues[2].swayIntensity = 0;
    // Rocket cue-4 with negative angle and max sway, launchX left automatic (undefined)
    p.cues[3].launchAngleDeg = -48.5;
    p.cues[3].swayIntensity = 1;

    const encoded = encodeFwFile(p);
    expect(new DataView(encoded).getUint16(4, true)).toBe(4);
    const decoded = decodeFwFile(encoded);

    expect(decoded.cues[2].launchX).toBe(0.22);
    expect(decoded.cues[2].launchAngleDeg).toBe(0);
    expect(decoded.cues[2].swayIntensity).toBe(0);

    expect(decoded.cues[3].launchX).toBeUndefined();
    expect(decoded.cues[3].launchAngleDeg).toBe(-48.5);
    expect(decoded.cues[3].swayIntensity).toBe(1);

    // Mine cues remain without ascent trajectory fields
    expect(decoded.cues[0].launchX).toBeUndefined();
    expect(decoded.cues[0].launchAngleDeg).toBeUndefined();
    expect(decoded.cues[0].swayIntensity).toBeUndefined();

    // Rejects ascent trajectory fields on mine
    const badMine = makeRichV2Project();
    badMine.cues[0].swayIntensity = 0.5;
    expect(() => encodeFwFile(badMine)).toThrowError(FwFileError);

    // Rejects out-of-range angle or sway
    const badAngle = makeRichV2Project();
    badAngle.cues[2].launchAngleDeg = 95;
    expect(() => encodeFwFile(badAngle)).toThrowError(FwFileError);

    const badSway = makeRichV2Project();
    badSway.cues[2].swayIntensity = 1.5;
    expect(() => encodeFwFile(badSway)).toThrowError(FwFileError);

    // Backward-compatible decoding of a v3 buffer (same payload without v4 flags)
    const cleanV3Project = makeRichV2Project();
    const v4Clean = encodeFwFile(cleanV3Project);
    const v3Bytes = new Uint8Array(v4Clean.slice(0));
    const v3View = new DataView(v3Bytes.buffer);
    v3View.setUint16(4, 3, true); // rewrite header version to 3
    const payloadLen = v3View.getUint32(8, true);
    const crc = computeCrc32([
      v3Bytes.subarray(4, 12),
      v3Bytes.subarray(16, 16 + payloadLen),
    ]);
    v3View.setUint32(12, crc, true);
    const decodedV3 = decodeFwFile(v3Bytes.buffer);
    expect(decodedV3).toEqual(cleanV3Project);
    expect(decodedV3.cues[2].launchX).toBeUndefined();
    expect(decodedV3.cues[2].launchAngleDeg).toBeUndefined();
    expect(decodedV3.cues[2].swayIntensity).toBeUndefined();
  });

  it('keeps legacy seeds stable across repeated opens', () => {
    const a = decodeFwFile(buildLegacyV1Buffer());
    const b = decodeFwFile(buildLegacyV1Buffer());
    expect(a.cues[0].seed).toBe(b.cues[0].seed);
  });

  it('sanitizes Portuguese show titles into clean .fw filenames', () => {
    expect(buildFwFilename('Réveillon Copacabana 2026!')).toBe(
      'reveillon-copacabana-2026.fw'
    );
    expect(buildFwFilename('   ')).toBe('show-pyrolab.fw');
  });
});
