import { computeTotalShowDurationSec } from '../show/ShowPlayback';
import type { ShowProject } from '../show/ShowTypes';

/**
 * Feature 021 (T006/T008) — the Play Show transport bar: a minimal, low-contrast
 * overlay pinned to the bottom of the fullscreen stage. Revealed by hover near
 * the bottom edge (or while focused), auto-hides after 3s idle; transport
 * buttons receive keyboard focus and are always shown then (Q6).
 *
 * Commands are routed back to main.ts via a small command object — the bar owns
 * zero simulation state (single source of truth stays ShowPlayback).
 */

export interface PlayShowBarCommands {
  togglePause: () => void;
  seekBy: (deltaSec: number) => void;
  /** Scrubbing mode (data-model §4 `PlayShowBar.scrubbing`): begin/move/end. */
  scrubStart: () => void;
  scrubMove: (timeSec: number) => void;
  scrubEnd: () => void;
}

function formatTimecode(sec: number): string {
  const clamped = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const totalSeconds = Math.floor(clamped + 1e-6);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

const AUTO_HIDE_MS = 1200; // data-model §4: hide after 1.2s without pointer
const EDGE_ZONE_PX = 96; // data-model §4: reveal zone ≤ 96px from the bottom edge

export class PlayShowBar {
  private root: HTMLDivElement;
  private playBtn: HTMLButtonElement;
  private currentTimeEl: HTMLSpanElement;
  private durationEl: HTMLSpanElement;
  private progressFill: HTMLDivElement;
  private totalSec = 0;
  private currentTimeSec = 0;
  private hideTimer = 0;
  private hidden = true;

  constructor(private commands: PlayShowBarCommands) {
    this.root = document.createElement('div');
    this.root.className = 'playshow-bar playshow-bar-hidden';
    this.root.setAttribute('role', 'toolbar');
    this.root.setAttribute('aria-label', 'Controles de reprodução do show');

    const controls = document.createElement('div');
    controls.className = 'playshow-bar-controls';

    this.playBtn = document.createElement('button');
    this.playBtn.type = 'button';
    this.playBtn.className = 'playshow-bar-btn';
    this.playBtn.title = 'Pausar/retomar (Espaço)';
    this.playBtn.setAttribute('aria-label', 'Pausar/retomar');
    this.playBtn.textContent = '❚❚';
    this.playBtn.addEventListener('click', () => {
      this.commands.togglePause();
      this.showTemporarily();
    });

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'playshow-bar-btn';
    backBtn.title = 'Retroceder 10 segundos (←)';
    backBtn.setAttribute('aria-label', 'Retroceder 10 segundos');
    backBtn.textContent = '−10s';
    backBtn.addEventListener('click', () => {
      this.commands.seekBy(-10);
      this.showTemporarily();
    });

    const fwdBtn = document.createElement('button');
    fwdBtn.type = 'button';
    fwdBtn.className = 'playshow-bar-btn';
    fwdBtn.title = 'Avançar 10 segundos (→)';
    fwdBtn.setAttribute('aria-label', 'Avançar 10 segundos');
    fwdBtn.textContent = '+10s';
    fwdBtn.addEventListener('click', () => {
      this.commands.seekBy(10);
      this.showTemporarily();
    });

    const timeWrap = document.createElement('span');
    timeWrap.className = 'playshow-bar-time';
    this.currentTimeEl = document.createElement('span');
    this.currentTimeEl.textContent = '0:00';
    this.durationEl = document.createElement('span');
    this.durationEl.textContent = '0:00';
    const separator = document.createElement('span');
    separator.className = 'playshow-bar-sep';
    separator.textContent = ' / ';
    timeWrap.append(this.currentTimeEl, separator, this.durationEl);

    this.progressFill = document.createElement('div');
    this.progressFill.className = 'playshow-bar-progress-fill';

    // Interactive scrub strip (T007): click seeks, drag scrubs continuously.
    const rail = document.createElement('div');
    rail.className = 'playshow-bar-rail';
    rail.title = 'Clique ou arraste para navegar no show';
    let scrubbing = false;
    const ratioAt = (clientX: number): number => {
      const rect = rail.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    };
    rail.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      scrubbing = true;
      rail.setPointerCapture(e.pointerId);
      this.commands.scrubStart();
      this.commands.scrubMove(ratioAt(e.clientX) * this.totalSec);
      e.preventDefault();
    });
    rail.addEventListener('pointermove', (e) => {
      if (!scrubbing) return;
      this.commands.scrubMove(ratioAt(e.clientX) * this.totalSec);
    });
    const endScrub = (e: PointerEvent) => {
      if (!scrubbing) return;
      scrubbing = false;
      if (rail.hasPointerCapture(e.pointerId)) rail.releasePointerCapture(e.pointerId);
      this.commands.scrubEnd();
    };
    rail.addEventListener('pointerup', endScrub);
    rail.addEventListener('pointercancel', endScrub);
    rail.append(this.progressFill);

    controls.append(backBtn, this.playBtn, fwdBtn, timeWrap);
    this.root.append(controls, rail);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.root);
  }

  /** Hover/pointer near the bottom edge reveals the bar (Q6). */
  public handlePointerMove(clientY: number, viewportHeight: number): void {
    if (viewportHeight - clientY <= EDGE_ZONE_PX) {
      this.reveal();
    } else if (!this.root.contains(document.activeElement ?? null)) {
      this.scheduleHide();
    }
  }

  /** Transport buttons focused while hidden are always shown (Q6). */
  public handleFocusIn(): void {
    this.reveal();
  }

  private reveal(): void {
    window.clearTimeout(this.hideTimer);
    if (this.hidden) {
      this.hidden = false;
      this.root.classList.remove('playshow-bar-hidden');
    }
    this.scheduleHide();
  }

  private showTemporarily(): void {
    this.reveal();
  }

  private scheduleHide(): void {
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      // Never hide while a control holds focus (keyboard reachability, Q6).
      if (this.root.contains(document.activeElement ?? null)) return;
      this.hidden = true;
      this.root.classList.add('playshow-bar-hidden');
    }, AUTO_HIDE_MS);
  }

  /** Refresh timecode + progress fill from the playback state each frame. */
  public syncTime(currentTimeSec: number, project: ShowProject): void {
    this.currentTimeSec = currentTimeSec;
    this.totalSec = computeTotalShowDurationSec(project);
    this.currentTimeEl.textContent = formatTimecode(this.currentTimeSec);
    this.durationEl.textContent = formatTimecode(this.totalSec);
    // Guard (Q9 / plan.md): zero duration collapses progress to 0 — never NaN.
    const ratio = this.totalSec > 0 ? Math.min(1, Math.max(0, currentTimeSec / this.totalSec)) : 0;
    this.progressFill.style.width = `${(ratio * 100).toFixed(3)}%`;
  }

  /** Reflect playback state in the play/pause glyph (finished-dark ⇒ ▶). */
  public syncState(state: string): void {
    const playing = state !== 'paused' && state !== 'finished-dark';
    this.playBtn.textContent = playing ? '❚❚' : '▶';
    this.playBtn.title = playing ? 'Pausar (Espaço)' : 'Retomar/reiniciar (Espaço)';
    this.playBtn.setAttribute('aria-label', this.playBtn.title);
  }

  public dispose(): void {
    window.clearTimeout(this.hideTimer);
    this.root.remove();
  }

  public containsNode(node: Node): boolean {
    return this.root.contains(node);
  }

  /** Scrubbing visual state (T007): desliga a transição de largura durante o arrasto. */
  public setScrubbing(active: boolean): void {
    this.root.classList.toggle('playshow-bar-scrubbing', active);
  }
}