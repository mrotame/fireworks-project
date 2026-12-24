import {
  LAUNCH_DEPTH_LIMITS,
  describeLaunchDepthZone,
  formatLaunchDepthCm,
  launchDepthCmToWorldZ,
  resolveLayerLaunchDepth,
  resolveProjectLaunchDepth,
  sanitizeLaunchDepthCm,
} from '../show/LaunchDepth';
import {
  resolveLayerBurstDepth,
  resolveProjectBurstDepth,
} from '../show/BurstDepth';
import { ShowProject } from '../show/ShowTypes';

/** Feature 015 (T013): the visual drag mode positions either the launch plane (legacy
 * 'launch', default) or the burst/detonation plane ('burst', projected in mid-air). */
export type DepthDragPlane = 'launch' | 'burst';

export type DepthDragTarget =
  | { kind: 'project'; plane?: DepthDragPlane }
  | { kind: 'layer'; layerId: string; layerName: string; plane?: DepthDragPlane };

export interface LaunchDepthOverlayCallbacks {
  getProject(): ShowProject;
  projectSurfacePointToScreen(
    nx: number,
    planeZ: number
  ): { x: number; y: number; visible: boolean; behindHorizon?: boolean };
  /** Feature 015: sky-plane projection (mirrored above the horizon from the sea surface) for the burst bar. */
  projectBurstSkyPointToScreen?(
    nx: number,
    planeZ: number
  ): { x: number; y: number; visible: boolean; behindHorizon?: boolean };
  /** Feature 015: sky-plane raycast counterpart to screenToLaunchDepthCm (up = closer, down = farther). */
  screenToBurstSkyDepthCm?(
    clientX: number,
    clientY: number,
    fallbackDepthCm: number
  ): number | null;
  screenToLaunchDepthCm(
    clientX: number,
    clientY: number,
    fallbackDepthCm: number
  ): number | null;
  onLiveDepthChange(target: DepthDragTarget, depthCm: number | null): void;
  onModeChange(active: boolean): void;
}

const SEGMENTS = 24;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Unobstructed full-viewport dashed-bar (- - - - - - - -) depth positioning mode
 * for both the Project default firing line and individual Layers (FR-006, FR-007, FR-009).
 */
export class LaunchDepthOverlay {
  private readonly container: HTMLElement;
  private readonly appEl: HTMLElement;
  private readonly callbacks: LaunchDepthOverlayCallbacks;

  private active = false;
  private target: DepthDragTarget | null = null;
  private initialDepthCm: number | undefined = undefined;
  private dragging = false;
  private dragPointerId: number | null = null;
  private lastClientY = 0;

  private svgEl!: SVGSVGElement;
  private refPathEl!: SVGPathElement;
  private activePathEl!: SVGPathElement;
  private hitPathEl!: SVGPathElement;
  private handleEl!: HTMLDivElement;
  private handleTextEl!: HTMLSpanElement;
  private hudTargetEl!: HTMLSpanElement;
  private hudValueEl!: HTMLSpanElement;
  private hudHintsEl!: HTMLSpanElement;
  private hudResetBtn!: HTMLButtonElement;

  constructor(appEl: HTMLElement, callbacks: LaunchDepthOverlayCallbacks) {
    this.container = document.getElementById('launch-depth-overlay')!;
    this.appEl = appEl;
    this.callbacks = callbacks;

    this.buildDom();
    this.bindEvents();
  }

  public isActive(): boolean {
    return this.active;
  }

  public start(target: DepthDragTarget): void {
    const project = this.callbacks.getProject();
    if (target.kind === 'layer') {
      const layer = project.layers.find((l) => l.id === target.layerId);
      if (!layer) return;
      // Feature 015: burst-plane sessions read/write layer.burstDepthCm.
      this.initialDepthCm =
        target.plane === 'burst' ? layer.burstDepthCm : layer.launchDepthCm;
      this.target = {
        kind: 'layer',
        layerId: layer.id,
        layerName: layer.name,
        plane: target.plane,
      };
    } else {
      this.initialDepthCm =
        target.plane === 'burst'
          ? project.settings.burstDepthCm
          : project.settings.launchDepthCm;
      this.target = { kind: 'project', plane: target.plane };
    }

    this.active = true;
    this.dragging = false;
    this.dragPointerId = null;
    this.appEl.classList.add('depth-drag-active');
    this.container.classList.toggle('burst-plane', this.isBurstPlane());
    this.container.hidden = false;
    this.callbacks.onModeChange(true);
    this.refresh();
  }

  public commitAndClose(): void {
    if (!this.active) return;
    this.stopDragging();
    this.active = false;
    this.target = null;
    this.appEl.classList.remove('depth-drag-active');
    this.container.classList.remove('burst-plane', 'behind-horizon');
    this.container.hidden = true;
    this.callbacks.onModeChange(false);
  }

  public cancelAndClose(): void {
    if (!this.active || !this.target) return;
    const prevTarget = this.target;
    const prevInitial = this.initialDepthCm;
    this.stopDragging();
    this.active = false;
    this.target = null;
    this.appEl.classList.remove('depth-drag-active');
    this.container.classList.remove('burst-plane', 'behind-horizon');
    this.container.hidden = true;
    this.callbacks.onLiveDepthChange(
      prevTarget,
      prevInitial !== undefined ? prevInitial : null
    );
    this.callbacks.onModeChange(false);
  }

  private isBurstPlane(): boolean {
    return this.target?.plane === 'burst';
  }

  private getActiveEffectiveCm(): {
    effectiveCm: number;
    isFixed: boolean;
    refCm: number;
  } {
    const project = this.callbacks.getProject();
    const projLaunch = resolveProjectLaunchDepth(project.settings);

    // Feature 015: burst sessions mirror the launch cascade and fall back to the
    // effective launch plane when in automatic mode (never 0 cm).
    if (this.isBurstPlane()) {
      const projBurst = resolveProjectBurstDepth(project.settings);
      if (this.target?.kind === 'layer') {
        const targetLayerId = this.target.layerId;
        const layer = project.layers.find((l) => l.id === targetLayerId);
        if (!layer) {
          return {
            effectiveCm: projBurst.effectiveCm ?? projLaunch.effectiveCm,
            isFixed: projBurst.mode === 'fixed',
            refCm: projLaunch.effectiveCm,
          };
        }
        const layerLaunch = resolveLayerLaunchDepth(project, layer);
        const layerBurst = resolveLayerBurstDepth(project, layer);
        // Prefer showing the layer's launch plane as reference; if they match,
        // fall back to the project's burst plane when different.
        const refCm =
          Math.abs(layerLaunch.effectiveCm - layerBurst.effectiveCm) >= 1
            ? layerLaunch.effectiveCm
            : (projBurst.effectiveCm ?? layerLaunch.effectiveCm);
        return {
          effectiveCm: layerBurst.effectiveCm,
          // Only the layer's own override enables "Herdar do projeto".
          isFixed: layerBurst.source === 'layer',
          refCm,
        };
      }
      return {
        effectiveCm: projBurst.effectiveCm ?? projLaunch.effectiveCm,
        isFixed: projBurst.mode === 'fixed',
        refCm: projLaunch.effectiveCm,
      };
    }

    if (this.target?.kind === 'layer') {
      const targetLayerId = this.target.layerId;
      const layer = project.layers.find((l) => l.id === targetLayerId);
      const layerResolved = resolveLayerLaunchDepth(project, layer);
      return {
        effectiveCm: layerResolved.effectiveCm,
        isFixed: layerResolved.mode === 'fixed',
        refCm: projLaunch.effectiveCm,
      };
    }
    return {
      effectiveCm: projLaunch.effectiveCm,
      isFixed: projLaunch.mode === 'fixed',
      refCm: projLaunch.effectiveCm,
    };
  }

  private buildProjectedLinePath(
    planeZ: number,
    w: number,
    h: number,
    plane: DepthDragPlane
  ): {
    pathD: string;
    centerPt: { x: number; y: number; visible: boolean; behindHorizon: boolean };
  } {
    // Launch bar projects onto the real 3D surface (sand → sea → curved horizon).
    // Burst bar mirrors it in the SKY plane above the horizon (top = closer, horizon = farther).
    const projectPt = (nx: number) =>
      plane === 'burst' && this.callbacks.projectBurstSkyPointToScreen
        ? this.callbacks.projectBurstSkyPointToScreen(nx, planeZ)
        : this.callbacks.projectSurfacePointToScreen(nx, planeZ);

    const parts: string[] = [];
    let drawing = false;
    for (let i = 0; i <= SEGMENTS; i++) {
      const nx = 0.04 + (0.92 * i) / SEGMENTS;
      const pt = projectPt(nx);
      if (!pt.visible || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        drawing = false;
        continue;
      }
      parts.push(`${drawing ? 'L' : 'M'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`);
      drawing = true;
    }

    const center = projectPt(0.5);
    return {
      pathD: parts.join(' '),
      centerPt: {
        x: center.visible ? clamp(center.x, 72, w - 72) : w * 0.5,
        y: center.visible
          ? clamp(center.y, 82, h - 42)
          : plane === 'burst'
            ? clamp(h * 0.14, 72, h * 0.3)
            : h * 0.78,
        visible: center.visible,
        behindHorizon: Boolean(center.behindHorizon),
      },
    };
  }

  public refresh(): void {
    if (!this.active || !this.target) return;

    const project = this.callbacks.getProject();
    const scenario = project.settings.scenario;
    const isBurst = this.isBurstPlane();
    const { effectiveCm, isFixed, refCm } = this.getActiveEffectiveCm();
    const zone = describeLaunchDepthZone(effectiveCm, scenario);
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);

    this.svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.svgEl.setAttribute('width', String(w));
    this.svgEl.setAttribute('height', String(h));

    // Faint reference dashed line:
    // - Launch layer: project's launch depth (on surface)
    // - Burst project/layer: corresponding launch depth (on surface) so start vs burst
    //   are visible simultaneously in 3D.
    const showRef =
      (this.target.kind === 'layer' || isBurst) &&
      Math.abs(refCm - effectiveCm) >= 1;
    if (showRef) {
      const refZ = launchDepthCmToWorldZ(refCm);
      const refProj = this.buildProjectedLinePath(refZ, w, h, 'launch');
      this.refPathEl.setAttribute('d', refProj.pathD);
      this.refPathEl.style.display = refProj.pathD ? '' : 'none';
    } else {
      this.refPathEl.setAttribute('d', '');
      this.refPathEl.style.display = 'none';
    }

    const activeZ = launchDepthCmToWorldZ(effectiveCm);
    const activeProj = this.buildProjectedLinePath(
      activeZ,
      w,
      h,
      isBurst ? 'burst' : 'launch'
    );
    this.container.classList.toggle(
      'behind-horizon',
      activeProj.centerPt.behindHorizon
    );

    if (activeProj.pathD) {
      this.activePathEl.setAttribute('d', activeProj.pathD);
      this.hitPathEl.setAttribute('d', activeProj.pathD);
    } else {
      // Fallback horizontal dashed line near top (burst/sky) or bottom (launch/sea)
      const fallbackY = isBurst
        ? clamp(h * 0.14, 72, h * 0.3)
        : clamp(h * 0.88, 96, h - 42);
      const fallbackD = `M ${(w * 0.04).toFixed(1)} ${fallbackY.toFixed(1)} L ${(w * 0.96).toFixed(1)} ${fallbackY.toFixed(1)}`;
      this.activePathEl.setAttribute('d', fallbackD);
      this.hitPathEl.setAttribute('d', fallbackD);
    }

    this.handleEl.style.left = `${activeProj.centerPt.x}px`;
    this.handleEl.style.top = `${activeProj.centerPt.y}px`;
    this.handleEl.title = isBurst
      ? 'Arraste para cima (mais perto) ou para baixo (mais longe)'
      : 'Arraste para cima (mais longe) ou para baixo (mais perto)';
    this.handleTextEl.textContent = isBurst
      ? `⇅ Explosão · ${formatLaunchDepthCm(effectiveCm)} · ${zone}`
      : `⇅ ${formatLaunchDepthCm(effectiveCm)} · ${zone}`;
    this.hudHintsEl.textContent = isBurst
      ? 'Arraste ⇅ (cima: perto · baixo: longe) · Roda/Setas: ajuste fino'
      : 'Arraste ⇅ · Roda/Setas: ajuste fino';

    if (this.target.kind === 'layer') {
      this.hudTargetEl.innerHTML = this.isBurstPlane()
        ? `Explosão da camada: <strong>${escapeHtml(this.target.layerName)}</strong>`
        : `Camada: <strong>${escapeHtml(this.target.layerName)}</strong>`;
      this.hudResetBtn.textContent = 'Herdar do projeto';
      this.hudResetBtn.disabled = !isFixed;
    } else {
      this.hudTargetEl.innerHTML = this.isBurstPlane()
        ? `Profundidade de <strong>explosão</strong> do Projeto`
        : `Profundidade do <strong>Projeto</strong>`;
      this.hudResetBtn.textContent = 'Usar padrão';
      this.hudResetBtn.disabled = !isFixed;
    }

    this.hudValueEl.textContent = `${formatLaunchDepthCm(effectiveCm)} · ${zone}${isFixed ? '' : ' (Auto)'}`;
  }

  private buildDom(): void {
    this.container.innerHTML = `
      <svg class="launch-depth-svg" aria-hidden="true">
        <path class="launch-depth-ref-line" d=""></path>
        <path class="launch-depth-line" d=""></path>
        <path class="launch-depth-hit-line" d=""></path>
      </svg>

      <div class="launch-depth-handle" title="Arraste para cima (mais longe) ou para baixo (mais perto)">
        <span class="launch-depth-handle-pill">⇅ 1500 cm</span>
      </div>

      <div class="launch-depth-hud-pill" role="toolbar" aria-label="Controles de posicionamento de profundidade">
        <span class="depth-hud-badge">
          <span class="depth-hud-dot" aria-hidden="true"></span>
          <span id="depth-hud-target">Profundidade do Projeto</span>
        </span>
        <span id="depth-hud-value" class="depth-hud-readout">1500 cm</span>
        <span class="depth-hud-hints">Arraste ⇅ · Roda/Setas: ajuste fino</span>
        <div class="depth-hud-actions">
          <button id="depth-hud-reset" class="cam-hud-btn" type="button">Usar padrão</button>
          <button id="depth-hud-cancel" class="cam-hud-btn" type="button" title="Cancelar e restaurar valor anterior (Esc)">Cancelar</button>
          <button id="depth-hud-done" class="cam-hud-btn cam-hud-btn-primary" type="button" title="Confirmar profundidade (Enter)">Concluir (Enter)</button>
        </div>
      </div>
    `;

    this.svgEl = this.container.querySelector<SVGSVGElement>('.launch-depth-svg')!;
    this.refPathEl = this.container.querySelector<SVGPathElement>('.launch-depth-ref-line')!;
    this.activePathEl = this.container.querySelector<SVGPathElement>('.launch-depth-line')!;
    this.hitPathEl = this.container.querySelector<SVGPathElement>('.launch-depth-hit-line')!;
    this.handleEl = this.container.querySelector<HTMLDivElement>('.launch-depth-handle')!;
    this.handleTextEl = this.container.querySelector<HTMLSpanElement>('.launch-depth-handle-pill')!;
    this.hudTargetEl = this.container.querySelector<HTMLSpanElement>('#depth-hud-target')!;
    this.hudValueEl = this.container.querySelector<HTMLSpanElement>('#depth-hud-value')!;
    this.hudHintsEl = this.container.querySelector<HTMLSpanElement>('.depth-hud-hints')!;
    this.hudResetBtn = this.container.querySelector<HTMLButtonElement>('#depth-hud-reset')!;

    this.hudResetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.target) return;
      this.callbacks.onLiveDepthChange(this.target, null);
      this.refresh();
    });

    this.container
      .querySelector<HTMLButtonElement>('#depth-hud-cancel')!
      .addEventListener('click', (e) => {
        e.stopPropagation();
        this.cancelAndClose();
      });

    this.container
      .querySelector<HTMLButtonElement>('#depth-hud-done')!
      .addEventListener('click', (e) => {
        e.stopPropagation();
        this.commitAndClose();
      });
  }

  private stopDragging(): void {
    if (!this.dragging) return;
    if (
      this.dragPointerId !== null &&
      this.container.hasPointerCapture?.(this.dragPointerId)
    ) {
      try {
        this.container.releasePointerCapture(this.dragPointerId);
      } catch {
        // ignore
      }
    }
    this.dragging = false;
    this.dragPointerId = null;
    this.container.classList.remove('dragging');
  }

  private applyPointerDepth(clientX: number, clientY: number, dy: number): void {
    if (!this.target) return;
    const { effectiveCm } = this.getActiveEffectiveCm();
    const project = this.callbacks.getProject();
    const isBurst = this.isBurstPlane();

    // Burst plane mirrors the launch bar in the SKY: moving UP brings it closer,
    // moving DOWN toward the horizon pushes it farther (and past the horizon).
    if (isBurst && this.callbacks.screenToBurstSkyDepthCm) {
      const rayCm = this.callbacks.screenToBurstSkyDepthCm(
        clientX,
        clientY,
        effectiveCm
      );
      const nextCm =
        rayCm !== null ? rayCm : sanitizeLaunchDepthCm(effectiveCm + dy * 6);
      if (Math.abs(nextCm - effectiveCm) >= 0.5) {
        this.callbacks.onLiveDepthChange(this.target, nextCm);
        this.refresh();
      }
      return;
    }

    let nextCm: number;
    if (project.settings.scenario === 'night-beach') {
      const rayCm = this.callbacks.screenToLaunchDepthCm(
        clientX,
        clientY,
        effectiveCm
      );
      if (rayCm !== null) {
        nextCm = rayCm;
      } else {
        // Vertical fallback when camera looks away from water plane
        nextCm = sanitizeLaunchDepthCm(effectiveCm - dy * 6);
      }
    } else {
      // On Fundo Preto, smooth vertical drag (up = farther, down = closer) with raycast boost
      const rayCm = this.callbacks.screenToLaunchDepthCm(
        clientX,
        clientY,
        effectiveCm
      );
      nextCm =
        rayCm !== null && Math.abs(rayCm - effectiveCm) < 2600
          ? rayCm
          : sanitizeLaunchDepthCm(effectiveCm - dy * 8);
    }

    if (Math.abs(nextCm - effectiveCm) >= 0.5) {
      this.callbacks.onLiveDepthChange(this.target, nextCm);
      this.refresh();
    }
  }

  private getAdaptiveStep(effectiveCm: number, kind: 'wheel' | 'arrow', fast: boolean): number {
    let base: number;
    if (effectiveCm < 1500) {
      base = kind === 'wheel' ? 25 : 10;
    } else if (effectiveCm < 6000) {
      base = kind === 'wheel' ? 120 : 50;
    } else if (effectiveCm < 24000) {
      base = kind === 'wheel' ? 500 : 250;
    } else {
      base = kind === 'wheel' ? 1800 : 800;
    }
    return fast ? base * 3 : base;
  }

  private nudgeDepth(deltaCm: number): void {
    if (!this.target) return;
    const { effectiveCm } = this.getActiveEffectiveCm();
    const nextCm = sanitizeLaunchDepthCm(
      clamp(
        effectiveCm + deltaCm,
        LAUNCH_DEPTH_LIMITS.MIN_CM,
        LAUNCH_DEPTH_LIMITS.MAX_CM
      )
    );
    if (nextCm !== effectiveCm) {
      this.callbacks.onLiveDepthChange(this.target, nextCm);
      this.refresh();
    }
  }

  private bindEvents(): void {
    this.container.addEventListener('pointerdown', (e) => {
      if (!this.active || e.button !== 0) return;
      if ((e.target as HTMLElement).closest('.launch-depth-hud-pill')) return;
      e.preventDefault();
      e.stopPropagation();

      this.dragging = true;
      this.dragPointerId = e.pointerId;
      this.lastClientY = e.clientY;
      this.container.classList.add('dragging');
      try {
        this.container.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
      this.applyPointerDepth(e.clientX, e.clientY, 0);
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.active || !this.dragging) return;
      const dy = e.clientY - this.lastClientY;
      this.lastClientY = e.clientY;
      this.applyPointerDepth(e.clientX, e.clientY, dy);
    });

    window.addEventListener('pointerup', () => this.stopDragging());
    window.addEventListener('pointercancel', () => this.stopDragging());

    this.container.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        const { effectiveCm } = this.getActiveEffectiveCm();
        const step = this.getAdaptiveStep(effectiveCm, 'wheel', e.shiftKey);
        // Mirror direction on the sky burst bar: scrolling up moves closer (-step).
        const dir = this.isBurstPlane()
          ? e.deltaY < 0
            ? -step
            : step
          : e.deltaY < 0
            ? step
            : -step;
        this.nudgeDepth(dir);
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.cancelAndClose();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.commitAndClose();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const { effectiveCm } = this.getActiveEffectiveCm();
        const step = this.getAdaptiveStep(effectiveCm, 'arrow', e.shiftKey);
        this.nudgeDepth(this.isBurstPlane() ? -step : step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const { effectiveCm } = this.getActiveEffectiveCm();
        const step = this.getAdaptiveStep(effectiveCm, 'arrow', e.shiftKey);
        this.nudgeDepth(this.isBurstPlane() ? step : -step);
      }
    });

    window.addEventListener('resize', () => {
      if (this.active) this.refresh();
    });
  }
}
