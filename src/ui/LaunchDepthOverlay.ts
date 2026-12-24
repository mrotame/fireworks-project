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
  /** Feature 015: stage projection used by the 'burst' plane guide (mid-air line). */
  projectStagePointToScreen?(
    nx: number,
    ny: number,
    planeZ: number
  ): { x: number; y: number; visible: boolean };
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
    projectEffectiveCm: number;
  } {
    const project = this.callbacks.getProject();
    // Feature 015 (T013): burst sessions resolve the explosion cascade instead of launch.
    if (this.isBurstPlane()) {
      const proj = resolveProjectBurstDepth(project.settings);
      if (this.target?.kind === 'layer') {
        const targetLayerId = this.target.layerId;
        const layer = project.layers.find((l) => l.id === targetLayerId);
        if (!layer) {
          return {
            effectiveCm: proj.effectiveCm ?? 0,
            isFixed: proj.mode === 'fixed',
            projectEffectiveCm: proj.effectiveCm ?? 0,
          };
        }
        const layerResolved = resolveLayerBurstDepth(project, layer);
        return {
          effectiveCm: layerResolved.effectiveCm,
          isFixed: layerResolved.source !== 'launch-plane',
          projectEffectiveCm: proj.effectiveCm ?? layerResolved.effectiveCm,
        };
      }
      return {
        effectiveCm: proj.effectiveCm ?? 0,
        isFixed: proj.mode === 'fixed',
        projectEffectiveCm: proj.effectiveCm ?? 0,
      };
    }
    const projResolved = resolveProjectLaunchDepth(project.settings);
    if (this.target?.kind === 'layer') {
      const targetLayerId = this.target.layerId;
      const layer = project.layers.find((l) => l.id === targetLayerId);
      const layerResolved = resolveLayerLaunchDepth(project, layer);
      return {
        effectiveCm: layerResolved.effectiveCm,
        isFixed: layerResolved.mode === 'fixed',
        projectEffectiveCm: projResolved.effectiveCm,
      };
    }
    return {
      effectiveCm: projResolved.effectiveCm,
      isFixed: projResolved.mode === 'fixed',
      projectEffectiveCm: projResolved.effectiveCm,
    };
  }

  private buildProjectedLinePath(
    planeZ: number,
    w: number,
    h: number
  ): {
    pathD: string;
    centerPt: { x: number; y: number; visible: boolean; behindHorizon: boolean };
  } {
    const parts: string[] = [];
    let drawing = false;
    // Feature 015 (T013): the burst plane guide is a MID-AIR line — project stage points
    // at a fixed normalized height instead of the scenario surface.
    const burst = this.isBurstPlane();
    const ny = 0.42;
    for (let i = 0; i <= SEGMENTS; i++) {
      const nx = 0.04 + (0.92 * i) / SEGMENTS;
      const pt = burst
        ? this.projectBurstGuidePoint(nx, ny, planeZ)
        : this.callbacks.projectSurfacePointToScreen(nx, planeZ);
      if (!pt.visible || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        drawing = false;
        continue;
      }
      parts.push(`${drawing ? 'L' : 'M'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`);
      drawing = true;
    }

    const center = burst
      ? this.projectBurstGuidePoint(0.5, ny, planeZ)
      : this.callbacks.projectSurfacePointToScreen(0.5, planeZ);
    return {
      pathD: parts.join(' '),
      centerPt: {
        x: center.visible ? clamp(center.x, 72, w - 72) : w * 0.5,
        y: center.visible
          ? clamp(center.y, 82, h - 42)
          : burst
            ? h * 0.42
            : h * 0.78,
        visible: center.visible,
        behindHorizon: Boolean(
          !burst &&
            (center as { behindHorizon?: boolean }).behindHorizon
        ),
      },
    };
  }

  private projectBurstGuidePoint(
    nx: number,
    ny: number,
    planeZ: number
  ): { x: number; y: number; visible: boolean } {
    if (this.callbacks.projectStagePointToScreen) {
      return this.callbacks.projectStagePointToScreen(nx, ny, planeZ);
    }
    // Fallback: flat screen-space line when the stage projection callback is unavailable.
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    return { x: nx * w, y: ny * h, visible: true };
  }

  public refresh(): void {
    if (!this.active || !this.target) return;

    const project = this.callbacks.getProject();
    const scenario = project.settings.scenario;
    const { effectiveCm, isFixed, projectEffectiveCm } =
      this.getActiveEffectiveCm();
    const zone = describeLaunchDepthZone(effectiveCm, scenario);
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);

    this.svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.svgEl.setAttribute('width', String(w));
    this.svgEl.setAttribute('height', String(h));

    // Faint reference dashed line for the Project depth when positioning an individual Layer
    if (
      this.target.kind === 'layer' &&
      Math.abs(projectEffectiveCm - effectiveCm) >= 1
    ) {
      const refZ = launchDepthCmToWorldZ(projectEffectiveCm);
      const refProj = this.buildProjectedLinePath(refZ, w, h);
      this.refPathEl.setAttribute('d', refProj.pathD);
      this.refPathEl.style.display = refProj.pathD ? '' : 'none';
    } else {
      this.refPathEl.setAttribute('d', '');
      this.refPathEl.style.display = 'none';
    }

    const activeZ = launchDepthCmToWorldZ(effectiveCm);
    const activeProj = this.buildProjectedLinePath(activeZ, w, h);
    this.container.classList.toggle(
      'behind-horizon',
      activeProj.centerPt.behindHorizon
    );

    if (activeProj.pathD) {
      this.activePathEl.setAttribute('d', activeProj.pathD);
      this.hitPathEl.setAttribute('d', activeProj.pathD);
    } else {
      // Fallback horizontal dashed line near bottom when depth sits below camera bottom edge
      const fallbackY = clamp(h * 0.88, 96, h - 42);
      const fallbackD = `M ${(w * 0.04).toFixed(1)} ${fallbackY.toFixed(1)} L ${(w * 0.96).toFixed(1)} ${fallbackY.toFixed(1)}`;
      this.activePathEl.setAttribute('d', fallbackD);
      this.hitPathEl.setAttribute('d', fallbackD);
    }

    this.handleEl.style.left = `${activeProj.centerPt.x}px`;
    this.handleEl.style.top = `${activeProj.centerPt.y}px`;
    this.handleTextEl.textContent = `⇅ ${formatLaunchDepthCm(effectiveCm)} · ${zone}`;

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

    // Feature 015 (T013): burst plane has no water/surface raycast — smooth vertical
    // drag only (up = farther, down = closer).
    if (this.isBurstPlane()) {
      const nextCm = sanitizeLaunchDepthCm(effectiveCm - dy * 8);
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
        this.nudgeDepth(e.deltaY < 0 ? step : -step);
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
        this.nudgeDepth(this.getAdaptiveStep(effectiveCm, 'arrow', e.shiftKey));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const { effectiveCm } = this.getActiveEffectiveCm();
        this.nudgeDepth(-this.getAdaptiveStep(effectiveCm, 'arrow', e.shiftKey));
      }
    });

    window.addEventListener('resize', () => {
      if (this.active) this.refresh();
    });
  }
}
