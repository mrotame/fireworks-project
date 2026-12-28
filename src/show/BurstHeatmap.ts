import { resolveCueBurstDepth } from './BurstDepth';
import { estimateAscentDuration } from './FireworkTiming';
import { LAUNCH_DEPTH_LIMITS } from './LaunchDepth';
import { SHOW_LIMITS } from './ShowTypes';
import type { ShowCue, ShowLayer, ShowProject } from './ShowTypes';

/** Fixed grid resolution for both views (research R3). */
export const HEATMAP_GRID_W = 96;
export const HEATMAP_GRID_H = 54;

/** Integer splat radius: a symmetric 5x5 kernel deposits exactly weight 1.0 per cue. */
export const HEATMAP_SPLAT_RADIUS = 2;

/** Default UI slider values (feature 020 quick tweak). */
export const HEATMAP_DEFAULT_SENSITIVITY_PCT = 85;
export const HEATMAP_DEFAULT_AREA_PCT = 40;
export const HEATMAP_MIN_PCT = 0;
export const HEATMAP_MAX_PCT = 200;

/**
 * Map the UI "Área" slider (0–200%) to grid splat radius.
 * At 40% (default), returns the original HEATMAP_SPLAT_RADIUS (2 cells).
 * At 100%, returns 5 cells (~full typical firework burst radius).
 * At 200%, returns 10 cells.
 */
export function heatmapAreaPctToRadius(areaPct: number): number {
  const clamped = Number.isFinite(areaPct)
    ? Math.max(HEATMAP_MIN_PCT, Math.min(HEATMAP_MAX_PCT, areaPct))
    : HEATMAP_DEFAULT_AREA_PCT;
  return (clamped / HEATMAP_DEFAULT_AREA_PCT) * HEATMAP_SPLAT_RADIUS;
}

/**
 * Central kernel weight of an isolated cue fully inside the grid (research R3/Q6):
 * `w(0,0) / sum(all weights)` with `w = max(0, 1 - dist / (R + 1))`.
 */
function computeKernelWeights(): number[] {
  const r = HEATMAP_SPLAT_RADIUS;
  const weights: number[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const dist = Math.sqrt(dx * dx + dy * dy);
      weights.push(Math.max(0, 1 - dist / (r + 1)));
    }
  }
  return weights;
}

const KERNEL_WEIGHTS = computeKernelWeights();
const KERNEL_SIDE = HEATMAP_SPLAT_RADIUS * 2 + 1;

export const HEATMAP_SINGLE_CUE_PEAK = (() => {
  let sum = 0;
  for (const w of KERNEL_WEIGHTS) sum += w;
  // Row-major kernel from (-R,-R): the center weight sits at (R * SIDE + R).
  return KERNEL_WEIGHTS[HEATMAP_SPLAT_RADIUS * KERNEL_SIDE + HEATMAP_SPLAT_RADIUS] / sum;
})();

/** Q6 normalization floor: isolated bursts stay cold (`peak / normMax <= 0.25`). */
export const HEATMAP_MIN_MAX_HEAT = 4 * HEATMAP_SINGLE_CUE_PEAK;

export type HeatmapView = 'front' | 'top';

/** Canonical burst point of a cue, derived purely from authorship (data-model §BurstPoint). */
export interface BurstPoint {
  cueId: string;
  /** Clamped normalized horizontal stage coordinate [0..1]. */
  nx: number;
  /** Clamped normalized sky Y (0 = top) [0..1]. */
  ny: number;
  /** Effective burst-plane depth in cm within LAUNCH_DEPTH_LIMITS. */
  depthCm: number;
  /** startTime + resolved ascent seconds (mine => ascent 0) (R2/Q4). */
  detonationSec: number;
}

export interface HeatmapTimeRange {
  start: number;
  end: number;
}

/** Scope of a heatmap computation (data-model §HeatmapScope). */
export interface HeatmapScope {
  view?: HeatmapView;
  /** Default false: only cues from visible layers contribute (Q3). */
  includeHiddenLayers?: boolean;
  /** Explicit restriction (UI selection / MCP param); undefined = global scope. `[]` is an error. */
  cueIds?: string[];
  /** Optional detonation-time window filter (R2). */
  timeRangeSec?: HeatmapTimeRange;
  /** Optional continuous splat radius in grid cells (defaults to HEATMAP_SPLAT_RADIUS = 2). */
  splatRadius?: number;
}

/** Reusable internal accumulation buffer (data-model §HeatmapGrid). */
export interface HeatmapGrid {
  width: number;
  height: number;
  heat: Float32Array;
  maxHeat: number;
  normMax: number;
  cueCount: number;
}

/** Sparse serializable result shared by UI and MCP (data-model §HeatmapResult). */
export interface HeatmapResult {
  view: HeatmapView;
  grid: { width: number; height: number };
  /** Only cells with heat > 0, ordered by (y, x). */
  cells: Array<[x: number, y: number, heat: number]>;
  maxHeat: number;
  normMax: number;
  cueCount: number;
}

function clampNorm(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function layerForCue(project: ShowProject, cue: ShowCue): ShowLayer | undefined {
  const track = project.tracks.find((t) => t.id === cue.trackId);
  return track ? project.layers.find((l) => l.id === track.layerId) : project.layers[0];
}

/** Resolve burst points for every cue matching the scope, in canonical project order. */
export function computeBurstPoints(project: ShowProject, scope: HeatmapScope): BurstPoint[] {
  const explicitIds = scope.cueIds;
  if (explicitIds !== undefined) {
    if (explicitIds.length === 0) {
      throw new Error(
        'cueIds vazio: use escopo global (omitir cueIds) ou informe ao menos um id de fogo válido.'
      );
    }
    const known = new Set(project.cues.map((c) => c.id));
    const unknown = explicitIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new Error(
        `cueIds desconhecidos: ${unknown.join(', ')}. Verifique os ids na timeline (inspect_show).`
      );
    }
  }
  const idSet = explicitIds !== undefined ? new Set(explicitIds) : null;
  const includeHidden = scope.includeHiddenLayers === true;
  const time = scope.timeRangeSec;

  const points: BurstPoint[] = [];
  for (const cue of project.cues) {
    // Audio-kind layers never contribute heat (FR-010). Explicit ids cannot bypass this.
    const layer = layerForCue(project, cue);
    if (layer?.kind === 'audio') continue;

    // Explicit selection ignores layer visibility (US2#3); otherwise default is visible-only (Q3).
    const explicit = idSet !== null && idSet.has(cue.id);
    if (!explicit) {
      if (idSet !== null) continue; // cueIds scope: only listed cues
      if (layer && !layer.visible && !includeHidden) continue;
    }

    const detonationSec = cue.startTime + estimateAscentDuration(cue.type, cue.y);
    if (time) {
      if (!(detonationSec >= time.start && detonationSec <= time.end)) continue;
    }

    const burst = resolveCueBurstDepth(
      { settings: project.settings, layers: project.layers, tracks: project.tracks },
      cue
    );
    points.push({
      cueId: cue.id,
      nx: clampNorm(cue.x, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X),
      ny: clampNorm(cue.y, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y),
      depthCm: burst.effectiveCm,
      detonationSec,
    });
  }
  return points;
}

function gridCellFor(view: HeatmapView, p: BurstPoint): { col: number; row: number } {
  if (view === 'top') {
    const span = LAUNCH_DEPTH_LIMITS.MAX_CM - LAUNCH_DEPTH_LIMITS.MIN_CM;
    const depthNorm = clampNorm(
      (p.depthCm - LAUNCH_DEPTH_LIMITS.MIN_CM) / span,
      0,
      1
    );
    const row = Math.min(HEATMAP_GRID_H - 1, Math.floor(depthNorm * HEATMAP_GRID_H));
    const col = Math.min(HEATMAP_GRID_W - 1, Math.floor(p.nx * HEATMAP_GRID_W));
    return { col, row };
  }
  // Front view: ny = 0 is the sky top; grid rows grow downward.
  const row = Math.min(HEATMAP_GRID_H - 1, Math.floor(p.ny * HEATMAP_GRID_H));
  const col = Math.min(HEATMAP_GRID_W - 1, Math.floor(p.nx * HEATMAP_GRID_W));
  return { col, row };
}

/** Accumulate splats so each cue deposits exactly weight 1.0 (border renormalization). */
function depositSplat(
  heat: Float32Array,
  col: number,
  row: number,
  radius: number = HEATMAP_SPLAT_RADIUS
): void {
  if (radius <= 0) {
    if (col >= 0 && col < HEATMAP_GRID_W && row >= 0 && row < HEATMAP_GRID_H) {
      heat[row * HEATMAP_GRID_W + col] += 1;
    }
    return;
  }

  // Fast path for the default 5x5 kernel (bit-for-bit identical to original behavior).
  if (radius === HEATMAP_SPLAT_RADIUS) {
    const r = HEATMAP_SPLAT_RADIUS;
    let localSum = 0;
    for (let dy = -r; dy <= r; dy++) {
      const y = row + dy;
      if (y < 0 || y >= HEATMAP_GRID_H) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = col + dx;
        if (x < 0 || x >= HEATMAP_GRID_W) continue;
        localSum += KERNEL_WEIGHTS[(dy + r) * KERNEL_SIDE + (dx + r)];
      }
    }
    if (localSum <= 0) return;
    const scale = 1 / localSum;
    let i = 0;
    for (let dy = -r; dy <= r; dy++) {
      const y = row + dy;
      if (y < 0 || y >= HEATMAP_GRID_H) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = col + dx;
        if (x < 0 || x >= HEATMAP_GRID_W) continue;
        heat[y * HEATMAP_GRID_W + x] += KERNEL_WEIGHTS[i] * scale;
        i++;
      }
    }
    return;
  }

  const rInt = Math.ceil(radius);
  const denom = radius + 1;
  let localSum = 0;
  for (let dy = -rInt; dy <= rInt; dy++) {
    const y = row + dy;
    if (y < 0 || y >= HEATMAP_GRID_H) continue;
    for (let dx = -rInt; dx <= rInt; dx++) {
      const x = col + dx;
      if (x < 0 || x >= HEATMAP_GRID_W) continue;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < denom) localSum += 1 - dist / denom;
    }
  }
  if (localSum <= 0) return;
  const scale = 1 / localSum;
  for (let dy = -rInt; dy <= rInt; dy++) {
    const y = row + dy;
    if (y < 0 || y >= HEATMAP_GRID_H) continue;
    for (let dx = -rInt; dx <= rInt; dx++) {
      const x = col + dx;
      if (x < 0 || x >= HEATMAP_GRID_W) continue;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < denom) {
        heat[y * HEATMAP_GRID_W + x] += (1 - dist / denom) * scale;
      }
    }
  }
}

/** Compute (or reuse into `reuseBuffer`) the dense accumulation grid. */
export function computeBurstHeatmapGrid(
  project: ShowProject,
  scope: HeatmapScope,
  reuseBuffer?: Float32Array
): HeatmapGrid {
  const view = scope.view ?? 'front';
  const splatRadius =
    scope.splatRadius !== undefined && Number.isFinite(scope.splatRadius)
      ? Math.max(0, Math.min(12, scope.splatRadius))
      : HEATMAP_SPLAT_RADIUS;
  const heat =
    reuseBuffer ?? new Float32Array(HEATMAP_GRID_W * HEATMAP_GRID_H);
  heat.fill(0);

  const points = computeBurstPoints(project, scope);
  let maxHeat = 0;
  for (const p of points) {
    const { col, row } = gridCellFor(view, p);
    depositSplat(heat, col, row, splatRadius);
  }
  for (let i = 0; i < heat.length; i++) {
    if (heat[i] > maxHeat) maxHeat = heat[i];
  }

  return {
    width: HEATMAP_GRID_W,
    height: HEATMAP_GRID_H,
    heat,
    maxHeat,
    normMax: Math.max(maxHeat, HEATMAP_MIN_MAX_HEAT),
    cueCount: points.length,
  };
}

/** Sparse serializable result for UI rendering and MCP responses. */
export function computeBurstHeatmap(
  project: ShowProject,
  scope: HeatmapScope,
  reuseBuffer?: Float32Array
): HeatmapResult {
  const view = scope.view ?? 'front';
  const grid = computeBurstHeatmapGrid(project, scope, reuseBuffer);
  const cells: Array<[number, number, number]> = [];
  for (let y = 0; y < HEATMAP_GRID_H; y++) {
    for (let x = 0; x < HEATMAP_GRID_W; x++) {
      const heat = grid.heat[y * HEATMAP_GRID_W + x];
      if (heat > 0) cells.push([x, y, heat]);
    }
  }
  return {
    view,
    grid: { width: grid.width, height: grid.height },
    cells,
    maxHeat: grid.maxHeat,
    normMax: grid.normMax,
    cueCount: grid.cueCount,
  };
}