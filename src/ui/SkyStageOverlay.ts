import { FIREWORK_PRESETS } from '../engine/presets';
import {
  hasRocketAscent,
  isCueMarkerVisible,
  resolveCueColorHex,
} from '../show/FireworkTiming';
import {
  computeQuadraticControlX,
  computeQuadraticMidpointX,
  resolveCueTrajectory,
  solveLaunchAngleFromMidpointX,
} from '../show/RocketTrajectory';
import { SHOW_LIMITS, ShowCue, ShowProject } from '../show/ShowTypes';
import { ColorPaletteId, FireworkTypeId } from '../types';

export interface SkyStageOverlayCallbacks {
  onSelectCue(cueId: string | null): void;
  onMoveCueTarget(cueId: string, nx: number, ny: number): void;
  onChangeCueLaunchX?(cueId: string, launchX: number): void;
  onChangeCueLaunchAngle?(cueId: string, launchAngleDeg: number): void;
}

interface VisibleCueEntry {
  cue: ShowCue;
  layerVisible: boolean;
}

type DragHandleKind = 'target' | 'launchX' | 'angle';

const PRESET_NAMES = new Map(FIREWORK_PRESETS.map((p) => [p.id, p.name]));

const HUD_BLOCKING_SELECTORS = [
  '#sidebar',
  '#sidebar-toggle',
  '#top-bar',
  '#timeline-dock',
  '.cue-context-menu',
  '.toast-modal',
  '.mcp-popover',
] as const;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function formatAngle(deg: number): string {
  const rounded = Math.round(deg);
  return rounded > 0 ? `+${rounded}°` : `${rounded}°`;
}

export class SkyStageOverlay {
  private readonly container: HTMLElement;
  private readonly callbacks: SkyStageOverlayCallbacks;

  private draggingCueId: string | null = null;
  private draggingKind: DragHandleKind | null = null;
  private lastProject: ShowProject | null = null;
  private currentPlayheadSec = 0;
  private lastSignature = '';

  private dropPreviewEl: HTMLDivElement | null = null;

  constructor(callbacks: SkyStageOverlayCallbacks) {
    this.container = document.getElementById('sky-stage-overlay')!;
    this.callbacks = callbacks;
    this.bindEvents();
  }

  private getStageDimensions(): { rect: DOMRect; w: number; h: number } {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(rect.width, window.innerWidth, 1);
    const h = Math.max(rect.height, window.innerHeight, 1);
    return { rect, w, h };
  }

  private getVisibleBaseY(h: number): number {
    const dock = document.getElementById('timeline-dock');
    if (dock) {
      const dockRect = dock.getBoundingClientRect();
      if (dockRect.height > 0 && dockRect.top > 80 && dockRect.top < h) {
        return Math.max(80, dockRect.top - 18);
      }
    }
    return Math.max(80, h - 28);
  }

  private bindEvents(): void {
    // Clicking empty sky in builder mode ONLY deselects; never launches fireworks
    this.container.addEventListener('pointerdown', (e) => {
      if (e.target === this.container) {
        this.callbacks.onSelectCue(null);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.draggingCueId || !this.draggingKind) return;
      const { rect, w, h } = this.getStageDimensions();

      if (this.draggingKind === 'target') {
        const nx = clamp(
          (e.clientX - rect.left) / w,
          SHOW_LIMITS.MIN_NORM_X,
          SHOW_LIMITS.MAX_NORM_X
        );
        const ny = clamp(
          (e.clientY - rect.top) / h,
          SHOW_LIMITS.MIN_NORM_Y,
          SHOW_LIMITS.MAX_NORM_Y
        );
        this.callbacks.onMoveCueTarget(this.draggingCueId, nx, ny);
        return;
      }

      if (this.draggingKind === 'launchX') {
        const launchX = clamp(
          (e.clientX - rect.left) / w,
          SHOW_LIMITS.MIN_LAUNCH_X,
          SHOW_LIMITS.MAX_LAUNCH_X
        );
        this.callbacks.onChangeCueLaunchX?.(this.draggingCueId, launchX);
        return;
      }

      if (this.draggingKind === 'angle') {
        const cue = this.lastProject?.cues.find((c) => c.id === this.draggingCueId);
        if (!cue) return;
        const traj = resolveCueTrajectory(cue);
        const x0 = traj.launchX * w;
        const x1 = cue.x * w;
        const burstY = cue.y * h;
        const verticalSpan = Math.max(h - burstY, 24);
        const draggedX = e.clientX - rect.left;
        const angleDeg = solveLaunchAngleFromMidpointX(x0, x1, verticalSpan, draggedX);
        this.callbacks.onChangeCueLaunchAngle?.(this.draggingCueId, angleDeg);
      }
    });

    const stopDrag = (): void => {
      this.draggingCueId = null;
      this.draggingKind = null;
      this.container.classList.remove('dragging-marker');
    };

    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
  }

  /** Returns true if client point is over open sky (outside HUD panels and timeline dock) */
  public isPointInOpenSky(clientX: number, clientY: number): boolean {
    const { rect } = this.getStageDimensions();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return false;
    }

    for (const sel of HUD_BLOCKING_SELECTORS) {
      const el = document.querySelector<HTMLElement>(sel);
      if (!el || el.hidden) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (
        clientX >= r.left &&
        clientX <= r.right &&
        clientY >= r.top &&
        clientY <= r.bottom
      ) {
        return false;
      }
    }

    return true;
  }

  public clientToNormalizedSky(
    clientX: number,
    clientY: number
  ): { nx: number; ny: number } {
    const { rect, w, h } = this.getStageDimensions();
    return {
      nx: clamp(
        (clientX - rect.left) / w,
        SHOW_LIMITS.MIN_NORM_X,
        SHOW_LIMITS.MAX_NORM_X
      ),
      ny: clamp(
        (clientY - rect.top) / h,
        SHOW_LIMITS.MIN_NORM_Y,
        SHOW_LIMITS.MAX_NORM_Y
      ),
    };
  }

  public showDropPreview(
    nx: number,
    ny: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    startTime: number,
    customColorHex?: string
  ): void {
    const { w, h } = this.getStageDimensions();
    const color = resolveCueColorHex(type, colorPalette, customColorHex);
    const name = PRESET_NAMES.get(type) ?? type;
    const pctX = Math.round(nx * 100);
    const pctY = Math.round((1 - ny) * 100);

    if (!this.dropPreviewEl) {
      this.dropPreviewEl = document.createElement('div');
      this.dropPreviewEl.className = 'sky-drop-preview';
      this.dropPreviewEl.setAttribute('aria-hidden', 'true');
      this.container.appendChild(this.dropPreviewEl);
    }

    this.dropPreviewEl.style.setProperty('--marker-color', color);
    this.dropPreviewEl.style.left = `${nx * w}px`;
    this.dropPreviewEl.style.top = `${ny * h}px`;
    this.dropPreviewEl.hidden = false;
    this.dropPreviewEl.innerHTML = `
      <span class="sky-reticle">
        <span class="sky-reticle-ring"></span>
        <span class="sky-reticle-core"></span>
      </span>
      <span class="sky-drop-preview-label">Soltar ${name} · ${startTime.toFixed(1)}s · X ${pctX}% · Alt ${pctY}%</span>
    `;
  }

  public hideDropPreview(): void {
    if (this.dropPreviewEl) {
      this.dropPreviewEl.hidden = true;
    }
  }

  private collectVisibleCues(
    project: ShowProject,
    playheadSec: number
  ): VisibleCueEntry[] {
    const visibleLayerIds = new Set(
      project.layers.filter((l) => l.visible).map((l) => l.id)
    );
    const activeTrackIds = new Set(
      project.tracks.filter((t) => visibleLayerIds.has(t.layerId)).map((t) => t.id)
    );
    const selectedId = project.view.selectedCueId;

    const visible: VisibleCueEntry[] = [];
    for (const cue of project.cues) {
      const layerVisible = activeTrackIds.has(cue.trackId);
      const isSelected = cue.id === selectedId;
      if (isCueMarkerVisible(cue, layerVisible, playheadSec, isSelected)) {
        visible.push({ cue, layerVisible });
      }
    }
    return visible;
  }

  private computeSignature(
    project: ShowProject,
    entries: VisibleCueEntry[]
  ): string {
    const selectedId = project.view.selectedCueId ?? '';
    const sel = entries.find((e) => e.cue.id === selectedId);
    const selKey = sel
      ? `${sel.cue.type}:${sel.cue.x}:${sel.cue.y}:${sel.cue.seed}:${sel.cue.launchX ?? 'a'}:${sel.cue.launchAngleDeg ?? 'a'}:${sel.cue.swayIntensity ?? 'a'}:${sel.layerVisible ? 1 : 0}`
      : '';
    return `${entries.map((e) => `${e.cue.id}:${e.layerVisible ? 1 : 0}`).join(',')}|${selectedId}|${selKey}`;
  }

  private rebuildMarkers(project: ShowProject, entries: VisibleCueEntry[]): void {
    // Preserve drop preview node if present
    const existingPreview = this.dropPreviewEl;
    this.container.innerHTML = '';
    if (existingPreview) {
      this.container.appendChild(existingPreview);
    }

    const selectedId = project.view.selectedCueId;
    const { w, h } = this.getStageDimensions();
    const visibleBaseY = this.getVisibleBaseY(h);

    for (const { cue, layerVisible } of entries) {
      const isSelected = cue.id === selectedId;
      if (isSelected && hasRocketAscent(cue.type)) {
        this.appendTrajectoryOverlay(cue, layerVisible, w, h, visibleBaseY);
      }
      const el = this.createMarker(cue, isSelected, layerVisible, w, h);
      this.container.appendChild(el);
    }
  }

  private appendTrajectoryOverlay(
    cue: ShowCue,
    layerVisible: boolean,
    w: number,
    h: number,
    visibleBaseY: number
  ): void {
    const traj = resolveCueTrajectory(cue);
    const color = resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex);

    const x0 = traj.launchX * w;
    const y0 = h;
    const x1 = cue.x * w;
    const y1 = cue.y * h;
    const verticalSpan = Math.max(y0 - y1, 24);
    const xc = computeQuadraticControlX(x0, verticalSpan, traj.launchAngleDeg);
    const yc = 0.5 * (y0 + y1);

    const midX = computeQuadraticMidpointX(x0, xc, x1);
    const rawMidY = 0.5 * (y0 + y1);
    const handleMidY = clamp(rawMidY, Math.min(y1 + 28, visibleBaseY - 26), visibleBaseY - 26);

    const isAutoCurve =
      traj.launchXMode === 'auto' && traj.launchAngleMode === 'auto';

    // 1. SVG Quadratic Bézier Guide
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', `sky-trajectory-svg${layerVisible ? '' : ' hidden-layer'}`);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.style.setProperty('--marker-color', color);

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'class',
      `sky-trajectory-path${isAutoCurve ? ' is-auto' : ' is-fixed'}`
    );
    path.setAttribute(
      'd',
      `M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${xc.toFixed(1)} ${yc.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`
    );
    svg.appendChild(path);

    // Subtle stem linking the visible base handle above the timeline down to true ground y = h
    const stem = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    stem.setAttribute('class', 'sky-launch-stem');
    stem.setAttribute('x1', x0.toFixed(1));
    stem.setAttribute('y1', visibleBaseY.toFixed(1));
    stem.setAttribute('x2', x0.toFixed(1));
    stem.setAttribute('y2', y0.toFixed(1));
    svg.appendChild(stem);

    this.container.appendChild(svg);

    // 2. Launch Origin Handle (base X)
    const launchEl = document.createElement('div');
    launchEl.className = `sky-launch-handle${traj.launchXMode === 'fixed' ? ' is-fixed' : ' is-auto'}${layerVisible ? '' : ' hidden-layer'}`;
    launchEl.style.setProperty('--marker-color', color);
    launchEl.style.left = `${x0}px`;
    launchEl.style.top = `${visibleBaseY}px`;
    launchEl.title = 'Arraste horizontalmente para fixar o ponto de partida na base';
    launchEl.innerHTML = `
      <span class="sky-launch-dot" aria-hidden="true"></span>
      <span class="sky-handle-pill">Base ${Math.round(traj.launchX * 100)}% · ${traj.launchXMode === 'fixed' ? 'Fixo' : 'Auto'}</span>
    `;
    launchEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.callbacks.onSelectCue(cue.id);
      this.draggingCueId = cue.id;
      this.draggingKind = 'launchX';
      this.container.classList.add('dragging-marker');
    });
    this.container.appendChild(launchEl);

    // 3. Departure Angle / Curve Midpoint Handle
    const angleEl = document.createElement('div');
    angleEl.className = `sky-angle-handle${traj.launchAngleMode === 'fixed' ? ' is-fixed' : ' is-auto'}${layerVisible ? '' : ' hidden-layer'}`;
    angleEl.style.setProperty('--marker-color', color);
    angleEl.style.left = `${clamp(midX, 24, w - 24)}px`;
    angleEl.style.top = `${handleMidY}px`;
    angleEl.title = 'Arraste para os lados para ajustar o ângulo de disparo (-60° a +60°)';
    angleEl.innerHTML = `
      <span class="sky-angle-diamond" aria-hidden="true"></span>
      <span class="sky-handle-pill">${formatAngle(traj.launchAngleDeg)} · ${traj.launchAngleMode === 'fixed' ? 'Fixo' : 'Auto'}</span>
    `;
    angleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.callbacks.onSelectCue(cue.id);
      this.draggingCueId = cue.id;
      this.draggingKind = 'angle';
      this.container.classList.add('dragging-marker');
    });
    this.container.appendChild(angleEl);
  }

  public render(project: ShowProject): void {
    this.lastProject = project;
    this.currentPlayheadSec = project.view.playheadSec;
    const entries = this.collectVisibleCues(project, this.currentPlayheadSec);
    this.lastSignature = this.computeSignature(project, entries);
    this.rebuildMarkers(project, entries);
  }

  /** High-frequency playhead update during Play Preview / scrubbing with zero unnecessary DOM churn */
  public updatePlayhead(timeSec: number): void {
    this.currentPlayheadSec = timeSec;
    if (!this.lastProject) return;

    const entries = this.collectVisibleCues(this.lastProject, timeSec);
    const sig = this.computeSignature(this.lastProject, entries);
    if (sig === this.lastSignature) return;

    this.lastSignature = sig;
    this.rebuildMarkers(this.lastProject, entries);
  }

  public refreshLayout(): void {
    if (this.lastProject) {
      const entries = this.collectVisibleCues(
        this.lastProject,
        this.currentPlayheadSec
      );
      this.rebuildMarkers(this.lastProject, entries);
    }
  }

  private createMarker(
    cue: ShowCue,
    isSelected: boolean,
    layerVisible: boolean,
    w: number,
    h: number
  ): HTMLDivElement {
    const color = resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex);
    const el = document.createElement('div');
    el.className = isSelected ? 'sky-marker selected' : 'sky-marker';
    if (!layerVisible) el.classList.add('hidden-layer');
    if (cue.colorPalette === 'random') el.classList.add('random-color');
    el.style.setProperty('--marker-color', color);
    el.style.left = `${cue.x * w}px`;
    el.style.top = `${cue.y * h}px`;
    el.dataset.cueId = cue.id;

    if (isSelected) {
      const name = PRESET_NAMES.get(cue.type) ?? cue.type;
      const pctX = Math.round(cue.x * 100);
      const pctY = Math.round((1 - cue.y) * 100);
      const hiddenBadge = layerVisible
        ? ''
        : ' · <span class="sky-hidden-layer-tag">Camada oculta</span>';
      el.innerHTML = `
        <span class="sky-reticle" aria-hidden="true">
          <span class="sky-reticle-ring"></span>
          <span class="sky-reticle-core"></span>
        </span>
        <span class="sky-marker-label">${name} · X ${pctX}% · Alt ${pctY}%${hiddenBadge}</span>
      `;
      el.title = layerVisible
        ? 'Arraste para posicionar onde o fogo explode no céu'
        : 'Camada oculta (não dispara na reprodução) — arraste para ajustar a posição';
    } else {
      const name = PRESET_NAMES.get(cue.type) ?? cue.type;
      el.innerHTML = `<span class="sky-dot" aria-hidden="true"></span>`;
      el.title = `${name} (${cue.startTime.toFixed(1)}s) — clique ou arraste para posicionar`;
    }

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.callbacks.onSelectCue(cue.id);
      this.draggingCueId = cue.id;
      this.draggingKind = 'target';
      this.container.classList.add('dragging-marker');
    });

    return el;
  }
}
