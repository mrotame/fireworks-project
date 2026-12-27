import { HEATMAP_GRID_H, HEATMAP_GRID_W } from '../show/BurstHeatmap';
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
const RAMP_COLD_T = 0.25;
const RAMP_COLD_EXP = 0.8;
const RAMP_BOOST = 2.8;

function rampIntensity(heat: number, normMax: number): number {
  const t = heat / Math.max(1e-6, normMax);
  if (t <= 0) return 0;
  if (t <= RAMP_COLD_T) {
    return Math.pow(t / RAMP_COLD_T, RAMP_COLD_EXP) * RAMP_COLD_T;
  }
  return Math.min(1, RAMP_COLD_T + (t - RAMP_COLD_T) * RAMP_BOOST);
}

const GRID_SCALE = 2; // minimap panel draws grid cells at 2x for crispness

export class HeatmapOverlay {
  private readonly root: HTMLDivElement;
  private readonly frontCanvas: HTMLCanvasElement;
  private readonly topPanel: HTMLDivElement;
  private readonly topCanvas: HTMLCanvasElement;
  private readonly emptyLabel: HTMLSpanElement;
  private readonly offscreen: HTMLCanvasElement;
  private visible = false;
  private view: 'front' | 'top' = 'front';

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
    this.offscreen.width = HEATMAP_GRID_W;
    this.offscreen.height = HEATMAP_GRID_H;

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
    const ctx = this.offscreen.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.offscreen.width, this.offscreen.height);
    if (result === null || result.cueCount === 0) return;
    const normMax = Math.max(1e-6, result.normMax);
    for (const [x, y, heat] of result.cells) {
      const { r, g, b, a } = rampColor(rampIntensity(heat, normMax));
      if (a <= 0) continue;
      ctx.fillStyle = `rgba(${r},${g},${b},${a})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  private paintTop(result: HeatmapResult | null): void {
    const w = HEATMAP_GRID_W * GRID_SCALE;
    const h = HEATMAP_GRID_H * GRID_SCALE;
    if (this.topCanvas.width !== w || this.topCanvas.height !== h) {
      this.topCanvas.width = w;
      this.topCanvas.height = h;
    }
    const ctx = this.topCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (result === null || result.cueCount === 0) return;
    const normMax = Math.max(1e-6, result.normMax);
    for (const [x, y, heat] of result.cells) {
      const { r, g, b, a } = rampColor(rampIntensity(heat, normMax));
      if (a <= 0) continue;
      ctx.fillStyle = `rgba(${r},${g},${b},${a})`;
      ctx.fillRect(x * GRID_SCALE, y * GRID_SCALE, GRID_SCALE, GRID_SCALE);
    }
  }
}