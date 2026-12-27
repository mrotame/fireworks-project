import { describe, expect, it } from 'vitest';
import {
  CLIPBOARD_APP_ID,
  CLIPBOARD_ENVELOPE_VERSION,
  parseClipboardText,
  serializeCuesToClipboard,
  serializeLayerToClipboard,
} from '../../src/show/ShowClipboard';
import { hexToRgb } from '../../src/show/SeededRandom';
import {
  SHOW_LIMITS,
  ShowCue,
  ShowLayer,
  ShowTrack,
} from '../../src/show/ShowTypes';

function makeCue(overrides: Partial<ShowCue> = {}): ShowCue {
  return {
    id: 'cue-1',
    trackId: 'track-1',
    type: 'peony',
    colorPalette: 'gold',
    seed: 42,
    startTime: 2.5,
    x: 0.5,
    y: 0.3,
    ...overrides,
  };
}

function envelopeJson(cues: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    app: CLIPBOARD_APP_ID,
    format: 'cues',
    version: CLIPBOARD_ENVELOPE_VERSION,
    cues,
    ...extra,
  });
}

function validCueRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'peony',
    colorPalette: 'gold',
    seed: 7,
    startTime: 1.5,
    x: 0.5,
    y: 0.4,
    ...overrides,
  };
}

describe('ShowClipboard — roundtrip (contrato: serializar → desserializar)', () => {
  it('serializes a selection and parses it back with semantic equality (ids are store-level, never in the payload)', () => {
    const selection = [
      makeCue({ id: 'cue-a', startTime: 2.5 }),
      makeCue({
        id: 'cue-b',
        trackId: 'track-2',
        type: 'willow',
        colorPalette: 'custom',
        customColorHex: '#ff8800',
        seed: 999999,
        startTime: 4,
        x: 0.62,
        y: 0.45,
        swayIntensity: 0.3,
      }),
    ];

    const text = serializeCuesToClipboard(selection);
    const result = parseClipboardText(text);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.format).toBe('cues');
    expect(result.envelope.version).toBe(1);
    expect(result.envelope.cues).toHaveLength(2);
    expect(result.envelope.cues[0]).toEqual({
      type: 'peony',
      colorPalette: 'gold',
      seed: 42,
      startTime: 2.5,
      x: 0.5,
      y: 0.3,
    });
    expect(result.envelope.cues[1]).toEqual({
      type: 'willow',
      colorPalette: 'custom',
      customColorHex: '#ff8800',
      seed: 999999,
      startTime: 4,
      x: 0.62,
      y: 0.45,
      swayIntensity: 0.3,
    });
  });

  it('never serializes id/trackId — those are always regenerated at paste time', () => {
    const text = serializeCuesToClipboard([makeCue()]);
    expect(text).not.toContain('"id"');
    expect(text).not.toContain('"trackId"');
    const parsed = JSON.parse(text) as { cues: Array<Record<string, unknown>> };
    expect(Object.keys(parsed.cues[0]).sort()).toEqual(
      ['colorPalette', 'seed', 'startTime', 'type', 'x', 'y'].sort()
    );
  });

  it('roundtrips optional trajectory/timing fields faithfully', () => {
    const cue = makeCue({
      type: 'palm',
      customAscentSec: 1.25,
      customAfterglowSec: 4.5,
      launchX: 0.3,
      launchAngleDeg: -12,
      swayIntensity: 0.8,
    });
    const result = parseClipboardText(serializeCuesToClipboard([cue]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.cues[0]).toMatchObject({
      customAscentSec: 1.25,
      customAfterglowSec: 4.5,
      launchX: 0.3,
      launchAngleDeg: -12,
      swayIntensity: 0.8,
    });
  });
});

describe('ShowClipboard — envelope-level rejections (atômicas)', () => {
  it('rejects empty/non-text clipboard content', () => {
    const result = parseClipboardText('   ');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_JSON');
  });

  it('rejects malformed JSON', () => {
    const result = parseClipboardText('{app: "pyrolab", oops');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_JSON');
  });

  it('rejects payloads from other apps (app mismatch)', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw()], { app: 'outro-app' })
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('NOT_PYROLAB');
  });

  it('rejects future versions with the contract toast message', () => {
    const result = parseClipboardText(
      JSON.stringify({
        app: CLIPBOARD_APP_ID,
        format: 'cues',
        version: 2,
        cues: [validCueRaw()],
      })
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('FUTURE_VERSION');
    expect(result.message).toContain('versão futura');
  });

  it('rejects non-integer and outdated versions', () => {
    for (const version of [0, -1, 1.5, '1']) {
      const result = parseClipboardText(
        JSON.stringify({ app: CLIPBOARD_APP_ID, format: 'cues', version, cues: [] })
      );
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_ENVELOPE');
    }
  });

  it('rejects missing/unknown format and non-array or empty cues', () => {
    const noFormat = parseClipboardText(
      JSON.stringify({ app: CLIPBOARD_APP_ID, version: 1, cues: [validCueRaw()] })
    );
    expect(noFormat.ok).toBe(false);
    if (noFormat.ok) return;
    expect(noFormat.reason).toBe('INVALID_ENVELOPE');

    const badFormat = parseClipboardText(
      JSON.stringify({ app: CLIPBOARD_APP_ID, format: 'show', version: 1, cues: [] })
    );
    expect(badFormat.ok).toBe(false);
    if (badFormat.ok) return;
    expect(badFormat.reason).toBe('INVALID_ENVELOPE');

    const notArray = parseClipboardText(
      JSON.stringify({ app: CLIPBOARD_APP_ID, format: 'cues', version: 1, cues: {} })
    );
    expect(notArray.ok).toBe(false);
    if (notArray.ok) return;
    expect(notArray.reason).toBe('INVALID_ENVELOPE');

    const empty = parseClipboardText(
      JSON.stringify({ app: CLIPBOARD_APP_ID, format: 'cues', version: 1, cues: [] })
    );
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.reason).toBe('INVALID_ENVELOPE');
  });

  it('ignores unknown extra fields at envelope level (evolution tolerance)', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw()], { futureField: { a: 1 }, source: 'janela-2' })
    );
    expect(result.ok).toBe(true);
  });
});

describe('ShowClipboard — cue-level validation (uma rejeição atômica por regra da tabela)', () => {
  it('rejects unknown firework type', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw({ type: 'nova-categoria' })])
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_CUE');
    expect(result.detail?.field).toBe('type');
    expect(result.detail?.cueIndex).toBe(0);
  });

  it('rejects unknown color palette', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw({ colorPalette: 'neon' })])
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.detail?.field).toBe('colorPalette');
  });

  it('requires customColorHex for the custom palette and rejects invalid hex', () => {
    const missing = parseClipboardText(
      envelopeJson([validCueRaw({ colorPalette: 'custom' })])
    );
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.detail?.field).toBe('customColorHex');

    const invalid = parseClipboardText(
      envelopeJson([validCueRaw({ colorPalette: 'custom', customColorHex: '#12GHIJ' })])
    );
    expect(invalid.ok).toBe(false);
    if (invalid.ok) return;
    expect(invalid.detail?.field).toBe('customColorHex');
  });

  it('normalizes #rgb shorthand and applies the luminance floor to dark custom colors', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw({ colorPalette: 'custom', customColorHex: '#F0A' })])
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.cues[0].customColorHex).toBe('#ff00aa');

    const dark = parseClipboardText(
      envelopeJson([validCueRaw({ colorPalette: 'custom', customColorHex: '#010203' })])
    );
    expect(dark.ok).toBe(true);
    if (!dark.ok) return;
    const floored = dark.envelope.cues[0].customColorHex as string;
    expect(floored).toMatch(/^#[0-9a-f]{6}$/);
    const rgb = hexToRgb(floored);
    expect(Math.max(rgb.r, rgb.g, rgb.b)).toBeGreaterThanOrEqual(0.3 - 1e-6);
  });

  it('keeps already-bright custom colors unchanged through the floor', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw({ colorPalette: 'custom', customColorHex: '#ff8800' })])
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.cues[0].customColorHex).toBe('#ff8800');
  });

  it('rejects seeds outside [MIN_SEED, MAX_SEED] or non-integers', () => {
    for (const seed of [0, -3, SHOW_LIMITS.MAX_SEED + 1, 2.5, '7']) {
      const result = parseClipboardText(envelopeJson([validCueRaw({ seed })]));
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_CUE');
      expect(result.detail?.field).toBe('seed');
    }
  });

  it('accepts boundary seeds', () => {
    for (const seed of [SHOW_LIMITS.MIN_SEED, SHOW_LIMITS.MAX_SEED]) {
      const result = parseClipboardText(envelopeJson([validCueRaw({ seed })]));
      expect(result.ok).toBe(true);
    }
  });

  it('rejects negative startTime but accepts unbounded large values (FR-025)', () => {
    const negative = parseClipboardText(
      envelopeJson([validCueRaw({ startTime: -0.5 })])
    );
    expect(negative.ok).toBe(false);
    if (negative.ok) return;
    expect(negative.detail?.field).toBe('startTime');

    const huge = parseClipboardText(
      envelopeJson([validCueRaw({ startTime: 99999 })])
    );
    expect(huge.ok).toBe(true);
  });

  it('clamps x/y into normalized ranges instead of rejecting (contract rule)', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw({ x: 1.5, y: -0.2 })])
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.cues[0].x).toBe(SHOW_LIMITS.MAX_NORM_X);
    expect(result.envelope.cues[0].y).toBe(SHOW_LIMITS.MIN_NORM_Y);
  });

  it('rejects non-numeric x/y', () => {
    const badX = parseClipboardText(envelopeJson([validCueRaw({ x: 'meio' })]));
    expect(badX.ok).toBe(false);
    if (badX.ok) return;
    expect(badX.detail?.field).toBe('x');

    const badY = parseClipboardText(envelopeJson([validCueRaw({ y: null })]));
    expect(badY.ok).toBe(false);
    if (badY.ok) return;
    expect(badY.detail?.field).toBe('y');
  });

  it('rejects optional numeric fields outside their ranges', () => {
    const cases: Array<[string, unknown]> = [
      ['customAscentSec', SHOW_LIMITS.MAX_ASCENT_SEC + 1],
      ['customAfterglowSec', SHOW_LIMITS.MIN_AFTERGLOW_SEC - 0.1],
      ['launchX', SHOW_LIMITS.MAX_LAUNCH_X + 0.05],
      ['launchAngleDeg', SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG + 5],
      ['swayIntensity', 1.2],
    ];
    for (const [field, value] of cases) {
      const result = parseClipboardText(envelopeJson([validCueRaw({ [field]: value })]));
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_CUE');
      expect(result.detail?.field).toBe(field);
    }
  });

  it('normalizes mine ascent to 0 (mirrors ShowStore.addCue)', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw({ type: 'mine', customAscentSec: 5 })])
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.cues[0].customAscentSec).toBe(0);
  });

  it('rejects non-object cue items', () => {
    const result = parseClipboardText(envelopeJson(['peony']));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_CUE');
    expect(result.detail?.cueIndex).toBe(0);
  });

  it('is ATOMIC: one invalid cue rejects the entire payload, no partial results', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw(), validCueRaw({ seed: 0 }), validCueRaw()])
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_CUE');
    expect(result.detail?.cueIndex).toBe(1);
    // No envelope/success payload leaked alongside the failure.
    expect('envelope' in result).toBe(false);
  });

  it('ignores unknown extra fields inside cues', () => {
    const result = parseClipboardText(
      envelopeJson([validCueRaw({ layerName: 'Camada X', futureFlag: true })])
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.envelope.cues[0]).sort()).toEqual(
      ['colorPalette', 'seed', 'startTime', 'type', 'x', 'y'].sort()
    );
  });
});

// ---------------------------------------------------------------------------
// T024 — format "layer" (FR-019): full-layer copy/paste payload
// ---------------------------------------------------------------------------

function makeLayer(overrides: Partial<ShowLayer> = {}): ShowLayer {
  return {
    id: 'layer-1',
    name: 'Camada Teste',
    collapsed: false,
    visible: true,
    ...overrides,
  };
}

function makeTrack(overrides: Partial<ShowTrack> = {}): ShowTrack {
  return {
    id: 'track-1',
    layerId: 'layer-1',
    name: 'Faixa 1',
    ...overrides,
  };
}

describe('ShowClipboard — formato "layer" (T024/FR-019)', () => {
  it('roundtrips a full layer with semantic equality and preserved absolute times', () => {
    const layer = makeLayer({ launchDepthCm: 1500 });
    const tracks = [makeTrack(), makeTrack({ id: 'track-2', name: 'Faixa 2' })];
    const cues = [
      makeCue({ id: 'cue-a', trackId: 'track-1', startTime: 3.75 }),
      makeCue({
        id: 'cue-b',
        trackId: 'track-2',
        type: 'willow',
        colorPalette: 'custom',
        customColorHex: '#ff8800',
        seed: 999999,
        startTime: 12.5,
        swayIntensity: 0.4,
      }),
    ];

    const text = serializeLayerToClipboard(layer, tracks, cues);
    const result = parseClipboardText(text);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.format).toBe('layer');
    expect(result.envelope.format === 'layer' && result.envelope.layer.name).toBe(
      'Camada Teste'
    );
    if (result.envelope.format !== 'layer') return;
    const { layer: parsed } = result.envelope;
    // Q2: absolute times preserved verbatim — no playhead re-anchoring.
    expect(parsed.cues.map((c) => c.startTime)).toEqual([3.75, 12.5]);
    expect(parsed.launchDepthCm).toBe(1500);
    expect(parsed.visible).toBe(true);
    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[0].ref).toBeTruthy();
    expect(parsed.cues[0].trackRef).toBe(parsed.tracks[0].ref);
    expect(parsed.cues[1].trackRef).toBe(parsed.tracks[1].ref);
    // Real ids never cross the wire.
    expect(text).not.toContain('"layer-1"');
    expect(text).not.toContain('"track-1"');
    expect(text).not.toContain('"cue-a"');
    // `collapsed` is pure view state — never carried.
    expect(text).not.toContain('"collapsed"');
  });

  it('roundtrips a layer without own launch depth (inherit from project)', () => {
    const text = serializeLayerToClipboard(makeLayer(), [makeTrack()], []);
    expect(text).not.toContain('launchDepthCm');
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'layer') return;
    expect(result.envelope.layer.launchDepthCm).toBeUndefined();
  });

  it('rejects an orphan trackRef atomically (INVALID_CUE, field trackRef)', () => {
    const text = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      layer: {
        name: 'Camada X',
        visible: true,
        tracks: [{ ref: 't0', name: 'Faixa 1' }],
        cues: [
          { ...validCueRaw(), trackRef: 't0' },
          { ...validCueRaw(), trackRef: 't9' }, // orphan — no such track
        ],
      },
    });
    const result = parseClipboardText(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_CUE');
    expect(result.detail?.cueIndex).toBe(1);
    expect(result.detail?.field).toBe('trackRef');
  });

  it('rejects future versions and duplicate track refs', () => {
    const future = parseClipboardText(
      JSON.stringify({
        app: CLIPBOARD_APP_ID,
        format: 'layer',
        version: 2,
        layer: { name: 'X', visible: true, tracks: [], cues: [] },
      })
    );
    expect(future.ok).toBe(false);
    if (future.ok) return;
    expect(future.reason).toBe('FUTURE_VERSION');

    const dupRefs = parseClipboardText(
      JSON.stringify({
        app: CLIPBOARD_APP_ID,
        format: 'layer',
        version: CLIPBOARD_ENVELOPE_VERSION,
        layer: {
          name: 'X',
          visible: true,
          tracks: [
            { ref: 't0', name: 'A' },
            { ref: 't0', name: 'B' },
          ],
          cues: [],
        },
      })
    );
    expect(dupRefs.ok).toBe(false);
    if (dupRefs.ok) return;
    expect(dupRefs.reason).toBe('INVALID_ENVELOPE');
  });

  it('ignores unknown extra fields inside the layer payload', () => {
    const text = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      futureTopLevel: 1,
      layer: {
        name: 'Camada Y',
        visible: false,
        futureLayerField: true,
        tracks: [{ ref: 't0', name: 'Faixa', futureTrackField: 2 }],
        cues: [{ ...validCueRaw(), trackRef: 't0', futureCueField: 'x' }],
      },
    });
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'layer') return;
    const { layer } = result.envelope;
    expect(layer.visible).toBe(false);
    expect(Object.keys(layer.tracks[0]).sort()).toEqual(['name', 'ref']);
    expect(Object.keys(layer.cues[0]).sort()).toEqual(
      ['colorPalette', 'seed', 'startTime', 'trackRef', 'type', 'x', 'y'].sort()
    );
  });

  it('truncates oversized layer/track names to MAX_LAYER_NAME_LEN instead of rejecting', () => {
    const longName = 'Z'.repeat(SHOW_LIMITS.MAX_LAYER_NAME_LEN + 25);
    const text = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      layer: {
        name: longName,
        visible: true,
        tracks: [{ ref: 't0', name: longName }],
        cues: [],
      },
    });
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'layer') return;
    expect(result.envelope.layer.name).toHaveLength(SHOW_LIMITS.MAX_LAYER_NAME_LEN);
    expect(result.envelope.layer.tracks[0].name).toHaveLength(
      SHOW_LIMITS.MAX_TRACK_NAME_LEN
    );
  });

  it('rejects structurally invalid layer payloads (name/visible/tracks/launchDepthCm)', () => {
    const base = {
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
    };
    const cases: unknown[] = [
      { ...base, layer: undefined }, // missing layer object
      { ...base, layer: { visible: true, tracks: [{ ref: 't0', name: 'A' }], cues: [] } }, // no name
      { ...base, layer: { name: 'X', tracks: [{ ref: 't0', name: 'A' }], cues: [] } }, // no visible
      { ...base, layer: { name: 'X', visible: true, tracks: [], cues: [] } }, // no tracks
      {
        ...base,
        layer: {
          name: 'X',
          visible: true,
          launchDepthCm: 10, // below MIN_CM (250)
          tracks: [{ ref: 't0', name: 'A' }],
          cues: [],
        },
      },
    ];
    for (const payload of cases) {
      const result = parseClipboardText(JSON.stringify(payload));
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_ENVELOPE');
    }
  });

  it('shares cue-field validation with the "cues" format inside a layer', () => {
    const text = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      layer: {
        name: 'X',
        visible: true,
        tracks: [{ ref: 't0', name: 'A' }],
        cues: [{ ...validCueRaw(), trackRef: 't0', seed: 0 }], // invalid seed
      },
    });
    const result = parseClipboardText(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_CUE');
    expect(result.detail?.field).toBe('seed');
  });
});

// ---------------------------------------------------------------------------
// T025 — hardening + matriz de falhas (FR-011 / contrato clipboard-envelope-v1)
// ---------------------------------------------------------------------------

describe('ShowClipboard — hardening e matriz de falhas (T025/FR-011)', () => {
  it('plain non-PyroLab text is rejected atomically without touching anything', () => {
    // Texto comum de outro app: JSON inválido OU envelope alheio — nunca há
    // resultados parciais; a mensagem vem pronta para toast discreto.
    for (const text of ['olá mundo', '{"app": "outro-app", "version": 1}', '[1,2,3]', '42']) {
      const result = parseClipboardText(text);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(['INVALID_JSON', 'NOT_PYROLAB', 'INVALID_ENVELOPE']).toContain(result.reason);
      expect(result.message.length).toBeGreaterThan(0);
    }
  });

  it('accepts every optional numeric field at its exact boundaries', () => {
    const boundary = validCueRaw({
      customAscentSec: SHOW_LIMITS.MIN_ASCENT_SEC,
      customAfterglowSec: SHOW_LIMITS.MAX_AFTERGLOW_SEC,
      launchX: SHOW_LIMITS.MAX_LAUNCH_X,
      launchAngleDeg: SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG,
      swayIntensity: SHOW_LIMITS.MAX_SWAY_INTENSITY,
    });
    const result = parseClipboardText(envelopeJson([boundary]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.format === 'cues' && result.envelope.cues[0]).toMatchObject({
      customAscentSec: SHOW_LIMITS.MIN_ASCENT_SEC,
      customAfterglowSec: SHOW_LIMITS.MAX_AFTERGLOW_SEC,
      launchX: SHOW_LIMITS.MAX_LAUNCH_X,
      launchAngleDeg: SHOW_LIMITS.MIN_LAUNCH_ANGLE_DEG,
      swayIntensity: SHOW_LIMITS.MAX_SWAY_INTENSITY,
    });

    const opposite = validCueRaw({
      customAscentSec: SHOW_LIMITS.MAX_ASCENT_SEC,
      customAfterglowSec: SHOW_LIMITS.MIN_AFTERGLOW_SEC,
      launchX: SHOW_LIMITS.MIN_LAUNCH_X,
      launchAngleDeg: SHOW_LIMITS.MAX_LAUNCH_ANGLE_DEG,
      swayIntensity: SHOW_LIMITS.MIN_SWAY_INTENSITY,
    });
    expect(parseClipboardText(envelopeJson([opposite])).ok).toBe(true);
  });

  it('rejects non-finite optional values (NaN/Infinity arrive as null or strings)', () => {
    for (const field of [
      'customAscentSec',
      'customAfterglowSec',
      'launchX',
      'launchAngleDeg',
      'swayIntensity',
    ]) {
      const result = parseClipboardText(envelopeJson([validCueRaw({ [field]: 'abc' })]));
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.detail?.field).toBe(field);
    }
  });

  it('clamps x/y and applies the luminance floor INSIDE layer cues too', () => {
    const text = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      layer: {
        name: 'X',
        visible: true,
        tracks: [{ ref: 't0', name: 'A' }],
        cues: [
          {
            ...validCueRaw({
              x: 5,
              y: -3,
              colorPalette: 'custom',
              customColorHex: '#010203',
              trackRef: 't0',
            }),
          },
        ],
      },
    });
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'layer') return;
    const cue = result.envelope.layer.cues[0];
    expect(cue.x).toBe(SHOW_LIMITS.MAX_NORM_X);
    expect(cue.y).toBe(SHOW_LIMITS.MIN_NORM_Y);
    const rgb = hexToRgb(cue.customColorHex as string);
    expect(Math.max(rgb.r, rgb.g, rgb.b)).toBeGreaterThanOrEqual(0.3 - 1e-6);
  });

  it('launchDepthCm accepts the exact cm boundaries and rejects out-of-range', () => {
    const build = (depth: unknown): string =>
      JSON.stringify({
        app: CLIPBOARD_APP_ID,
        format: 'layer',
        version: CLIPBOARD_ENVELOPE_VERSION,
        layer: {
          name: 'X',
          visible: true,
          ...(depth !== undefined ? { launchDepthCm: depth } : {}),
          tracks: [{ ref: 't0', name: 'A' }],
          cues: [],
        },
      });
    expect(parseClipboardText(build(250)).ok).toBe(true); // MIN_CM
    expect(parseClipboardText(build(100_000)).ok).toBe(true); // MAX_CM
    expect(parseClipboardText(build(249.9)).ok).toBe(false);
    expect(parseClipboardText(build(100_000.1)).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// feature 014 — T014 (RED): envelope "audio-cues" + variante de camada áudio
// ---------------------------------------------------------------------------

import {
  serializeAudioCuesToClipboard,
  serializeAudioLayerToClipboard,
} from '../../src/show/ShowClipboard';
import { AudioAsset, AudioCue } from '../../src/show/ShowTypes';
import { ShowStore } from '../../src/show/ShowStore';

function makeAudioAsset(overrides: Partial<AudioAsset> = {}): AudioAsset {
  return {
    id: 'audio-1',
    name: 'trilha.mp3',
    format: 'mp3',
    durationSec: 30,
    blobId: 'blob-1',
    ...overrides,
  };
}

function makeAudioCue(overrides: Partial<AudioCue> = {}): AudioCue {
  return {
    id: 'acue-1',
    trackId: 'track-2',
    assetId: 'audio-1',
    startTime: 4,
    trimStartSec: 1.5,
    trimEndSec: 12,
    ...overrides,
  };
}

function audioEnvelopeJson(cues: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    app: CLIPBOARD_APP_ID,
    format: 'audio-cues',
    version: CLIPBOARD_ENVELOPE_VERSION,
    cues,
    ...extra,
  });
}

function validAudioEntryRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    assetName: 'trilha.mp3',
    startTimeSec: 2.5,
    trimStartSec: 0.5,
    trimEndSec: 9,
    ...overrides,
  };
}

describe('ShowClipboard — formato "audio-cues" (feature 014 — T014/FR-011/Q5)', () => {
  it('roundtrip: serializa seleção de áudio e reparseia com igualdade semântica (nunca bytes nem ids)', () => {
    const assets = [makeAudioAsset()];
    const selection = [
      makeAudioCue({ id: 'acue-a', startTime: 4, trimStartSec: 1.5, trimEndSec: 12 }),
      makeAudioCue({
        id: 'acue-b',
        trackId: 'track-3',
        assetId: 'audio-1',
        startTime: 9.25,
        trimStartSec: 0,
        trimEndSec: 30,
      }),
    ];

    const text = serializeAudioCuesToClipboard(selection, assets);
    // Q5: o payload NUNCA carrega conteúdo binário nem ids reais.
    expect(text).not.toContain('acue-a');
    expect(text).not.toContain('track-2');
    expect(text).not.toContain('blob-1');

    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.format).toBe('audio-cues');
    expect(result.envelope.version).toBe(1);
    expect(result.envelope.cues).toHaveLength(2);
    expect(result.envelope.cues[0]).toEqual({
      assetName: 'trilha.mp3',
      startTimeSec: 4,
      trimStartSec: 1.5,
      trimEndSec: 12,
    });
    expect(result.envelope.cues[1]).toEqual({
      assetName: 'trilha.mp3',
      startTimeSec: 9.25,
      trimStartSec: 0,
      trimEndSec: 30,
    });
  });

  it('skip defensivo: cue cujo assetId não existe no stash não vira entry órfã', () => {
    const text = serializeAudioCuesToClipboard(
      [makeAudioCue({ assetId: 'audio-999' }), makeAudioCue()],
      [makeAudioAsset()]
    );
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.cues).toHaveLength(1);
  });

  it('rejeições atômicas de envelope: lista vazia, JSON inválido e formato desconhecido', () => {
    expect(parseClipboardText(audioEnvelopeJson([])).ok).toBe(false);
    expect(parseClipboardText('{náo é json').ok).toBe(false);
    const wrongFormat = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'audio-things',
      version: 1,
      cues: [validAudioEntryRaw()],
    });
    const res = parseClipboardText(wrongFormat);
    expect(res.ok).toBe(false);
  });

  it('validação entry-a-entry: assetName/tempos inválidos recusam o payload INTEIRO', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ assetName: '' }, 'assetName'],
      [{ assetName: 42 }, 'assetName'],
      [{ startTimeSec: -1 }, 'startTimeSec'],
      [{ startTimeSec: Number.NaN }, 'startTimeSec'],
      [{ trimStartSec: -0.5 }, 'trimStartSec'],
      [{ trimEndSec: 0.5, trimStartSec: 0.5 }, 'trimEndSec'], // trecho nulo/invertido
      [{ trimEndSec: Number.POSITIVE_INFINITY }, 'trimEndSec'],
    ];
    for (const [overrides, field] of cases) {
      const text = audioEnvelopeJson([validAudioEntryRaw(), validAudioEntryRaw(overrides)]);
      const result = parseClipboardText(text);
      expect(result.ok, `expected rejection for ${JSON.stringify(overrides)}`).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_CUE');
      expect(result.detail?.field).toBe(field);
      expect(result.detail?.cueIndex).toBe(1); // atômico: índice do offender
    }
  });

  it('campos extras desconhecidos são ignorados (tolerância de evolução)', () => {
    const text = audioEnvelopeJson([
      validAudioEntryRaw({ bytesBase64: 'AAA', id: 'acue-x' }),
    ]);
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.cues[0]).toEqual({
      assetName: 'trilha.mp3',
      startTimeSec: 2.5,
      trimStartSec: 0.5,
      trimEndSec: 9,
    });
  });
});

describe('ShowClipboard — variante de camada de áudio no formato "layer" (T014)', () => {
  function audioLayerJson(
    layer: Record<string, unknown>,
    extra: Record<string, unknown> = {}
  ): string {
    return JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      layer,
      ...extra,
    });
  }

  const validAudioLayer = (): Record<string, unknown> => ({
    name: 'Música',
    visible: true,
    kind: 'audio',
    tracks: [{ ref: 't0', name: 'Faixa 1' }],
    audioCues: [
      {
        trackRef: 't0',
        assetName: 'trilha.mp3',
        startTimeSec: 3,
        trimStartSec: 0,
        trimEndSec: 20,
      },
    ],
  });

  it('roundtrip de camada de áudio preserva kind, tracks e blocos com refs locais', () => {
    const layer: ShowLayer = {
      id: 'layer-2',
      name: 'Música',
      kind: 'audio',
      collapsed: false,
      visible: true,
    };
    const tracks: ShowTrack[] = [{ id: 'track-2', layerId: 'layer-2', name: 'Faixa 1' }];
    const assets = [makeAudioAsset()];
    const cues = [makeAudioCue()];

    const text = serializeAudioLayerToClipboard(layer, tracks, cues, assets);
    expect(text).not.toContain('layer-2');
    expect(text).not.toContain('track-2');

    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.envelope.format).toBe('layer');
    if (result.envelope.format !== 'layer') return;
    expect(result.envelope.layer.kind).toBe('audio');
    expect(result.envelope.layer.audioCues).toHaveLength(1);
    expect(result.envelope.layer.audioCues![0]).toEqual({
      trackRef: 't0',
      assetName: 'trilha.mp3',
      startTimeSec: 4,
      trimStartSec: 1.5,
      trimEndSec: 12,
    });
  });

  it('cross-type FR-012: camada de áudio com "cues" de fogos (ou vice-versa) é recusada', () => {
    // Camada audio com cues de fogos ⇒ recusa.
    const mixed = validAudioLayer();
    mixed.cues = [validCueRaw()];
    expect(parseClipboardText(audioLayerJson(mixed)).ok).toBe(false);

    // Camada de fogos (sem kind) carregando audioCues ⇒ recusa.
    const fwWithAudio = {
      name: 'X',
      visible: true,
      tracks: [{ ref: 't0', name: 'A' }],
      cues: [validCueRaw()],
      audioCues: [
        { trackRef: 't0', assetName: 'a.mp3', startTimeSec: 0, trimStartSec: 0, trimEndSec: 5 },
      ],
    };
    expect(parseClipboardText(audioLayerJson(fwWithAudio)).ok).toBe(false);

    // Camada de áudio sem audioCues/vazia é permitida (camada vazia é colável).
    const empty = validAudioLayer();
    delete empty.audioCues;
    expect(parseClipboardText(audioLayerJson(empty)).ok).toBe(true);

    // trackRef inexistente numa camada de áudio ⇒ INVALID_CUE.
    const orphan = validAudioLayer();
    (orphan.audioCues as Array<Record<string, unknown>>)[0].trackRef = 't9';
    const res = parseClipboardText(audioLayerJson(orphan));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.detail?.field).toBe('trackRef');
  });
});

describe('ShowStore — colagem "audio-cues" exige asset por nome no stash (T014/FR-011)', () => {
  function makeAudioPasteStore(): { store: ShowStore } {
    const store = new ShowStore();
    store.addLayer('Camada Áudio', { kind: 'audio' });
    store.importAudioAsset({
      name: 'trilha.wav',
      format: 'wav',
      durationSec: 10,
      bytes: new Uint8Array([1, 2, 3]),
    });
    store.updateView({ activeLayerId: 'layer-2' });
    return { store };
  }

  it('cola blocos quando o asset existe POR NOME no stash destino', () => {
    const { store } = makeAudioPasteStore();
    const text = audioEnvelopeJson([
      validAudioEntryRaw({ assetName: 'trilha.wav', startTimeSec: 5, trimStartSec: 1, trimEndSec: 6 }),
    ]);
    const result = store.pasteAudioCuesEnvelope(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pastedCount).toBe(1);
    const cues = store.getProject().audioCues ?? [];
    expect(cues).toHaveLength(1);
    expect(cues[0].assetId).toBe('audio-1');
    expect(cues[0].trimStartSec).toBe(1);
    expect(cues[0].trimEndSec).toBe(6);
  });

  it('recusa com instrução de reimportação quando o nome não existe no stash (FR-011)', () => {
    const { store } = makeAudioPasteStore();
    const text = audioEnvelopeJson([
      validAudioEntryRaw({ assetName: 'ausente.mp3' }),
    ]);
    const result = store.pasteAudioCuesEnvelope(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toMatch(/reimport/i);
    expect(store.getProject().audioCues ?? []).toHaveLength(0); // atômico
  });

  it('cross-type FR-012: colar audio-cues com camada de fogos ativa é recusado', () => {
    const { store } = makeAudioPasteStore();
    store.updateView({ activeLayerId: 'layer-1' }); // camada de FOGOS
    const text = audioEnvelopeJson([validAudioEntryRaw({ assetName: 'trilha.wav' })]);
    const result = store.pasteAudioCuesEnvelope(text);
    expect(result.ok).toBe(false);
    expect(store.getProject().audioCues ?? []).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Feature 015 (T022) — envelope 'cues' com explosionScalePct + preservação
// Contract: specs/015-burst-depth-explosion-scale/data-model.md §5.2
// ---------------------------------------------------------------------------

describe('ShowClipboard — explosionScalePct no envelope "cues" (feature 015 / T022)', () => {
  it('roundtrips optional explosionScalePct faithfully (padrão dos campos trajectory)', () => {
    const cue = makeCue({ explosionScalePct: 137 });
    const result = parseClipboardText(serializeCuesToClipboard([cue]));
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'cues') return;
    expect(result.envelope.cues[0]).toMatchObject({ explosionScalePct: 137 });
  });

  it('omits explosionScalePct when absent (auto => 100% por resolução)', () => {
    const text = serializeCuesToClipboard([makeCue()]);
    expect(text).not.toContain('explosionScalePct');
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.envelope.format === 'cues' &&
        result.envelope.cues[0].explosionScalePct
    ).toBeUndefined();
  });

  it('rejects out-of-range explosionScalePct atomically with an actionable message (sem clamp silencioso)', () => {
    for (const value of [
      SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT - 1,
      SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT + 1,
      0,
      -50,
      1000,
    ]) {
      const result = parseClipboardText(
        envelopeJson([validCueRaw({ explosionScalePct: value })])
      );
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_CUE');
      expect(result.detail?.field).toBe('explosionScalePct');
      // Mensagem acionável cita a faixa segura 25..400
      expect(result.message).toMatch(/25/);
      expect(result.message).toMatch(/400/);
    }
  });

  it('rejects non-finite explosionScalePct (NaN/Infinity/strings)', () => {
    for (const value of ['abc', Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = parseClipboardText(
        envelopeJson([validCueRaw({ explosionScalePct: value })])
      );
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_CUE');
      expect(result.detail?.field).toBe('explosionScalePct');
    }
  });

  it('is ATOMIC: um cue com escala inválida recusa o payload inteiro', () => {
    const result = parseClipboardText(
      envelopeJson([
        validCueRaw({ startTime: 1.0 }),
        validCueRaw({ id: 'ignored', startTime: 2.0, explosionScalePct: 999 }),
        validCueRaw({ startTime: 3.0 }),
      ])
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('INVALID_CUE');
  });

  it('accepts boundary scales 25 and 400', () => {
    const result = parseClipboardText(
      envelopeJson([
        validCueRaw({ explosionScalePct: SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT }),
        validCueRaw({ startTime: 2.0, explosionScalePct: SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT }),
      ])
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const cues = result.envelope.format === 'cues' ? result.envelope.cues : [];
    expect(cues[0]).toMatchObject({
      explosionScalePct: SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT,
    });
    expect(cues[1]).toMatchObject({
      explosionScalePct: SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT,
    });
  });

  it('carries explosionScalePct inside the "layer" format too (validação compartilhada)', () => {
    const layer = makeLayer();
    const tracks = [makeTrack()];
    const cues = [makeCue({ id: 'cue-a', trackId: 'track-1', explosionScalePct: 250 })];
    const text = serializeLayerToClipboard(layer, tracks, cues);
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'layer') return;
    expect(result.envelope.layer.cues[0]).toMatchObject({ explosionScalePct: 250 });

    // Valor inválido dentro de layer => recusa atômica (mesma tabela)
    const badText = serializeLayerToClipboard(
      makeLayer(),
      [makeTrack()],
      [makeCue({ id: 'cue-a', trackId: 'track-1', explosionScalePct: 500 })]
    );
    const badResult = parseClipboardText(badText);
    expect(badResult.ok).toBe(false);
  });

  it('roundtrips layer burstDepthCm through the "layer" format (cenário 5 — cola preserva override)', () => {
    const layer = makeLayer({ burstDepthCm: 1500 });
    const text = serializeLayerToClipboard(layer, [makeTrack()], []);
    expect(text).toContain('burstDepthCm');
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'layer') return;
    expect(result.envelope.layer.burstDepthCm).toBe(1500);
  });

  it('refuses burstDepthCm on audio layers and out-of-range values in the "layer" format', () => {
    // Camada de áudio não possui profundidade de explosão (paridade FR-012/launch depth)
    const audioText = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      layer: {
        name: 'Trilha',
        visible: true,
        kind: 'audio',
        burstDepthCm: 1500,
        tracks: [{ ref: 't0', name: 'Faixa 1' }],
        cues: [],
        audioCues: [],
      },
    });
    const audioResult = parseClipboardText(audioText);
    expect(audioResult.ok).toBe(false);
    if (audioResult.ok) return;
    expect(audioResult.reason).toBe('INVALID_ENVELOPE');

    // Fora de faixa => recusa com mensagem acionável citando os limites em cm
    const badDepthText = JSON.stringify({
      app: CLIPBOARD_APP_ID,
      format: 'layer',
      version: CLIPBOARD_ENVELOPE_VERSION,
      layer: {
        name: 'Camada X',
        visible: true,
        burstDepthCm: 120,
        tracks: [{ ref: 't0', name: 'Faixa 1' }],
        cues: [],
      },
    });
    const badResult = parseClipboardText(badDepthText);
    expect(badResult.ok).toBe(false);
    if (badResult.ok) return;
    expect(badResult.reason).toBe('INVALID_ENVELOPE');
    expect(badResult.message).toMatch(/250/);
  });
});

// ---------------------------------------------------------------------------
// Feature 023 (T018/T030) — decisões de subida por camada/cue no clipboard
// Contract: specs/023-scoped-rocket-hiding/data-model.md §5
// Envelope v1 mantido: ausente = herdar (compatibilidade por ausência).
// ---------------------------------------------------------------------------

describe('ShowClipboard — hideAscentVisuals/muteLaunchAudio (feature 023 / T018)', () => {
  it('roundtrips the tri-state on cues: true/false gravados, ausente não serializa', () => {
    const text = serializeCuesToClipboard([
      makeCue({ id: 'cue-a', hideAscentVisuals: true }),
      makeCue({ id: 'cue-b', startTime: 5, muteLaunchAudio: false }),
      makeCue({ id: 'cue-c', startTime: 9, hideAscentVisuals: false, muteLaunchAudio: true }),
      makeCue({ id: 'cue-d', startTime: 13 }), // herdar — campos omitidos
    ]);
    expect(text).not.toContain('cue-a'); // ids nunca cruzam o wire
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'cues') return;
    expect(result.envelope.cues[0]).toMatchObject({ hideAscentVisuals: true });
    expect(result.envelope.cues[0].muteLaunchAudio).toBeUndefined();
    expect(result.envelope.cues[1]).toMatchObject({ muteLaunchAudio: false });
    expect(result.envelope.cues[2]).toMatchObject({
      hideAscentVisuals: false,
      muteLaunchAudio: true,
    });
    // herdar = ausência literal no payload (envelope antigo valida por ausência)
    expect('hideAscentVisuals' in result.envelope.cues[3]).toBe(false);
    expect('muteLaunchAudio' in result.envelope.cues[3]).toBe(false);
  });

  it('rejects non-boolean ascent values on cues atomically (INVALID_CUE com field)', () => {
    for (const value of ['true', 1, null, {}]) {
      const r1 = parseClipboardText(
        envelopeJson([validCueRaw({ hideAscentVisuals: value })])
      );
      expect(r1.ok).toBe(false);
      if (r1.ok) continue;
      expect(r1.reason).toBe('INVALID_CUE');
      expect(r1.detail?.field).toBe('hideAscentVisuals');

      const r2 = parseClipboardText(
        envelopeJson([validCueRaw({ muteLaunchAudio: value })])
      );
      expect(r2.ok).toBe(false);
      if (r2.ok) continue;
      expect(r2.reason).toBe('INVALID_CUE');
      expect(r2.detail?.field).toBe('muteLaunchAudio');
    }
  });

  it('roundtrips the tri-state on layers and carries cue overrides inside "layer"', () => {
    const layer = makeLayer({ hideAscentVisuals: true, muteLaunchAudio: false });
    const cues = [makeCue({ id: 'cue-a', trackId: 'track-1', hideAscentVisuals: false })];
    const text = serializeLayerToClipboard(layer, [makeTrack()], cues);
    const result = parseClipboardText(text);
    expect(result.ok).toBe(true);
    if (!result.ok || result.envelope.format !== 'layer') return;
    expect(result.envelope.layer.hideAscentVisuals).toBe(true);
    expect(result.envelope.layer.muteLaunchAudio).toBe(false);
    expect(result.envelope.layer.cues[0]).toMatchObject({ hideAscentVisuals: false });
  });

  it('omits layer ascent fields when undefined (herdar) and on audio layers', () => {
    const inherit = serializeLayerToClipboard(makeLayer(), [makeTrack()], []);
    expect(inherit).not.toContain('hideAscentVisuals');
    expect(inherit).not.toContain('muteLaunchAudio');

    // Serializer de camada de áudio nunca grava os campos (parity burst 015).
    const audioLayer: ShowLayer = {
      id: 'layer-2',
      name: 'Música',
      kind: 'audio',
      collapsed: false,
      visible: true,
    };
    const audioText = serializeAudioLayerToClipboard(
      audioLayer,
      [{ id: 'track-2', layerId: 'layer-2', name: 'Faixa 1' }],
      [],
      [makeAudioAsset()]
    );
    expect(audioText).not.toContain('hideAscentVisuals');
    expect(audioText).not.toContain('muteLaunchAudio');
  });

  it('refuses ascent fields present on an audio layer payload (INVALID_ENVELOPE)', () => {
    for (const field of ['hideAscentVisuals', 'muteLaunchAudio']) {
      const text = JSON.stringify({
        app: CLIPBOARD_APP_ID,
        format: 'layer',
        version: CLIPBOARD_ENVELOPE_VERSION,
        layer: {
          name: 'Trilha',
          visible: true,
          kind: 'audio',
          [field]: true,
          tracks: [{ ref: 't0', name: 'Faixa 1' }],
          cues: [],
          audioCues: [],
        },
      });
      const result = parseClipboardText(text);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe('INVALID_ENVELOPE');
    }
  });

  it('old envelopes without the new fields still validate (compat por ausência)', () => {
    // Envelope v1 pré-feature 023: sem os campos — parseia normalmente.
    const legacy = envelopeJson([validCueRaw()]);
    expect(parseClipboardText(legacy).ok).toBe(true);
  });
});
