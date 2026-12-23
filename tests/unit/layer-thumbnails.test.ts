// Feature 013 / T003 — pure geometry of layer thumbnails (FR-001..FR-004).
// Covers: global-axis clamps, effective color resolution (incl. the documented
// `random -> #ffffff` quirk), trackId->layerId grouping, stable ordering by
// startSec, empty-layer state, and fingerprint determinism/sensitivity
// (data-model.md Entidades 2 e 3; contracts/layer-thumbnails.md §1).
import { describe, expect, it } from 'vitest';
import {
  buildLayerThumbMarks,
  buildLayerThumbRows,
  layerThumbFingerprint,
  layerThumbRowsFingerprint,
  LayerThumbMark,
} from '../../src/show/LayerThumbnails';
import { resolveCueColorHex, resolveCueTiming } from '../../src/show/FireworkTiming';
import { SHOW_LIMITS, ShowCue, ShowProject } from '../../src/show/ShowTypes';

function makeCue(overrides: Partial<ShowCue> & Pick<ShowCue, 'id' | 'trackId' | 'startTime'>): ShowCue {
  return {
    type: 'peony',
    colorPalette: 'authentic',
    seed: SHOW_LIMITS.MIN_SEED,
    x: 0.5,
    y: 0.4,
    ...overrides,
  };
}

function makeProject(overrides: {
  durationSec?: number;
  layers?: ShowProject['layers'];
  tracks?: ShowProject['tracks'];
  cues?: ShowCue[];
}): ShowProject {
  return {
    title: 'Teste',
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
    durationSec: overrides.durationSec ?? 60,
    settings: {
      waterEnabled: false,
      loopShow: false,
      muted: false,
      scenario: 'black',
    },
    layers: overrides.layers ?? [
      { id: 'layer-a', name: 'Camada A', collapsed: false, visible: true },
    ],
    tracks: overrides.tracks ?? [{ id: 'track-a1', layerId: 'layer-a', name: 'Faixa 1' }],
    cues: overrides.cues ?? [],
    view: {
      playheadSec: 0,
      zoomPxPerSec: 64,
      snapEnabled: true,
      selectedCueIds: [],
      timelineHeightPx: SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX,
    },
  };
}

describe('buildLayerThumbMarks', () => {
  it('maps each cue of the layer to a mark with timing duration and effective color', () => {
    const cue = makeCue({ id: 'cue-1', trackId: 'track-a1', startTime: 10 });
    const project = makeProject({ cues: [cue] });
    const marks = buildLayerThumbMarks(project, 'layer-a');

    expect(marks).toHaveLength(1);
    expect(marks[0].startSec).toBe(10);
    // data-model.md Entidade 2: durationSec = resolveCueTiming(cue).totalDurationSec
    expect(marks[0].durationSec).toBe(resolveCueTiming(cue).totalDurationSec);
    expect(marks[0].durationSec).toBeGreaterThan(0);
    expect(marks[0].colorHex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('clamps startSec into [0, durationSec] and never lets a mark overflow the show end', () => {
    const before = makeCue({ id: 'cue-neg', trackId: 'track-a1', startTime: -5 });
    const after = makeCue({ id: 'cue-after', trackId: 'track-a1', startTime: 90 });
    const nearEnd = makeCue({ id: 'cue-end', trackId: 'track-a1', startTime: 58 });
    const project = makeProject({ durationSec: 60, cues: [before, after, nearEnd] });
    const marks = buildLayerThumbMarks(project, 'layer-a');

    const byStart = new Map(marks.map((m) => [m.startSec, m]));
    expect(byStart.has(0)).toBe(true); // negative start clamps to 0
    const endMark = byStart.get(60)!;
    expect(endMark.startSec).toBe(60);
    expect(endMark.durationSec).toBeGreaterThanOrEqual(0);
    for (const mark of marks) {
      expect(mark.startSec).toBeGreaterThanOrEqual(0);
      expect(mark.startSec).toBeLessThanOrEqual(60);
      expect(mark.startSec + mark.durationSec).toBeLessThanOrEqual(60);
    }
  });

  it('resolves the documented effective colors (random -> #ffffff, custom normalized, authentic passthrough)', () => {
    const randomCue = makeCue({
      id: 'cue-rand',
      trackId: 'track-a1',
      startTime: 5,
      colorPalette: 'random',
    });
    const customCue = makeCue({
      id: 'cue-custom',
      trackId: 'track-a1',
      startTime: 15,
      colorPalette: 'custom',
      customColorHex: '#FF8800',
    });
    const badCustomCue = makeCue({
      id: 'cue-badcustom',
      trackId: 'track-a1',
      startTime: 25,
      colorPalette: 'custom',
      customColorHex: 'not-a-color',
    });
    const project = makeProject({ cues: [randomCue, customCue, badCustomCue] });
    const marks = buildLayerThumbMarks(project, 'layer-a');
    const byStart = new Map(marks.map((m) => [m.startSec, m]));

    // Quirk documentado (contracts/layer-thumbnails.md §1): paleta random -> branco.
    expect(byStart.get(5)!.colorHex).toBe('#ffffff');
    // custom normalizado para #rrggbb minúsculo.
    expect(byStart.get(15)!.colorHex).toBe('#ff8800');
    // custom inválido cai no fallback padrão do repo.
    expect(byStart.get(25)!.colorHex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('groups cues by trackId -> layerId and ignores cues of other layers or unknown tracks', () => {
    const project = makeProject({
      layers: [
        { id: 'layer-a', name: 'Camada A', collapsed: false, visible: true },
        { id: 'layer-b', name: 'Camada B', collapsed: false, visible: true },
      ],
      tracks: [
        { id: 'track-a1', layerId: 'layer-a', name: 'Faixa 1' },
        { id: 'track-b1', layerId: 'layer-b', name: 'Faixa 1' },
      ],
      cues: [
        makeCue({ id: 'cue-a', trackId: 'track-a1', startTime: 5 }),
        makeCue({ id: 'cue-b', trackId: 'track-b1', startTime: 8 }),
        makeCue({ id: 'cue-orphan', trackId: 'track-desaparecida', startTime: 12 }),
      ],
    });

    const marksA = buildLayerThumbMarks(project, 'layer-a');
    expect(marksA).toHaveLength(1);
    expect(marksA[0].startSec).toBe(5);

    const marksB = buildLayerThumbMarks(project, 'layer-b');
    expect(marksB).toHaveLength(1);
    expect(marksB[0].startSec).toBe(8);

    expect(buildLayerThumbMarks(project, 'layer-inexistente')).toEqual([]);
  });

  it('returns marks sorted by startSec ascending (stable for equal starts)', () => {
    const project = makeProject({
      cues: [
        makeCue({ id: 'cue-3', trackId: 'track-a1', startTime: 30 }),
        makeCue({ id: 'cue-1', trackId: 'track-a1', startTime: 10 }),
        makeCue({ id: 'cue-2', trackId: 'track-a1', startTime: 20 }),
      ],
    });
    const marks = buildLayerThumbMarks(project, 'layer-a');
    expect(marks.map((m) => m.startSec)).toEqual([10, 20, 30]);

    // Starts iguais: ordem de inserção preservada (sort estável).
    const tied = makeProject({
      cues: [
        makeCue({ id: 'tie-1', trackId: 'track-a1', startTime: 10, colorPalette: 'gold' }),
        makeCue({ id: 'tie-2', trackId: 'track-a1', startTime: 10, colorPalette: 'violet' }),
      ],
    });
    const tiedMarks = buildLayerThumbMarks(tied, 'layer-a');
    expect(tiedMarks).toHaveLength(2);
    expect(tiedMarks[0].startSec).toBe(10);
    expect(tiedMarks[1].startSec).toBe(10);
    // Cores distintas confirmam a ordem de inserção (gold antes de violet).
    const goldHex = resolveCueColorHex('peony', 'gold');
    const violetHex = resolveCueColorHex('peony', 'violet');
    expect(goldHex).not.toBe(violetHex);
    expect(tiedMarks.map((m) => m.colorHex)).toEqual([goldHex, violetHex]);
  });

  it('returns an empty array for a layer without cues (FR-004 empty state)', () => {
    const project = makeProject({ cues: [] });
    expect(buildLayerThumbMarks(project, 'layer-a')).toEqual([]);
  });

  it('is a pure function: repeated calls on the same project yield equal marks', () => {
    const project = makeProject({
      cues: [
        makeCue({ id: 'cue-1', trackId: 'track-a1', startTime: 10 }),
        makeCue({ id: 'cue-2', trackId: 'track-a1', startTime: 4, colorPalette: 'random' }),
      ],
    });
    const first = buildLayerThumbMarks(project, 'layer-a');
    const second = buildLayerThumbMarks(project, 'layer-a');
    expect(second).toEqual(first);
  });
});

describe('layerThumbFingerprint', () => {
  const mark = (startSec: number, durationSec = 3, colorHex = '#ff0000'): LayerThumbMark => ({
    startSec,
    durationSec,
    colorHex,
  });

  it('is deterministic: same marks -> same fingerprint', () => {
    const marks = [mark(5), mark(12.5, 4, '#00ff00')];
    expect(layerThumbFingerprint(marks)).toBe(layerThumbFingerprint(marks));
  });

  it('is sensitive to any change of startSec, durationSec or colorHex', () => {
    const base = [mark(5), mark(12)];
    const baseFp = layerThumbFingerprint(base);
    expect(layerThumbFingerprint([mark(5.01), mark(12)])).not.toBe(baseFp);
    expect(layerThumbFingerprint([mark(5), mark(12, 3.5)])).not.toBe(baseFp);
    expect(layerThumbFingerprint([mark(5), mark(12, 3, '#00ff00')])).not.toBe(baseFp);
  });

  it('depends on mark order (marks are already sorted by startSec upstream)', () => {
    expect(layerThumbFingerprint([mark(5), mark(12)])).not.toBe(
      layerThumbFingerprint([mark(12), mark(5)])
    );
  });

  it('quantizes to ~2 decimals: sub-cent differences collapse, cent-level differences do not', () => {
    // 0.001s de diferença some na quantização (custo baixo do diff por fingerprint).
    expect(layerThumbFingerprint([mark(10.0)])).toBe(layerThumbFingerprint([mark(10.001)]));
    // 0.02s de diferença altera o fingerprint.
    expect(layerThumbFingerprint([mark(10.0)])).not.toBe(layerThumbFingerprint([mark(10.02)]));
  });

  it('handles the empty mark list', () => {
    expect(typeof layerThumbFingerprint([])).toBe('string');
    expect(layerThumbFingerprint([])).toBe(layerThumbFingerprint([]));
  });
});

describe('buildLayerThumbRows & layerThumbRowsFingerprint', () => {
  it('groups cues into one sorted row per canonical track of the layer', () => {
    const project = makeProject({
      durationSec: 30,
      layers: [
        { id: 'L1', name: 'Camada 1', collapsed: false, visible: true },
        { id: 'L2', name: 'Camada 2', collapsed: false, visible: true },
      ],
      tracks: [
        { id: 'T1', layerId: 'L1', name: 'Faixa 1' },
        { id: 'T2', layerId: 'L1', name: 'Faixa 2' },
        { id: 'T3', layerId: 'L1', name: 'Faixa 3' },
        { id: 'T4', layerId: 'L2', name: 'Faixa 1' },
      ],
      cues: [
        makeCue({ id: 'c1', trackId: 'T1', startTime: 9 }),
        makeCue({ id: 'c2', trackId: 'T1', startTime: 2 }),
        makeCue({ id: 'c3', trackId: 'T2', startTime: 5 }),
        makeCue({ id: 'c4', trackId: 'T3', startTime: 7 }),
        makeCue({ id: 'c5', trackId: 'T4', startTime: 1 }),
      ],
    });

    const rows = buildLayerThumbRows(project, 'L1');
    expect(rows).toHaveLength(3);
    expect(rows[0].map((m) => m.startSec)).toEqual([2, 9]);
    expect(rows[1].map((m) => m.startSec)).toEqual([5]);
    expect(rows[2].map((m) => m.startSec)).toEqual([7]);
  });

  it('changes fingerprint when a cue moves between tracks', () => {
    const mark: LayerThumbMark = { startSec: 5, durationSec: 3, colorHex: '#ffaa00' };
    expect(layerThumbRowsFingerprint([[mark], []])).not.toBe(
      layerThumbRowsFingerprint([[], [mark]])
    );
  });
});