import { FIREWORK_PRESETS } from '../engine/presets';
import { BURST_GUIDE_RATIO, estimateBurstExtentM } from '../show/BurstExtent';
import {
  hasRocketAscent,
  isCueMarkerVisible,
  resolveCueColorHex,
} from '../show/FireworkTiming';
import {
  ResolvedLayerBurstDepth,
  resolveCueBurstDepth,
} from '../show/BurstDepth';
import {
  ResolvedLayerLaunchDepth,
  computeDepthVisualScale,
  resolveCueLaunchDepth,
  resolveProjectLaunchDepth,
} from '../show/LaunchDepth';
import {
  computeQuadraticControlX,
  computeQuadraticMidpointX,
  resolveCueTrajectory,
  solveLaunchAngleFromMidpointX,
} from '../show/RocketTrajectory';
import { SHOW_LIMITS, ShowCue, ShowProject } from '../show/ShowTypes';
import { ColorPaletteId, FireworkTypeId } from '../types';

export type StageDropPick =
  | { valid: true; nx: number; ny: number }
  | { valid: false; reason: 'behind-camera' | 'off-stage' };

export interface SkyStageOverlayCallbacks {
  onSelectCue(cueId: string | null): void;
  onMoveCueTarget(cueId: string, nx: number, ny: number): void;
  onChangeCueLaunchX?(cueId: string, launchX: number): void;
  onChangeCueLaunchAngle?(cueId: string, launchAngleDeg: number): void;
  /** Feature 015 (T018): single commit of the explosion scale (%) on pointerup — never during the move. */
  onChangeExplosionScale?(cueId: string, scalePct: number): void;
  /** Feature 015 (T018): screen pixels per world meter on the given stage plane (guide circle radius). */
  stagePxPerMeter?(planeZ: number, ny?: number, nx?: number): number;
  resolveCueDepth?(cue: ShowCue): ResolvedLayerLaunchDepth;
  /** Feature 015 (FR-011): effective burst (detonation) plane per cue — markers/targets/guides project on it */
  resolveCueBurstDepth?(cue: ShowCue): ResolvedLayerBurstDepth;
  resolveSkyDropDepth?(): ResolvedLayerLaunchDepth;
  /** Feature 015 (FR-011/Edge Case final): burst plane worldZ of the drop target layer */
  resolveSkyDropBurstWorldZ?(): number;
  projectStageToScreen?(
    nx: number,
    ny: number,
    planeZ?: number
  ): { x: number; y: number; visible: boolean };
  projectSurfaceToScreen?(
    nx: number,
    planeZ: number
  ): { x: number; y: number; visible: boolean; stageNy: number };
  screenToStageNormalized?(
    clientX: number,
    clientY: number,
    planeZ?: number
  ): StageDropPick;
}

interface VisibleCueEntry {
  cue: ShowCue;
  layerVisible: boolean;
}

type DragHandleKind = 'target' | 'launchX' | 'angle' | 'scale';

// Feature 015 (T018): transient scale-drag tuning — directional mapping
// (right/up increases, left/down decreases, aligned with the ↗↙ diagonal axis).
const SCALE_DRAG_PCT_PER_PX = 0.55;

/**
 * Pure directional scale calculation used by the ↗↙ expand handle:
 * moving right (+dx) or up (-dy) strictly increases the scale;
 * moving left (-dx) or down (+dy) strictly decreases it.
 */
export function computeDirectionalExplosionScalePct(
  startPct: number,
  startClientX: number,
  startClientY: number,
  clientX: number,
  clientY: number
): number {
  const deltaX = clientX - startClientX;
  const deltaY = startClientY - clientY;
  const directionalDelta = (deltaX + deltaY) * Math.SQRT1_2;
  const next = clamp(
    startPct + directionalDelta * SCALE_DRAG_PCT_PER_PX,
    SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT,
    SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT
  );
  return Math.round(next);
}
// Fallback viewport-width→meters approximation for the guide circle when the
// renderer callback is unavailable (~180 world meters across a 16:9 viewport).
const FALLBACK_STAGE_METERS_WIDTH = 180;

const PRESET_NAMES = new Map(FIREWORK_PRESETS.map((p) => [p.id, p.name]));

const HUD_BLOCKING_SELECTORS = [
  '#sidebar',
  '#sidebar-toggle',
  '#top-bar',
  '#timeline-dock',
  '#camera-hud-pill',
  '#launch-depth-overlay',
  '.cue-context-menu',
  '.toast-modal',
  '.mcp-popover',
  '.scenario-menu',
  '.file-menu',
  '.layer-depth-popover',
  '.settings-backdrop',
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
  // Feature 015 (T018) — transient scale drag state (data-model.md §4): lives
  // ONLY in the overlay, never in the store/undo until the single pointerup commit.
  private scaleDragPct: number | null = null;
  private scaleDragStartPct: number = SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT;
  private scaleDragStartX = 0;
  private scaleDragStartY = 0;
  private scaleGuideEl: HTMLDivElement | null = null;
  private scalePillEl: HTMLDivElement | null = null;
  private lastProject: ShowProject | null = null;
  private currentPlayheadSec = 0;
  private lastSignature = '';
  private cameraModeActive = false;
  private previewHiddenLayerIds: ReadonlySet<string> = new Set();

  private dropPreviewEl: HTMLDivElement | null = null;

  constructor(callbacks: SkyStageOverlayCallbacks) {
    this.container = document.getElementById('sky-stage-overlay')!;
    this.callbacks = callbacks;
    this.bindEvents();
  }

  private getStageDimensions(): { rect: DOMRect; w: number; h: number } {
    // Feature 022 / US5 (T023): the stage region (#stage-viewport) may be
    // smaller than the window in builder mode — measure the overlay's own
    // rect and fall back to the window only when it is degenerate.
    const rect = this.container.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : Math.max(window.innerWidth, 1);
    const h = rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1);
    return { rect, w, h };
  }

  private getVisibleBaseY(h: number, rectTop: number): number {
    const dock = document.getElementById('timeline-dock');
    if (dock) {
      const dockRect = dock.getBoundingClientRect();
      // Convert to overlay-local coordinates (rect.top may be > 0 in builder).
      // When the dock sits OUTSIDE the stage region (builder mode), fall back
      // to the stage bottom so markers stay anchored inside the viewport.
      const dockTopLocal = dockRect.top - rectTop;
      if (dockRect.height > 0 && dockTopLocal > 80 && dockTopLocal < h) {
        return Math.max(80, dockTopLocal - 18);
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
      const cue = this.lastProject?.cues.find((c) => c.id === this.draggingCueId);
      // Feature 015 (T018): scale drag NEVER touches the store during the move —
      // it only updates the transient guide circle + live % pill; the single
      // commit happens on pointerup (data-model.md §4, FR-017).
      if (this.draggingKind === 'scale') {
        if (!cue) return;
        this.scaleDragPct = computeDirectionalExplosionScalePct(
          this.scaleDragStartPct,
          this.scaleDragStartX,
          this.scaleDragStartY,
          e.clientX,
          e.clientY
        );
        this.updateScaleDragVisuals(cue);
        return;
      }
      const cueDepth = cue ? this.getCueDepth(cue) : null;
      // Feature 015 (FR-011): the TARGET drag picks on the BURST plane; launch-plane
      // handles (launchX/angle) keep picking on the launch plane. Automatic mode has
      // both planes identical, so legacy behavior is preserved exactly.
      const burstDepth = cue ? this.getCueBurstDepth(cue) : null;
      const planeZ =
        this.draggingKind === 'target' && burstDepth
          ? burstDepth.worldZ
          : (cueDepth?.worldZ ?? 0);
      const picked = this.pickStageNormalized(e.clientX, e.clientY, planeZ);
      if (!picked.valid) return;

      if (this.draggingKind === 'target') {
        this.callbacks.onMoveCueTarget(this.draggingCueId, picked.nx, picked.ny);
        return;
      }

      if (this.draggingKind === 'launchX') {
        const launchX = clamp(
          picked.nx,
          SHOW_LIMITS.MIN_LAUNCH_X,
          SHOW_LIMITS.MAX_LAUNCH_X
        );
        this.callbacks.onChangeCueLaunchX?.(this.draggingCueId, launchX);
        return;
      }

      if (this.draggingKind === 'angle') {
        if (!cue) return;
        const { w, h } = this.getStageDimensions();
        const traj = resolveCueTrajectory(cue);
        let baseStageNy = 1.0;
        if (
          cueDepth &&
          !cueDepth.usesClassicScreenBase &&
          this.callbacks.projectSurfaceToScreen
        ) {
          baseStageNy = this.callbacks.projectSurfaceToScreen(
            traj.launchX,
            cueDepth.worldZ
          ).stageNy;
        }
        const x0 = traj.launchX * w;
        const x1 = cue.x * w;
        const burstY = cue.y * h;
        const baseY = baseStageNy * h;
        const verticalSpan = Math.max(baseY - burstY, 24);
        const draggedX = picked.nx * w;
        const angleDeg = solveLaunchAngleFromMidpointX(x0, x1, verticalSpan, draggedX);
        this.callbacks.onChangeCueLaunchAngle?.(this.draggingCueId, angleDeg);
      }
    });

    const stopDrag = (commitScale: boolean): void => {
      // Feature 015 (T018): pointerup commits the scale ONCE through the
      // callback (captureGestureEdit + net-zero discard live in main.ts);
      // pointercancel discards without touching the store.
      if (
        commitScale &&
        this.draggingKind === 'scale' &&
        this.draggingCueId !== null &&
        this.scaleDragPct !== null
      ) {
        this.callbacks.onChangeExplosionScale?.(
          this.draggingCueId,
          this.scaleDragPct
        );
      }
      this.clearScaleDragUi();
      this.draggingCueId = null;
      this.draggingKind = null;
      this.container.classList.remove('dragging-marker');
    };

    window.addEventListener('pointerup', () => stopDrag(true));
    window.addEventListener('pointercancel', () => stopDrag(false));
  }

  // -------------------------------------------------------------------------
  // Feature 015 (T018) — transient explosion-scale drag UI (guide circle + pill).
  // -------------------------------------------------------------------------

  private beginScaleDrag(cue: ShowCue, e: PointerEvent): void {
    this.scaleDragStartPct =
      cue.explosionScalePct ?? SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT;
    this.scaleDragPct = this.scaleDragStartPct;
    this.scaleDragStartX = e.clientX;
    this.scaleDragStartY = e.clientY;
    if (!this.scaleGuideEl) {
      this.scaleGuideEl = document.createElement('div');
      this.scaleGuideEl.className = 'sky-scale-guide';
      this.scaleGuideEl.setAttribute('aria-hidden', 'true');
      this.container.appendChild(this.scaleGuideEl);
    }
    if (!this.scalePillEl) {
      this.scalePillEl = document.createElement('div');
      this.scalePillEl.className = 'sky-scale-pill';
      this.scalePillEl.setAttribute('aria-hidden', 'true');
      this.container.appendChild(this.scalePillEl);
    }
    this.updateScaleDragVisuals(cue);
  }

  private updateScaleDragVisuals(cue: ShowCue): void {
    if (!this.scaleGuideEl || !this.scalePillEl || this.scaleDragPct === null) {
      return;
    }
    const { rect, w } = this.getStageDimensions();
    const burst = this.getCueBurstDepth(cue);
    const projected = this.projectStagePoint(
      cue.x,
      cue.y,
      burst.worldZ,
      rect,
      w,
      rect.height > 0 ? rect.height : Math.max(window.innerHeight, 1)
    );
    const centerX = projected.x;
    const centerY = projected.y;
    // Radius (px) = extent × guide ratio × depth visual scale × current scale,
    // projected onto the active burst plane (matching FireworkEngine's handleDetonate).
    const depthScale = computeDepthVisualScale(burst.effectiveCm);
    const pxPerMeter =
      this.callbacks.stagePxPerMeter?.(burst.worldZ, cue.y, cue.x) ??
      w / FALLBACK_STAGE_METERS_WIDTH;
    const radiusPx =
      estimateBurstExtentM(cue.type) *
      BURST_GUIDE_RATIO *
      depthScale *
      (this.scaleDragPct / 100) *
      pxPerMeter;
    const color = resolveCueColorHex(
      cue.type,
      cue.colorPalette,
      cue.customColorHex
    );
    this.scaleGuideEl.style.setProperty('--marker-color', color);
    this.scaleGuideEl.style.left = `${centerX}px`;
    this.scaleGuideEl.style.top = `${centerY}px`;
    this.scaleGuideEl.style.width = `${radiusPx * 2}px`;
    this.scaleGuideEl.style.height = `${radiusPx * 2}px`;
    this.scalePillEl.textContent = `Explosão: ${this.scaleDragPct}%`;
    this.scalePillEl.style.left = `${centerX}px`;
    this.scalePillEl.style.top = `${Math.max(56, centerY - radiusPx - 14)}px`;
  }

  private clearScaleDragUi(): void {
    this.scaleDragPct = null;
    this.scaleGuideEl?.remove();
    this.scaleGuideEl = null;
    this.scalePillEl?.remove();
    this.scalePillEl = null;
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

  public setCameraModeActive(active: boolean): void {
    if (this.cameraModeActive === active) return;
    this.cameraModeActive = active;
    this.container.classList.toggle('camera-mode-active', active);
    if (active) {
      // Feature 015 (T018): an in-flight scale drag is cancelled without commit.
      if (this.draggingKind === 'scale') {
        this.clearScaleDragUi();
      }
      this.draggingCueId = null;
      this.draggingKind = null;
      this.container.classList.remove('dragging-marker');
      this.hideDropPreview();
    } else {
      this.refreshLayout();
    }
  }

  private getCueDepth(cue: ShowCue): ResolvedLayerLaunchDepth {
    if (this.callbacks.resolveCueDepth) {
      return this.callbacks.resolveCueDepth(cue);
    }
    if (this.lastProject) {
      return resolveCueLaunchDepth(this.lastProject, cue);
    }
    const proj = resolveProjectLaunchDepth({ scenario: 'black' });
    return {
      mode: 'inherit',
      source: 'scenario-default',
      configuredCm: null,
      effectiveCm: proj.effectiveCm,
      worldZ: proj.worldZ,
      worldDistanceM: proj.worldDistanceM,
      visualScale: proj.visualScale,
      usesClassicScreenBase: proj.usesClassicScreenBase,
    };
  }

  /** Feature 015 (FR-010/FR-011): effective burst (detonation) plane of the cue's layer.
   * Effects without ascent (`mine`) ignore burstDepthCm and always use the launch plane. */
  private getCueBurstDepth(cue: ShowCue): ResolvedLayerBurstDepth {
    if (!hasRocketAscent(cue.type)) {
      const launch = this.getCueDepth(cue);
      return {
        mode: 'auto',
        source: 'launch-plane',
        configuredCm: null,
        effectiveCm: launch.effectiveCm,
        worldZ: launch.worldZ,
        isBehindHorizon: false,
      };
    }
    if (this.callbacks.resolveCueBurstDepth) {
      return this.callbacks.resolveCueBurstDepth(cue);
    }
    if (this.lastProject) {
      return resolveCueBurstDepth(this.lastProject, cue);
    }
    // Fallback: automatic mode = the classic launch plane.
    const launch = this.getCueDepth(cue);
    return {
      mode: 'auto',
      source: 'launch-plane',
      configuredCm: null,
      effectiveCm: launch.effectiveCm,
      worldZ: launch.worldZ,
      isBehindHorizon: false,
    };
  }

  private projectStagePoint(
    nx: number,
    ny: number,
    planeZ: number,
    rect: DOMRect,
    w: number,
    h: number
  ): { x: number; y: number; visible: boolean } {
    if (this.callbacks.projectStageToScreen) {
      const p = this.callbacks.projectStageToScreen(nx, ny, planeZ);
      return {
        x: p.x - rect.left,
        y: p.y - rect.top,
        visible: p.visible,
      };
    }
    return { x: nx * w, y: ny * h, visible: true };
  }

  private projectSurfacePoint(
    nx: number,
    planeZ: number,
    rect: DOMRect,
    w: number,
    h: number
  ): { x: number; y: number; visible: boolean; stageNy: number } {
    if (this.callbacks.projectSurfaceToScreen) {
      const p = this.callbacks.projectSurfaceToScreen(nx, planeZ);
      return {
        x: p.x - rect.left,
        y: p.y - rect.top,
        visible: p.visible,
        stageNy: p.stageNy,
      };
    }
    return { x: nx * w, y: h, visible: true, stageNy: 1.0 };
  }

  public pickStageNormalized(
    clientX: number,
    clientY: number,
    planeZ?: number
  ): StageDropPick {
    // Feature 015 (FR-011/Edge Case final): sky drops resolve the DESTINATION layer's
    // burst plane so the dropped point matches where the firework will detonate.
    const resolvedZ =
      planeZ ??
      this.callbacks.resolveSkyDropBurstWorldZ?.() ??
      this.callbacks.resolveSkyDropDepth?.().worldZ ??
      0;
    if (this.callbacks.screenToStageNormalized) {
      return this.callbacks.screenToStageNormalized(clientX, clientY, resolvedZ);
    }
    const { nx, ny } = this.clientToNormalizedSky(clientX, clientY);
    return { valid: true, nx, ny };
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
    customColorHex?: string,
    screenClientX?: number,
    screenClientY?: number
  ): void {
    const { rect, w, h } = this.getStageDimensions();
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

    const posX = screenClientX !== undefined ? screenClientX - rect.left : nx * w;
    const posY = screenClientY !== undefined ? screenClientY - rect.top : ny * h;

    this.dropPreviewEl.classList.remove('off-stage');
    this.dropPreviewEl.style.setProperty('--marker-color', color);
    this.dropPreviewEl.style.left = `${posX}px`;
    this.dropPreviewEl.style.top = `${posY}px`;
    this.dropPreviewEl.hidden = false;
    this.dropPreviewEl.innerHTML = `
      <span class="sky-reticle">
        <span class="sky-reticle-ring"></span>
        <span class="sky-reticle-core"></span>
      </span>
      <span class="sky-drop-preview-label">Soltar ${name} · ${startTime.toFixed(1)}s · X ${pctX}% · Alt ${pctY}%</span>
    `;
  }

  public showOffStageDropPreview(clientX: number, clientY: number): void {
    const { rect } = this.getStageDimensions();
    if (!this.dropPreviewEl) {
      this.dropPreviewEl = document.createElement('div');
      this.dropPreviewEl.className = 'sky-drop-preview';
      this.dropPreviewEl.setAttribute('aria-hidden', 'true');
      this.container.appendChild(this.dropPreviewEl);
    }
    this.dropPreviewEl.classList.add('off-stage');
    this.dropPreviewEl.style.left = `${clientX - rect.left}px`;
    this.dropPreviewEl.style.top = `${clientY - rect.top}px`;
    this.dropPreviewEl.hidden = false;
    this.dropPreviewEl.innerHTML = `
      <span class="sky-reticle">
        <span class="sky-reticle-ring"></span>
        <span class="sky-reticle-core"></span>
      </span>
      <span class="sky-drop-preview-label">Fora do palco de fogos · Gire para o mar ou redefina a câmera</span>
    `;
  }

  public hideDropPreview(): void {
    if (this.dropPreviewEl) {
      this.dropPreviewEl.hidden = true;
    }
  }

  public setPreviewHiddenLayerIds(ids: ReadonlySet<string>): void {
    this.previewHiddenLayerIds = ids;
    this.lastSignature = '';
    if (this.lastProject) {
      this.render(this.lastProject);
    }
  }

  private collectVisibleCues(
    project: ShowProject,
    playheadSec: number
  ): VisibleCueEntry[] {
    const visibleLayerIds = new Set(
      project.layers
        .filter((l) => l.visible && !this.previewHiddenLayerIds.has(l.id))
        .map((l) => l.id)
    );
    const activeTrackIds = new Set(
      project.tracks.filter((t) => visibleLayerIds.has(t.layerId)).map((t) => t.id)
    );
    const selectedIds = new Set(project.view.selectedCueIds);

    const visible: VisibleCueEntry[] = [];
    for (const cue of project.cues) {
      const layerVisible = activeTrackIds.has(cue.trackId);
      const isSelected = selectedIds.has(cue.id);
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
    const selectedIds = project.view.selectedCueIds;
    const primaryId =
      selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : '';
    const sel = entries.find((e) => e.cue.id === primaryId);
    const selDepth = sel ? this.getCueDepth(sel.cue) : null;
    const selBurst = sel ? this.getCueBurstDepth(sel.cue) : null;
    const selKey = sel
      ? `${sel.cue.type}:${sel.cue.x}:${sel.cue.y}:${sel.cue.seed}:${sel.cue.launchX ?? 'a'}:${sel.cue.launchAngleDeg ?? 'a'}:${sel.cue.swayIntensity ?? 'a'}:${sel.layerVisible ? 1 : 0}:${selDepth?.effectiveCm ?? ''}:${selDepth?.usesClassicScreenBase ? 1 : 0}:${selBurst?.worldZ ?? ''}`
      : '';
    const depthSig = entries
      .map((e) => {
        const d = this.getCueDepth(e.cue);
        // Feature 015: burst plane worldZ joins the signature so marker/guide rebuilds
        // happen immediately when a layer/project burst depth changes (SC-001).
        const b = this.getCueBurstDepth(e.cue);
        return `${e.cue.id}:${e.layerVisible ? 1 : 0}:${d.effectiveCm}:${b.worldZ}`;
      })
      .join(',');
    return `${project.settings.scenario}|${depthSig}|${selectedIds.join(',')}|${selKey}`;
  }

  private rebuildMarkers(project: ShowProject, entries: VisibleCueEntry[]): void {
    // Preserve drop preview node if present
    const existingPreview = this.dropPreviewEl;
    this.container.innerHTML = '';
    if (existingPreview) {
      this.container.appendChild(existingPreview);
    }

    const selectedIds = new Set(project.view.selectedCueIds);
    const { rect, w, h } = this.getStageDimensions();
    const visibleBaseY = this.getVisibleBaseY(h, rect.top);

    for (const { cue, layerVisible } of entries) {
      const isSelected = selectedIds.has(cue.id);
      const depth = this.getCueDepth(cue);
      const burst = this.getCueBurstDepth(cue);
      if (isSelected) {
        if (hasRocketAscent(cue.type)) {
          this.appendTrajectoryOverlay(
            cue,
            depth,
            burst,
            layerVisible,
            rect,
            w,
            h,
            visibleBaseY
          );
        } else if (!depth.usesClassicScreenBase) {
          this.appendSurfaceDepthGuideOnly(depth, layerVisible, rect, w, h);
        }
      }
      const el = this.createMarker(cue, burst, isSelected, layerVisible, rect, w, h);
      if (el) {
        this.container.appendChild(el);
      }
    }
  }

  private buildSurfaceGuidePathD(
    planeZ: number,
    rect: DOMRect,
    w: number,
    h: number
  ): string {
    const segs = 20;
    const parts: string[] = [];
    let drawing = false;
    for (let i = 0; i <= segs; i++) {
      const nx = 0.04 + (0.92 * i) / segs;
      const pt = this.projectSurfacePoint(nx, planeZ, rect, w, h);
      if (!pt.visible) {
        drawing = false;
        continue;
      }
      parts.push(`${drawing ? 'L' : 'M'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`);
      drawing = true;
    }
    return parts.join(' ');
  }

  private appendSurfaceDepthGuideOnly(
    depth: ResolvedLayerLaunchDepth,
    layerVisible: boolean,
    rect: DOMRect,
    w: number,
    h: number
  ): void {
    const guideD = this.buildSurfaceGuidePathD(depth.worldZ, rect, w, h);
    if (!guideD) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute(
      'class',
      `sky-trajectory-svg${layerVisible ? '' : ' hidden-layer'}`
    );
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));

    const guide = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    guide.setAttribute('class', 'sky-depth-guide-line');
    guide.setAttribute('d', guideD);
    svg.appendChild(guide);
    this.container.appendChild(svg);
  }

  private appendTrajectoryOverlay(
    cue: ShowCue,
    depth: ResolvedLayerLaunchDepth,
    burst: ResolvedLayerBurstDepth,
    layerVisible: boolean,
    rect: DOMRect,
    w: number,
    h: number,
    visibleBaseY: number
  ): void {
    const traj = resolveCueTrajectory(cue);
    const color = resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex);
    // Feature 015 (FR-011): the ORIGIN stays on the launch plane; the TARGET and the
    // guide curve connect origin (launch plane) -> target (burst plane) in 3D by
    // interpolating the projection plane along the curve. Automatic mode has both
    // planes equal, preserving the legacy single-plane projection exactly.
    const launchPlaneZ = depth.worldZ;
    const burstPlaneZ = burst.worldZ;
    const planeZAt = (t: number): number =>
      launchPlaneZ + (burstPlaneZ - launchPlaneZ) * t;

    const projTarget = this.projectStagePoint(
      cue.x,
      cue.y,
      burstPlaneZ,
      rect,
      w,
      h
    );
    let projBase: { x: number; y: number; visible: boolean };
    let baseStageNy = 1.0;

    if (!depth.usesClassicScreenBase) {
      const surfBase = this.projectSurfacePoint(
        traj.launchX,
        launchPlaneZ,
        rect,
        w,
        h
      );
      projBase = surfBase;
      baseStageNy = surfBase.stageNy;
    } else {
      projBase = this.projectStagePoint(
        traj.launchX,
        1.0,
        launchPlaneZ,
        rect,
        w,
        h
      );
    }

    // Compute canonical quadratic Bézier in normalized stage coordinates (aspect-preserving)
    const x0 = traj.launchX * w;
    const y0 = baseStageNy * h;
    const x1 = cue.x * w;
    const y1 = cue.y * h;
    const verticalSpan = Math.max(y0 - y1, 24);
    const xc = computeQuadraticControlX(x0, verticalSpan, traj.launchAngleDeg);
    const yc = 0.5 * (y0 + y1);

    const midX = computeQuadraticMidpointX(x0, xc, x1);
    const rawMidY = 0.5 * (y0 + y1);
    const projMid = this.projectStagePoint(
      midX / w,
      rawMidY / h,
      planeZAt(0.5),
      rect,
      w,
      h
    );

    if (!projTarget.visible && !projBase.visible && !projMid.visible) {
      return;
    }

    // Sample 20 segments along the canonical 3D curve and project into current camera view
    const segments = 20;
    const pathParts: string[] = [];
    let drawing = false;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const omt = 1 - t;
      const px = omt * omt * x0 + 2 * omt * t * xc + t * t * x1;
      const py = omt * omt * y0 + 2 * omt * t * yc + t * t * y1;
      const proj = this.projectStagePoint(
        px / w,
        py / h,
        planeZAt(t),
        rect,
        w,
        h
      );
      if (!proj.visible) {
        drawing = false;
        continue;
      }
      pathParts.push(`${drawing ? 'L' : 'M'} ${proj.x.toFixed(1)} ${proj.y.toFixed(1)}`);
      drawing = true;
    }

    const isAutoCurve =
      traj.launchXMode === 'auto' && traj.launchAngleMode === 'auto';

    // 1. Projected 3D Quadratic Bézier Guide + Subtle Surface Dashed Guide Line
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', `sky-trajectory-svg${layerVisible ? '' : ' hidden-layer'}`);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.style.setProperty('--marker-color', color);

    if (!depth.usesClassicScreenBase) {
      const guideD = this.buildSurfaceGuidePathD(launchPlaneZ, rect, w, h);
      if (guideD) {
        const guide = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        guide.setAttribute('class', 'sky-depth-guide-line');
        guide.setAttribute('d', guideD);
        svg.appendChild(guide);
      }
    }

    if (pathParts.length > 1) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute(
        'class',
        `sky-trajectory-path${isAutoCurve ? ' is-auto' : ' is-fixed'}`
      );
      path.setAttribute('d', pathParts.join(' '));
      svg.appendChild(path);
    }

    const launchHandleY = Math.min(projBase.y, visibleBaseY);
    if (projBase.visible && projBase.y > visibleBaseY + 2) {
      const stem = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      stem.setAttribute('class', 'sky-launch-stem');
      stem.setAttribute('x1', projBase.x.toFixed(1));
      stem.setAttribute('y1', launchHandleY.toFixed(1));
      stem.setAttribute('x2', projBase.x.toFixed(1));
      stem.setAttribute('y2', projBase.y.toFixed(1));
      svg.appendChild(stem);
    }

    this.container.appendChild(svg);

    // 2. Launch Origin Handle (base X anchored to effective depth line)
    if (projBase.visible) {
      const launchEl = document.createElement('div');
      launchEl.className = `sky-launch-handle${traj.launchXMode === 'fixed' ? ' is-fixed' : ' is-auto'}${layerVisible ? '' : ' hidden-layer'}`;
      launchEl.style.setProperty('--marker-color', color);
      launchEl.style.left = `${projBase.x}px`;
      launchEl.style.top = `${clamp(launchHandleY, 64, visibleBaseY)}px`;
      launchEl.title = `Arraste horizontalmente ao longo da linha de disparo (${depth.effectiveCm} cm)`;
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
    }

    // 3. Departure Angle / Curve Midpoint Handle
    if (projMid.visible) {
      const handleMidY = clamp(
        projMid.y,
        Math.min(projTarget.y + 28, visibleBaseY - 26),
        visibleBaseY - 26
      );
      const angleEl = document.createElement('div');
      angleEl.className = `sky-angle-handle${traj.launchAngleMode === 'fixed' ? ' is-fixed' : ' is-auto'}${layerVisible ? '' : ' hidden-layer'}`;
      angleEl.style.setProperty('--marker-color', color);
      angleEl.style.left = `${clamp(projMid.x, 24, w - 24)}px`;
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
    burst: ResolvedLayerBurstDepth,
    isSelected: boolean,
    layerVisible: boolean,
    rect: DOMRect,
    w: number,
    h: number
  ): HTMLDivElement | null {
    // Feature 015 (FR-011): markers project on the BURST plane (where the firework
    // detonates); automatic mode keeps them on the launch plane exactly as before.
    const projected = this.projectStagePoint(
      cue.x,
      cue.y,
      burst.worldZ,
      rect,
      w,
      h
    );
    if (!projected.visible) return null;

    const color = resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex);
    const el = document.createElement('div');
    el.className = isSelected ? 'sky-marker selected' : 'sky-marker';
    if (!layerVisible) el.classList.add('hidden-layer');
    if (cue.colorPalette === 'random') el.classList.add('random-color');
    el.style.setProperty('--marker-color', color);
    el.style.left = `${projected.x}px`;
    el.style.top = `${projected.y}px`;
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

      // Feature 015 (T018): expand/scale handle ↗↙ at the marker's top-right —
      // builder only (the overlay itself is CSS-suppressed in sandbox/play-show,
      // camera mode and depth-drag sessions). Drag commits ONCE on pointerup;
      // double-click restores 100%.
      const scaleHandle = document.createElement('span');
      scaleHandle.className = 'sky-scale-handle';
      scaleHandle.title =
        'Arraste para cima/direita para aumentar ou baixo/esquerda para diminuir a explosão (25%–400%) · duplo clique restaura 100%';
      scaleHandle.innerHTML = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M15 3h6v6"/>
          <path d="M9 21H3v-6"/>
          <path d="M21 3l-7 7"/>
          <path d="M3 21l7-7"/>
        </svg>
      `;
      scaleHandle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        this.callbacks.onSelectCue(cue.id);
        // Multi-selection: the handle acts ONLY on the manipulated cue.
        this.draggingCueId = cue.id;
        this.draggingKind = 'scale';
        this.container.classList.add('dragging-marker');
        this.beginScaleDrag(cue, e);
      });
      scaleHandle.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Restore to the 100% default with a single undo entry.
        this.callbacks.onChangeExplosionScale?.(
          cue.id,
          SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT
        );
      });
      el.appendChild(scaleHandle);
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
