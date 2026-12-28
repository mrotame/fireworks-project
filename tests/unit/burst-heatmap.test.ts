import { describe, expect, it } from 'vitest';
import {
  computeBurstHeatmap,
  computeBurstHeatmapGrid,
  computeBurstPoints,
  heatmapAreaPctToRadius,
  HEATMAP_DEFAULT_AREA_PCT,
  HEATMAP_GRID_H,
  HEATMAP_GRID_W,
  HEATMAP_MIN_MAX_HEAT,
  HEATMAP_SINGLE_CUE_PEAK,
  HEATMAP_SPLAT_RADIUS,
} from '../../src/show/BurstHeatmap';
import { estimateAscentDuration } from '../../src/show/FireworkTiming';
import { LAUNCH_DEPTH_LIMITS } from '../../src/show/LaunchDepth';
import { SHOW_LIMITS } from '../../src/show/ShowTypes';
import type { ShowCue, ShowLayer, ShowProject, ShowTrack } from '../../src/show/ShowTypes';

function makeLayer(overrides: Partial<ShowLayer> = {}): ShowLayer {
  return { id: 'layer-1', name: 'Camada 1', collapsed: false, visible: true, ...overrides };
}

function makeTrack(overrides: Partial<ShowTrack> = {}): ShowTrack {
  return { id: 'track-1', layerId: 'layer-1', name: 'Faixa 1', ...overrides };
}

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

function makeProject(overrides: {
  layers?: ShowLayer[];
  tracks?: ShowTrack[];
  cues?: ShowCue[];
  audioCues?: ShowProject['audioCues'];
} = {}): ShowProject {
  return {
    title: 'Teste',
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
    durationSec: 30,
    settings: { waterEnabled: false, loopShow: false, muted: false, scenario: 'black' },
    layers: overrides.layers ?? [makeLayer()],
    tracks: overrides.tracks ?? [makeTrack()],
    cues: overrides.cues ?? [],
    audioCues: overrides.audioCues ?? [],
    view: {
      playheadSec: 0,
      zoomPxPerSec: 64,
      snapEnabled: true,
      selectedCueIds: [],
      timelineHeightPx: SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX,
    },
  };
}

function gridSum(heat: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < heat.length; i++) sum += heat[i];
  return sum;
}

describe('BurstHeatmap — computeBurstPoints', () => {
  it('derives clamped normalized positions, burst-plane depth and detonation time per cue (data-model BurstPoint)', () => {
    const project = makeProject({
      cues: [makeCue({ id: 'c1', x: SHOW_LIMITS.MAX_NORM_X + 0.5, y: -1 }), makeCue({ id: 'c2', type: 'mine' })],
    });
    const points = computeBurstPoints(project, {});
    expect(points).toHaveLength(2);
    expect(points[0].cueId).toBe('c1');
    expect(points[0].nx).toBe(SHOW_LIMITS.MAX_NORM_X);
    expect(points[0].ny).toBe(SHOW_LIMITS.MIN_NORM_Y);
    // mine: no ascent => detonation == startTime
    const mine = points.find((p) => p.cueId === 'c2')!;
    expect(mine.detonationSec).toBe(2.5);
    for (const p of points) {
      expect(p.depthCm).toBeGreaterThanOrEqual(LAUNCH_DEPTH_LIMITS.MIN_CM);
      expect(p.depthCm).toBeLessThanOrEqual(LAUNCH_DEPTH_LIMITS.MAX_CM);
      expect(p.detonationSec).toBeGreaterThanOrEqual(0);
    }
  });

  it('uses the resolved ascent time (start + estimateAscentDuration) for rockets (R2/Q4)', () => {
    const cue = makeCue({ startTime: 1.0, y: 0.3 });
    const project = makeProject({ cues: [cue] });
    const expected = 1.0 + estimateAscentDuration('peony', 0.3);
    expect(computeBurstPoints(project, {})[0].detonationSec).toBeCloseTo(expected, 2);
  });

  it('excludes audio-layer cues and audioCues from every scope (FR-010)', () => {
    const project = makeProject({
      layers: [makeLayer(), makeLayer({ id: 'layer-a', name: '♪ Música', kind: 'audio' })],
      tracks: [makeTrack(), makeTrack({ id: 'track-a', layerId: 'layer-a' })],
      cues: [makeCue({ id: 'fx' }), makeCue({ id: 'stray', trackId: 'track-a' })],
      audioCues: [
        {
          id: 'acue-1',
          trackId: 'track-a',
          assetId: 'audio-1',
          startTime: 0,
          trimStartSec: 0,
          trimEndSec: 5,
        },
      ],
    });
    const ids = computeBurstPoints(project, {}).map((p) => p.cueId);
    expect(ids).toEqual(['fx']);
  });

  it('honors includeHiddenLayers (default false) and lets explicit cueIds bypass visibility (Q3/US2#3)', () => {
    const hidden = makeLayer({ id: 'layer-h', visible: false });
    const project = makeProject({
      layers: [makeLayer(), hidden],
      tracks: [makeTrack(), makeTrack({ id: 'track-h', layerId: 'layer-h' })],
      cues: [makeCue({ id: 'seen' }), makeCue({ id: 'hidden-one', trackId: 'track-h' })],
    });
    expect(computeBurstPoints(project, {}).map((p) => p.cueId)).toEqual(['seen']);
    expect(
      computeBurstPoints(project, { includeHiddenLayers: true }).map((p) => p.cueId).sort()
    ).toEqual(['hidden-one', 'seen']);
    expect(computeBurstPoints(project, { cueIds: ['hidden-one'] }).map((p) => p.cueId)).toEqual([
      'hidden-one',
    ]);
  });

  it('filters by detonation-time window (R2)', () => {
    const rocket = makeCue({ id: 'r', startTime: 2.0, y: 0.3 });
    const mine = makeCue({ id: 'm', type: 'mine', startTime: 5.0 });
    const project = makeProject({ cues: [rocket, mine] });
    const rDet = 2.0 + estimateAscentDuration('peony', 0.3);
    const inWindow = computeBurstPoints(project, { timeRangeSec: { start: 4.5, end: 5.5 } });
    expect(inWindow.map((p) => p.cueId)).toEqual(['m']);
    const aroundRocket = computeBurstPoints(project, {
      timeRangeSec: { start: rDet - 0.1, end: rDet + 0.1 },
    });
    expect(aroundRocket.map((p) => p.cueId)).toEqual(['r']);
  });

  it('rejects empty or unknown cueIds with an actionable error (data-model HeatmapScope)', () => {
    const project = makeProject({ cues: [makeCue()] });
    expect(() => computeBurstPoints(project, { cueIds: [] })).toThrow(/cueIds/i);
    expect(() => computeBurstPoints(project, { cueIds: ['nope', 'ghost'] })).toThrow(/nope|ghost/);
  });

  it('combines cueIds with the time window and ignores layer visibility for explicit ids', () => {
    const hidden = makeLayer({ id: 'layer-h', visible: false });
    const project = makeProject({
      layers: [makeLayer(), hidden],
      tracks: [makeTrack(), makeTrack({ id: 'track-h', layerId: 'layer-h' })],
      cues: [
        makeCue({ id: 'a', startTime: 1.0 }),
        makeCue({ id: 'b', trackId: 'track-h', startTime: 9.0, type: 'mine' }),
      ],
    });
    const pts = computeBurstPoints(project, {
      cueIds: ['a', 'b'],
      timeRangeSec: { start: 8, end: 10 },
    });
    expect(pts.map((p) => p.cueId)).toEqual(['b']);
  });
});

describe('BurstHeatmap — grid accumulation (R3/Q6)', () => {
  it('conserves total heat equal to cueCount, including splats clipped at the borders', () => {
    const cues = [
      makeCue({ id: 'a', x: SHOW_LIMITS.MIN_NORM_X, y: SHOW_LIMITS.MIN_NORM_Y }),
      makeCue({ id: 'b', x: SHOW_LIMITS.MAX_NORM_X, y: SHOW_LIMITS.MAX_NORM_Y }),
      makeCue({ id: 'c', x: 0.5, y: 0.4 }),
      makeCue({ id: 'd', x: 0.31, y: 0.52 }),
      makeCue({ id: 'e', x: 0.77, y: 0.18 }),
    ];
    const project = makeProject({ cues });
    const grid = computeBurstHeatmapGrid(project, {});
    expect(grid.width).toBe(HEATMAP_GRID_W);
    expect(grid.height).toBe(HEATMAP_GRID_H);
    expect(grid.cueCount).toBe(5);
    // Exact conservation: border renormalization keeps sum == cueCount (float tolerance).
    expect(Math.abs(gridSum(grid.heat) - 5)).toBeLessThan(1e-3);
  });

  it('is deterministic: identical (project, scope) => identical heat buffer and cells', () => {
    const project = makeProject({
      cues: [
        makeCue({ id: 'a', x: 0.2, y: 0.5 }),
        makeCue({ id: 'b', x: 0.65, y: 0.22 }),
        makeCue({ id: 'c', x: 0.66, y: 0.23 }),
      ],
    });
    const g1 = computeBurstHeatmapGrid(project, {});
    const g2 = computeBurstHeatmapGrid(project, {});
    expect(Array.from(g1.heat)).toEqual(Array.from(g2.heat));
    const r1 = computeBurstHeatmap(project, {});
    const r2 = computeBurstHeatmap(project, {});
    expect(r1.cells).toEqual(r2.cells);
    expect(r1.maxHeat).toBe(r2.maxHeat);
    expect(r1.normMax).toBe(r2.normMax);
  });

  it('reuses an external buffer when provided (zero-GC contract)', () => {
    const project = makeProject({ cues: [makeCue(), makeCue({ id: 'c2', x: 0.7, y: 0.6 })] });
    const buf = new Float32Array(HEATMAP_GRID_W * HEATMAP_GRID_H);
    const g = computeBurstHeatmapGrid(project, {}, buf);
    expect(g.heat).toBe(buf);
    expect(gridSum(buf)).toBeGreaterThan(0);
  });

  it('applies the Q6 floor: an isolated burst stays cold (heat/normMax <= 0.25)', () => {
    const project = makeProject({ cues: [makeCue()] });
    const result = computeBurstHeatmap(project, {});
    expect(result.normMax).toBe(HEATMAP_MIN_MAX_HEAT);
    expect(HEATMAP_MIN_MAX_HEAT).toBe(4 * HEATMAP_SINGLE_CUE_PEAK);
    const peakCell = result.cells.reduce((a, b) => (b[2] > a[2] ? b : a));
    expect(peakCell[2] / result.normMax).toBeLessThanOrEqual(0.25 + 1e-6);
  });

  it('normalizes top-view rows by burst depth within LAUNCH_DEPTH_LIMITS (view mapping)', () => {
    const near = makeLayer({ id: 'ln', burstDepthCm: LAUNCH_DEPTH_LIMITS.MIN_CM });
    const far = makeLayer({ id: 'lf', burstDepthCm: LAUNCH_DEPTH_LIMITS.MAX_CM });
    const project = makeProject({
      layers: [near, far],
      tracks: [makeTrack(), makeTrack({ id: 'tf', layerId: 'lf' })],
      cues: [makeCue({ id: 'near' }), makeCue({ id: 'far', trackId: 'tf' })],
    });
    const result = computeBurstHeatmap(project, { view: 'top' });
    expect(result.view).toBe('top');
    // Same x, different depth => distinct rows inside the grid; monotone by depth.
    const nearCell = result.cells.find((c) => project.cues[0] && c[2] > 0)!;
    expect(nearCell[0]).toBeGreaterThanOrEqual(0);
    expect(nearCell[0]).toBeLessThan(HEATMAP_GRID_W);
    expect(nearCell[1]).toBeGreaterThanOrEqual(0);
    expect(nearCell[1]).toBeLessThan(HEATMAP_GRID_H);
    // Two distinct depths produce two separated splat bands.
    const rows = new Set(result.cells.map((c) => c[1]));
    expect(rows.size).toBeGreaterThan(1);
  });

  it('produces sparse cells sorted by (y, x) with only heat > 0 and metadata parity', () => {
    const project = makeProject({
      cues: [makeCue({ id: 'a', x: 0.2, y: 0.5 }), makeCue({ id: 'b', x: 0.8, y: 0.1 })],
    });
    const result = computeBurstHeatmap(project, {});
    expect(result.grid).toEqual({ width: HEATMAP_GRID_W, height: HEATMAP_GRID_H });
    expect(result.cueCount).toBe(2);
    for (const cell of result.cells) expect(cell[2]).toBeGreaterThan(0);
    const sorted = [...result.cells].sort((p, q) => p[1] - q[1] || p[0] - q[0]);
    expect(result.cells).toEqual(sorted);
    expect(result.maxHeat).toBeGreaterThan(0);
  });

  it('empty scope => zeroed grid, transparent map (maxHeat === 0)', () => {
    const project = makeProject({ cues: [] });
    const result = computeBurstHeatmap(project, {});
    expect(result.cueCount).toBe(0);
    expect(result.maxHeat).toBe(0);
    expect(result.cells).toEqual([]);
  });

  it('handles a dense show within the SC-001 budget (200 cues < 100 ms)', () => {
    const cues: ShowCue[] = [];
    for (let i = 0; i < 200; i++) {
      cues.push(
        makeCue({
          id: `c${i}`,
          trackId: 'track-1',
          startTime: i * 0.1,
          x: SHOW_LIMITS.MIN_NORM_X + ((i * 37) % 100) / 100 * (SHOW_LIMITS.MAX_NORM_X - SHOW_LIMITS.MIN_NORM_X),
          y: SHOW_LIMITS.MIN_NORM_Y + ((i * 53) % 100) / 100 * (SHOW_LIMITS.MAX_NORM_Y - SHOW_LIMITS.MIN_NORM_Y),
        })
      );
    }
    const project = makeProject({ cues });
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) computeBurstHeatmap(project, {});
    const elapsed = (performance.now() - t0) / 5;
    expect(elapsed).toBeLessThan(100);
  });

  it('maps Área slider percentages to splat radius and preserves total cue weight', () => {
    expect(heatmapAreaPctToRadius(0)).toBe(0);
    expect(heatmapAreaPctToRadius(HEATMAP_DEFAULT_AREA_PCT)).toBe(HEATMAP_SPLAT_RADIUS);
    expect(heatmapAreaPctToRadius(100)).toBeCloseTo(5, 5);
    expect(heatmapAreaPctToRadius(200)).toBeCloseTo(10, 5);

    const project = makeProject({ cues: [makeCue({ x: 0.5, y: 0.5 })] });
    const point = computeBurstHeatmapGrid(project, { splatRadius: 0 });
    expect(gridSum(point.heat)).toBeCloseTo(1, 5);
    expect(point.maxHeat).toBeCloseTo(1, 5);

    const def = computeBurstHeatmapGrid(project, {});
    const explicitDef = computeBurstHeatmapGrid(project, {
      splatRadius: heatmapAreaPctToRadius(HEATMAP_DEFAULT_AREA_PCT),
    });
    expect(explicitDef.heat).toEqual(def.heat);

    const wide = computeBurstHeatmapGrid(project, { splatRadius: 6 });
    expect(gridSum(wide.heat)).toBeCloseTo(1, 5);
    expect(wide.maxHeat).toBeLessThan(def.maxHeat);
  });
});