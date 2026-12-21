import { FIREWORK_PRESETS } from '../engine/presets';
import { isCueMarkerVisible, resolveCueColorHex } from '../show/FireworkTiming';
import { SHOW_LIMITS, ShowCue, ShowProject } from '../show/ShowTypes';

export interface SkyStageOverlayCallbacks {
  onSelectCue(cueId: string | null): void;
  onMoveCueTarget(cueId: string, nx: number, ny: number): void;
}

const PRESET_NAMES = new Map(FIREWORK_PRESETS.map((p) => [p.id, p.name]));

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class SkyStageOverlay {
  private readonly container: HTMLElement;
  private readonly callbacks: SkyStageOverlayCallbacks;

  private draggingCueId: string | null = null;
  private lastProject: ShowProject | null = null;
  private currentPlayheadSec = 0;
  private lastSignature = '';

  constructor(callbacks: SkyStageOverlayCallbacks) {
    this.container = document.getElementById('sky-stage-overlay')!;
    this.callbacks = callbacks;
    this.bindEvents();
  }

  private bindEvents(): void {
    // Clicking empty sky in builder mode ONLY deselects; never launches fireworks
    this.container.addEventListener('pointerdown', (e) => {
      if (e.target === this.container) {
        this.callbacks.onSelectCue(null);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.draggingCueId) return;
      const rect = this.container.getBoundingClientRect();
      const nx = clamp(
        (e.clientX - rect.left) / Math.max(rect.width, 1),
        SHOW_LIMITS.MIN_NORM_X,
        SHOW_LIMITS.MAX_NORM_X
      );
      const ny = clamp(
        (e.clientY - rect.top) / Math.max(rect.height, 1),
        SHOW_LIMITS.MIN_NORM_Y,
        SHOW_LIMITS.MAX_NORM_Y
      );
      this.callbacks.onMoveCueTarget(this.draggingCueId, nx, ny);
    });

    const stopDrag = (): void => {
      this.draggingCueId = null;
      this.container.classList.remove('dragging-marker');
    };

    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
  }

  private collectVisibleCues(project: ShowProject, playheadSec: number): ShowCue[] {
    const visibleLayerIds = new Set(
      project.layers.filter((l) => l.visible).map((l) => l.id)
    );
    const activeTrackIds = new Set(
      project.tracks.filter((t) => visibleLayerIds.has(t.layerId)).map((t) => t.id)
    );

    const visible: ShowCue[] = [];
    for (const cue of project.cues) {
      const layerVisible = activeTrackIds.has(cue.trackId);
      if (isCueMarkerVisible(cue, layerVisible, playheadSec)) {
        visible.push(cue);
      }
    }
    return visible;
  }

  private rebuildMarkers(project: ShowProject, visibleCues: ShowCue[]): void {
    this.container.innerHTML = '';

    const selectedId = project.view.selectedCueId;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(rect.width, window.innerWidth, 1);
    const h = Math.max(rect.height, window.innerHeight, 1);

    for (const cue of visibleCues) {
      const isSelected = cue.id === selectedId;
      const el = this.createMarker(cue, isSelected, w, h);
      this.container.appendChild(el);
    }
  }

  public render(project: ShowProject): void {
    this.lastProject = project;
    this.currentPlayheadSec = project.view.playheadSec;
    const visibleCues = this.collectVisibleCues(project, this.currentPlayheadSec);
    this.lastSignature = `${visibleCues.map((c) => c.id).join(',')}|${project.view.selectedCueId ?? ''}`;
    this.rebuildMarkers(project, visibleCues);
  }

  /** High-frequency playhead update during Play Preview / scrubbing with zero unnecessary DOM churn */
  public updatePlayhead(timeSec: number): void {
    this.currentPlayheadSec = timeSec;
    if (!this.lastProject) return;

    const visibleCues = this.collectVisibleCues(this.lastProject, timeSec);
    const sig = `${visibleCues.map((c) => c.id).join(',')}|${this.lastProject.view.selectedCueId ?? ''}`;
    if (sig === this.lastSignature) return;

    this.lastSignature = sig;
    this.rebuildMarkers(this.lastProject, visibleCues);
  }

  public refreshLayout(): void {
    if (this.lastProject) {
      const visibleCues = this.collectVisibleCues(
        this.lastProject,
        this.currentPlayheadSec
      );
      this.rebuildMarkers(this.lastProject, visibleCues);
    }
  }

  private createMarker(
    cue: ShowCue,
    isSelected: boolean,
    w: number,
    h: number
  ): HTMLDivElement {
    const color = resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex);
    const el = document.createElement('div');
    el.className = isSelected ? 'sky-marker selected' : 'sky-marker';
    if (cue.colorPalette === 'random') el.classList.add('random-color');
    el.style.setProperty('--marker-color', color);
    el.style.left = `${cue.x * w}px`;
    el.style.top = `${cue.y * h}px`;
    el.dataset.cueId = cue.id;

    if (isSelected) {
      const name = PRESET_NAMES.get(cue.type) ?? cue.type;
      const pctX = Math.round(cue.x * 100);
      const pctY = Math.round((1 - cue.y) * 100);
      el.innerHTML = `
        <span class="sky-reticle" aria-hidden="true">
          <span class="sky-reticle-ring"></span>
          <span class="sky-reticle-core"></span>
        </span>
        <span class="sky-marker-label">${name} · X ${pctX}% · Alt ${pctY}%</span>
      `;
      el.title = 'Arraste para posicionar onde o fogo explode no céu';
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
      this.container.classList.add('dragging-marker');
    });

    return el;
  }
}
