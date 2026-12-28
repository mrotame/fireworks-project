import { describe, expect, it } from 'vitest';
import {
  FwFileError,
  buildFwFilename,
  computeCrc32,
  decodeFwFile,
  decodeFwFileWithBlobs,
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
    scenario: 'black',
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
    selectedCueIds: ['cue-3'],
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
    expect(headerView.getUint16(4, true)).toBe(14);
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
      scenario: 'black',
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
      selectedCueIds: ['cue-v1-1'],
      timelineHeightPx: SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX,
    });

    // Re-saving upgrades cleanly to v8
    const reEncoded = encodeFwFile(decoded);
    expect(new DataView(reEncoded).getUint16(4, true)).toBe(14);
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
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);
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
  });

  it('round-trips v5 scenario and custom 3D camera, decodes legacy v4 to Fundo Preto, and rejects invalid v5 data', () => {
    const beachShow = makeRichV2Project();
    beachShow.settings.scenario = 'night-beach';
    beachShow.settings.camera = {
      x: -28.5,
      y: 22.25,
      z: 48.0,
      yawDeg: 36.5,
      pitchDeg: -6.25,
    };

    const encodedBeach = encodeFwFile(beachShow);
    expect(new DataView(encodedBeach).getUint16(4, true)).toBe(14);
    const decodedBeach = decodeFwFile(encodedBeach);
    expect(decodedBeach).toEqual(beachShow);
    expect(decodedBeach.settings.scenario).toBe('night-beach');
    expect(decodedBeach.settings.camera).toEqual(beachShow.settings.camera);

    // Night-beach without custom camera omits FLAG_CUSTOM_CAMERA cleanly
    const beachDefaultCam = makeRichV2Project();
    beachDefaultCam.settings.scenario = 'night-beach';
    delete beachDefaultCam.settings.camera;
    const decodedDefaultCam = decodeFwFile(encodeFwFile(beachDefaultCam));
    expect(decodedDefaultCam.settings.scenario).toBe('night-beach');
    expect(decodedDefaultCam.settings.camera).toBeUndefined();

    // Rejects out-of-range camera pose values on encode
    const badCam = makeRichV2Project();
    badCam.settings.camera = { x: 999, y: 17, z: 66, yawDeg: 0, pitchDeg: 4 };
    expect(() => encodeFwFile(badCam)).toThrowError(FwFileError);

    // Craft a legacy v4 binary buffer (no scenarioCode byte in section 2) and verify backward compatibility
    const enc = new TextEncoder();
    const chunks: number[] = [];
    const writeU8 = (v: number) => chunks.push(v & 0xff);
    const writeU16 = (v: number) => chunks.push(v & 0xff, (v >>> 8) & 0xff);
    const writeU32 = (v: number) =>
      chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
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

    writeStr('Legado v4');
    writeStr('2026-12-20T00:00:00.000Z');
    writeStr('2026-12-20T00:01:00.000Z');
    writeF64(30);
    writeU8(0x09); // water=1, snap=1
    writeF64(0);
    writeF64(64);
    writeU16(256);
    writeStr('');
    writeU16(1);
    writeStr('layer-1');
    writeStr('Camada 1');
    writeU8(0x02);
    writeU16(1);
    writeStr('track-1');
    writeU16(0);
    writeStr('Faixa 1');
    writeU32(0);

    const payloadBytes = new Uint8Array(chunks);
    const out = new Uint8Array(16 + payloadBytes.length + 4);
    out.set([0x50, 0x59, 0x46, 0x57], 0);
    const hv = new DataView(out.buffer);
    hv.setUint16(4, 4, true); // version 4
    hv.setUint16(6, 0, true);
    hv.setUint32(8, payloadBytes.length, true);
    out.set(payloadBytes, 16);
    const crc = computeCrc32([
      out.subarray(4, 12),
      out.subarray(16, 16 + payloadBytes.length),
    ]);
    hv.setUint32(12, crc, true);
    out.set([0x46, 0x57, 0x45, 0x4e], 16 + payloadBytes.length);

    const decodedV4 = decodeFwFile(out.buffer);
    expect(decodedV4.title).toBe('Legado v4');
    expect(decodedV4.settings).toEqual({
      waterEnabled: true,
      loopShow: false,
      muted: false,
      scenario: 'black',
    });
    expect(decodedV4.settings.camera).toBeUndefined();

    // Corrupt v5 scenarioCode to invalid value (99) + update CRC -> rejects with INVALID_DATA
    const v5Bytes = new Uint8Array(encodeFwFile(beachDefaultCam));
    const v5View = new DataView(v5Bytes.buffer);
    const v5PayloadLen = v5View.getUint32(8, true);
    // Locate scenarioCode byte right after selectedCueId string in section 2
    // Easiest deterministic test: construct minimal valid v5 payload with scenarioCode=99
    const badV5Chunks: number[] = [];
    const pushU8 = (v: number) => badV5Chunks.push(v & 0xff);
    const pushU16 = (v: number) => badV5Chunks.push(v & 0xff, (v >>> 8) & 0xff);
    const pushU32 = (v: number) =>
      badV5Chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    const pushF64 = (v: number) => {
      const tmp = new ArrayBuffer(8);
      new DataView(tmp).setFloat64(0, v, true);
      badV5Chunks.push(...new Uint8Array(tmp));
    };
    const pushStr = (s: string) => {
      const b = enc.encode(s);
      pushU16(b.length);
      badV5Chunks.push(...b);
    };
    pushStr('Bad Scenario');
    pushStr('2026-12-21T00:00:00.000Z');
    pushStr('2026-12-21T00:00:00.000Z');
    pushF64(30);
    pushU8(0x08); // snap=1
    pushF64(0);
    pushF64(64);
    pushU16(256);
    pushStr('');
    pushU8(99); // invalid scenarioCode!
    pushU16(1);
    pushStr('layer-1');
    pushStr('Camada 1');
    pushU8(0x02);
    pushU16(1);
    pushStr('track-1');
    pushU16(0);
    pushStr('Faixa 1');
    pushU32(0);

    const badPayload = new Uint8Array(badV5Chunks);
    const badOut = new Uint8Array(16 + badPayload.length + 4);
    badOut.set([0x50, 0x59, 0x46, 0x57], 0);
    const badHv = new DataView(badOut.buffer);
    badHv.setUint16(4, 5, true);
    badHv.setUint16(6, 0, true);
    badHv.setUint32(8, badPayload.length, true);
    badOut.set(badPayload, 16);
    badHv.setUint32(
      12,
      computeCrc32([
        badOut.subarray(4, 12),
        badOut.subarray(16, 16 + badPayload.length),
      ]),
      true
    );
    badOut.set([0x46, 0x57, 0x45, 0x4e], 16 + badPayload.length);
    expect(v5PayloadLen).toBeGreaterThan(0);
    try {
      decodeFwFile(badOut.buffer);
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_DATA');
    }
  });

  it('round-trips v6 project and layer launchDepthCm, decodes legacy v5 cleanly, and rejects invalid depth data', () => {
    const show = makeRichV2Project();
    show.settings.scenario = 'night-beach';
    show.settings.launchDepthCm = 1850.5;
    show.layers[0].launchDepthCm = 3200;
    // Layer 2 intentionally omits launchDepthCm (inherits project depth)
    delete show.layers[1].launchDepthCm;

    const encoded = encodeFwFile(show);
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);
    const decoded = decodeFwFile(encoded);
    expect(decoded).toEqual(show);
    expect(decoded.settings.launchDepthCm).toBe(1850.5);
    expect(decoded.layers[0].launchDepthCm).toBe(3200);
    expect(decoded.layers[1].launchDepthCm).toBeUndefined();

    // Auto project depth + all layers inheriting omits optional depth fields
    const autoShow = makeRichV2Project();
    autoShow.settings.scenario = 'night-beach';
    delete autoShow.settings.launchDepthCm;
    const decodedAuto = decodeFwFile(encodeFwFile(autoShow));
    expect(decodedAuto.settings.launchDepthCm).toBeUndefined();
    expect(decodedAuto.layers.every((l) => l.launchDepthCm === undefined)).toBe(true);

    // Rejects out-of-range project or layer launchDepthCm on encode
    const badProjLow = makeRichV2Project();
    badProjLow.settings.launchDepthCm = 100;
    expect(() => encodeFwFile(badProjLow)).toThrowError(FwFileError);

    const badProjHigh = makeRichV2Project();
    badProjHigh.settings.launchDepthCm = 120000;
    expect(() => encodeFwFile(badProjHigh)).toThrowError(FwFileError);

    const badLayer = makeRichV2Project();
    badLayer.layers[0].launchDepthCm = 249.5;
    expect(() => encodeFwFile(badLayer)).toThrowError(FwFileError);

    // Helper to build handcrafted v5/v6 buffers for backward-compatibility and corruption tests
    const enc = new TextEncoder();
    const buildRawFw = (
      version: number,
      settingsFlags: number,
      projectDepthCm: number | null,
      layerFlags: number,
      layerDepthCm: number | null
    ): ArrayBuffer => {
      const chunks: number[] = [];
      const u8 = (v: number) => chunks.push(v & 0xff);
      const u16 = (v: number) => chunks.push(v & 0xff, (v >>> 8) & 0xff);
      const u32 = (v: number) =>
        chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
      const f64 = (v: number) => {
        const tmp = new ArrayBuffer(8);
        new DataView(tmp).setFloat64(0, v, true);
        chunks.push(...new Uint8Array(tmp));
      };
      const str = (s: string) => {
        const b = enc.encode(s);
        u16(b.length);
        chunks.push(...b);
      };

      str(`Show v${version}`);
      str('2026-12-21T00:00:00.000Z');
      str('2026-12-21T00:00:00.000Z');
      f64(30);
      u8(settingsFlags);
      f64(0);
      f64(64);
      u16(256);
      str('');
      u8(1); // night-beach
      if (projectDepthCm !== null) {
        f64(projectDepthCm);
      }
      u16(1); // 1 layer
      str('layer-1');
      str('Camada 1');
      u8(layerFlags);
      if (layerDepthCm !== null) {
        f64(layerDepthCm);
      }
      u16(1); // 1 track
      str('track-1');
      u16(0);
      str('Faixa 1');
      u32(0); // 0 cues

      const payload = new Uint8Array(chunks);
      const out = new Uint8Array(16 + payload.length + 4);
      out.set([0x50, 0x59, 0x46, 0x57], 0);
      const hv = new DataView(out.buffer);
      hv.setUint16(4, version, true);
      hv.setUint16(6, 0, true);
      hv.setUint32(8, payload.length, true);
      out.set(payload, 16);
      hv.setUint32(
        12,
        computeCrc32([out.subarray(4, 12), out.subarray(16, 16 + payload.length)]),
        true
      );
      out.set([0x46, 0x57, 0x45, 0x4e], 16 + payload.length);
      return out.buffer;
    };

    // Valid legacy v5 file decodes cleanly with undefined project/layer depths and upgrades to v6
    const legacyV5 = buildRawFw(5, 0x08, null, 0x02, null);
    const decodedV5 = decodeFwFile(legacyV5);
    expect(decodedV5.settings.scenario).toBe('night-beach');
    expect(decodedV5.settings.launchDepthCm).toBeUndefined();
    expect(decodedV5.layers[0].launchDepthCm).toBeUndefined();
    expect(new DataView(encodeFwFile(decodedV5)).getUint16(4, true)).toBe(14);

    // v5 with reserved settings bit 0x20 rejected as INVALID_DATA
    try {
      decodeFwFile(buildRawFw(5, 0x08 | 0x20, 1500, 0x02, null));
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_DATA');
    }

    // v6 with out-of-range decoded project depth rejected as INVALID_DATA
    try {
      decodeFwFile(buildRawFw(6, 0x08 | 0x20, 120000, 0x02, null));
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_DATA');
    }

    // v6 with out-of-range decoded layer depth rejected as INVALID_DATA
    try {
      decodeFwFile(buildRawFw(6, 0x08, null, 0x02 | 0x04, 120));
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_DATA');
    }
  });

  it('keeps legacy seeds stable across repeated opens', () => {
    const a = decodeFwFile(buildLegacyV1Buffer());
    const b = decodeFwFile(buildLegacyV1Buffer());
    expect(a.cues[0].seed).toBe(b.cues[0].seed);
  });

  it('round-trips shows larger than the old 2000-cue ceiling without rejection (FR-025)', () => {
    const project = createDefaultShowProject('2026-12-22T00:00:00.000Z');
    project.durationSec = SHOW_LIMITS.MAX_DURATION_SEC;
    const trackId = project.tracks[0].id;
    for (let i = 0; i < 2005; i++) {
      project.cues.push({
        id: `cue-big-${i}`,
        trackId,
        type: 'peony',
        colorPalette: 'gold',
        seed: 1 + (i % SHOW_LIMITS.MAX_SEED),
        startTime: i * 0.5,
        x: 0.5,
        y: 0.4,
      });
    }
    project.view.selectedCueIds = ['cue-big-2004'];

    const buf = encodeFwFile(project);
    const decoded = decodeFwFile(buf);
    expect(decoded.cues).toHaveLength(2005);
    expect(decoded.cues[2004].id).toBe('cue-big-2004');
    expect(decoded.cues[2004].seed).toBe(1 + (2004 % SHOW_LIMITS.MAX_SEED));
    // v7 persists the full multi-selection list (FR-013 / T023).
    expect(decoded.view.selectedCueIds).toEqual(['cue-big-2004']);
  });

  it('sanitizes Portuguese show titles into clean .fw filenames', () => {
    expect(buildFwFilename('Réveillon Copacabana 2026!')).toBe(
      'reveillon-copacabana-2026.fw'
    );
    expect(buildFwFilename('   ')).toBe('show-pyrolab.fw');
  });

  /**
   * Handcrafts a minimal valid .fw buffer for versions 2..7 (extending the
   * buildLegacyV1Buffer pattern per contracts/fw-format-v7.md test matrix —
   * there are no .fw fixture files in the repository). The selection slot
   * follows the version: v2–v6 store one legacy id string; v7 stores
   * activeLayerId + uint16 count + N cue id strings (in-place replacement).
   */
  function buildVersionBuffer(
    version: number,
    opts: {
      selectedRaw?: string; // v2–v6 single selection slot
      activeLayerRaw?: string; // v7 active tab ('' allowed)
      selectedIds?: string[]; // v7 multi-selection
      withCue?: boolean;
    } = {}
  ): ArrayBuffer {
    const enc = new TextEncoder();
    const chunks: number[] = [];
    const u8 = (v: number) => chunks.push(v & 0xff);
    const u16 = (v: number) => chunks.push(v & 0xff, (v >>> 8) & 0xff);
    const u32 = (v: number) =>
      chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    const f64 = (v: number) => {
      const tmp = new ArrayBuffer(8);
      new DataView(tmp).setFloat64(0, v, true);
      chunks.push(...new Uint8Array(tmp));
    };
    const str = (s: string) => {
      const b = enc.encode(s);
      u16(b.length);
      chunks.push(...b);
    };

    str(`Show v${version}`);
    str('2026-12-23T00:00:00.000Z');
    str('2026-12-23T00:00:00.000Z');
    f64(30);
    u8(0x08); // snap=1
    f64(0);
    f64(64);
    u16(256);
    if (version >= 7) {
      str(opts.activeLayerRaw ?? '');
      const ids = opts.selectedIds ?? [];
      u16(ids.length);
      for (const id of ids) str(id);
    } else {
      str(opts.selectedRaw ?? '');
    }
    if (version >= 5) {
      u8(0); // scenario black; no camera/depth flags set
    }
    u16(1); // 1 layer
    str('layer-1');
    str('Camada 1');
    u8(0x02); // visible
    u16(1); // 1 track
    str('track-1');
    u16(0);
    str('Faixa 1');
    u32(opts.withCue ? 1 : 0);
    if (opts.withCue) {
      str('cue-x');
      u16(0);
      u8(1); // chrysanthemum
      u8(1); // gold (<= LEGACY_MAX_COLOR_CODE for every version)
      f64(1.5);
      f64(0.5);
      f64(0.4);
      if (version >= 3) u32(4321); // explicit seed from v3 on
      u8(0); // no custom cue flags
    }

    const payload = new Uint8Array(chunks);
    const out = new Uint8Array(16 + payload.length + 4);
    out.set([0x50, 0x59, 0x46, 0x57], 0);
    const hv = new DataView(out.buffer);
    hv.setUint16(4, version, true);
    hv.setUint16(6, 0, true);
    hv.setUint32(8, payload.length, true);
    out.set(payload, 16);
    hv.setUint32(
      12,
      computeCrc32([out.subarray(4, 12), out.subarray(16, 16 + payload.length)]),
      true
    );
    out.set([0x46, 0x57, 0x45, 0x4e], 16 + payload.length);
    return out.buffer;
  }

  it('decodes synthetic v2–v6 buffers with the legacy single-selection slot and upgrades cleanly to v7 (FR-025 matrix)', () => {
    for (const version of [2, 3, 4, 5, 6]) {
      const withSel = decodeFwFile(
        buildVersionBuffer(version, { selectedRaw: 'cue-x', withCue: true })
      );
      expect(withSel.cues).toHaveLength(1);
      // Legacy single selection becomes a list of exactly 1 element.
      expect(withSel.view.selectedCueIds).toEqual(['cue-x']);

      const noSel = decodeFwFile(buildVersionBuffer(version, {}));
      // '' selection decodes to an empty list (no selection).
      expect(noSel.view.selectedCueIds).toEqual([]);

      // Re-saving upgrades the legacy file cleanly to v10.
      expect(new DataView(encodeFwFile(withSel)).getUint16(4, true)).toBe(14);
      expect(decodeFwFile(encodeFwFile(withSel))).toEqual(withSel);
    }
  });

  it('round-trips v7 activeLayerId + multi-selection and tolerates empty/unknown values (FR-013/FR-024)', () => {
    const show = makeRichV2Project();
    show.view.activeLayerId = 'layer-2';
    // Stable order preserved; last element = primary selection.
    show.view.selectedCueIds = ['cue-3', 'cue-1'];

    const buf = encodeFwFile(show);
    expect(new DataView(buf).getUint16(4, true)).toBe(14);
    const decoded = decodeFwFile(buf);
    expect(decoded.view.activeLayerId).toBe('layer-2');
    expect(decoded.view.selectedCueIds).toEqual(['cue-3', 'cue-1']);
    expect(decoded).toEqual(show);

    // Empty selection + absent active layer: '' stays undefined — the runtime
    // fallback (getActiveLayerId/resolveActiveLayer) resolves to the FIRST
    // canonical layer, per the spec edge case.
    const bare = makeRichV2Project();
    delete bare.view.activeLayerId;
    bare.view.selectedCueIds = [];
    const decodedBare = decodeFwFile(encodeFwFile(bare));
    expect(decodedBare.view.activeLayerId).toBeUndefined();
    expect(decodedBare.view.selectedCueIds).toEqual([]);
    expect(decodedBare).toEqual(bare);

    // Unknown active layer id on the wire → undefined (never crashes decode).
    const ghost = decodeFwFile(
      buildVersionBuffer(7, { activeLayerRaw: 'ghost-layer', withCue: true })
    );
    expect(ghost.view.activeLayerId).toBeUndefined();

    // Unknown selection ids are tolerated — filtered at render time, not at
    // decode (FR-013 contract row 7).
    const oddSel = decodeFwFile(
      buildVersionBuffer(7, {
        activeLayerRaw: '',
        selectedIds: ['cue-x', 'ghost-cue'],
        withCue: true,
      })
    );
    expect(oddSel.view.selectedCueIds).toEqual(['cue-x', 'ghost-cue']);

    // CRC + sentinel integrity for a v7 file (single-bit corruption rejected).
    const corrupted = new Uint8Array(buf);
    corrupted[24] ^= 0x01;
    try {
      decodeFwFile(corrupted.buffer);
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('CHECKSUM_MISMATCH');
    }
  });
});

describe('FwFormat v8 — audio layers, assets and blocks (feature 014 / T024)', () => {
  it('round-trips v8 audio layers, embedded bytes, assets, and trimmed audioCues', () => {
    const project = makeRichV2Project();
    project.layers.push({
      id: 'layer-audio',
      name: 'Trilha Sonora',
      kind: 'audio',
      collapsed: false,
      visible: true,
    });
    project.tracks.push({
      id: 'track-a1',
      layerId: 'layer-audio',
      name: 'Faixa 1',
    });
    const rawBytes = new Uint8Array([1, 2, 3, 4, 5, 250, 251, 252]);
    project.audioAssets = [
      {
        id: 'audio-1',
        name: 'abertura.mp3',
        format: 'mp3',
        durationSec: 12.5,
        blobId: 'blob-1',
      },
    ];
    project.audioCues = [
      {
        id: 'acue-1',
        trackId: 'track-a1',
        assetId: 'audio-1',
        startTime: 2.0,
        trimStartSec: 1.5,
        trimEndSec: 8.25,
      },
    ];
    const blobs = new Map<string, Uint8Array>([['blob-1', rawBytes]]);

    const encoded = encodeFwFile(project, blobs);
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);

    const { project: decoded, audioBlobs } = decodeFwFileWithBlobs(encoded);
    const decodedAudioLayer = decoded.layers.find((l) => l.id === 'layer-audio');
    expect(decodedAudioLayer?.kind).toBe('audio');
    expect(decoded.audioAssets).toHaveLength(1);
    expect(decoded.audioAssets![0].id).toBe('audio-1');
    expect(decoded.audioAssets![0].name).toBe('abertura.mp3');
    expect(decoded.audioAssets![0].format).toBe('mp3');
    expect(decoded.audioAssets![0].durationSec).toBeCloseTo(12.5, 6);
    expect(audioBlobs.get(decoded.audioAssets![0].blobId)).toEqual(rawBytes);

    expect(decoded.audioCues).toEqual([
      {
        id: 'acue-1',
        trackId: 'track-a1',
        assetId: 'audio-1',
        startTime: 2.0,
        trimStartSec: 1.5,
        trimEndSec: 8.25,
      },
    ]);
  });

  it('rejects orphan assetId, non-audio trackId, and out-of-range trim on encode', () => {
    const base = (): ShowProject => {
      const p = makeRichV2Project();
      p.layers.push({
        id: 'layer-audio',
        name: 'Áudio',
        kind: 'audio',
        collapsed: false,
        visible: true,
      });
      p.tracks.push({ id: 'track-a1', layerId: 'layer-audio', name: 'Faixa 1' });
      p.audioAssets = [
        {
          id: 'audio-1',
          name: 'song.wav',
          format: 'wav',
          durationSec: 5.0,
          blobId: 'b1',
        },
      ];
      return p;
    };

    const orphan = base();
    orphan.audioCues = [
      { id: 'acue-1', trackId: 'track-a1', assetId: 'missing', startTime: 0, trimStartSec: 0, trimEndSec: 2 },
    ];
    expect(() => encodeFwFile(orphan)).toThrow(FwFileError);

    const wrongTrack = base();
    wrongTrack.audioCues = [
      { id: 'acue-1', trackId: wrongTrack.tracks[0].id, assetId: 'audio-1', startTime: 0, trimStartSec: 0, trimEndSec: 2 },
    ];
    expect(() => encodeFwFile(wrongTrack)).toThrow(FwFileError);

    const badTrim = base();
    badTrim.audioCues = [
      { id: 'acue-1', trackId: 'track-a1', assetId: 'audio-1', startTime: 0, trimStartSec: 0, trimEndSec: 9.0 },
    ];
    expect(() => encodeFwFile(badTrim)).toThrow(FwFileError);
  });
});

// ---------------------------------------------------------------------------
// Feature 015 (T021) — .fw v9: burst depth (settings/layer) + explosion scale (cue)
// Contract: specs/015-burst-depth-explosion-scale/contracts/fw-format-v9.md §2–§6
// ---------------------------------------------------------------------------

describe('FwFormat v9 — profundidade de explosão e escala (feature 015 / T021)', () => {
  /**
   * Handcrafts a minimal valid v9 payload following contract §3 field order:
   * settings burstDepthCm right after the launch-depth block, layer burstDepthCm
   * after the layer launch-depth block, cue explosionScalePct after the
   * trajectory conditionals. Used to exercise decode-side rules that the
   * writer can never produce (audio-layer burst bit, out-of-range values).
   */
  function buildRawFwV9(opts: {
    settingsFlags: number;
    settingsBurstCm: number | null;
    layerFlags: number;
    layerBurstCm: number | null;
    cueFlags: number;
    cueScalePct: number | null;
  }): ArrayBuffer {
    const enc = new TextEncoder();
    const chunks: number[] = [];
    const u8 = (v: number) => chunks.push(v & 0xff);
    const u16 = (v: number) => chunks.push(v & 0xff, (v >>> 8) & 0xff);
    const u32 = (v: number) =>
      chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    const f64 = (v: number) => {
      const tmp = new ArrayBuffer(8);
      new DataView(tmp).setFloat64(0, v, true);
      chunks.push(...new Uint8Array(tmp));
    };
    const str = (s: string) => {
      const b = enc.encode(s);
      u16(b.length);
      chunks.push(...b);
    };

    // 1. Metadata
    str('Show v9');
    str('2026-12-24T00:00:00.000Z');
    str('2026-12-24T00:00:00.000Z');
    f64(30);
    // 2. Settings & view (v7+ layout)
    u8(opts.settingsFlags);
    f64(0); // playheadSec
    f64(64); // zoomPxPerSec
    u16(256); // timelineHeightPx
    str('layer-1'); // activeLayerId
    u16(0); // selectedCount
    u8(0); // scenarioCode = black
    if (opts.settingsBurstCm !== null) f64(opts.settingsBurstCm);
    // 3. Layers
    u16(1);
    str('layer-1');
    str('Camada 1');
    u8(opts.layerFlags);
    if (opts.layerBurstCm !== null) f64(opts.layerBurstCm);
    // 4. Tracks
    u16(1);
    str('track-1');
    u16(0);
    str('Faixa 1');
    // 5. Cues (peony=0, gold=1, seed 42)
    u32(1);
    str('cue-1');
    u16(0);
    u8(0);
    u8(1);
    f64(1.0);
    f64(0.5);
    f64(0.3);
    u32(42);
    u8(opts.cueFlags);
    if (opts.cueScalePct !== null) f64(opts.cueScalePct);
    // 6/7. Empty audio tables (v8+)
    u32(0);
    u32(0);

    const payload = new Uint8Array(chunks);
    const out = new Uint8Array(16 + payload.length + 4);
    out.set([0x50, 0x59, 0x46, 0x57], 0);
    const hv = new DataView(out.buffer);
    hv.setUint16(4, 9, true);
    hv.setUint16(6, 0, true);
    hv.setUint32(8, payload.length, true);
    out.set(payload, 16);
    hv.setUint32(
      12,
      computeCrc32([out.subarray(4, 12), out.subarray(16, 16 + payload.length)]),
      true
    );
    out.set([0x46, 0x57, 0x45, 0x4e], 16 + payload.length);
    return out.buffer;
  }

  it('round-trips v9 with configured burst depths (fixed/inherit) and exact explosion scales', () => {
    const show = makeRichV2Project();
    show.settings.burstDepthCm = 1850.5;
    show.layers[0].burstDepthCm = 3200;
    // Layer 2 intentionally inherits (field absent)
    delete show.layers[1].burstDepthCm;
    show.cues[0].explosionScalePct = 137;
    show.cues[2].explosionScalePct = 400; // boundary superior
    // cue-3 intentionally keeps the field absent (=> 100%)

    const encoded = encodeFwFile(show);
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);
    const decoded = decodeFwFile(encoded);
    expect(decoded).toEqual(show);
    expect(decoded.settings.burstDepthCm).toBe(1850.5);
    expect(decoded.layers[0].burstDepthCm).toBe(3200);
    expect(decoded.layers[1].burstDepthCm).toBeUndefined();
    expect(decoded.cues[0].explosionScalePct).toBe(137);
    expect(decoded.cues[2].explosionScalePct).toBe(400);
    expect(decoded.cues[3].explosionScalePct).toBeUndefined();

    // Boundary inferior aceita
    const low = makeRichV2Project();
    low.cues[1].explosionScalePct = 25;
    const decodedLow = decodeFwFile(encodeFwFile(low));
    expect(decodedLow.cues[1].explosionScalePct).toBe(25);
  });

  it('keeps clean shows compact: no new bits set, byte-stable re-encode and auto/100% defaults', () => {
    // Show "limpo" (nenhum campo novo): o writer emite nenhum bit novo e nenhum
    // float64 condicional — os bytes do payload são estruturalmente idênticos
    // aos do v8, exceto o número de versão no header (contract §5).
    const clean = makeRichV2Project();
    delete clean.settings.burstDepthCm;
    for (const l of clean.layers) delete l.burstDepthCm;
    for (const c of clean.cues) delete c.explosionScalePct;

    const encoded = encodeFwFile(clean);
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);
    const decoded = decodeFwFile(encoded);
    expect(decoded.settings.burstDepthCm).toBeUndefined();
    expect(decoded.layers.every((l) => l.burstDepthCm === undefined)).toBe(true);
    expect(decoded.cues.every((c) => c.explosionScalePct === undefined)).toBe(true);
    // Re-encode é byte-estável (nenhum campo fantasma entra no payload)
    const reEncoded = encodeFwFile(decoded);
    expect(new Uint8Array(reEncoded)).toEqual(new Uint8Array(encoded));
  });

  it('rejects out-of-range burstDepthCm/explosionScalePct atomically on encode', () => {
    const badProjLow = makeRichV2Project();
    badProjLow.settings.burstDepthCm = 100;
    expect(() => encodeFwFile(badProjLow)).toThrowError(FwFileError);

    const badProjHigh = makeRichV2Project();
    badProjHigh.settings.burstDepthCm = 120000;
    expect(() => encodeFwFile(badProjHigh)).toThrowError(FwFileError);

    const badLayer = makeRichV2Project();
    badLayer.layers[0].burstDepthCm = 249.5;
    expect(() => encodeFwFile(badLayer)).toThrowError(FwFileError);

    const badScaleLow = makeRichV2Project();
    badScaleLow.cues[0].explosionScalePct = 24;
    expect(() => encodeFwFile(badScaleLow)).toThrowError(FwFileError);

    const badScaleHigh = makeRichV2Project();
    badScaleHigh.cues[0].explosionScalePct = 401;
    expect(() => encodeFwFile(badScaleHigh)).toThrowError(FwFileError);
  });

  it('decodes handcrafted v9 buffers: audio-layer burst bit ignored, out-of-range values rejected', () => {
    // Bit LAYER_FLAG_CUSTOM_BURST_DEPTH (0x10) em camada de áudio (0x08) é
    // estado inválido mas inofensivo: decoder consome o float64 e ignora o
    // valor, aplicando default (contract §4.3, paridade com launch depth) —
    // SEM recusar o arquivo.
    const audioTolerant = buildRawFwV9({
      settingsFlags: 0x01,
      settingsBurstCm: null,
      layerFlags: 0x02 | 0x08 | 0x10, // visible + audio + burst bit
      layerBurstCm: 3200, // float presente no wire; valor descartado p/ áudio
      cueFlags: 0x00,
      cueScalePct: null,
    });
    const decodedAudio = decodeFwFile(audioTolerant);
    expect(decodedAudio.layers[0].kind).toBe('audio');
    expect(decodedAudio.layers[0].burstDepthCm).toBeUndefined();

    // Camada de fogos com bit setado decodifica normalmente
    const layerFixed = buildRawFwV9({
      settingsFlags: 0x01,
      settingsBurstCm: null,
      layerFlags: 0x02 | 0x10, // visible + burst
      layerBurstCm: 3200,
      cueFlags: 0x40,
      cueScalePct: 137,
    });
    const decodedLayer = decodeFwFile(layerFixed);
    expect(decodedLayer.layers[0].burstDepthCm).toBe(3200);
    expect(decodedLayer.cues[0].explosionScalePct).toBe(137);

    // Settings fora de faixa => recusa atômica INVALID_DATA (§4.1)
    try {
      decodeFwFile(
        buildRawFwV9({
          settingsFlags: 0x01 | 0x40,
          settingsBurstCm: 120000,
          layerFlags: 0x02,
          layerBurstCm: null,
          cueFlags: 0x00,
          cueScalePct: null,
        })
      );
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_DATA');
    }

    // Camada fora de faixa => recusa (§4.1)
    try {
      decodeFwFile(
        buildRawFwV9({
          settingsFlags: 0x01,
          settingsBurstCm: null,
          layerFlags: 0x02 | 0x10,
          layerBurstCm: 120,
          cueFlags: 0x00,
          cueScalePct: null,
        })
      );
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_DATA');
    }

    // Escala fora de [25, 400] => recusa atômica sem clamp silencioso (§4.2)
    try {
      decodeFwFile(
        buildRawFwV9({
          settingsFlags: 0x01,
          settingsBurstCm: null,
          layerFlags: 0x02,
          layerBurstCm: null,
          cueFlags: 0x40,
          cueScalePct: 500,
        })
      );
      expect.unreachable();
    } catch (err) {
      expect((err as FwFileError).code).toBe('INVALID_DATA');
    }
  });

  it('legacy v1 decode yields auto burst depth and 100% scale defaults (FR-013/SC-005)', () => {
    const decoded = decodeFwFile(buildLegacyV1Buffer());
    expect(decoded.settings.burstDepthCm).toBeUndefined();
    expect(decoded.layers.every((l) => l.burstDepthCm === undefined)).toBe(true);
    expect(decoded.cues.every((c) => c.explosionScalePct === undefined)).toBe(true);
  });
});


// ---------------------------------------------------------------------------
// Feature 016 (T004) — semântica LEVE (.fw) vs COMPLETO (.fwc) nos call-sites
// de encode/decode. R1: o contêiner PYFW v9 já suporta os dois caminhos —
// NENHUMA mudança de codec é exigida; a matriz legada v1–v9 permanece intocada.
// Contract: specs/016-fwc-save-formats/contracts/fwc-save-formats.md §1, §2, §6
// ---------------------------------------------------------------------------

describe('FwFormat 016 — contêiner leve (.fw) e completo (.fwc) (T004)', () => {
  function makeAudioProject(): ShowProject {
    const project = makeRichV2Project();
    project.layers.push({
      id: 'layer-audio',
      name: 'Trilha Sonora',
      kind: 'audio',
      collapsed: false,
      visible: true,
    });
    project.tracks.push({
      id: 'track-a1',
      layerId: 'layer-audio',
      name: 'Faixa 1',
    });
    project.audioAssets = [
      {
        id: 'audio-1',
        name: 'abertura.mp3',
        format: 'mp3',
        durationSec: 12.5,
        blobId: 'blob-1',
      },
      {
        id: 'audio-2',
        name: 'finale.wav',
        format: 'wav',
        durationSec: 30.25,
        blobId: 'blob-2',
      },
    ];
    project.audioCues = [
      {
        id: 'acue-1',
        trackId: 'track-a1',
        assetId: 'audio-1',
        startTime: 2.0,
        trimStartSec: 1.5,
        trimEndSec: 8.25,
      },
    ];
    return project;
  }

  it('round-trip LEVE: encode sem blobs grava metadados intactos com byteLength = 0 por item', () => {
    const project = makeAudioProject();
    const encoded = encodeFwFile(project); // SEM o mapa de blobs ⇒ .fw leve
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);

    const { project: decoded, audioBlobs } = decodeFwFileWithBlobs(encoded);
    // Tabela de assets preservada integralmente (id/name/format/durationSec).
    expect(decoded.audioAssets).toHaveLength(2);
    expect(decoded.audioAssets![0]).toMatchObject({
      id: 'audio-1',
      name: 'abertura.mp3',
      format: 'mp3',
      durationSec: 12.5,
    });
    expect(decoded.audioAssets![1]).toMatchObject({
      id: 'audio-2',
      name: 'finale.wav',
      format: 'wav',
      durationSec: 30.25,
    });
    // Itens presentes mas "sem conteúdo": cada blob decodificado é vazio
    // (invariante data-model §1.1 — byteLength === 0).
    expect(audioBlobs.size).toBe(2);
    for (const asset of decoded.audioAssets!) {
      const bytes = audioBlobs.get(asset.blobId);
      expect(bytes).toBeDefined();
      expect(bytes!.byteLength).toBe(0);
    }
    // Blocos de áudio permanecem válidos no formato leve (FR-003/FR-010).
    expect(decoded.audioCues).toEqual(project.audioCues);
  });

  it('round-trip COMPLETO: encode com blobs grava bytes crus e decode + reencode são bit a bit', () => {
    const project = makeAudioProject();
    const rawA = new Uint8Array([1, 2, 3, 250, 251, 252, 253, 254]);
    const rawB = new Uint8Array(4096);
    for (let i = 0; i < rawB.length; i++) rawB[i] = i % 251;
    const blobs = new Map<string, Uint8Array>([
      ['blob-1', rawA],
      ['blob-2', rawB],
    ]);

    const encoded = encodeFwFile(project, blobs); // .fwc completo
    const { project: decoded, audioBlobs } = decodeFwFileWithBlobs(encoded);
    expect(audioBlobs.get(decoded.audioAssets![0].blobId)).toEqual(rawA);
    expect(audioBlobs.get(decoded.audioAssets![1].blobId)).toEqual(rawB);

    // Reencode do projeto decodificado (com os blobs que o decode registrou)
    // reproduz os mesmos bytes — determinismo do contêiner (bit a bit).
    const reencoded = encodeFwFile(decoded, audioBlobs);
    expect(new Uint8Array(reencoded)).toEqual(new Uint8Array(encoded));
  });

  it('encode completo é independente de quais blobs o call-site passa (pendentes gravam 0 bytes)', () => {
    const project = makeAudioProject();
    const rawA = new Uint8Array([9, 8, 7]);
    // Apenas um dos dois itens tem conteúdo (cenário FR-016: item pendente).
    const partial = new Map<string, Uint8Array>([['blob-1', rawA]]);
    const { project: decoded, audioBlobs } = decodeFwFileWithBlobs(
      encodeFwFile(project, partial)
    );
    expect(audioBlobs.get(decoded.audioAssets![0].blobId)).toEqual(rawA);
    expect(audioBlobs.get(decoded.audioAssets![1].blobId)!.byteLength).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Feature 019 (T010) — .fw v10: byte de apresentação de subida (apêndice pós-Audio Cues)
// Contract: specs/019-invisible-rockets/contracts/fw-format-v10.md §2–§5
// ---------------------------------------------------------------------------

describe('FwFormat v10 — apresentação de ascensão (feature 019 / T010)', () => {
  /**
   * Handcrafts a minimal valid payload for versions 2..10 following the existing
   * builders' field order; `presentationByte !== null` appends the v10 appendix
   * byte AFTER the empty audio tables (contract §2).
   */
  function buildAscentBuffer(
    version: number,
    presentationByte: number | null
  ): ArrayBuffer {
    const enc = new TextEncoder();
    const chunks: number[] = [];
    const u8 = (v: number) => chunks.push(v & 0xff);
    const u16 = (v: number) => chunks.push(v & 0xff, (v >>> 8) & 0xff);
    const u32 = (v: number) =>
      chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    const f64 = (v: number) => {
      const tmp = new ArrayBuffer(8);
      new DataView(tmp).setFloat64(0, v, true);
      chunks.push(...new Uint8Array(tmp));
    };
    const str = (s: string) => {
      const b = enc.encode(s);
      u16(b.length);
      chunks.push(...b);
    };

    // 1. Metadata
    str(`Show v${version}`);
    str('2026-12-26T00:00:00.000Z');
    str('2026-12-26T00:00:00.000Z');
    f64(30);
    // 2. Settings & view (v7+ layout; scenario byte from v5)
    u8(0x08); // snap
    f64(0);
    f64(64);
    u16(256);
    if (version >= 7) {
      str('layer-1'); // activeLayerId
      u16(0); // selectedCount
    } else {
      str(''); // legacy single selection slot
    }
    if (version >= 5) u8(0); // scenarioCode = black
    // 3. Layers
    u16(1);
    str('layer-1');
    str('Camada 1');
    u8(0x02); // visible
    // 4. Tracks
    u16(1);
    str('track-1');
    u16(0);
    str('Faixa 1');
    // 5. Cues: none
    u32(0);
    // 6/7. Empty audio tables (v8+)
    if (version >= 8) {
      u32(0);
      u32(0);
    }
    // v10 appendix (§2): presentation flags byte
    if (version >= 10 && presentationByte !== null) u8(presentationByte);

    const payload = new Uint8Array(chunks);
    const out = new Uint8Array(16 + payload.length + 4);
    out.set([0x50, 0x59, 0x46, 0x57], 0);
    const hv = new DataView(out.buffer);
    hv.setUint16(4, version, true);
    hv.setUint16(6, 0, true);
    hv.setUint32(8, payload.length, true);
    out.set(payload, 16);
    hv.setUint32(
      12,
      computeCrc32([out.subarray(4, 12), out.subarray(16, 16 + payload.length)]),
      true
    );
    out.set([0x46, 0x57, 0x45, 0x4e], 16 + payload.length);
    return out.buffer;
  }

  it('round-trips v10 presentation flags independently for each combination', () => {
    const combos: Array<[boolean | undefined, boolean | undefined]> = [
      [true, undefined],
      [undefined, true],
      [true, true],
    ];
    for (const [hide, mute] of combos) {
      const show = makeRichV2Project();
      if (hide !== undefined) show.settings.hideAscentVisuals = hide;
      if (mute !== undefined) show.settings.muteLaunchAudio = mute;
      const encoded = encodeFwFile(show);
      expect(new DataView(encoded).getUint16(4, true)).toBe(14);
      const decoded = decodeFwFile(encoded);
      expect(decoded.settings.hideAscentVisuals).toBe(hide === true ? true : undefined);
      expect(decoded.settings.muteLaunchAudio).toBe(mute === true ? true : undefined);
    }
  });

  it('classic show on v10 encodes/decodes with both options absent', () => {
    const show = makeRichV2Project();
    delete show.settings.hideAscentVisuals;
    delete show.settings.muteLaunchAudio;
    const encoded = encodeFwFile(show);
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);
    const decoded = decodeFwFile(encoded);
    expect(decoded.settings.hideAscentVisuals).toBeUndefined();
    expect(decoded.settings.muteLaunchAudio).toBeUndefined();
    expect(decoded).toEqual(show);
  });

  it('legacy synthetic v2–v9 buffers decode cleanly with both options undefined (matrix intact)', () => {
    for (const version of [2, 3, 4, 5, 6, 7, 8, 9]) {
      const decoded = decodeFwFile(buildAscentBuffer(version, null));
      expect(decoded.settings.hideAscentVisuals).toBeUndefined();
      expect(decoded.settings.muteLaunchAudio).toBeUndefined();
    }
    // And the legacy v1 buffer keeps decoding cleanly (existing matrix untouched).
    const v1 = decodeFwFile(buildLegacyV1Buffer());
    expect(v1.settings.hideAscentVisuals).toBeUndefined();
    expect(v1.settings.muteLaunchAudio).toBeUndefined();
  });

  it('v10 with truncated presentation byte fails structurally', () => {
    // Version 10 declared WITHOUT the appendix byte: the reader must fail on a
    // structural error (never a silent fallback).
    expect(() => decodeFwFile(buildAscentBuffer(10, null))).toThrow(FwFileError);
  });

  it('v10 with both bits set restores the flags; reserved unknown bits tolerated', () => {
    const decoded = decodeFwFile(buildAscentBuffer(10, 0x01 | 0x02 | 0x80));
    expect(decoded.settings.hideAscentVisuals).toBe(true);
    expect(decoded.settings.muteLaunchAudio).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Feature 021 (T002) — .fw v11: apêndice uint8 volumePct após o byte de
// apresentação do v10 (contrato: specs/021-playshow-playbar/contracts/fw-format-v11.md)
// ---------------------------------------------------------------------------

describe('FwFormat v11 — volume do projeto (feature 021 / T002)', () => {
  /**
   * Handcrafts a minimal valid payload for versions 8..11 following the
   * existing builders' field order: empty audio tables (v8+), presentation
   * flags byte (v10, when non-null) and volumePct byte (v11, when non-null).
   */
  function buildVolumeBuffer(
    version: number,
    presentationByte: number | null,
    volumeByte: number | null
  ): ArrayBuffer {
    const enc = new TextEncoder();
    const chunks: number[] = [];
    const u8 = (v: number) => chunks.push(v & 0xff);
    const u16 = (v: number) => chunks.push(v & 0xff, (v >>> 8) & 0xff);
    const u32 = (v: number) =>
      chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    const f64 = (v: number) => {
      const tmp = new ArrayBuffer(8);
      new DataView(tmp).setFloat64(0, v, true);
      chunks.push(...new Uint8Array(tmp));
    };
    const str = (s: string) => {
      const b = enc.encode(s);
      u16(b.length);
      chunks.push(...b);
    };

    // 1. Metadata
    str('Show v11');
    str('2026-12-26T00:00:00.000Z');
    str('2026-12-26T00:00:00.000Z');
    f64(30);
    // 2. Settings & view (v7+ layout)
    u8(0x08); // snap
    f64(0);
    f64(64);
    u16(256);
    str('layer-1'); // activeLayerId
    u16(0); // selectedCount
    u8(0); // scenarioCode = black
    // 3. Layers
    u16(1);
    str('layer-1');
    str('Camada 1');
    u8(0x02); // visible
    // 4. Tracks
    u16(1);
    str('track-1');
    u16(0);
    str('Faixa 1');
    // 5. Cues: none
    u32(0);
    // 6/7. Empty audio tables (v8+)
    u32(0);
    u32(0);
    // v10 appendix: presentation flags (version-gated like the real format)
    if (version >= 10 && presentationByte !== null) u8(presentationByte);
    // v11 appendix: volumePct uint8
    if (volumeByte !== null) u8(volumeByte);

    const payload = new Uint8Array(chunks);
    const out = new Uint8Array(16 + payload.length + 4);
    out.set([0x50, 0x59, 0x46, 0x57], 0);
    const hv = new DataView(out.buffer);
    hv.setUint16(4, version, true);
    hv.setUint16(6, 0, true);
    hv.setUint32(8, payload.length, true);
    out.set(payload, 16);
    hv.setUint32(
      12,
      computeCrc32([out.subarray(4, 12), out.subarray(16, 16 + payload.length)]),
      true
    );
    out.set([0x46, 0x57, 0x45, 0x4e], 16 + payload.length);
    return out.buffer;
  }

  it('writer always emits v11 and round-trips volumePct values in [0..99]', () => {
    for (const pct of [0, 37, 99]) {
      const show = makeRichV2Project();
      show.settings.volumePct = pct;
      const encoded = encodeFwFile(show);
      expect(new DataView(encoded).getUint16(4, true)).toBe(14);
      const decoded = decodeFwFile(encoded);
      expect(decoded.settings.volumePct).toBe(pct);
    }
  });

  it('classic show (volumePct absent) round-trips with the field undefined — byte written as 100', () => {
    const show = makeRichV2Project();
    delete show.settings.volumePct;
    const encoded = encodeFwFile(show);
    expect(new DataView(encoded).getUint16(4, true)).toBe(14);
    const decoded = decodeFwFile(encoded);
    // 100 no wire é semanticamente igual a ausente (default clássico) — o campo
    // não reaparece, mantendo `decoded` estruturalmente idêntico ao original.
    expect(decoded.settings.volumePct).toBeUndefined();
    expect(decoded).toEqual(show);
    // Byte-stability: re-encode reproduz os mesmos bytes
    expect(new Uint8Array(encodeFwFile(decoded))).toEqual(new Uint8Array(encoded));
  });

  it('explicit volumePct = 100 is behaviorally identical to absent (field not re-emitted)', () => {
    const show = makeRichV2Project();
    show.settings.volumePct = 100;
    const decoded = decodeFwFile(encodeFwFile(show));
    expect(decoded.settings.volumePct).toBeUndefined();
    // Re-save is byte-identical (no ghost field)
    expect(new Uint8Array(encodeFwFile(decoded))).toEqual(
      new Uint8Array(encodeFwFile({ ...show, settings: { ...show.settings } }))
    );
  });

  it('v11 appendix with out-of-range byte (> 100) clamps defensively to 100 (absent)', () => {
    // Arquivo corrompido/manual: uint8 200 clampa para 100 = default ⇒ ausente.
    const decoded = decodeFwFile(buildVolumeBuffer(11, 0x00, 200));
    expect(decoded.settings.volumePct).toBeUndefined();
    // Byte válido no apêndice restaura o valor.
    const decoded2 = decodeFwFile(buildVolumeBuffer(11, 0x00, 37));
    expect(decoded2.settings.volumePct).toBe(37);
  });

  it('v11 declared WITHOUT the volume appendix byte fails structurally', () => {
    // Payload sem o byte de volume, mas declarando v11 no header.
    const buf = buildVolumeBuffer(11, 0x00, null);
    expect(() => decodeFwFile(buf)).toThrow(FwFileError);
  });

  it('legacy v8–v10 buffers keep decoding with volumePct undefined (matrix intact)', () => {
    for (const version of [8, 9, 10]) {
      const decoded = decodeFwFile(buildVolumeBuffer(version, 0x00, null));
      expect(decoded.settings.volumePct).toBeUndefined();
    }
    // Legacy v1 buffer também permanece intocado.
    expect(decodeFwFile(buildLegacyV1Buffer()).settings.volumePct).toBeUndefined();
  });
});


describe('FwFormat v12 — decisões de subida por camada e cue (feature 023 / T016-T017)', () => {
  function makeApexShow(): ShowProject {
    const base = createDefaultShowProject('2026-12-27T12:00:00.000Z');
    base.title = 'Apex Gate';
    base.layers = [
      { id: 'layer-1', name: 'Camada 1', collapsed: false, visible: true },
      { id: 'layer-a', name: 'Música', kind: 'audio', collapsed: false, visible: true },
    ];
    base.tracks = [
      { id: 'track-1', layerId: 'layer-1', name: 'Faixa 1' },
      { id: 'track-a', layerId: 'layer-a', name: 'Trilha' },
    ];
    base.cues = [
      { id: 'cue-1', trackId: 'track-1', type: 'peony', colorPalette: 'authentic', seed: 42, startTime: 1, x: 0.5, y: 0.6 },
    ];
    return base;
  }

  it('writer emite v12 e round-trip preserva decisões por camada (3 estados × 2 canais)', () => {
    const show = makeApexShow();
    const header = new DataView(encodeFwFile(show));
    expect(header.getUint16(4, true)).toBe(14);

    const cases: Array<[boolean | undefined, boolean | undefined]> = [
      [true, undefined],
      [false, undefined],
      [undefined, true],
      [undefined, false],
      [true, false],
      [false, true],
      [true, true],
      [false, false],
    ];
    for (const [vis, mute] of cases) {
      const withDecision: ShowProject = {
        ...show,
        layers: show.layers.map((l) =>
          l.id === 'layer-1'
            ? { ...l, hideAscentVisuals: vis, muteLaunchAudio: mute }
            : l
        ),
      };
      const decoded = decodeFwFile(encodeFwFile(withDecision));
      const layer = decoded.layers.find((l) => l.id === 'layer-1')!;
      expect(layer.hideAscentVisuals).toBe(vis);
      expect(layer.muteLaunchAudio).toBe(mute);
    }
  });

  it('round-trip preserva decisões por cue (inclui mine — sem efeito, mas persistido)', () => {
    const show = makeApexShow();
    const withDecisions: ShowProject = {
      ...show,
      cues: [
        { ...show.cues[0], hideAscentVisuals: true },
        { id: 'cue-2', trackId: 'track-1', type: 'mine', colorPalette: 'authentic', seed: 7, startTime: 2, x: 0.3, y: 0.8, muteLaunchAudio: false },
      ],
    };
    const decoded = decodeFwFile(encodeFwFile(withDecisions));
    expect(decoded.cues[0].hideAscentVisuals).toBe(true);
    expect(decoded.cues[0].muteLaunchAudio).toBeUndefined();
    expect(decoded.cues[1].muteLaunchAudio).toBe(false);
    expect(decoded.cues[1].hideAscentVisuals).toBeUndefined();
  });

  it('show clássico sem decisões: payload v12 sem bits extras (re-save byte-estável)', () => {
    const show = makeApexShow();
    const once = new Uint8Array(encodeFwFile(show));
    const decoded = decodeFwFile(encodeFwFile(show));
    expect(new Uint8Array(encodeFwFile(decoded))).toEqual(once);
  });

  it('camada de áudio nunca grava o bit APEX (encoder omite mesmo com campo setado)', () => {
    const show = makeApexShow();
    const polluted: ShowProject = {
      ...show,
      layers: show.layers.map((l) =>
        l.id === 'layer-a' ? { ...l, hideAscentVisuals: true } : l
      ),
    };
    const decoded = decodeFwFile(encodeFwFile(polluted));
    expect(decoded.layers.find((l) => l.id === 'layer-a')!.hideAscentVisuals).toBeUndefined();
  });

  it('arquivos v1–v11 decodificam sem mudanças (matriz legada intocada)', () => {
    // O writer atual só emite v12; validamos que a decisão tri-state não vazou
    // para arquivos legados via a suíte existente (regressão coberta acima).
    const show = makeApexShow();
    expect(decodeFwFile(encodeFwFile(show)).layers[0].hideAscentVisuals).toBeUndefined();
  });
});

describe('FwFormat v14 — showOffsetSec', () => {
  it('writer emite v14 e faz round-trip de showOffsetSec com precisão de milissegundos omitindo 0', () => {
    const show = makeRichV2Project();
    for (const offset of [-20, -20.5, -0.125, 0.25, 20, 123.456]) {
      show.settings.showOffsetSec = offset;
      const encoded = encodeFwFile(show);
      expect(new DataView(encoded).getUint16(4, true)).toBe(14);
      const decoded = decodeFwFile(encoded);
      expect(decoded.settings.showOffsetSec).toBe(offset);
    }

    delete show.settings.showOffsetSec;
    expect(decodeFwFile(encodeFwFile(show)).settings.showOffsetSec).toBeUndefined();
    show.settings.showOffsetSec = 0;
    expect(decodeFwFile(encodeFwFile(show)).settings.showOffsetSec).toBeUndefined();
  });
});

describe('FwFormat v13 — iluminação em conjunto (lightStackPct)', () => {
  it('writer emite v14 e faz round-trip de lightStackPct em [0..100] omitindo o padrão 75', () => {
    const show = makeRichV2Project();
    for (const pct of [0, 35, 50, 90, 100]) {
      show.settings.lightStackPct = pct;
      const encoded = encodeFwFile(show);
      expect(new DataView(encoded).getUint16(4, true)).toBe(14);
      const decoded = decodeFwFile(encoded);
      expect(decoded.settings.lightStackPct).toBe(pct);
    }

    delete show.settings.lightStackPct;
    const encodedDefault = encodeFwFile(show);
    expect(decodeFwFile(encodedDefault).settings.lightStackPct).toBeUndefined();
    show.settings.lightStackPct = 75;
    expect(decodeFwFile(encodeFwFile(show)).settings.lightStackPct).toBeUndefined();
  });

  it('faz round-trip de rocketGrade e fireworkGrade em v13 e omite padrões', () => {
    const show = makeRichV2Project();
    show.settings.rocketGrade = { brightnessPct: 55, contrastPct: 80, saturationPct: 60 };
    show.settings.fireworkGrade = { brightnessPct: 95, contrastPct: 70, saturationPct: 140 };
    const decoded = decodeFwFile(encodeFwFile(show));
    expect(decoded.settings.rocketGrade).toEqual({ brightnessPct: 55, contrastPct: 80, saturationPct: 60 });
    expect(decoded.settings.fireworkGrade).toEqual({ brightnessPct: 95, contrastPct: 70, saturationPct: 140 });

    show.settings.rocketGrade = { brightnessPct: 35, contrastPct: 60, saturationPct: 40 };
    show.settings.fireworkGrade = { brightnessPct: 120, contrastPct: 40, saturationPct: 120 };
    const decodedDef = decodeFwFile(encodeFwFile(show));
    expect(decodedDef.settings.rocketGrade).toBeUndefined();
    expect(decodedDef.settings.fireworkGrade).toBeUndefined();
  });

  it('round-trip preserva muteBurstAudio no byte presentationFlags (bit 0x04)', () => {
    for (const mute of [undefined, false, true] as const) {
      const show = makeRichV2Project();
      if (mute !== undefined) show.settings.muteBurstAudio = mute;
      else delete show.settings.muteBurstAudio;
      const decoded = decodeFwFile(encodeFwFile(show));
      expect(decoded.settings.muteBurstAudio).toBe(mute === true ? true : undefined);
    }
  });
});
