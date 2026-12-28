import { COLOR_OPTIONS, FIREWORK_PRESETS } from '../engine/presets';
import {
  estimateTotalDuration,
  getCueTimingProfile,
  resolveCueColorHex,
  resolveCueSwatchCss,
  resolveCueTiming,
} from '../show/FireworkTiming';
import {
  LAUNCH_DEPTH_LANDMARKS,
  LAUNCH_DEPTH_LIMITS,
  describeLaunchDepthZone,
  formatLaunchDepthCm,
  resolveLayerLaunchDepth,
  sanitizeLaunchDepthCm,
} from '../show/LaunchDepth';
import { resolveCueTrajectory } from '../show/RocketTrajectory';
import {
  invertAscentOverride,
  resolveAscentPresentation,
} from '../show/AscentCascade';
import { resolveLayerBurstDepth } from '../show/BurstDepth';
import { getSnapStepSec, snapTime } from '../show/ShowStore';
import {
  CLIP_OVERSCAN_PX,
  RULER_OVERSCAN_PX,
  clipIntersectsWindow,
  computeTimelineViewportWindow,
  shouldReconcileTimelineWindow,
} from '../show/TimelineWindow';
import {
  AudioCue,
  CueTimingProfile,
  LayerKind,
  SHOW_LIMITS,
  ShowCue,
  ShowLayer,
  ShowProject,
  ShowTrack,
} from '../show/ShowTypes';
import { ColorPaletteId, FireworkTypeId } from '../types';
import { openLayerKindMenu } from './LayerKindMenu';
import { FIREWORK_ICONS } from './Sidebar';

export interface TimelineDropTarget {
  trackId?: string;
  layerId?: string;
}

export interface TimelineViewCallbacks {
  onSelectCue(cueId: string | null): void;
  /** Replaces the whole selection set (shift+click toggle and marquee). */
  onSelectCues(cueIds: string[]): void;
  onDropNewCue(
    type: FireworkTypeId,
    colorPalette: ColorPaletteId,
    target: TimelineDropTarget,
    startTime: number,
    cueDurationSec: number
  ): void;
  onMoveCue(cueId: string, trackId: string, startTime: number): void;
  /** Rigid group move (FR-023/R5): same delta for every selected cue. */
  onMoveCues(cueIds: string[], deltaSec: number): void;
  /** Fires once per group drag, BEFORE the first mutation (undo capture). */
  onBeginGroupDragCapture?(label: string): void;
  onChangeCuePeak(cueId: string, nextAscentSec: number): void;
  onResizeCueDuration(cueId: string, nextTotalSec: number, peakRatio?: number): void;
  onCueStartRejected?(cueId: string): void;
  onChangeCueColor(cueId: string, colorPalette: ColorPaletteId, customColorHex?: string): void;
  onChangeCueLaunchX?(cueId: string, launchX: number | null): void;
  onChangeCueLaunchAngle?(cueId: string, launchAngleDeg: number | null): void;
  onChangeCueSway?(cueId: string, swayIntensity: number | null): void;
  /** Feature 015 (T019): per-cue explosion scale in % (25..400); null ⇒ restore to 100%. */
  onChangeCueExplosionScale?(cueId: string, scalePct: number | null): void;
  /** Feature 023 (T013): cue ascent-visual override; null ⇒ herdar. */
  onChangeCueAscentVisuals?(cueId: string, value: boolean | null): void;
  /** Feature 023 (T013): cue ascent-audio override; null ⇒ herdar. */
  onChangeCueMuteLaunchAudio?(cueId: string, value: boolean | null): void;
  onOpenCueContextMenu?(cueId: string, clientX: number, clientY: number): void;
  onDuplicateCue(cueId: string, cueDurationSec: number): void;
  onDeleteCue(cueId: string): void;
  onScrubPlayhead(timeSec: number): void;
  onChangeZoom(zoomPxPerSec: number): void;
  onToggleSnap(enabled: boolean): void;
  /** "+ Camada" opens the shared layer-kind dropdown (FR-001 / T009). */
  onAddLayer(kind: LayerKind): void;
  onRenameLayer(layerId: string, name: string): void;
  // T019: onToggleLayerCollapsed was removed — per-layer collapse lost its
  // function with a single layer displayed at a time (FR-013 / spec
  // Assumptions). The `collapsed` field remains in the .fw format and the
  // store method for compatibility (MCP still uses it).
  onToggleLayerVisible(layerId: string): void;
  /** Inspector banner "Ir para camada" (FR-017 / T021): activates the tab. */
  onGoToLayer?(layerId: string): void;
  onChangeLayerLaunchDepth?(layerId: string, depthCm: number | null): void;
  onStartVisualLayerDepthDrag?(layerId: string): void;
  /** Feature 015 (T012): per-layer burst (detonation) depth; null ⇒ inherit from project. */
  onChangeLayerBurstDepth?(layerId: string, depthCm: number | null): void;
  /** Feature 015 (T012): visual drag session targeting { kind:'layer', plane:'burst' }. */
  onStartVisualLayerBurstDrag?(layerId: string): void;
  onRemoveLayer(layerId: string): void;
  onAddTrack(layerId: string): void;
  onRenameTrack(trackId: string, name: string): void;
  onRemoveTrack(trackId: string): void;
  onChangeDuration(durationSec: number): void;
  onResizeTimelineHeight(heightPx: number, commit: boolean): void;
  // Feature 014 / T017–T018 — Audio timeline callbacks
  onDropNewAudioCue?(assetId: string, target: TimelineDropTarget, startTime: number): void;
  onMoveAudioCue?(cueId: string, trackId: string, startTime: number): void;
  onResizeAudioCueTrim?(cueId: string, trimStartSec: number, trimEndSec: number): void;
  onDuplicateAudioCue?(cueId: string): void;
  onDeleteAudioCue?(cueId: string): void;
  onOpenAudioCueContextMenu?(cueId: string, clientX: number, clientY: number): void;
  onCrossTypeDropRejected?(message: string): void;
  getAudioPeaks?(assetId: string): Float32Array | null;
  getPreviewingAudioCueId?(): string | null;
}

/**
 * One rendered timeline row. Feature 012 / T020: the planner timeline shows
 * ONLY the active layer, so rows are track-only — the old per-layer header
 * row and lane band were replaced by the compact active-layer bar (FR-013).
 */
interface TimelineRow {
  layer: ShowLayer;
  track: ShowTrack;
  topPx: number;
  heightPx: number;
}

/** Feature 023 (T014/FR-013): status icon glyphs + omission threshold. */
const ASCENT_ICONS_MIN_WIDTH_PX = 64;
const ASCENT_VISUAL_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c2.6 2.2 4 5.2 4 8.6L12 15l-4-3.4C8 8.2 9.4 5.2 12 3z"/><path d="M9.5 13.5 7.5 19l3.4-1.8"/><path d="m14.5 13.5 2 5.5-3.4-1.8"/></svg>`;
const ASCENT_AUDIO_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h3l5 4V5L7 9H4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18 6a8.5 8.5 0 0 1 0 12"/></svg>`;
const ASCENT_AUDIO_MUTED_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h3l5 4V5L7 9H4z"/><line x1="16" y1="9" x2="21" y2="14"/><line x1="21" y1="9" x2="16" y2="14"/></svg>`;

const PRESET_MAP = new Map(FIREWORK_PRESETS.map((p) => [p.id, p]));
const TRACK_ROW_HEIGHT = 46;
const RULER_HEIGHT = 24;

function formatRulerTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  const sStr = Number.isInteger(s)
    ? String(s).padStart(2, '0')
    : s.toFixed(1).padStart(4, '0');
  return `${m}:${sStr}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

export class TimelineView {
  private readonly container: HTMLElement;
  private readonly callbacks: TimelineViewCallbacks;

  private resizeHandleEl!: HTMLDivElement;
  private activeLayerBarEl!: HTMLDivElement;
  private bodyEl!: HTMLDivElement;
  private trackLabelsEl!: HTMLDivElement;
  private scrollEl!: HTMLDivElement;
  private canvasAreaEl!: HTMLDivElement;
  private rulerEl!: HTMLDivElement;
  private lanesEl!: HTMLDivElement;
  private playheadEl!: HTMLDivElement;
  private playheadPillEl!: HTMLSpanElement;
  private dropGhostEl!: HTMLDivElement;
  private marqueeEl!: HTMLDivElement;
  private dragTooltipEl!: HTMLDivElement;

  // Toolbar references
  private durationInput!: HTMLInputElement;
  private snapBtn!: HTMLButtonElement;
  private zoomReadout!: HTMLSpanElement;
  private inspectorEl!: HTMLDivElement;

  private currentProject: ShowProject | null = null;
  private currentPlayheadSec = 0;
  private visibleRows: TimelineRow[] = [];
  private waveformCache = new Map<string, CueTimingProfile>();
  private syncingScroll = false;
  private appliedHeightPx: number = SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX;

  // External drag (sidebar -> timeline) state
  private extDragType: FireworkTypeId | null = null;
  private extDragColor: ColorPaletteId = 'authentic';
  private extDragAudioAssetId: string | null = null;

  // Internal audio clip drag & trim states (FR-009 / Q2 — no peak/stretch)
  private audioClipDrag: {
    cueId: string;
    offsetSec: number;
  } | null = null;
  private audioTrimDrag: {
    cueId: string;
    edge: 'left' | 'right';
    origStartTime: number;
    origTrimStartSec: number;
    origTrimEndSec: number;
    assetDurationSec: number;
  } | null = null;

  // Internal clip drag states
  private clipDrag: {
    cueId: string;
    offsetSec: number;
  } | null = null;

  // Rigid group drag (FR-023 / R5): dragging any block of a multi-selection
  // moves the whole selection with the same temporal delta. One undo entry
  // per drag — captured on the first movement, applied incrementally after.
  private groupDrag: {
    cueIds: string[];
    anchorCueId: string;
    offsetSec: number;
    lastSnappedTime: number | null;
    captured: boolean;
  } | null = null;

  private peakDrag: {
    cueId: string;
    startTime: number;
  } | null = null;

  private stretchDrag: {
    cueId: string;
    startTime: number;
    initialPeakRatio?: number;
  } | null = null;

  // Dock vertical resize drag state
  private dockResizeDrag: {
    startY: number;
    startHeight: number;
    lastHeight: number;
  } | null = null;

  // Ruler scrubbing state
  private scrubbing = false;
  // Feature 022 / US3 (T010/T016): rAF coalescing state for continuous gestures.
  private moveRafId: number | null = null;
  private lastMoveClientX = 0;
  private lastMoveClientY = 0;
  private lastMoveAltKey = false;
  // Windowing reconcile (T016): single rAF id + last render context so scroll/
  // resize can re-emit ruler + clips for the active layer without a full render.
  private windowReconcileRafId: number | null = null;
  private lastReconcileScrollLeft = 0;
  private lastRenderCtx: {
    project: ShowProject;
    rows: TimelineRow[];
    zoom: number;
    lanesHeight: number;
  } | null = null;

  /** Coalesce scroll/resize window reconciliation into one rAF per frame. */
  private scheduleWindowReconcile(): void {
    if (this.windowReconcileRafId !== null) return;
    this.windowReconcileRafId = requestAnimationFrame(() => {
      this.windowReconcileRafId = null;
      const ctx = this.lastRenderCtx;
      if (!ctx) return;
      this.lastReconcileScrollLeft = this.scrollEl.scrollLeft;
      this.renderRuler(ctx.project, ctx.zoom);
      this.renderLanesAndClips(ctx.project, ctx.rows, ctx.zoom, ctx.lanesHeight);
      this.setPlayheadFast(this.currentPlayheadSec);
    });
  }

  /** Runs the highest-priority active continuous gesture at the last pointer position. */
  private processContinuousPointerMove(): void {
    const clientX = this.lastMoveClientX;
    const clientY = this.lastMoveClientY;
    const altKey = this.lastMoveAltKey;
    if (this.dockResizeDrag) {
      const deltaY = this.dockResizeDrag.startY - clientY;
      const nextH = this.applyTimelineHeight(this.dockResizeDrag.startHeight + deltaY);
      this.dockResizeDrag.lastHeight = nextH;
      this.callbacks.onResizeTimelineHeight(nextH, false);
      return;
    }
    if (this.scrubbing) {
      this.scrubToClientX(clientX);
      return;
    }
    if (this.marqueeDrag) {
      this.handleMarqueeMove(clientX, clientY);
      return;
    }
    if (this.groupDrag && this.currentProject) {
      this.handleGroupDragMove(clientX, altKey);
      return;
    }
    if (this.peakDrag && this.currentProject) {
      this.handlePeakDragMove(clientX, clientY);
      return;
    }
    if (this.stretchDrag && this.currentProject) {
      this.handleStretchDragMove(clientX, clientY, altKey);
      return;
    }
    if (this.audioTrimDrag && this.currentProject) {
      this.handleAudioTrimDragMove(clientX, clientY, altKey);
      return;
    }
    if (this.audioClipDrag && this.currentProject) {
      this.handleAudioClipDragMove(clientX, clientY, altKey);
      return;
    }
    if (this.clipDrag && this.currentProject) {
      this.handleClipDragMove(clientX, clientY, altKey);
    }
  }

  // Marquee selection state (FR-001 / R4): drag over empty lane space draws a
  // rectangle; on release it replaces the selection, or adds to it when Shift
  // was held at pointerdown. A click without drag clears the selection.
  private marqueeDrag: {
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    additive: boolean;
    baseIds: string[];
    active: boolean;
  } | null = null;

  constructor(callbacks: TimelineViewCallbacks) {
    this.container = document.getElementById('timeline-dock')!;
    this.callbacks = callbacks;
    this.buildShell();
    this.bindEvents();
  }

  private buildShell(): void {
    this.container.innerHTML = `
      <div
        class="tl-resize-handle"
        id="tl-resize-handle"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Arraste para redimensionar a altura da timeline"
        title="Arraste para cima ou para baixo para redimensionar a timeline"
      >
        <span class="tl-resize-grip" aria-hidden="true"></span>
      </div>

      <div class="tl-toolbar" id="tl-toolbar">
        <div class="tl-tools-left">
          <span class="tl-section-tag">Inspetor</span>
          <button id="tl-add-layer" class="tl-btn tl-btn-accent" type="button" title="Adicionar nova camada">+ Camada</button>

          <label class="tl-field" title="Duração total da timeline em segundos">
            <span>Duração</span>
            <input id="tl-duration" class="tl-num-input" type="number" min="5" max="3600" step="5" value="30" />
            <span class="tl-unit">s</span>
          </label>

          <button id="tl-snap-btn" class="tl-btn active" type="button" aria-pressed="true" title="Encaixe magnético na grade (segure Alt ao arrastar para ajuste livre)">
            Snap
          </button>

          <div class="tl-zoom-group">
            <button id="tl-zoom-out" class="tl-btn tl-btn-sq" type="button" title="Diminuir zoom (-)" aria-label="Diminuir zoom">−</button>
            <span id="tl-zoom-readout" class="tl-zoom-val">100%</span>
            <button id="tl-zoom-in" class="tl-btn tl-btn-sq" type="button" title="Aumentar zoom (+)" aria-label="Aumentar zoom">+</button>
          </div>
        </div>

        <div class="tl-inspector" id="tl-inspector">
          <span class="tl-inspector-empty">Arraste um fogo da barra lateral para a timeline</span>
        </div>
      </div>

      <div class="tl-active-layer-bar" id="tl-active-layer-bar"></div>

      <div class="tl-body" id="tl-body">
        <div class="tl-track-labels" id="tl-track-labels"></div>
        <div class="tl-scroll" id="tl-scroll">
          <div class="tl-canvas-area" id="tl-canvas-area">
            <div class="tl-ruler" id="tl-ruler"></div>
            <div class="tl-lanes" id="tl-lanes"></div>
            <div class="tl-drop-ghost" id="tl-drop-ghost" hidden></div>
            <div class="tl-marquee" id="tl-marquee" hidden></div>
            <div class="tl-playhead" id="tl-playhead">
              <span class="tl-playhead-pill" id="tl-playhead-pill">0:00.0</span>
            </div>
          </div>
        </div>
      </div>

      <div class="tl-drag-tooltip" id="tl-drag-tooltip" hidden></div>
    `;

    this.resizeHandleEl = document.getElementById('tl-resize-handle') as HTMLDivElement;
    this.activeLayerBarEl = document.getElementById('tl-active-layer-bar') as HTMLDivElement;
    this.bodyEl = document.getElementById('tl-body') as HTMLDivElement;
    this.trackLabelsEl = document.getElementById('tl-track-labels') as HTMLDivElement;
    this.scrollEl = document.getElementById('tl-scroll') as HTMLDivElement;
    this.canvasAreaEl = document.getElementById('tl-canvas-area') as HTMLDivElement;
    this.rulerEl = document.getElementById('tl-ruler') as HTMLDivElement;
    this.lanesEl = document.getElementById('tl-lanes') as HTMLDivElement;
    this.playheadEl = document.getElementById('tl-playhead') as HTMLDivElement;
    this.playheadPillEl = document.getElementById('tl-playhead-pill') as HTMLSpanElement;
    this.dropGhostEl = document.getElementById('tl-drop-ghost') as HTMLDivElement;
    this.marqueeEl = document.getElementById('tl-marquee') as HTMLDivElement;
    this.dragTooltipEl = document.getElementById('tl-drag-tooltip') as HTMLDivElement;

    this.durationInput = document.getElementById('tl-duration') as HTMLInputElement;
    this.snapBtn = document.getElementById('tl-snap-btn') as HTMLButtonElement;
    this.zoomReadout = document.getElementById('tl-zoom-readout') as HTMLSpanElement;
    this.inspectorEl = document.getElementById('tl-inspector') as HTMLDivElement;
  }

  private activeLayerDepthPopover: HTMLDivElement | null = null;
  private activeLayerDepthId: string | null = null;
  private activeLayerDepthPlane: 'launch' | 'burst' | null = null;

  public getLayersPanelMount(): HTMLElement {
    return this.bodyEl;
  }

  public closePopovers(): void {
    if (this.activeLayerDepthPopover) {
      this.activeLayerDepthPopover.remove();
      this.activeLayerDepthPopover = null;
      this.activeLayerDepthId = null;
      this.activeLayerDepthPlane = null;
    }
  }

  private openLayerDepthPopover(
    layer: ShowLayer,
    anchorBtn: HTMLElement,
    plane: 'launch' | 'burst' = 'launch'
  ): void {
    const project = this.currentProject;
    if (!project) return;

    if (
      this.activeLayerDepthId === layer.id &&
      this.activeLayerDepthPlane === plane &&
      this.activeLayerDepthPopover
    ) {
      this.closePopovers();
      return;
    }
    this.closePopovers();

    const scenario = project.settings.scenario;
    // Feature 015 (T012): the burst popover resolves the explosion cascade; in 'auto'
    // mode the effective value equals the layer's launch plane (FR-003).
    const isBurst = plane === 'burst';
    const burstResolved = isBurst ? resolveLayerBurstDepth(project, layer) : null;
    const resolved = isBurst
      ? {
          mode: burstResolved!.mode as 'auto' | 'fixed',
          effectiveCm: burstResolved!.effectiveCm,
        }
      : resolveLayerLaunchDepth(project, layer);
    // Burst: "Própria" only for the layer's own override; inheriting a fixed project
    // value shows the inherit badge with the effective cm (parity with launch popover).
    const isFixed = isBurst
      ? burstResolved!.source === 'layer'
      : resolved.mode === 'fixed';
    const zone = describeLaunchDepthZone(resolved.effectiveCm, scenario);
    const landmarks = LAUNCH_DEPTH_LANDMARKS.filter(
      (lm) => !lm.scenarios || lm.scenarios.includes(scenario)
    ).slice(0, 4);

    const pop = document.createElement('div');
    pop.className = 'layer-depth-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute(
      'aria-label',
      isBurst
        ? `Profundidade de explosão da camada ${layer.name}`
        : `Profundidade da camada ${layer.name}`
    );
    pop.innerHTML = `
      <div class="ldp-header">
        <span class="ldp-title">${escapeHtml(layer.name)}${isBurst ? ' · Explosão' : ''}</span>
        <span class="ldp-badge ${isFixed ? 'is-fixed' : 'is-inherit'}">${
          isFixed
            ? `Própria · ${formatLaunchDepthCm(resolved.effectiveCm)}`
            : isBurst && burstResolved?.source === 'project'
              ? `Herdando · ${formatLaunchDepthCm(resolved.effectiveCm)}`
              : isBurst
                ? `Automática · no plano de partida`
                : `Herdando · ${formatLaunchDepthCm(resolved.effectiveCm)}`
        }</span>
      </div>
      <div class="ldp-sub">Zona: <strong>${zone}</strong> · Escala 1:10 (${LAUNCH_DEPTH_LIMITS.MIN_CM}–${LAUNCH_DEPTH_LIMITS.MAX_CM} cm)</div>
      <div class="ldp-input-row">
        <label class="ldp-num-wrap">
          <input
            type="number"
            class="ldp-num-input"
            min="${LAUNCH_DEPTH_LIMITS.MIN_CM}"
            max="${LAUNCH_DEPTH_LIMITS.MAX_CM}"
            step="${LAUNCH_DEPTH_LIMITS.STEP_CM}"
            value="${resolved.effectiveCm}"
            aria-label="${isBurst ? 'Profundidade de explosão' : 'Profundidade'} da camada em centímetros"
          />
          <span>cm</span>
        </label>
        <button type="button" class="tb-btn tb-btn-secondary ldp-apply-btn">Aplicar</button>
      </div>
      <div class="ldp-landmarks">
        ${landmarks
          .map(
            (lm) => `
          <button type="button" class="ldp-landmark-btn${Math.abs(resolved.effectiveCm - lm.depthCm) < 1 ? ' active' : ''}" data-depth-cm="${lm.depthCm}">
            ${lm.label} (${lm.depthCm})
          </button>`
          )
          .join('')}
      </div>
      <div class="ldp-actions">
        <button type="button" class="tb-btn tb-btn-primary ldp-visual-btn">
          ${isBurst ? 'Arrastar no palco (- - -)' : 'Posicionar no palco (- - -)'}
        </button>
        <button type="button" class="tb-btn tb-btn-ghost ldp-inherit-btn" ${isFixed ? '' : 'disabled'}>
          ${isBurst ? 'Herdar do projeto' : 'Herdar do projeto'}
        </button>
      </div>
    `;

    pop.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(pop);

    // Position cleanly above the chip without clipping viewport edges
    const btnRect = anchorBtn.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const left = Math.max(
      12,
      Math.min(window.innerWidth - popRect.width - 12, btnRect.left)
    );
    const preferTop = btnRect.top - popRect.height - 8;
    const top =
      preferTop >= 12
        ? preferTop
        : Math.min(window.innerHeight - popRect.height - 12, btnRect.bottom + 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    this.activeLayerDepthPopover = pop;
    this.activeLayerDepthId = layer.id;
    this.activeLayerDepthPlane = plane;

    const commitDepth = (val: number): void => {
      if (isBurst) {
        this.callbacks.onChangeLayerBurstDepth?.(layer.id, val);
      } else {
        this.callbacks.onChangeLayerLaunchDepth?.(layer.id, val);
      }
    };

    const input = pop.querySelector<HTMLInputElement>('.ldp-num-input')!;
    const commitInput = (): void => {
      const val = Number(input.value);
      if (!Number.isFinite(val)) {
        input.value = String(resolved.effectiveCm);
        return;
      }
      const clamped = sanitizeLaunchDepthCm(val);
      commitDepth(clamped);
      this.closePopovers();
    };

    pop.querySelector<HTMLButtonElement>('.ldp-apply-btn')!.addEventListener(
      'click',
      commitInput
    );
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        commitInput();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closePopovers();
      }
    });

    pop
      .querySelectorAll<HTMLButtonElement>('.ldp-landmark-btn[data-depth-cm]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.depthCm);
          if (Number.isFinite(val)) {
            commitDepth(sanitizeLaunchDepthCm(val));
            this.closePopovers();
          }
        });
      });

    pop.querySelector<HTMLButtonElement>('.ldp-visual-btn')!.addEventListener(
      'click',
      () => {
        this.closePopovers();
        if (isBurst) {
          this.callbacks.onStartVisualLayerBurstDrag?.(layer.id);
        } else {
          this.callbacks.onStartVisualLayerDepthDrag?.(layer.id);
        }
      }
    );

    pop.querySelector<HTMLButtonElement>('.ldp-inherit-btn')!.addEventListener(
      'click',
      () => {
        if (isBurst) {
          this.callbacks.onChangeLayerBurstDepth?.(layer.id, null);
        } else {
          this.callbacks.onChangeLayerLaunchDepth?.(layer.id, null);
        }
        this.closePopovers();
      }
    );

    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  }

  public getMaxTimelineHeight(): number {
    return Math.min(
      SHOW_LIMITS.MAX_TIMELINE_HEIGHT_PX,
      Math.max(220, Math.floor(window.innerHeight * 0.65))
    );
  }

  public clampTimelineHeight(rawHeight: number): number {
    const maxH = this.getMaxTimelineHeight();
    return Math.round(
      Math.max(SHOW_LIMITS.MIN_TIMELINE_HEIGHT_PX, Math.min(maxH, rawHeight))
    );
  }

  public applyTimelineHeight(heightPx: number): number {
    const clamped = this.clampTimelineHeight(heightPx);
    this.appliedHeightPx = clamped;
    document.documentElement.style.setProperty('--timeline-height', `${clamped}px`);
    return clamped;
  }

  public reclampTimelineHeight(): number {
    const next = this.applyTimelineHeight(this.appliedHeightPx);
    return next;
  }

  private showDragTooltip(text: string, clientX: number, clientY: number): void {
    this.dragTooltipEl.textContent = text;
    this.dragTooltipEl.hidden = false;
    const x = Math.min(window.innerWidth - 220, Math.max(12, clientX + 12));
    const y = Math.max(12, clientY - 36);
    this.dragTooltipEl.style.left = `${x}px`;
    this.dragTooltipEl.style.top = `${y}px`;
  }

  private hideDragTooltip(): void {
    this.dragTooltipEl.hidden = true;
  }

  private bindEvents(): void {
    document.getElementById('tl-add-layer')!.addEventListener('click', (e) => {
      // FR-001 / T009: same shared dropdown as the layers panel "+".
      const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
      openLayerKindMenu({
        clientX: rect.left,
        clientY: rect.bottom,
        onChoose: (kind) => this.callbacks.onAddLayer(kind),
      });
    });

    this.durationInput.addEventListener('change', () => {
      const val = Number(this.durationInput.value);
      if (Number.isFinite(val)) {
        this.callbacks.onChangeDuration(val);
      }
    });

    this.snapBtn.addEventListener('click', () => {
      if (!this.currentProject) return;
      this.callbacks.onToggleSnap(!this.currentProject.view.snapEnabled);
    });

    document.getElementById('tl-zoom-out')!.addEventListener('click', () => {
      if (!this.currentProject) return;
      this.callbacks.onChangeZoom(this.currentProject.view.zoomPxPerSec * 0.78);
    });

    document.getElementById('tl-zoom-in')!.addEventListener('click', () => {
      if (!this.currentProject) return;
      this.callbacks.onChangeZoom(this.currentProject.view.zoomPxPerSec * 1.28);
    });

    // Top-edge dock vertical resize splitter (FR-020)
    this.resizeHandleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startHeight = Math.round(this.container.getBoundingClientRect().height);
      this.dockResizeDrag = {
        startY: e.clientY,
        startHeight,
        lastHeight: startHeight,
      };
      document.body.classList.add('resizing-timeline');
      this.resizeHandleEl.classList.add('dragging');
    });

    // Ctrl + Wheel zooms timeline horizontally; plain wheel scrolls horizontally only when no vertical overflow
    this.scrollEl.addEventListener(
      'wheel',
      (e) => {
        if (!this.currentProject) return;
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 0.87;
          this.callbacks.onChangeZoom(this.currentProject.view.zoomPxPerSec * factor);
        } else if (e.shiftKey && Math.abs(e.deltaY) > 0) {
          this.scrollEl.scrollLeft += e.deltaY;
          e.preventDefault();
        } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          if (this.scrollEl.scrollHeight <= this.scrollEl.clientHeight + 2) {
            this.scrollEl.scrollLeft += e.deltaY;
            e.preventDefault();
          }
        }
      },
      { passive: false }
    );

    document.addEventListener('click', () => {
      if (this.activeLayerDepthPopover) {
        this.closePopovers();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.activeLayerDepthPopover) {
        this.closePopovers();
      }
    });

    // Bidirectional synchronized vertical scroll between labels column and lanes
    this.scrollEl.addEventListener('scroll', () => {
      if (this.syncingScroll) return;
      this.syncingScroll = true;
      this.trackLabelsEl.scrollTop = this.scrollEl.scrollTop;
      this.syncingScroll = false;
    });

    this.trackLabelsEl.addEventListener('scroll', () => {
      if (this.syncingScroll) return;
      this.syncingScroll = true;
      this.scrollEl.scrollTop = this.trackLabelsEl.scrollTop;
      this.syncingScroll = false;
    });

    // Feature 022 / US3 (T016): horizontal scrolling and window resizing must
    // reconcile the virtualized ruler/clips with the new visible window —
    // coalesced into at most one re-render per frame via rAF.
    this.scheduleWindowReconcile = this.scheduleWindowReconcile.bind(this);
    this.lastReconcileScrollLeft = this.scrollEl.scrollLeft;
    this.scrollEl.addEventListener(
      'scroll',
      () => {
        if (
          shouldReconcileTimelineWindow(
            this.scrollEl.scrollLeft,
            this.lastReconcileScrollLeft
          )
        ) {
          this.scheduleWindowReconcile();
        }
      },
      { passive: true }
    );
    window.addEventListener('resize', this.scheduleWindowReconcile, {
      passive: true,
    });

    // Scrub playhead on ruler
    this.rulerEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.currentProject) return;
      e.preventDefault();
      this.scrubbing = true;
      this.scrubToClientX(e.clientX);
    });

    // Empty lane space: start a potential marquee selection (FR-001). A plain
    // click (no drag) still clears the selection; with Shift held the marquee
    // ADDS to the selection captured at pointerdown instead of replacing it.
    this.lanesEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (
        target === this.lanesEl ||
        target.classList.contains('tl-lane')
      ) {
        e.preventDefault();
        this.marqueeDrag = {
          startClientX: e.clientX,
          startClientY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          additive: e.shiftKey,
          baseIds: [...(this.currentProject?.view.selectedCueIds ?? [])],
          active: false,
        };
      }
    });

    window.addEventListener('pointermove', (e) => {
      // Feature 022 / US2 (T010): coalesce continuous-gesture pointermove into
      // at most ONE update per frame (gaming mice fire hundreds of events/s).
      this.lastMoveClientX = e.clientX;
      this.lastMoveClientY = e.clientY;
      this.lastMoveAltKey = e.altKey;
      if (this.moveRafId !== null) return;
      this.moveRafId = requestAnimationFrame(() => {
        this.moveRafId = null;
        this.processContinuousPointerMove();
      });
    });

    const endPointer = (): void => {
      // Flush the LAST pointer position synchronously before finalizing the
      // gesture, so snap/collision/undo land exactly on the release point.
      if (this.moveRafId !== null) {
        cancelAnimationFrame(this.moveRafId);
        this.moveRafId = null;
        this.processContinuousPointerMove();
      }
      if (this.dockResizeDrag) {
        const finalHeight = this.dockResizeDrag.lastHeight;
        this.dockResizeDrag = null;
        document.body.classList.remove('resizing-timeline');
        this.resizeHandleEl.classList.remove('dragging');
        this.callbacks.onResizeTimelineHeight(finalHeight, true);
      }
      if (this.marqueeDrag) {
        this.commitMarquee();
        this.marqueeDrag = null;
        this.marqueeEl.hidden = true;
      }
      this.scrubbing = false;
      this.clipDrag = null;
      this.audioClipDrag = null;
      this.audioTrimDrag = null;
      this.groupDrag = null;
      this.peakDrag = null;
      this.stretchDrag = null;
      this.hideDragTooltip();
    };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);
  }

  private getCachedProfile(
    cue: Pick<ShowCue, 'type' | 'y' | 'customAscentSec' | 'customAfterglowSec'>,
    barCount: number
  ): CueTimingProfile {
    const resolved = resolveCueTiming(cue);
    const yBucket = Math.round(cue.y * 20);
    const key = `${cue.type}:${yBucket}:${resolved.ascentSec.toFixed(2)}:${resolved.afterglowSec.toFixed(2)}:${barCount}`;
    let cached = this.waveformCache.get(key);
    if (!cached) {
      cached = getCueTimingProfile(cue.type, cue.y, barCount, {
        customAscentSec: cue.customAscentSec,
        customAfterglowSec: cue.customAfterglowSec,
      });
      if (this.waveformCache.size > 384) {
        this.waveformCache.clear();
      }
      this.waveformCache.set(key, cached);
    }
    return cached;
  }

  private clientXToTime(clientX: number): number {
    if (!this.currentProject) return 0;
    const rect = this.canvasAreaEl.getBoundingClientRect();
    const px = clientX - rect.left;
    return Math.max(0, px / this.currentProject.view.zoomPxPerSec);
  }

  private hitTestRow(clientY: number): TimelineRow | null {
    if (this.visibleRows.length === 0) return null;
    const rect = this.lanesEl.getBoundingClientRect();
    const relY = clientY - rect.top;
    if (relY <= 0) return this.visibleRows[0];
    for (const row of this.visibleRows) {
      if (relY >= row.topPx && relY < row.topPx + row.heightPx) {
        return row;
      }
    }
    return this.visibleRows[this.visibleRows.length - 1];
  }

  private resolveTargetTrackFromY(clientY: number): string | null {
    if (!this.currentProject) return null;
    const row = this.hitTestRow(clientY);
    // T020: rows are tracks of the active layer only — no collapsed/lane-band
    // branch anymore (one layer displayed at a time, FR-012).
    if (row) return row.track.id;
    const activeLayer = this.resolveActiveLayer(this.currentProject);
    if (!activeLayer) return this.currentProject.tracks[0]?.id ?? null;
    return (
      this.currentProject.tracks.find((t) => t.layerId === activeLayer.id)?.id ??
      null
    );
  }

  private isInsideDropZone(clientX: number, clientY: number): boolean {
    const rect = this.scrollEl.getBoundingClientRect();
    return (
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    );
  }

  // =========================================================================
  // Marquee Selection (FR-001 / R4)
  // =========================================================================

  private handleMarqueeMove(clientX: number, clientY: number): void {
    if (!this.marqueeDrag) return;
    const m = this.marqueeDrag;
    m.lastClientX = clientX;
    m.lastClientY = clientY;
    const dist = Math.hypot(clientX - m.startClientX, clientY - m.startClientY);
    if (!m.active && dist < 4) return; // below click threshold: still a click
    m.active = true;
    this.autoScrollEdge(clientX);

    const rect = this.canvasAreaEl.getBoundingClientRect();
    const x1 = Math.min(m.startClientX, clientX) - rect.left;
    const y1 = Math.min(m.startClientY, clientY) - rect.top;
    const x2 = Math.max(m.startClientX, clientX) - rect.left;
    const y2 = Math.max(m.startClientY, clientY) - rect.top;
    this.marqueeEl.hidden = false;
    this.marqueeEl.style.left = `${x1}px`;
    this.marqueeEl.style.top = `${y1}px`;
    this.marqueeEl.style.width = `${Math.max(0, x2 - x1)}px`;
    this.marqueeEl.style.height = `${Math.max(0, y2 - y1)}px`;
  }

  /** Clips whose DOM rect intersects the marquee rect (client coordinates). */
  private marqueeHitCueIds(): string[] {
    if (!this.marqueeDrag || !this.currentProject) return [];
    const m = this.marqueeDrag;
    const minX = Math.min(m.startClientX, m.lastClientX);
    const maxX = Math.max(m.startClientX, m.lastClientX);
    const minY = Math.min(m.startClientY, m.lastClientY);
    const maxY = Math.max(m.startClientY, m.lastClientY);

    const clips = this.lanesEl.querySelectorAll<HTMLElement>('.tl-clip');
    const hit = new Set<string>();
    for (const clip of Array.from(clips)) {
      const cueId = clip.dataset.cueId;
      if (!cueId) continue;
      const r = clip.getBoundingClientRect();
      if (r.right >= minX && r.left <= maxX && r.bottom >= minY && r.top <= maxY) {
        hit.add(cueId);
      }
    }

    // Canonical project order keeps the selection stable; append any id not
    // present in project.cues defensively (should not happen).
    const ordered = this.currentProject.cues
      .filter((c) => hit.has(c.id))
      .map((c) => c.id);
    return ordered;
  }

  private commitMarquee(): void {
    const m = this.marqueeDrag;
    if (!m) return;
    if (!m.active) {
      // Plain click on empty space clears the selection (FR-001). Shift held
      // without drag keeps the captured base selection untouched.
      if (!m.additive) this.callbacks.onSelectCue(null);
      return;
    }
    const hits = this.marqueeHitCueIds();
    if (m.additive) {
      // Marquee ADDS to the selection captured at pointerdown, deduped.
      const merged = [...m.baseIds];
      for (const id of hits) {
        if (!merged.includes(id)) merged.push(id);
      }
      this.callbacks.onSelectCues(merged);
    } else {
      // Marquee REPLACES the selection with what it touched.
      this.callbacks.onSelectCues(hits);
    }
  }

  private scrubToClientX(clientX: number): void {
    if (!this.currentProject) return;
    const raw = this.clientXToTime(clientX);
    const clamped = Math.max(0, Math.min(this.currentProject.durationSec, raw));
    this.callbacks.onScrubPlayhead(Math.round(clamped * 100) / 100);
  }

  private autoScrollEdge(clientX: number): void {
    const rect = this.scrollEl.getBoundingClientRect();
    const margin = 44;
    if (clientX > rect.right - margin) {
      this.scrollEl.scrollLeft += 14;
    } else if (clientX < rect.left + margin) {
      this.scrollEl.scrollLeft = Math.max(0, this.scrollEl.scrollLeft - 14);
    }
  }

  /**
   * Continuous-drag collapse contract (FR-008/R2): the per-move emissions of
   * handleClipDragMove below and of handlePeakDragMove/handleStretchDragMove
   * reach the `src/main.ts` callbacks on EVERY pointermove. The gesture-capture
   * flag wired there collapses each drag into a SINGLE undo entry (capture on
   * the first real movement, re-arm on pointerup/keyup). The rigid group drag
   * (handleGroupDragMove) keeps its own explicit first-move capture instead —
   * the two paths are mutually exclusive per gesture.
   */
  private handleClipDragMove(clientX: number, clientY: number, altKey: boolean): void {
    if (!this.clipDrag || !this.currentProject) return;
    this.autoScrollEdge(clientX);
    const rawTime = Math.max(0, this.clientXToTime(clientX) - this.clipDrag.offsetSec);
    const time = snapTime(
      rawTime,
      this.currentProject.view.snapEnabled,
      this.currentProject.view.zoomPxPerSec,
      altKey
    );
    const dragCueId = this.clipDrag.cueId;
    const movingCue = this.currentProject.cues.find((c) => c.id === dragCueId);
    const trackId = this.resolveTargetTrackFromY(clientY) ?? movingCue?.trackId;
    if (!trackId) return;
    this.callbacks.onMoveCue(dragCueId, trackId, time);
  }

  /**
   * Rigid group move (FR-023 / R5): the same temporal delta is applied to
   * every selected cue via `store.moveCues`, which accommodates destination
   * conflicts in distinct tracks of the SAME layer. The undo entry is
   * captured on the FIRST movement only (one entry per drag); subsequent
   * movements apply incremental deltas relative to the last snapped time.
   */
  private handleGroupDragMove(clientX: number, altKey: boolean): void {
    if (!this.groupDrag || !this.currentProject) return;
    const g = this.groupDrag;
    this.autoScrollEdge(clientX);

    const anchorCue = this.currentProject.cues.find((c) => c.id === g.anchorCueId);
    if (!anchorCue) {
      this.groupDrag = null;
      return;
    }

    const rawTime = Math.max(0, this.clientXToTime(clientX) - g.offsetSec);
    const snapped = snapTime(
      rawTime,
      this.currentProject.view.snapEnabled,
      this.currentProject.view.zoomPxPerSec,
      altKey
    );

    // First movement: capture the undo snapshot BEFORE mutating anything.
    if (!g.captured) {
      g.captured = true;
      const n = g.cueIds.length;
      this.callbacks.onBeginGroupDragCapture?.(
        `mover ${n} elemento${n === 1 ? '' : 's'}`
      );
      g.lastSnappedTime = anchorCue.startTime;
    }
    if (g.lastSnappedTime === null) return;

    const delta = snapped - g.lastSnappedTime;
    if (Math.abs(delta) < 1e-6) return;
    this.callbacks.onMoveCues(g.cueIds, delta);
    g.lastSnappedTime = snapped;
  }

  private handlePeakDragMove(clientX: number, clientY: number): void {
    if (!this.peakDrag || !this.currentProject) return;
    const rawOffset = Math.max(0, this.clientXToTime(clientX) - this.peakDrag.startTime);
    const rounded = Math.round(rawOffset * 100) / 100;
    this.callbacks.onChangeCuePeak(this.peakDrag.cueId, rounded);

    const updated = this.currentProject.cues.find((c) => c.id === this.peakDrag?.cueId);
    if (updated) {
      const t = resolveCueTiming(updated);
      this.showDragTooltip(
        `Subida ${t.ascentSec.toFixed(2)}s · Partículas ${t.afterglowSec.toFixed(2)}s`,
        clientX,
        clientY
      );
    }
  }

  private handleStretchDragMove(
    clientX: number,
    clientY: number,
    altKey: boolean
  ): void {
    if (!this.stretchDrag || !this.currentProject) return;
    this.autoScrollEdge(clientX);
    const pointerTime = this.clientXToTime(clientX);
    const effectiveEnd =
      this.currentProject.view.snapEnabled && !altKey
        ? snapTime(
            pointerTime,
            true,
            Math.max(this.currentProject.view.zoomPxPerSec, 130), // 0.1s fine step for stretching
            false
          )
        : Math.round(pointerTime * 100) / 100;

    const desiredTotal = Math.max(0.1, effectiveEnd - this.stretchDrag.startTime);
    this.callbacks.onResizeCueDuration(
      this.stretchDrag.cueId,
      desiredTotal,
      this.stretchDrag.initialPeakRatio
    );

    const updated = this.currentProject.cues.find(
      (c) => c.id === this.stretchDrag?.cueId
    );
    if (updated) {
      const t = resolveCueTiming(updated);
      const label = t.hasAscent
        ? `Total ${t.totalDurationSec.toFixed(1)}s (Subida ${t.ascentSec.toFixed(1)}s · Partículas ${t.afterglowSec.toFixed(1)}s)`
        : `Total ${t.totalDurationSec.toFixed(1)}s (Partículas ${t.afterglowSec.toFixed(1)}s)`;
      this.showDragTooltip(label, clientX, clientY);
    }
  }

  // =========================================================================
  // External Sidebar Drag API
  // =========================================================================

  public startExternalDrag(type: FireworkTypeId, color: ColorPaletteId): void {
    this.extDragType = type;
    this.extDragColor = color;
    this.container.classList.add('drop-active');
  }

  public updateExternalDrag(clientX: number, clientY: number, altKey: boolean): void {
    if (!this.extDragType || !this.currentProject) return;
    if (!this.isInsideDropZone(clientX, clientY)) {
      this.dropGhostEl.hidden = true;
      return;
    }
    const activeLayer = this.resolveActiveLayer(this.currentProject);
    if (activeLayer?.kind === 'audio') {
      this.dropGhostEl.hidden = true;
      return;
    }
    this.autoScrollEdge(clientX);
    const rawTime = this.clientXToTime(clientX);
    const time = snapTime(
      rawTime,
      this.currentProject.view.snapEnabled,
      this.currentProject.view.zoomPxPerSec,
      altKey
    );
    const row = this.hitTestRow(clientY);
    if (!row) {
      this.dropGhostEl.hidden = true;
      return;
    }

    const dur = estimateTotalDuration(this.extDragType, 0.28);
    const zoom = this.currentProject.view.zoomPxPerSec;
    const hex = resolveCueColorHex(this.extDragType, this.extDragColor);

    // T020: track-only rows — the ghost always matches a track lane.
    const ghostTop = RULER_HEIGHT + row.topPx + 4;
    const ghostHeight = TRACK_ROW_HEIGHT - 8;

    this.dropGhostEl.hidden = false;
    this.dropGhostEl.style.left = `${time * zoom}px`;
    this.dropGhostEl.style.top = `${ghostTop}px`;
    this.dropGhostEl.style.height = `${ghostHeight}px`;
    this.dropGhostEl.style.width = `${Math.max(40, dur * zoom)}px`;
    this.dropGhostEl.style.setProperty('--clip-color', hex);
    this.dropGhostEl.textContent = `${PRESET_MAP.get(this.extDragType)?.name ?? this.extDragType} (${time.toFixed(1)}s)`;
  }

  public finishExternalDrag(clientX: number, clientY: number, altKey: boolean): boolean {
    const type = this.extDragType;
    const color = this.extDragColor;
    this.cancelExternalDrag();
    if (!type || !this.currentProject) return false;
    if (!this.isInsideDropZone(clientX, clientY)) return false;

    const rawTime = this.clientXToTime(clientX);
    const time = snapTime(
      rawTime,
      this.currentProject.view.snapEnabled,
      this.currentProject.view.zoomPxPerSec,
      altKey
    );
    const row = this.hitTestRow(clientY);
    // T020 / FR-005: drops land inside the ACTIVE layer — a rendered row is
    // always that layer's track; with no rows (empty active layer) the store
    // allocates/creates a track inside the same layer, never across layers.
    const activeLayer = this.resolveActiveLayer(this.currentProject);
    if (activeLayer?.kind === 'audio') {
      // FR-012: reject fireworks dropped on an audio layer timeline.
      this.callbacks.onCrossTypeDropRejected?.(
        'Fogos não podem ser adicionados em uma camada de áudio.'
      );
      return true;
    }
    const target: TimelineDropTarget = row
      ? { trackId: row.track.id, layerId: row.layer.id }
      : activeLayer
        ? { layerId: activeLayer.id }
        : {};

    const dur = estimateTotalDuration(type, 0.28);
    this.callbacks.onDropNewCue(type, color, target, time, dur);
    return true;
  }

  public cancelExternalDrag(): void {
    this.extDragType = null;
    this.dropGhostEl.hidden = true;
    this.container.classList.remove('drop-active');
  }

  // =========================================================================
  // External Audio Stash Drag API (feature 014 / T017)
  // =========================================================================

  public startExternalAudioDrag(assetId: string): void {
    this.extDragAudioAssetId = assetId;
    this.container.classList.add('drop-active');
  }

  public updateExternalAudioDrag(
    clientX: number,
    clientY: number,
    altKey: boolean
  ): void {
    if (!this.extDragAudioAssetId || !this.currentProject) return;
    if (!this.isInsideDropZone(clientX, clientY)) {
      this.dropGhostEl.hidden = true;
      return;
    }
    const activeLayer = this.resolveActiveLayer(this.currentProject);
    if (!activeLayer || activeLayer.kind !== 'audio') {
      this.dropGhostEl.hidden = true;
      return;
    }
    const asset = (this.currentProject.audioAssets ?? []).find(
      (a) => a.id === this.extDragAudioAssetId
    );
    if (!asset) {
      this.dropGhostEl.hidden = true;
      return;
    }
    this.autoScrollEdge(clientX);
    const rawTime = this.clientXToTime(clientX);
    const time = snapTime(
      rawTime,
      this.currentProject.view.snapEnabled,
      this.currentProject.view.zoomPxPerSec,
      altKey
    );
    const row = this.hitTestRow(clientY);
    if (!row) {
      this.dropGhostEl.hidden = true;
      return;
    }
    const zoom = this.currentProject.view.zoomPxPerSec;
    const ghostTop = RULER_HEIGHT + row.topPx + 4;
    const ghostHeight = TRACK_ROW_HEIGHT - 8;
    this.dropGhostEl.hidden = false;
    this.dropGhostEl.style.left = `${time * zoom}px`;
    this.dropGhostEl.style.top = `${ghostTop}px`;
    this.dropGhostEl.style.height = `${ghostHeight}px`;
    this.dropGhostEl.style.width = `${Math.max(40, asset.durationSec * zoom)}px`;
    this.dropGhostEl.style.setProperty('--clip-color', '#4da6ff');
    this.dropGhostEl.textContent = `${asset.name} (${time.toFixed(1)}s)`;
  }

  public finishExternalAudioDrag(
    clientX: number,
    clientY: number,
    altKey: boolean
  ): boolean {
    const assetId = this.extDragAudioAssetId;
    this.cancelExternalAudioDrag();
    if (!assetId || !this.currentProject) return false;
    if (!this.isInsideDropZone(clientX, clientY)) return false;

    const activeLayer = this.resolveActiveLayer(this.currentProject);
    if (!activeLayer || activeLayer.kind !== 'audio') {
      this.callbacks.onCrossTypeDropRejected?.(
        'Músicas só podem ser adicionadas em uma camada de áudio.'
      );
      return false;
    }
    const rawTime = this.clientXToTime(clientX);
    const time = snapTime(
      rawTime,
      this.currentProject.view.snapEnabled,
      this.currentProject.view.zoomPxPerSec,
      altKey
    );
    const row = this.hitTestRow(clientY);
    const target: TimelineDropTarget = row
      ? { trackId: row.track.id, layerId: row.layer.id }
      : { layerId: activeLayer.id };
    this.callbacks.onDropNewAudioCue?.(assetId, target, time);
    return true;
  }

  public cancelExternalAudioDrag(): void {
    this.extDragAudioAssetId = null;
    this.dropGhostEl.hidden = true;
    this.container.classList.remove('drop-active');
  }

  public setPlayheadFast(timeSec: number): void {
    if (!this.currentProject) return;
    const safe = Math.max(0, timeSec);
    this.currentPlayheadSec = safe;
    const x = safe * this.currentProject.view.zoomPxPerSec;
    this.playheadEl.style.transform = `translateX(${x}px)`;
    const shiftPct = x < 24 ? -Math.round((x / 24) * 50) : -50;
    this.playheadPillEl.style.transform = `translateX(${shiftPct}%)`;
    const mins = Math.floor(safe / 60);
    const rem = safe - mins * 60;
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10 + 1e-6);
    this.playheadPillEl.textContent = `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
  }

  /**
   * Continuous center-follow horizontal auto-scroll during builder playback:
   * once the playhead reaches the halfway point of the visible timeline,
   * keep it centered at 50% until the end of the timeline is reached.
   */
  public ensurePlayheadVisible(timeSec: number): void {
    if (!this.currentProject) return;
    const viewWidth = this.scrollEl.clientWidth;
    if (viewWidth <= 0) return;

    const scrollLeft = this.scrollEl.scrollLeft;
    const maxScrollLeft = Math.max(0, this.scrollEl.scrollWidth - viewWidth);
    if (maxScrollLeft <= 0) return;

    const x = Math.max(0, timeSec) * this.currentProject.view.zoomPxPerSec;
    const target = Math.round(Math.max(0, Math.min(maxScrollLeft, x - viewWidth * 0.5)));
    if (Math.abs(target - scrollLeft) >= 1) {
      this.scrollEl.scrollLeft = target;
    }
  }

  // =========================================================================
  // Main Render Pipeline
  // =========================================================================

  /**
   * Active layer resolution mirroring ShowStore.getActiveLayerId (FR-015 /
   * data-model §1): an unknown/removed `view.activeLayerId` falls back to the
   * first canonical layer. Never mutates the view — pure read for rendering.
   */
  private resolveActiveLayer(project: ShowProject): ShowLayer | null {
    const requested = project.view.activeLayerId;
    if (requested !== undefined && project.layers.some((l) => l.id === requested)) {
      return project.layers.find((l) => l.id === requested) ?? null;
    }
    return project.layers[0] ?? null;
  }

  private computeVisibleRows(project: ShowProject): {
    rows: TimelineRow[];
    totalHeight: number;
  } {
    // T020 / FR-012: the planner timeline shows ONLY the active layer —
    // one track row per track of that layer, in canonical order. Collapsed
    // state no longer hides rows (one layer at a time makes it meaningless;
    // the field stays in the .fw format for compatibility).
    const layer = this.resolveActiveLayer(project);
    const rows: TimelineRow[] = [];
    let y = 0;
    if (layer) {
      const layerTracks = project.tracks.filter((t) => t.layerId === layer.id);
      for (const track of layerTracks) {
        rows.push({
          layer,
          track,
          topPx: y,
          heightPx: TRACK_ROW_HEIGHT,
        });
        y += TRACK_ROW_HEIGHT;
      }
    }

    return { rows, totalHeight: y };
  }

  /**
   * Feature 022 / US1 (T006): selection-only fast path. Updates `.selected`
   * and `.primary` classes on already-mounted clip nodes plus the inspector —
   * never touches rulerEl, lanesEl.innerHTML or trackLabelsEl. Callers must
   * guarantee clips for the active layer are mounted (same layer, no zoom/
   * structural change) before taking this path.
   */
  public updateSelectionFast(project: ShowProject): void {
    this.currentProject = project;
    const selectedIds = new Set(project.view.selectedCueIds);
    const primaryId =
      project.view.selectedCueIds[project.view.selectedCueIds.length - 1];
    const clips = this.lanesEl.querySelectorAll<HTMLElement>('.tl-clip');
    for (const clip of clips) {
      // Audio clips carry no cue id and are never part of the selection.
      if (clip.classList.contains('tl-clip-audio')) continue;
      const cueId = clip.dataset.cueId;
      if (!cueId) continue;
      const isSelected = selectedIds.has(cueId);
      clip.classList.toggle('selected', isSelected);
      clip.classList.toggle('primary', isSelected && cueId === primaryId);
    }
    this.renderInspector(project);
  }

  public render(project: ShowProject): void {
    this.currentProject = project;
    const prevScrollTop = this.scrollEl.scrollTop;
    const zoom = project.view.zoomPxPerSec;
    const totalWidth = Math.max(
      this.scrollEl.clientWidth || 600,
      Math.ceil(project.durationSec * zoom) + 80
    );

    const { rows, totalHeight } = this.computeVisibleRows(project);
    this.visibleRows = rows;

    // Toolbar sync
    if (document.activeElement !== this.durationInput) {
      this.durationInput.value = String(project.durationSec);
    }
    this.snapBtn.classList.toggle('active', project.view.snapEnabled);
    this.snapBtn.setAttribute('aria-pressed', project.view.snapEnabled ? 'true' : 'false');
    this.zoomReadout.textContent = `${Math.round(
      (zoom / SHOW_LIMITS.DEFAULT_ZOOM_PX_PER_SEC) * 100
    )}%`;

    this.renderInspector(project);
    this.renderActiveLayerBar(project);
    this.renderTrackLabels(project, rows);

    this.canvasAreaEl.style.width = `${totalWidth}px`;
    this.canvasAreaEl.style.height = `${RULER_HEIGHT + totalHeight}px`;

    this.renderRuler(project, zoom);
    this.renderLanesAndClips(project, rows, zoom, totalHeight);
    // Feature 022 / T016: keep the context so scroll/resize can reconcile
    // the virtualized window without a full render.
    this.lastRenderCtx = { project, rows, zoom, lanesHeight: totalHeight };
    this.lastReconcileScrollLeft = this.scrollEl.scrollLeft;
    this.setPlayheadFast(project.view.playheadSec);

    // Keep vertical scroll position synchronized across re-renders
    this.scrollEl.scrollTop = prevScrollTop;
    this.trackLabelsEl.scrollTop = this.scrollEl.scrollTop;
  }

  private renderInspector(project: ShowProject): void {
    const selectedIds = project.view.selectedCueIds;
    const cue =
      selectedIds.length > 0
        ? project.cues.find(
            (c) => c.id === selectedIds[selectedIds.length - 1]
          ) ?? null
        : null;

    if (!cue) {
      const activeLayer = this.resolveActiveLayer(project);
      this.inspectorEl.innerHTML =
        activeLayer?.kind === 'audio'
          ? `<span class="tl-inspector-empty">Arraste uma música do stash para a timeline · Arraste as bordas para aparar</span>`
          : `<span class="tl-inspector-empty">Arraste um fogo para a timeline · Arraste o pico ou a borda direita para ajustar o tempo</span>`;
      return;
    }

    // Multi-selection summary (FR-002 / T010): field edits below apply to the
    // PRIMARY focus (last selected); the batch actions live in the keyboard.
    const multiSummaryHtml =
      selectedIds.length > 1
        ? `<span class="tl-inspector-multi" title="As edições de campo abaixo se aplicam ao elemento em foco (último selecionado)">
            <strong>${selectedIds.length} elementos selecionados</strong>
            <button id="tl-clear-selection" class="tl-btn tl-btn-ghost tl-btn-xs" type="button" title="Limpar a seleção (Esc)">Limpar seleção</button>
          </span>`
        : '';

    // FR-017 / R12 / T021: selection persists across tab switches, so it can
    // belong to a layer that is NOT displayed. A clear banner names the owner
    // layer(s) and offers "Ir para camada", which activates the source tab
    // (marking "Camada oculta" when applicable). Tab switching NEVER clears
    // the selection — this banner is the only cross-tab signal here.
    const activeLayer = this.resolveActiveLayer(project);
    const trackById = new Map(project.tracks.map((t) => [t.id, t]));
    const ownerLayerIds = new Set<string>();
    for (const id of selectedIds) {
      const sel = project.cues.find((c) => c.id === id);
      const layerId = sel ? trackById.get(sel.trackId)?.layerId : undefined;
      if (layerId !== undefined) ownerLayerIds.add(layerId);
    }
    const primaryOwnerId = cue
      ? trackById.get(cue.trackId)?.layerId
      : undefined;
    // Any selected cue owned by a layer other than the displayed one.
    const outsideSelection = [...ownerLayerIds].some(
      (lid) => lid !== activeLayer?.id
    );
    let outsideBannerHtml = '';
    if (outsideSelection && primaryOwnerId !== undefined) {
      const owner = project.layers.find((l) => l.id === primaryOwnerId);
      if (owner) {
        const multiOwner = ownerLayerIds.size > 1;
        const hiddenNote = owner.visible
          ? ''
          : ' · <em class="tl-inspector-goto-hidden">Camada oculta</em>';
        const label = multiOwner
          ? `${selectedIds.length} elementos em ${ownerLayerIds.size} camadas fora desta aba`
          : `Seleção em "${escapeHtml(owner.name)}" — fora desta aba${hiddenNote}`;
        outsideBannerHtml = `
          <span class="tl-inspector-goto" title="${
            multiOwner
              ? 'Ativa a aba da camada do elemento em foco'
              : `Ativa a aba "${escapeHtml(owner.name)}"`
          }">
            <strong>${label}</strong>
            <button id="tl-go-to-layer" class="tl-btn tl-btn-accent tl-btn-xs" type="button">Ir para camada</button>
          </span>`;
      }
    }

    const preset = PRESET_MAP.get(cue.type);
    const timing = resolveCueTiming(cue);
    const traj = resolveCueTrajectory(cue);
    const colorHex = resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex);

    const timingSummary = timing.hasAscent
      ? `Subida ${timing.ascentSec.toFixed(1)}s · Total ${timing.totalDurationSec.toFixed(1)}s`
      : `Total ${timing.totalDurationSec.toFixed(1)}s`;

    const swatchesHtml = COLOR_OPTIONS.filter((opt) => opt.id !== 'custom')
      .map(
        (opt) => `
        <button
          type="button"
          class="tl-mini-swatch ${opt.id === 'random' ? 'tl-mini-swatch-random' : ''} ${opt.id === cue.colorPalette ? 'active' : ''}"
          data-color="${opt.id}"
          style="--swatch:${opt.swatchCss}"
          title="${opt.label} (${opt.chemical})"
          aria-label="${opt.label}"
        >${opt.id === 'random' ? '?' : ''}</button>
      `
      )
      .join('');
    const customHex = cue.customColorHex ?? '#00f5d4';
    const customSwatchHtml = `
        <label class="tl-mini-swatch tl-mini-swatch-custom ${cue.colorPalette === 'custom' ? 'active' : ''}" style="--swatch:${customHex}" title="Cor livre (color picker)">
          <input id="tl-cue-custom-color" class="color-picker-input" type="color" value="${customHex}" aria-label="Cor livre" />
        </label>`;

    const launchPct = Math.round(traj.launchX * 100);
    const angleDeg = Math.round(traj.launchAngleDeg);
    const swayPct = Math.round(traj.swayIntensity * 100);
    // Feature 015 (T019/FR-008): explosion scale row — always visible (Mine scales
    // its jet too), with a one-click restore to the 100% default.
    const scalePct =
      cue.explosionScalePct ?? SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT;
    const scaleIsCustom = scalePct !== SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT;
    // Feature 023 (T013): tri-state ascent overrides (only for cues with an ascent).
    const toSelVal = (v: boolean | undefined): string =>
      v === undefined ? 'inherit' : v ? 'true' : 'false';
    const ascentPresentationHtml = `
      <div class="tl-insp-ascent" role="group" aria-label="Apresentação da subida">
        <select id="tl-cue-ascent-visuals" class="tl-mini-select" title="Esconder a subida deste foguete (herda da camada/projeto)">
          <option value="inherit"${toSelVal(cue.hideAscentVisuals) === 'inherit' ? ' selected' : ''}>Visual: herdar</option>
          <option value="true"${toSelVal(cue.hideAscentVisuals) === 'true' ? ' selected' : ''}>Visual: ocultar</option>
          <option value="false"${toSelVal(cue.hideAscentVisuals) === 'false' ? ' selected' : ''}>Visual: exibir</option>
        </select>
        <select id="tl-cue-ascent-audio" class="tl-mini-select" title="Silenciar o áudio de subida deste foguete (herda da camada/projeto)">
          <option value="inherit"${toSelVal(cue.muteLaunchAudio) === 'inherit' ? ' selected' : ''}>Áudio: herdar</option>
          <option value="true"${toSelVal(cue.muteLaunchAudio) === 'true' ? ' selected' : ''}>Áudio: silenciar</option>
          <option value="false"${toSelVal(cue.muteLaunchAudio) === 'false' ? ' selected' : ''}>Áudio: ativo</option>
        </select>
      </div>
    `;

    const explosionScaleHtml = `
      <label class="tl-field tl-field-traj ${scaleIsCustom ? 'is-fixed' : ''}" title="Escala da explosão: ${SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT}%–${SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT}% do tamanho natural (${scaleIsCustom ? 'personalizada' : 'padrão 100%'})">
        <span>Explosão</span>
        <input id="tl-cue-scale" class="tl-num-input tl-num-xs" type="number" min="${SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT}" max="${SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT}" step="5" value="${scalePct}" />
        <span class="tl-unit">%</span>
        ${scaleIsCustom ? '<button id="tl-reset-scale" class="tl-auto-btn" type="button" title="Restaurar escala da explosão para 100%">100%</button>' : ''}
      </label>`;

    const trajectoryControlsHtml = traj.hasAscent
      ? `
        <div class="tl-traj-group" role="group" aria-label="Trajetória e balanço do foguete">
          <label class="tl-field tl-field-traj ${traj.launchXMode === 'fixed' ? 'is-fixed' : ''}" title="Ponto de partida na base (${traj.launchXMode === 'fixed' ? 'Fixo manual' : 'Automático pela seed'})">
            <span>Base</span>
            <input id="tl-cue-launch-x" class="tl-num-input tl-num-xs" type="number" min="4" max="96" step="1" value="${launchPct}" />
            <span class="tl-unit">%</span>
            ${traj.launchXMode === 'fixed' ? '<button id="tl-reset-launch-x" class="tl-auto-btn" type="button" title="Voltar ponto de partida ao automático (seed)">Auto</button>' : ''}
          </label>

          <label class="tl-field tl-field-traj ${traj.launchAngleMode === 'fixed' ? 'is-fixed' : ''}" title="Ângulo de disparo em relação à vertical (${traj.launchAngleMode === 'fixed' ? 'Fixo manual' : 'Automático pela seed'})">
            <span>Âng</span>
            <input id="tl-cue-angle" class="tl-num-input tl-num-xs" type="number" min="-60" max="60" step="1" value="${angleDeg}" />
            <span class="tl-unit">°</span>
            ${traj.launchAngleMode === 'fixed' ? '<button id="tl-reset-angle" class="tl-auto-btn" type="button" title="Voltar ângulo ao automático (seed)">Auto</button>' : ''}
          </label>

          <label class="tl-field tl-field-traj ${traj.swayMode === 'fixed' ? 'is-fixed' : ''}" title="Balanço lateral na subida: 0% reto até 100% (${traj.swayMode === 'fixed' ? 'Fixo manual' : 'Automático pela seed'})">
            <span>Balanço</span>
            <input id="tl-cue-sway" class="tl-num-input tl-num-xs" type="number" min="0" max="100" step="5" value="${swayPct}" />
            <span class="tl-unit">%</span>
            ${traj.swayMode === 'fixed' ? '<button id="tl-reset-sway" class="tl-auto-btn" type="button" title="Voltar balanço ao automático (seed)">Auto</button>' : ''}
          </label>
        </div>
      `
      : `<span class="tl-traj-disabled" title="Mina de solo dispara direto da base sem fase de subida">Sem subida</span>`;

    this.inspectorEl.innerHTML = `
      ${outsideBannerHtml}
      ${multiSummaryHtml}
      <span class="tl-insp-badge" style="--clip-color:${colorHex}">
        <span class="tl-insp-ico">${FIREWORK_ICONS[cue.type]}</span>
        <strong>${preset?.name ?? cue.type}</strong>
        <span class="tl-insp-dur">${timingSummary}</span>
      </span>

      <label class="tl-field">
        <span>Início</span>
        <input id="tl-cue-start" class="tl-num-input tl-num-sm" type="number" min="0" max="3600" step="0.1" value="${cue.startTime.toFixed(2)}" />
        <span class="tl-unit">s</span>
      </label>

      ${trajectoryControlsHtml}

      ${explosionScaleHtml}

      ${traj.hasAscent ? ascentPresentationHtml : ''}

      <div class="tl-insp-swatches" role="group" aria-label="Cor do evento">${swatchesHtml}${customSwatchHtml}</div>

      <button id="tl-cue-dup" class="tl-btn" type="button" title="Duplicar evento na mesma camada (Ctrl+D)">Duplicar</button>
      <button id="tl-cue-del" class="tl-btn tl-btn-danger" type="button" title="Excluir evento (Delete)">Excluir</button>
    `;

    const startInput = document.getElementById('tl-cue-start') as HTMLInputElement;
    startInput.addEventListener('change', () => {
      const next = Number(startInput.value);
      if (Number.isFinite(next)) {
        const requested = Math.max(0, next);
        this.callbacks.onMoveCue(cue.id, cue.trackId, requested);
        const latest = this.currentProject?.cues.find((c) => c.id === cue.id);
        if (latest) {
          startInput.value = latest.startTime.toFixed(2);
          if (Math.abs(latest.startTime - requested) > 0.005) {
            this.callbacks.onCueStartRejected?.(cue.id);
          }
        }
      } else {
        startInput.value = cue.startTime.toFixed(2);
      }
    });

    if (traj.hasAscent) {
      const launchXInput = document.getElementById('tl-cue-launch-x') as HTMLInputElement | null;
      launchXInput?.addEventListener('change', () => {
        const v = Number(launchXInput.value);
        if (Number.isFinite(v)) {
          this.callbacks.onChangeCueLaunchX?.(cue.id, v / 100);
        } else {
          launchXInput.value = String(launchPct);
        }
      });
      document.getElementById('tl-reset-launch-x')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onChangeCueLaunchX?.(cue.id, null);
      });

      const angleInput = document.getElementById('tl-cue-angle') as HTMLInputElement | null;
      angleInput?.addEventListener('change', () => {
        const v = Number(angleInput.value);
        if (Number.isFinite(v)) {
          this.callbacks.onChangeCueLaunchAngle?.(cue.id, v);
        } else {
          angleInput.value = String(angleDeg);
        }
      });
      document.getElementById('tl-reset-angle')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onChangeCueLaunchAngle?.(cue.id, null);
      });

      const swayInput = document.getElementById('tl-cue-sway') as HTMLInputElement | null;
      swayInput?.addEventListener('change', () => {
        const v = Number(swayInput.value);
        if (Number.isFinite(v)) {
          this.callbacks.onChangeCueSway?.(cue.id, v / 100);
        } else {
          swayInput.value = String(swayPct);
        }
      });
      document.getElementById('tl-reset-sway')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onChangeCueSway?.(cue.id, null);
      });
    }

    // Feature 015 (T019): explosion scale commit + one-click restore to 100%.
    const scaleInput = document.getElementById('tl-cue-scale') as HTMLInputElement | null;
    scaleInput?.addEventListener('change', () => {
      const v = Number(scaleInput.value);
      if (Number.isFinite(v)) {
        this.callbacks.onChangeCueExplosionScale?.(cue.id, v);
      } else {
        scaleInput.value = String(scalePct);
      }
    });
    document.getElementById('tl-reset-scale')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onChangeCueExplosionScale?.(cue.id, null);
    });

    // Feature 023 (T013): tri-state ascent overrides commit.
    const ascentVisualSel = document.getElementById('tl-cue-ascent-visuals') as HTMLSelectElement | null;
    ascentVisualSel?.addEventListener('change', () => {
      const raw = ascentVisualSel.value;
      this.callbacks.onChangeCueAscentVisuals?.(cue.id, raw === 'inherit' ? null : raw === 'true');
    });
    const ascentAudioSel = document.getElementById('tl-cue-ascent-audio') as HTMLSelectElement | null;
    ascentAudioSel?.addEventListener('change', () => {
      const raw = ascentAudioSel.value;
      this.callbacks.onChangeCueMuteLaunchAudio?.(cue.id, raw === 'inherit' ? null : raw === 'true');
    });

    const customInput = document.getElementById('tl-cue-custom-color') as HTMLInputElement | null;
    customInput?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onChangeCueColor(cue.id, 'custom', customInput.value);
    });
    customInput?.addEventListener('input', () => {
      this.callbacks.onChangeCueColor(cue.id, 'custom', customInput.value);
    });

    this.inspectorEl
      .querySelectorAll<HTMLButtonElement>('.tl-mini-swatch[data-color]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextColor = btn.dataset.color as ColorPaletteId | undefined;
          if (!nextColor) return;
          this.callbacks.onChangeCueColor(cue.id, nextColor);
        });
      });

    document.getElementById('tl-cue-dup')!.addEventListener('click', () => {
      this.callbacks.onDuplicateCue(cue.id, timing.totalDurationSec);
    });

    document.getElementById('tl-cue-del')!.addEventListener('click', () => {
      this.callbacks.onDeleteCue(cue.id);
    });

    document
      .getElementById('tl-clear-selection')
      ?.addEventListener('click', () => {
        this.callbacks.onSelectCue(null);
      });

    document.getElementById('tl-go-to-layer')?.addEventListener('click', () => {
      if (primaryOwnerId !== undefined) {
        this.callbacks.onGoToLayer?.(primaryOwnerId);
      }
    });
  }

  private startInlineRename(
    labelSpan: HTMLElement,
    currentValue: string,
    onCommit: (nextName: string) => void
  ): void {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'tl-inline-rename';
    input.value = currentValue;
    input.maxLength = SHOW_LIMITS.MAX_LAYER_NAME_LEN;

    let finished = false;
    const finish = (save: boolean): void => {
      if (finished) return;
      finished = true;
      const val = input.value.trim();
      if (save && val.length > 0 && val !== currentValue) {
        onCommit(val);
      } else if (this.currentProject) {
        this.render(this.currentProject);
      }
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));

    labelSpan.replaceWith(input);
    input.focus();
    input.select();
  }

  private renderTrackLabels(project: ShowProject, rows: TimelineRow[]): void {
    this.trackLabelsEl.innerHTML = `<div class="tl-corner-spacer">Faixas</div>`;

    // T020: track-only labels — the active layer's controls live in the
    // compact bar above (renderActiveLayerBar), not per row.
    for (const row of rows) {
      const { track, layer } = row;
      const trackCountInLayer = project.tracks.filter(
        (t) => t.layerId === layer.id
      ).length;
      const canDeleteTrack = trackCountInLayer > SHOW_LIMITS.MIN_TRACKS_PER_LAYER;

      const el = document.createElement('div');
      el.className = 'tl-track-label';
      if (!layer.visible) el.classList.add('layer-hidden');
      el.dataset.trackId = track.id;

      el.innerHTML = `
        <span class="tl-track-indent" aria-hidden="true"></span>
        <span class="tl-track-name" title="${escapeHtml(track.name)} — duplo clique para renomear">${escapeHtml(track.name)}</span>
        <button
          type="button"
          class="tl-row-btn tl-row-del"
          title="${canDeleteTrack ? `Excluir ${escapeHtml(track.name)}` : 'Cada camada precisa de pelo menos 1 faixa'}"
          aria-label="Excluir ${escapeHtml(track.name)}"
          ${canDeleteTrack ? '' : 'disabled'}
        >×</button>
      `;

      const nameSpan = el.querySelector<HTMLSpanElement>('.tl-track-name')!;
      nameSpan.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.startInlineRename(nameSpan, track.name, (nextName) => {
          this.callbacks.onRenameTrack(track.id, nextName);
        });
      });
      el.querySelector<HTMLButtonElement>('.tl-row-del')!.addEventListener(
        'click',
        () => {
          if (canDeleteTrack) {
            this.callbacks.onRemoveTrack(track.id);
          }
        }
      );

      this.trackLabelsEl.appendChild(el);
    }
  }

  /**
   * T019 / FR-013: compact header bar for the ACTIVE layer, above the track
   * rows — visibility (eye), inline rename (double click), per-layer launch
   * depth in cm (reuses the existing popover + visual drag mode), add track
   * and delete. Per-layer collapse is gone from the UI (one layer displayed
   * at a time; the field stays in the .fw format for compatibility).
   */
  private renderActiveLayerBar(project: ShowProject): void {
    const layer = this.resolveActiveLayer(project);
    if (!layer) {
      this.activeLayerBarEl.innerHTML = '';
      return;
    }

    const canDeleteLayer = project.layers.length > SHOW_LIMITS.MIN_LAYERS;
    const trackCount = project.tracks.filter(
      (t) => t.layerId === layer.id
    ).length;
    const resolvedDepth = resolveLayerLaunchDepth(project, layer);
    const depthIsFixed = resolvedDepth.mode === 'fixed';
    const depthChipLabel = depthIsFixed
      ? `${resolvedDepth.effectiveCm}cm`
      : 'Proj.';
    const depthChipTitle = depthIsFixed
      ? `Profundidade própria da camada: ${formatLaunchDepthCm(resolvedDepth.effectiveCm)} — clique para editar ou arrastar no palco`
      : `Herdando profundidade do projeto (${formatLaunchDepthCm(resolvedDepth.effectiveCm)}) — clique para personalizar esta camada`;

    const isAudio = layer.kind === 'audio';
    const depthBtnHtml = isAudio
      ? ''
      : `<button
        type="button"
        class="tl-layer-depth-btn${depthIsFixed ? ' is-fixed' : ''}"
        title="${escapeHtml(depthChipTitle)}"
        aria-label="Profundidade da camada ${escapeHtml(layer.name)}: ${escapeHtml(depthChipLabel)}"
      >${depthChipLabel}</button>`;

    // Feature 015 (T012): per-layer burst depth chip — same gate as the launch chip
    // (audio layers never render it). `is-fixed` marks the layer's OWN override only;
    // inheriting a fixed project value keeps the inherit look (parity with launch chip).
    const burstResolved = resolveLayerBurstDepth(project, layer);
    const burstIsOwn = burstResolved.source === 'layer';
    const burstChipLabel = burstIsOwn
      ? `${burstResolved.effectiveCm}cm`
      : 'Exp.Proj.';
    const burstChipTitle = burstIsOwn
      ? `Profundidade de explosão própria da camada: ${formatLaunchDepthCm(burstResolved.effectiveCm)} — clique para editar ou arrastar no palco`
      : burstResolved.source === 'project'
        ? `Herdando profundidade de explosão do projeto (${formatLaunchDepthCm(burstResolved.effectiveCm)}) — clique para personalizar esta camada`
        : `Detonação automática no plano de partida (${formatLaunchDepthCm(burstResolved.effectiveCm)}) — clique para personalizar esta camada`;
    const burstBtnHtml = isAudio
      ? ''
      : `<button
        type="button"
        class="tl-layer-burst-depth-btn${burstIsOwn ? ' is-fixed' : ''}"
        title="${escapeHtml(burstChipTitle)}"
        aria-label="Explosão da camada ${escapeHtml(layer.name)}: ${escapeHtml(burstChipLabel)}"
      >${burstChipLabel}</button>`;

    this.activeLayerBarEl.innerHTML = `
      <button
        type="button"
        class="tl-layer-eye ${layer.visible ? 'active' : 'off'}"
        title="${layer.visible ? 'Desativar / ocultar camada na reprodução' : 'Ativar camada na reprodução'}"
        aria-label="${layer.visible ? 'Ocultar' : 'Mostrar'} camada ${escapeHtml(layer.name)}"
        aria-pressed="${layer.visible ? 'true' : 'false'}"
      >${layer.visible ? EYE_OPEN_SVG : EYE_OFF_SVG}</button>

      <span class="tl-layer-name" title="${escapeHtml(layer.name)} (${trackCount} faixa${trackCount === 1 ? '' : 's'}) — duplo clique para renomear">${escapeHtml(layer.name)}</span>

      ${depthBtnHtml}
      ${burstBtnHtml}

      <div class="tl-row-actions">
        <button
          type="button"
          class="tl-row-btn tl-add-track-btn"
          title="Adicionar faixa em ${escapeHtml(layer.name)}"
          aria-label="Adicionar faixa em ${escapeHtml(layer.name)}"
        >+</button>
        <button
          type="button"
          class="tl-row-btn tl-row-del"
          title="${canDeleteLayer ? `Excluir camada ${escapeHtml(layer.name)}` : 'O show precisa manter pelo menos 1 camada'}"
          aria-label="Excluir camada ${escapeHtml(layer.name)}"
          ${canDeleteLayer ? '' : 'disabled'}
        >×</button>
      </div>
    `;

    this.activeLayerBarEl.classList.toggle('layer-hidden', !layer.visible);

    this.activeLayerBarEl
      .querySelector<HTMLButtonElement>('.tl-layer-eye')!
      .addEventListener('click', () =>
        this.callbacks.onToggleLayerVisible(layer.id)
      );
    const depthBtn = this.activeLayerBarEl.querySelector<HTMLButtonElement>(
      '.tl-layer-depth-btn'
    );
    depthBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openLayerDepthPopover(layer, depthBtn);
    });
    const burstBtn = this.activeLayerBarEl.querySelector<HTMLButtonElement>(
      '.tl-layer-burst-depth-btn'
    );
    burstBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openLayerDepthPopover(layer, burstBtn, 'burst');
    });
    const nameSpan = this.activeLayerBarEl.querySelector<HTMLSpanElement>(
      '.tl-layer-name'
    )!;
    nameSpan.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.startInlineRename(nameSpan, layer.name, (nextName) => {
        this.callbacks.onRenameLayer(layer.id, nextName);
      });
    });
    this.activeLayerBarEl
      .querySelector<HTMLButtonElement>('.tl-add-track-btn')!
      .addEventListener('click', () => this.callbacks.onAddTrack(layer.id));
    this.activeLayerBarEl
      .querySelector<HTMLButtonElement>('.tl-row-del')!
      .addEventListener('click', () => {
        if (canDeleteLayer) {
          this.callbacks.onRemoveLayer(layer.id);
        }
      });
  }

  private renderRuler(project: ShowProject, zoom: number): void {
    this.rulerEl.innerHTML = '';
    const majorStep = zoom >= 120 ? 1 : zoom >= 55 ? 2 : zoom >= 28 ? 5 : 10;
    const minorStep = getSnapStepSec(zoom);

    // Feature 022 / US3 (T015): virtualize the ruler — emit ticks ONLY inside
    // the visible window plus overscan, instead of every tick of the show.
    const win = computeTimelineViewportWindow({
      scrollLeftPx: this.scrollEl.scrollLeft,
      clientWidthPx: this.scrollEl.clientWidth || 600,
      zoomPxPerSec: zoom,
      overscanPx: RULER_OVERSCAN_PX,
    });
    const endSec = Math.min(project.durationSec + 0.001, win.visibleEndSec);
    const startTick =
      Math.floor(Math.max(0, win.visibleStartSec) / minorStep) * minorStep;

    const frag = document.createDocumentFragment();
    for (let t = startTick; t <= endSec + 0.001; t += minorStep) {
      const rounded = Math.round(t * 100) / 100;
      const isMajor =
        Math.abs(rounded % majorStep) < 0.005 ||
        Math.abs((rounded % majorStep) - majorStep) < 0.005;
      const tick = document.createElement('div');
      tick.className = isMajor ? 'tl-tick major' : 'tl-tick';
      tick.style.left = `${rounded * zoom}px`;
      if (isMajor) {
        const lbl = document.createElement('span');
        lbl.className = 'tl-tick-label';
        lbl.textContent = formatRulerTime(rounded);
        tick.appendChild(lbl);
      }
      frag.appendChild(tick);
    }
    this.rulerEl.appendChild(frag);
  }

  private renderLanesAndClips(
    project: ShowProject,
    rows: TimelineRow[],
    zoom: number,
    lanesHeight: number
  ): void {
    this.lanesEl.innerHTML = '';
    this.lanesEl.style.height = `${lanesHeight}px`;

    const stepPx = getSnapStepSec(zoom) * zoom;
    this.lanesEl.style.backgroundSize = `${stepPx}px 100%`;

    const trackRowMap = new Map<string, HTMLDivElement>();
    let trackVisualIndex = 0;

    // T020: lanes only — no per-layer bands anymore (the timeline displays a
    // single active layer; its controls live in the compact bar above).
    for (const row of rows) {
      const lane = document.createElement('div');
      lane.className = trackVisualIndex % 2 === 1 ? 'tl-lane alt' : 'tl-lane';
      if (!row.layer.visible) lane.classList.add('layer-hidden');
      lane.dataset.trackId = row.track.id;
      lane.dataset.layerId = row.layer.id;
      this.lanesEl.appendChild(lane);
      trackRowMap.set(row.track.id, lane);
      trackVisualIndex++;
    }

    const activeLayer = this.resolveActiveLayer(project);
    // Feature 022 / US3 (T015): windowed clip mounting — only clips whose
    // interval intersects the visible window (+300px overscan) are created,
    // plus any cue under an active drag/focus so gestures never lose their block.
    const win = computeTimelineViewportWindow({
      scrollLeftPx: this.scrollEl.scrollLeft,
      clientWidthPx: this.scrollEl.clientWidth || 600,
      zoomPxPerSec: zoom,
      overscanPx: CLIP_OVERSCAN_PX,
    });
    const pinnedCueIds = new Set<string>();
    if (this.clipDrag) pinnedCueIds.add(this.clipDrag.cueId);
    if (this.groupDrag) for (const id of this.groupDrag.cueIds) pinnedCueIds.add(id);
    if (this.peakDrag) pinnedCueIds.add(this.peakDrag.cueId);
    if (this.stretchDrag) pinnedCueIds.add(this.stretchDrag.cueId);
    if (this.audioClipDrag) pinnedCueIds.add(this.audioClipDrag.cueId);
    if (this.audioTrimDrag) pinnedCueIds.add(this.audioTrimDrag.cueId);
    const primarySelectedId =
      project.view.selectedCueIds[project.view.selectedCueIds.length - 1];
    if (primarySelectedId) pinnedCueIds.add(primarySelectedId);

    if (activeLayer?.kind === 'audio') {
      const assetById = new Map((project.audioAssets ?? []).map((a) => [a.id, a]));
      const previewingId = this.callbacks.getPreviewingAudioCueId?.() ?? null;
      for (const acue of project.audioCues ?? []) {
        const lane = trackRowMap.get(acue.trackId);
        if (!lane) continue;
        const asset = assetById.get(acue.assetId);
        if (!asset) continue;
        if (
          !pinnedCueIds.has(acue.id) &&
          !clipIntersectsWindow(
            acue.startTime,
            Math.max(0.1, acue.trimEndSec - acue.trimStartSec),
            zoom,
            win
          )
        ) {
          continue;
        }
        const clip = this.createAudioClipElement(
          acue,
          asset.name,
          asset.durationSec,
          zoom,
          acue.id === previewingId
        );
        lane.appendChild(clip);
      }
      return;
    }

    const selectedIds = new Set(project.view.selectedCueIds);
    // Primary selection = last clicked id (stable order, FR-013) — gets the
    // reinforced ring; every other selected clip gets the standard highlight.
    const primaryId =
      project.view.selectedCueIds[project.view.selectedCueIds.length - 1];
    for (const cue of project.cues) {
      const lane = trackRowMap.get(cue.trackId);
      if (!lane) continue;
      if (
        !pinnedCueIds.has(cue.id) &&
        !clipIntersectsWindow(
          cue.startTime,
          resolveCueTiming(cue).totalDurationSec,
          zoom,
          win
        )
      ) {
        continue;
      }
      const isSelected = selectedIds.has(cue.id);
      const clip = this.createClipElement(
        cue,
        zoom,
        isSelected,
        isSelected && cue.id === primaryId
      );
      lane.appendChild(clip);
    }
  }

  private handleAudioClipDragMove(
    clientX: number,
    clientY: number,
    altKey: boolean
  ): void {
    if (!this.audioClipDrag || !this.currentProject) return;
    this.autoScrollEdge(clientX);
    const rawTime = Math.max(
      0,
      this.clientXToTime(clientX) - this.audioClipDrag.offsetSec
    );
    const time = snapTime(
      rawTime,
      this.currentProject.view.snapEnabled,
      this.currentProject.view.zoomPxPerSec,
      altKey
    );
    const moving = (this.currentProject.audioCues ?? []).find(
      (c) => c.id === this.audioClipDrag?.cueId
    );
    const trackId = this.resolveTargetTrackFromY(clientY) ?? moving?.trackId;
    if (!trackId) return;
    this.callbacks.onMoveAudioCue?.(this.audioClipDrag.cueId, trackId, time);
  }

  private handleAudioTrimDragMove(
    clientX: number,
    clientY: number,
    altKey: boolean
  ): void {
    if (!this.audioTrimDrag || !this.currentProject) return;
    const td = this.audioTrimDrag;
    this.autoScrollEdge(clientX);
    const pointerTime = this.clientXToTime(clientX);
    const snapped =
      this.currentProject.view.snapEnabled && !altKey
        ? snapTime(
            pointerTime,
            true,
            Math.max(this.currentProject.view.zoomPxPerSec, 130),
            false
          )
        : Math.round(pointerTime * 100) / 100;

    if (td.edge === 'right') {
      const nextEnd = Math.max(
        td.origTrimStartSec + SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC,
        Math.min(td.assetDurationSec, td.origTrimStartSec + (snapped - td.origStartTime))
      );
      this.callbacks.onResizeAudioCueTrim?.(td.cueId, td.origTrimStartSec, nextEnd);
      const dur = nextEnd - td.origTrimStartSec;
      this.showDragTooltip(
        `Trecho ${td.origTrimStartSec.toFixed(1)}s–${nextEnd.toFixed(1)}s (${dur.toFixed(1)}s)`,
        clientX,
        clientY
      );
    } else {
      const delta = snapped - td.origStartTime;
      const nextTrimStart = Math.max(
        0,
        Math.min(
          td.origTrimEndSec - SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC,
          td.origTrimStartSec + delta
        )
      );
      const appliedDelta = nextTrimStart - td.origTrimStartSec;
      const nextStartTime = Math.max(0, td.origStartTime + appliedDelta);
      this.callbacks.onResizeAudioCueTrim?.(td.cueId, nextTrimStart, td.origTrimEndSec);
      const cue = (this.currentProject.audioCues ?? []).find((c) => c.id === td.cueId);
      if (cue && Math.abs(nextStartTime - cue.startTime) > 1e-4) {
        this.callbacks.onMoveAudioCue?.(td.cueId, cue.trackId, nextStartTime);
      }
      const dur = td.origTrimEndSec - nextTrimStart;
      this.showDragTooltip(
        `Trecho ${nextTrimStart.toFixed(1)}s–${td.origTrimEndSec.toFixed(1)}s (${dur.toFixed(1)}s)`,
        clientX,
        clientY
      );
    }
  }

  /**
   * Renders an audio block on the timeline (T017 / FR-009 / Q2 / R10):
   * width proportional to trimmed duration, simplified peak waveform,
   * left & right trim handles — NO explosion peak handle and NO slow-mo stretch.
   */
  private createAudioClipElement(
    cue: AudioCue,
    assetName: string,
    assetDurationSec: number,
    zoom: number,
    isPreviewing: boolean
  ): HTMLDivElement {
    const usedSec = Math.max(0, cue.trimEndSec - cue.trimStartSec);
    const widthPx = Math.max(24, usedSec * zoom);
    const leftPx = cue.startTime * zoom;

    const clip = document.createElement('div');
    clip.className = isPreviewing
      ? 'tl-clip tl-clip-audio previewing'
      : 'tl-clip tl-clip-audio';
    clip.style.left = `${leftPx}px`;
    clip.style.width = `${widthPx}px`;
    clip.style.setProperty('--clip-color', '#4da6ff');
    clip.dataset.audioCueId = cue.id;
    clip.title = `${assetName} · Início: ${cue.startTime.toFixed(2)}s · Trecho: ${cue.trimStartSec.toFixed(1)}s–${cue.trimEndSec.toFixed(1)}s (${usedSec.toFixed(1)}s)`;

    clip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onOpenAudioCueContextMenu?.(cue.id, e.clientX, e.clientY);
    });

    const header = document.createElement('div');
    header.className = 'tl-clip-header';
    header.innerHTML = `
      <span class="tl-clip-icon" aria-hidden="true">♪</span>
      <span class="tl-clip-name">${escapeHtml(assetName)}</span>
      <span class="tl-clip-dur">${usedSec.toFixed(1)}s</span>
    `;

    const wfCanvas = document.createElement('canvas');
    wfCanvas.className = 'tl-clip-wave';
    const canvasW = Math.max(20, Math.round(widthPx - 6));
    const canvasH = 20;
    wfCanvas.width = canvasW;
    wfCanvas.height = canvasH;
    this.drawAudioWaveform(
      wfCanvas,
      this.callbacks.getAudioPeaks?.(cue.assetId) ?? null,
      cue.trimStartSec / Math.max(0.01, assetDurationSec),
      cue.trimEndSec / Math.max(0.01, assetDurationSec)
    );

    const trimLeft = document.createElement('div');
    trimLeft.className = 'tl-trim-left';
    trimLeft.title = 'Arraste a borda esquerda para aparar o início';
    trimLeft.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.audioTrimDrag = {
        cueId: cue.id,
        edge: 'left',
        origStartTime: cue.startTime,
        origTrimStartSec: cue.trimStartSec,
        origTrimEndSec: cue.trimEndSec,
        assetDurationSec,
      };
    });

    const trimRight = document.createElement('div');
    trimRight.className = 'tl-trim-right';
    trimRight.title = 'Arraste a borda direita para aparar o fim';
    trimRight.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.audioTrimDrag = {
        cueId: cue.id,
        edge: 'right',
        origStartTime: cue.startTime,
        origTrimStartSec: cue.trimStartSec,
        origTrimEndSec: cue.trimEndSec,
        assetDurationSec,
      };
    });

    clip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const pointerTime = this.clientXToTime(e.clientX);
      this.audioClipDrag = {
        cueId: cue.id,
        offsetSec: Math.max(0, pointerTime - cue.startTime),
      };
    });

    clip.append(header, wfCanvas, trimLeft, trimRight);
    return clip;
  }

  private drawAudioWaveform(
    canvas: HTMLCanvasElement,
    peaks: Float32Array | null,
    startRatio: number,
    endRatio: number
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const midY = h * 0.5;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(0, midY - 0.5, w, 1);
    if (!peaks || peaks.length === 0) return;

    const barCount = Math.max(8, Math.min(160, Math.floor(w / 3)));
    const step = w / barCount;
    const barW = Math.max(1.2, Math.min(2.6, step * 0.58));
    const span = Math.max(1e-4, endRatio - startRatio);
    ctx.fillStyle = 'rgba(130, 198, 255, 0.85)';
    for (let i = 0; i < barCount; i += 1) {
      const r = startRatio + ((i + 0.5) / barCount) * span;
      const idx = Math.max(0, Math.min(peaks.length - 1, Math.floor(r * peaks.length)));
      const amp = peaks[idx];
      const barH = Math.max(2, amp * (h - 2));
      ctx.fillRect(i * step + (step - barW) * 0.5, midY - barH * 0.5, barW, barH);
    }
  }

  private createClipElement(
    cue: ShowCue,
    zoom: number,
    isSelected: boolean,
    isPrimary = false
  ): HTMLDivElement {
    const preset = PRESET_MAP.get(cue.type);
    const resolved = resolveCueTiming(cue);
    const barCount = Math.max(
      20,
      Math.min(128, Math.round((resolved.totalDurationSec * zoom) / 5.5))
    );
    const profile = this.getCachedProfile(cue, barCount);
    const widthPx = Math.max(36, profile.totalDurationSec * zoom);
    const leftPx = cue.startTime * zoom;

    const colorHex = resolveCueColorHex(cue.type, cue.colorPalette, cue.customColorHex);
    const swatchCss = resolveCueSwatchCss(cue.type, cue.colorPalette, cue.customColorHex);
    const isMulticolor = cue.colorPalette === 'multicolor';

    const clip = document.createElement('div');
    clip.className = isSelected ? 'tl-clip selected' : 'tl-clip';
    if (isPrimary) clip.classList.add('primary');
    if (isMulticolor) clip.classList.add('multicolor');
    clip.style.left = `${leftPx}px`;
    clip.style.width = `${widthPx}px`;
    clip.style.setProperty('--clip-color', colorHex);
    clip.style.setProperty('--clip-swatch', swatchCss);
    clip.dataset.cueId = cue.id;
    if (cue.colorPalette === 'random') clip.classList.add('random-color');
    clip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onSelectCue(cue.id);
      this.callbacks.onOpenCueContextMenu?.(cue.id, e.clientX, e.clientY);
    });
    clip.title = resolved.hasAscent
      ? `${preset?.name ?? cue.type} · Início: ${cue.startTime.toFixed(2)}s · Subida: ${resolved.ascentSec.toFixed(2)}s · Partículas: ${resolved.afterglowSec.toFixed(2)}s · Total: ${resolved.totalDurationSec.toFixed(1)}s`
      : `${preset?.name ?? cue.type} · Início: ${cue.startTime.toFixed(2)}s · Total: ${resolved.totalDurationSec.toFixed(1)}s`;

    // Feature 023 (T014/FR-013): effective ascent status quick-toggle icons.
    // Omitted for Mine (no ascent) and for narrow clips (name ellipsis wins first).
    const clipProject = this.currentProject;
    const cueTrack = clipProject?.tracks.find((t) => t.id === cue.trackId);
    const cueLayer = cueTrack
      ? clipProject?.layers.find((l) => l.id === cueTrack.layerId)
      : undefined;
    const ascentResolved = resolveAscentPresentation(
      cue,
      cueLayer,
      clipProject?.settings ?? ({ hideAscentVisuals: false, muteLaunchAudio: false } as never)
    );
    const showStatusIcons = resolved.hasAscent && widthPx >= ASCENT_ICONS_MIN_WIDTH_PX;

    const header = document.createElement('div');
    header.className = 'tl-clip-header';
    const statusButtonsHtml = showStatusIcons
      ? (() => {
          const visOn = ascentResolved.hideVisuals;
          const audOn = ascentResolved.muteAudio;
          return `
        <button type="button" class="tl-ascent-status${visOn ? ' tl-ascent-status-off' : ''}" data-ascent="visual" title="${visOn ? 'Mostrar subida' : 'Esconder subida'}" aria-label="${visOn ? 'Mostrar subida' : 'Esconder subida'}">${ASCENT_VISUAL_ICON_SVG}</button>
        <button type="button" class="tl-ascent-status${audOn ? ' tl-ascent-status-off' : ''}" data-ascent="audio" title="${audOn ? 'Tornar subida audível' : 'Silenciar subida'}" aria-label="${audOn ? 'Tornar subida audível' : 'Silenciar subida'}">${audOn ? ASCENT_AUDIO_MUTED_ICON_SVG : ASCENT_AUDIO_ICON_SVG}</button>`;
        })()
      : '';
    header.innerHTML = `
      <span class="tl-clip-icon" aria-hidden="true">${FIREWORK_ICONS[cue.type]}</span>
      ${statusButtonsHtml}
      <span class="tl-clip-name">${preset?.name ?? cue.type}</span>
      <span class="tl-clip-dur">${profile.totalDurationSec.toFixed(1)}s</span>
    `;

    if (showStatusIcons) {
      // Quick toggle: invert LOCAL override vs current effective state, one undo
      // entry per click. pointerdown guarded so the clip drag never starts.
      const quickToggle = (e: Event): void => {
        e.stopPropagation();
        e.preventDefault();
        const channel = (e.currentTarget as HTMLElement).dataset.ascent;
        if (channel === 'visual') {
          this.callbacks.onChangeCueAscentVisuals?.(
            cue.id,
            invertAscentOverride(ascentResolved.hideVisuals)
          );
        } else if (channel === 'audio') {
          this.callbacks.onChangeCueMuteLaunchAudio?.(
            cue.id,
            invertAscentOverride(ascentResolved.muteAudio)
          );
        }
      };
      header.querySelectorAll<HTMLButtonElement>('.tl-ascent-status').forEach((btn) => {
        btn.addEventListener('pointerdown', quickToggle);
      });
    }

    // Waveform canvas showing launch -> prominent explosion peak(s) -> afterglow
    const wfCanvas = document.createElement('canvas');
    wfCanvas.className = 'tl-clip-wave';
    const canvasW = Math.max(32, Math.round(widthPx - 6));
    const canvasH = 20;
    wfCanvas.width = canvasW;
    wfCanvas.height = canvasH;
    this.drawWaveform(wfCanvas, profile, colorHex, isMulticolor);

    clip.append(header, wfCanvas);

    // Draggable explosion peak handle (omitted for ground-launched Mine per FR-008)
    if (resolved.hasAscent) {
      const peakRatio = Math.max(
        0.04,
        Math.min(0.96, resolved.ascentSec / Math.max(0.1, resolved.totalDurationSec))
      );
      const peakHandle = document.createElement('div');
      peakHandle.className = 'tl-peak-handle';
      peakHandle.style.left = `${peakRatio * 100}%`;
      peakHandle.title = `Arraste para ajustar o instante da explosão (Subida: ${resolved.ascentSec.toFixed(2)}s · Partículas: ${resolved.afterglowSec.toFixed(2)}s)`;
      peakHandle.innerHTML = `<span class="tl-peak-knob" aria-hidden="true"></span>`;

      peakHandle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onSelectCue(cue.id);
        this.peakDrag = {
          cueId: cue.id,
          startTime: cue.startTime,
        };
        this.showDragTooltip(
          `Subida ${resolved.ascentSec.toFixed(2)}s · Partículas ${resolved.afterglowSec.toFixed(2)}s`,
          e.clientX,
          e.clientY
        );
      });

      clip.appendChild(peakHandle);
    }

    // Draggable right-edge total duration stretch handle (all 17 types per FR-006/FR-008)
    const resizeRight = document.createElement('div');
    resizeRight.className = 'tl-resize-right';
    resizeRight.title = `Arraste a borda direita para esticar ou comprimir a duração total (${resolved.totalDurationSec.toFixed(1)}s)`;

    resizeRight.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onSelectCue(cue.id);
      this.stretchDrag = {
        cueId: cue.id,
        startTime: cue.startTime,
        initialPeakRatio: resolved.hasAscent
          ? resolved.ascentSec / Math.max(0.1, resolved.totalDurationSec)
          : undefined,
      };
      this.showDragTooltip(
        `Total ${resolved.totalDurationSec.toFixed(1)}s`,
        e.clientX,
        e.clientY
      );
    });

    clip.appendChild(resizeRight);

    // Clip body move (selects without moving playhead). Shift+click toggles
    // the cue in/out of the multi-selection without starting a drag (FR-001).
    // Dragging a clip that belongs to a multi-selection moves the WHOLE group
    // rigidly (FR-023 / T009); a lone/first click keeps the single-cue drag.
    clip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (e.shiftKey) {
        const current = this.currentProject?.view.selectedCueIds ?? [];
        const next = current.includes(cue.id)
          ? current.filter((id) => id !== cue.id)
          : [...current, cue.id];
        this.callbacks.onSelectCues(next);
        return;
      }
      const selection = this.currentProject?.view.selectedCueIds ?? [];
      const pointerTime = this.clientXToTime(e.clientX);
      if (selection.length > 1 && selection.includes(cue.id)) {
        // Group drag: keep the selection intact, move all rigidly.
        this.groupDrag = {
          cueIds: [...selection],
          anchorCueId: cue.id,
          offsetSec: Math.max(0, pointerTime - cue.startTime),
          lastSnappedTime: null,
          captured: false,
        };
        return;
      }
      this.callbacks.onSelectCue(cue.id);
      this.clipDrag = {
        cueId: cue.id,
        offsetSec: Math.max(0, pointerTime - cue.startTime),
      };
    });

    return clip;
  }

  private drawWaveform(
    canvas: HTMLCanvasElement,
    profile: CueTimingProfile,
    colorHex: string,
    isMulticolor: boolean
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const bars = profile.waveform;
    const n = bars.length;
    const step = w / n;
    const barW = Math.max(1.2, Math.min(3.0, step * 0.56));
    const midY = h * 0.5;

    ctx.clearRect(0, 0, w, h);

    // Subtle baseline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(0, midY - 0.5, w, 1);

    for (let i = 0; i < n; i++) {
      const amp = bars[i];
      const barH = Math.max(2, amp * (h - 2));
      const x = i * step + (step - barW) * 0.5;
      const y = midY - barH * 0.5;

      if (amp >= 0.72) {
        ctx.fillStyle = '#fff9e6';
        ctx.globalAlpha = 0.96;
      } else if (isMulticolor) {
        const hue = (i / n) * 320;
        ctx.fillStyle = `hsla(${hue}, 95%, 70%, ${0.58 + amp * 0.42})`;
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = colorHex;
        ctx.globalAlpha = 0.62 + amp * 0.38;
      }

      ctx.fillRect(x, y, barW, barH);
      ctx.globalAlpha = 1;
    }

    // Crisp vertical marker line at main burst peak
    const mainPeak = profile.burstPeaks[0];
    if (mainPeak) {
      const peakX = (mainPeak.offsetSec / profile.totalDurationSec) * w;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.fillRect(Math.round(peakX), 0, 1, h);
    }
  }
}
