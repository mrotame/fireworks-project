import {
  HEATMAP_DEFAULT_SENSITIVITY_PCT,
  HEATMAP_GRID_H,
  HEATMAP_GRID_W,
  HEATMAP_MAX_PCT,
  HEATMAP_MIN_PCT,
} from '../show/BurstHeatmap';
import type { HeatmapResult } from '../show/BurstHeatmap';

/**
 * Feature 020 (T004): pure-render heatmap overlay over the planner stage.
 * - Front view (Q8): full-stage canvas locked to the canonical 2D reference
 *   plane (nx × ny) — a screen-space overlay, independent of the 3D camera.
 * - Top view (Q7): compact translucent minimap panel in a corner with labeled
 *   axes (Largura × Profundidade), keeping the sky visible behind.
 * Color ramp FR-003: transparent -> blue -> purple -> yellow -> orange -> red,
 * normalized by `normMax` (Q6 floor keeps isolated bursts cold).
 * No store subscription here — main.ts feeds results on demand only.
 */

interface RampStop {
  t: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

const RAMP: readonly RampStop[] = [
  { t: 0.0, r: 0, g: 0, b: 0, a: 0 },
  { t: 0.05, r: 30, g: 90, b: 255, a: 0.42 }, // azul (frio)
  { t: 0.16, r: 150, g: 40, b: 230, a: 0.58 }, // roxo
  { t: 0.32, r: 255, g: 210, b: 40, a: 0.7 }, // amarelo
  { t: 0.5, r: 255, g: 140, b: 20, a: 0.78 }, // laranja
  { t: 0.72, r: 255, g: 40, b: 10, a: 0.88 }, // vermelho (mais quente)
];

function rampColor(t: number): { r: number; g: number; b: number; a: number } {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  for (let i = 1; i < RAMP.length; i++) {
    const hi = RAMP[i];
    if (x <= hi.t) {
      const lo = RAMP[i - 1];
      const f = (x - lo.t) / Math.max(1e-6, hi.t - lo.t);
      return {
        r: Math.round(lo.r + (hi.r - lo.r) * f),
        g: Math.round(lo.g + (hi.g - lo.g) * f),
        b: Math.round(lo.b + (hi.b - lo.b) * f),
        a: lo.a + (hi.a - lo.a) * f,
      };
    }
  }
  const last = RAMP[RAMP.length - 1];
  return { r: last.r, g: last.g, b: last.b, a: last.a };
}

/**
 * UI-only sensitivity curve (user feedback 2026-12-26, boosted 2026-12-27):
 * gently lifts low values (`t < 0.25`) with a continuous exponent so secondary
 * clusters next to a dominant peak stay readable, and steepens everything above
 * `0.25` (+47% over the previous 1.9 boost) so concentrations reach
 * yellow/orange/red readily. Grid data and the MCP payload are untouched — only
 * rendering uses this.
 */
/**
 * Sensitivity curve reference: 50% maps to scale 1.0 (the original curve),
 * while the UI default is 85% (1.7×) for stronger contrast out of the box.
 */
const HEATMAP_REF_SENSITIVITY_PCT = 50;
const RAMP_COLD_T = 0.25;
const RAMP_COLD_EXP = 0.8;
const RAMP_BOOST = 2.8;

function rampIntensity(heat: number, normMax: number, sensitivityPct: number): number {
  const sensitivityScale =
    Math.max(HEATMAP_MIN_PCT, Math.min(HEATMAP_MAX_PCT, sensitivityPct)) /
    HEATMAP_REF_SENSITIVITY_PCT;
  const t = (heat / Math.max(1e-6, normMax)) * sensitivityScale;
  if (t <= 0) return 0;
  if (t <= RAMP_COLD_T) {
    return Math.pow(t / RAMP_COLD_T, RAMP_COLD_EXP) * RAMP_COLD_T;
  }
  return Math.min(1, RAMP_COLD_T + (t - RAMP_COLD_T) * RAMP_BOOST);
}

/** Upsample factor for smooth scalar-field rendering (eliminates 96×54 blockiness). */
const RENDER_SCALE = 4;
const RENDER_W = HEATMAP_GRID_W * RENDER_SCALE; // 384
const RENDER_H = HEATMAP_GRID_H * RENDER_SCALE; // 216
const TOP_CANVAS_SCALE = 2; // minimap panel display size = 192×108 CSS px

function sampleCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export class HeatmapOverlay {
  private readonly root: HTMLDivElement;
  private readonly frontCanvas: HTMLCanvasElement;
  private readonly topPanel: HTMLDivElement;
  private readonly topCanvas: HTMLCanvasElement;
  private readonly emptyLabel: HTMLSpanElement;
  private readonly offscreen: HTMLCanvasElement;
  private readonly offscreenCtx: CanvasRenderingContext2D | null;
  private readonly imageData: ImageData | null;
  private readonly scalarGrid: Float32Array;
  private visible = false;
  private view: 'front' | 'top' = 'front';
  private sensitivityPct = HEATMAP_DEFAULT_SENSITIVITY_PCT;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'heatmap-overlay';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.style.display = 'none'; // hidden until first toggle (FR-008)

    this.frontCanvas = document.createElement('canvas');
    this.frontCanvas.className = 'heatmap-front-canvas';
    this.root.appendChild(this.frontCanvas);

    this.topPanel = document.createElement('div');
    this.topPanel.className = 'heatmap-top-panel';
    this.topPanel.hidden = true;
    const title = document.createElement('span');
    title.className = 'heatmap-top-title';
    title.textContent = 'Mapa de calor — Topo';
    this.topCanvas = document.createElement('canvas');
    this.topCanvas.className = 'heatmap-top-canvas';
    this.topPanel.appendChild(title);
    this.topPanel.appendChild(this.topCanvas);
    const axes = document.createElement('span');
    axes.className = 'heatmap-top-axes';
    axes.textContent = 'Largura →   Profundidade ↑';
    this.topPanel.appendChild(axes);
    this.root.appendChild(this.topPanel);

    this.emptyLabel = document.createElement('span');
    this.emptyLabel.className = 'heatmap-empty-label';
    this.emptyLabel.textContent = 'Sem dados';
    this.emptyLabel.hidden = true;
    this.root.appendChild(this.emptyLabel);

    this.offscreen = document.createElement('canvas');
    this.offscreen.width = RENDER_W;
    this.offscreen.height = RENDER_H;
    this.offscreenCtx = this.offscreen.getContext('2d');
    this.imageData = this.offscreenCtx ? this.offscreenCtx.createImageData(RENDER_W, RENDER_H) : null;
    this.scalarGrid = new Float32Array(HEATMAP_GRID_W * HEATMAP_GRID_H);

    parent.appendChild(this.root);
    window.addEventListener('resize', () => {
      if (this.visible && this.view === 'front') this.resizeFrontCanvas();
    });
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.style.display = visible ? '' : 'none';
    if (!visible) this.clearCanvases();
  }

  public setView(view: 'front' | 'top'): void {
    this.view = view;
    this.frontCanvas.hidden = view !== 'front';
    this.topPanel.hidden = view !== 'top';
    if (this.visible && view === 'front') this.resizeFrontCanvas();
  }

  public setSensitivity(pct: number): void {
    this.sensitivityPct = Number.isFinite(pct)
      ? Math.max(HEATMAP_MIN_PCT, Math.min(HEATMAP_MAX_PCT, pct))
      : HEATMAP_DEFAULT_SENSITIVITY_PCT;
  }

  /** Render the given result for the current view; null/empty => "Sem dados". */
  public render(result: HeatmapResult | null): void {
    if (!this.visible) return;
    const empty = result === null || result.cueCount === 0;
    this.emptyLabel.hidden = !empty;
    if (this.view === 'top') {
      this.paintTop(result);
    } else {
      this.paintFrontOffscreen(result);
      this.resizeFrontCanvas();
    }
  }

  private clearCanvases(): void {
    const fctx = this.frontCanvas.getContext('2d');
    if (fctx) fctx.clearRect(0, 0, this.frontCanvas.width, this.frontCanvas.height);
    const tctx = this.topCanvas.getContext('2d');
    if (tctx) tctx.clearRect(0, 0, this.topCanvas.width, this.topCanvas.height);
    this.emptyLabel.hidden = true;
  }

  private resizeFrontCanvas(): void {
    // Feature 022 / US5 (T021): measure the overlay's own region (inside
    // #stage-viewport) instead of the whole window.
    const rootRect = this.root.getBoundingClientRect();
    const w = Math.max(
      rootRect.width > 0 ? Math.round(rootRect.width) : window.innerWidth,
      1
    );
    const h = Math.max(
      rootRect.height > 0 ? Math.round(rootRect.height) : window.innerHeight,
      1
    );
    if (this.frontCanvas.width !== w || this.frontCanvas.height !== h) {
      this.frontCanvas.width = w;
      this.frontCanvas.height = h;
    }
    const ctx = this.frontCanvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.offscreen, 0, 0, this.offscreen.width, this.offscreen.height, 0, 0, w, h);
  }

  private paintFrontOffscreen(result: HeatmapResult | null): void {
    const ctx = this.offscreenCtx;
    const img = this.imageData;
    if (!ctx || !img) return;
    const data = img.data;
    if (result === null || result.cueCount === 0) {
      data.fill(0);
      ctx.putImageData(img, 0, 0);
      return;
    }

    const grid = this.scalarGrid;
    grid.fill(0);
    for (const [x, y, heat] of result.cells) {
      if (x >= 0 && x < HEATMAP_GRID_W && y >= 0 && y < HEATMAP_GRID_H) {
        grid[y * HEATMAP_GRID_W + x] = heat;
      }
    }

    const normMax = Math.max(1e-6, result.normMax);
    const maxGx = HEATMAP_GRID_W - 1;
    const maxGy = HEATMAP_GRID_H - 1;
    const sens = this.sensitivityPct;

    // Bicubic (Catmull-Rom) upsample of the scalar heat field *before* applying
    // the color ramp so contour bands stay silky smooth with zero pixelation.
    let p = 0;
    for (let py = 0; py < RENDER_H; py++) {
      const gy = (py + 0.5) / RENDER_SCALE - 0.5;
      const y1 = Math.floor(gy);
      const ty = gy - y1;
      const r0 = Math.max(0, Math.min(maxGy, y1 - 1)) * HEATMAP_GRID_W;
      const r1 = Math.max(0, Math.min(maxGy, y1)) * HEATMAP_GRID_W;
      const r2 = Math.max(0, Math.min(maxGy, y1 + 1)) * HEATMAP_GRID_W;
      const r3 = Math.max(0, Math.min(maxGy, y1 + 2)) * HEATMAP_GRID_W;

      for (let px = 0; px < RENDER_W; px++) {
        const gx = (px + 0.5) / RENDER_SCALE - 0.5;
        const x1 = Math.floor(gx);
        const tx = gx - x1;
        const c0 = Math.max(0, Math.min(maxGx, x1 - 1));
        const c1 = Math.max(0, Math.min(maxGx, x1));
        const c2 = Math.max(0, Math.min(maxGx, x1 + 1));
        const c3 = Math.max(0, Math.min(maxGx, x1 + 2));

        const v0 = sampleCatmullRom(grid[r0 + c0], grid[r0 + c1], grid[r0 + c2], grid[r0 + c3], tx);
        const v1 = sampleCatmullRom(grid[r1 + c0], grid[r1 + c1], grid[r1 + c2], grid[r1 + c3], tx);
        const v2 = sampleCatmullRom(grid[r2 + c0], grid[r2 + c1], grid[r2 + c2], grid[r2 + c3], tx);
        const v3 = sampleCatmullRom(grid[r3 + c0], grid[r3 + c1], grid[r3 + c2], grid[r3 + c3], tx);
        const h = sampleCatmullRom(v0, v1, v2, v3, ty);

        if (h <= 1e-5) {
          data[p] = 0;
          data[p + 1] = 0;
          data[p + 2] = 0;
          data[p + 3] = 0;
        } else {
          const { r, g, b, a } = rampColor(rampIntensity(h, normMax, sens));
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = Math.round(a * 255);
        }
        p += 4;
      }
    }

    ctx.putImageData(img, 0, 0);
  }

  private paintTop(result: HeatmapResult | null): void {
    const w = HEATMAP_GRID_W * TOP_CANVAS_SCALE;
    const h = HEATMAP_GRID_H * TOP_CANVAS_SCALE;
    if (this.topCanvas.width !== w || this.topCanvas.height !== h) {
      this.topCanvas.width = w;
      this.topCanvas.height = h;
    }
    const ctx = this.topCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (result === null || result.cueCount === 0) return;
    this.paintFrontOffscreen(result);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.offscreen, 0, 0, RENDER_W, RENDER_H, 0, 0, w, h);
  }
}