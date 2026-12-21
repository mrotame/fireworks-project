import {
  CameraPose,
  DEFAULT_CAMERA_POSE,
  clampCameraPose,
  isDefaultCameraPose,
} from '../show/CameraState';
import { ScenarioId } from '../show/ScenarioCatalog';

export interface CameraController3DCallbacks {
  getScenario(): ScenarioId;
  isAllowed(): boolean;
  onLivePoseChange(pose: CameraPose): void;
  onCommitPose(pose: CameraPose | null): void;
  onModeChange(active: boolean, isCustom: boolean): void;
}

const DEG_TO_RAD = Math.PI / 180;
const BASE_MOVE_SPEED = 34; // world units / sec
const BOOST_MULTIPLIER = 2.15;
const LOOK_SENSITIVITY_YAW = 0.22;
const LOOK_SENSITIVITY_PITCH = 0.19;
const PAN_SENSITIVITY = 0.085;
const WHEEL_DOLLY_SPEED = 0.036;
const COMMIT_DEBOUNCE_MS = 180;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

/**
 * Dedicated 360° free-roam 3D Camera Controller (Feature 009).
 * Active only when explicitly toggled on, isolating drag/wheel/WASD/QE controls
 * from sky marker editing, sandbox firing, and firework hotkeys (Q-U).
 */
export class CameraController3D {
  private readonly canvas: HTMLCanvasElement;
  private readonly appEl: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly callbacks: CameraController3DCallbacks;

  private active = false;
  private pose: CameraPose = { ...DEFAULT_CAMERA_POSE };
  private dragMode: 'none' | 'look' | 'pan' = 'none';
  private dragPointerId: number | null = null;
  private lastClientX = 0;
  private lastClientY = 0;
  private readonly pressedKeys = new Set<string>();
  private commitTimer: number | null = null;
  private dirtySinceCommit = false;

  private hudReadoutEl!: HTMLSpanElement;
  private hudResetBtn!: HTMLButtonElement;
  private hudExitBtn!: HTMLButtonElement;

  constructor(
    canvas: HTMLCanvasElement,
    appEl: HTMLElement,
    callbacks: CameraController3DCallbacks
  ) {
    this.canvas = canvas;
    this.appEl = appEl;
    this.hudEl = document.getElementById('camera-hud-pill')!;
    this.callbacks = callbacks;

    this.renderHud();
    this.bindEvents();
  }

  public isActive(): boolean {
    return this.active;
  }

  public isCustomPose(): boolean {
    return !isDefaultCameraPose(this.pose);
  }

  public getPose(): CameraPose {
    return { ...this.pose };
  }

  public setActive(next: boolean): void {
    if (next && !this.callbacks.isAllowed()) return;
    if (this.active === next) return;

    this.active = next;
    this.stopDragging();
    this.pressedKeys.clear();
    this.flushCommitNow();

    this.appEl.classList.toggle('camera-mode-active', next);
    this.hudEl.hidden = !next;
    this.updateHudReadout();
    this.callbacks.onModeChange(this.active, this.isCustomPose());
  }

  public toggle(): void {
    this.setActive(!this.active);
  }

  public resetToDefault(): void {
    this.cancelPendingCommit();
    this.dirtySinceCommit = false;
    this.pose = clampCameraPose(DEFAULT_CAMERA_POSE, this.callbacks.getScenario());
    this.callbacks.onLivePoseChange(this.getPose());
    this.callbacks.onCommitPose(null);
    this.updateHudReadout();
    this.callbacks.onModeChange(this.active, false);
  }

  public syncFromExternalPose(pose: CameraPose | undefined): void {
    this.cancelPendingCommit();
    this.dirtySinceCommit = false;
    this.pose = clampCameraPose(
      pose ?? DEFAULT_CAMERA_POSE,
      this.callbacks.getScenario()
    );
    this.callbacks.onLivePoseChange(this.getPose());
    this.updateHudReadout();
    this.callbacks.onModeChange(this.active, this.isCustomPose());
  }

  /** Called every RAF frame to apply smooth continuous WASD/QE/Arrow 3D flight */
  public update(dt: number): void {
    if (!this.active || this.pressedKeys.size === 0) return;
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    if (safeDt <= 0) return;

    let forwardInput = 0;
    let rightInput = 0;
    let upInput = 0;

    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) forwardInput += 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) forwardInput -= 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) rightInput += 1;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) rightInput -= 1;
    if (this.pressedKeys.has('KeyE') || this.pressedKeys.has('PageUp')) upInput += 1;
    if (this.pressedKeys.has('KeyQ') || this.pressedKeys.has('PageDown')) upInput -= 1;

    if (forwardInput === 0 && rightInput === 0 && upInput === 0) return;

    const len = Math.hypot(forwardInput, rightInput, upInput);
    forwardInput /= len;
    rightInput /= len;
    upInput /= len;

    const speed =
      BASE_MOVE_SPEED *
      (this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight')
        ? BOOST_MULTIPLIER
        : 1.0);
    const dist = speed * safeDt;

    const { fx, fy, fz, rx, rz } = this.computeBasis();
    const next: CameraPose = {
      x: this.pose.x + (fx * forwardInput + rx * rightInput) * dist,
      y: this.pose.y + (fy * forwardInput + upInput) * dist,
      z: this.pose.z + (fz * forwardInput + rz * rightInput) * dist,
      yawDeg: this.pose.yawDeg,
      pitchDeg: this.pose.pitchDeg,
    };

    this.applyPoseInternal(next, true);
  }

  private computeBasis(): {
    fx: number;
    fy: number;
    fz: number;
    rx: number;
    rz: number;
    ux: number;
    uy: number;
    uz: number;
  } {
    const yaw = this.pose.yawDeg * DEG_TO_RAD;
    const pitch = this.pose.pitchDeg * DEG_TO_RAD;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    // Forward vector matching Three.js YXZ rotation(pitch, -yaw, 0)
    const fx = sinY * cosP;
    const fy = sinP;
    const fz = -cosY * cosP;

    // Horizontal right vector (cross(forward, worldUp))
    const rx = cosY;
    const rz = sinY;

    // Local camera up vector (cross(right, forward))
    const ux = -sinY * sinP;
    const uy = cosP;
    const uz = cosY * sinP;

    return { fx, fy, fz, rx, rz, ux, uy, uz };
  }

  private applyPoseInternal(nextRaw: CameraPose, scheduleCommit: boolean): void {
    const prevCustom = this.isCustomPose();
    const clamped = clampCameraPose(nextRaw, this.callbacks.getScenario());
    this.pose = clamped;
    this.callbacks.onLivePoseChange(this.getPose());
    this.updateHudReadout();

    const nextCustom = this.isCustomPose();
    if (prevCustom !== nextCustom) {
      this.callbacks.onModeChange(this.active, nextCustom);
    }

    this.dirtySinceCommit = true;
    if (scheduleCommit) {
      this.scheduleDebouncedCommit();
    }
  }

  private scheduleDebouncedCommit(): void {
    this.cancelPendingCommit();
    this.commitTimer = window.setTimeout(() => {
      this.commitTimer = null;
      this.flushCommitNow();
    }, COMMIT_DEBOUNCE_MS);
  }

  private cancelPendingCommit(): void {
    if (this.commitTimer !== null) {
      window.clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
  }

  private flushCommitNow(): void {
    this.cancelPendingCommit();
    if (!this.dirtySinceCommit) return;
    this.dirtySinceCommit = false;
    const custom = this.isCustomPose();
    this.callbacks.onCommitPose(custom ? this.getPose() : null);
    this.callbacks.onModeChange(this.active, custom);
  }

  private stopDragging(): void {
    if (this.dragMode !== 'none') {
      if (
        this.dragPointerId !== null &&
        this.canvas.hasPointerCapture?.(this.dragPointerId)
      ) {
        try {
          this.canvas.releasePointerCapture(this.dragPointerId);
        } catch {
          // ignore
        }
      }
      this.dragMode = 'none';
      this.dragPointerId = null;
      this.appEl.classList.remove('camera-dragging');
      this.flushCommitNow();
    }
  }

  private renderHud(): void {
    this.hudEl.innerHTML = `
      <span class="cam-hud-badge">
        <span class="cam-hud-dot" aria-hidden="true"></span>
        <span>Modo Câmera 3D</span>
      </span>
      <span class="cam-hud-hints">
        Arrastar: girar · Dir./Shift: mover · Roda: zoom · WASD/QE: voar
      </span>
      <span id="cam-hud-readout" class="cam-hud-readout"></span>
      <div class="cam-hud-actions">
        <button id="cam-hud-reset" class="cam-hud-btn" type="button" title="Voltar ao enquadramento inicial padrão">
          Redefinir câmera
        </button>
        <button id="cam-hud-exit" class="cam-hud-btn cam-hud-btn-primary" type="button" title="Sair do modo Câmera 3D (Esc)">
          Concluir (Esc)
        </button>
      </div>
    `;

    this.hudReadoutEl = document.getElementById('cam-hud-readout') as HTMLSpanElement;
    this.hudResetBtn = document.getElementById('cam-hud-reset') as HTMLButtonElement;
    this.hudExitBtn = document.getElementById('cam-hud-exit') as HTMLButtonElement;

    this.hudResetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.resetToDefault();
    });

    this.hudExitBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setActive(false);
    });

    this.updateHudReadout();
  }

  private updateHudReadout(): void {
    if (!this.hudReadoutEl) return;
    const p = this.pose;
    this.hudReadoutEl.textContent =
      `X ${p.x.toFixed(0)} · Y ${p.y.toFixed(0)} · Z ${p.z.toFixed(0)} · ${p.yawDeg.toFixed(0)}° / ${p.pitchDeg.toFixed(0)}°`;
    if (this.hudResetBtn) {
      this.hudResetBtn.disabled = !this.isCustomPose();
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.active) {
        e.preventDefault();
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      e.preventDefault();
      e.stopPropagation();

      this.dragMode =
        e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'look';
      this.dragPointerId = e.pointerId;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      this.appEl.classList.add('camera-dragging');
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.active || this.dragMode === 'none') return;
      const dx = e.clientX - this.lastClientX;
      const dy = e.clientY - this.lastClientY;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;

      if (this.dragMode === 'look') {
        this.applyPoseInternal(
          {
            ...this.pose,
            yawDeg: this.pose.yawDeg - dx * LOOK_SENSITIVITY_YAW,
            pitchDeg: this.pose.pitchDeg + dy * LOOK_SENSITIVITY_PITCH,
          },
          false
        );
      } else {
        const { rx, rz, ux, uy, uz } = this.computeBasis();
        const scale = PAN_SENSITIVITY;
        this.applyPoseInternal(
          {
            ...this.pose,
            x: this.pose.x - rx * dx * scale + ux * dy * scale,
            y: this.pose.y + uy * dy * scale,
            z: this.pose.z - rz * dx * scale + uz * dy * scale,
          },
          false
        );
      }
    });

    window.addEventListener('pointerup', () => this.stopDragging());
    window.addEventListener('pointercancel', () => this.stopDragging());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        const { fx, fy, fz } = this.computeBasis();
        const delta = -e.deltaY * WHEEL_DOLLY_SPEED;
        this.applyPoseInternal(
          {
            ...this.pose,
            x: this.pose.x + fx * delta,
            y: this.pose.y + fy * delta,
            z: this.pose.z + fz * delta,
          },
          true
        );
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.setActive(false);
        return;
      }

      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'KeyQ' ||
        e.code === 'KeyE' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'PageUp' ||
        e.code === 'PageDown' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight'
      ) {
        if (e.code.startsWith('Arrow') || e.code.startsWith('Page')) {
          e.preventDefault();
        }
        this.pressedKeys.add(e.code);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this.pressedKeys.delete(e.code) && this.pressedKeys.size === 0) {
        this.flushCommitNow();
      }
    });

    window.addEventListener('blur', () => {
      this.pressedKeys.clear();
      this.stopDragging();
    });
  }
}
