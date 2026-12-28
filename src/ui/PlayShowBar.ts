import {
  MAX_FIREWORK_SYNC_OFFSET_MS,
  MIN_FIREWORK_SYNC_OFFSET_MS,
  clampFireworkSyncOffsetMs,
  computeTotalShowDurationSec,
} from '../show/ShowPlayback';
import type { ShowProject } from '../show/ShowTypes';

/**
 * Feature 021 (T006/T008/T011/T011b) — the Play Show transport dock: a
 * generous floating glass surface pinned to the bottom of the fullscreen
 * stage. Revealed by hover near the bottom edge (or while focused); it hides
 * IMMEDIATELY when the pointer leaves the surface (Q12), with a 1200 ms idle
 * fallback when the pointer never entered; stays visible while scrubbing or
 * dragging volume. Layout: progress rail on top, 3 zones below — time | transport
 * volume/status. All icons are crisp inline SVG (no raw Unicode glyphs).
 */

export interface PlayShowBarCommands {
  togglePause: () => void;
  seekBy: (deltaSec: number) => void;
  /** Scrubbing mode (data-model §4 `PlayShowBar.scrubbing`): begin/move/end. */
  scrubStart: () => void;
  scrubMove: (timeSec: number) => void;
  scrubEnd: () => void;
  /** Volume zone (T011): megafone = mute/unmute; barra arrastável 0..100%.
   * `commit=false` = preview ao vivo durante o arrasto (sem store);
   * `commit=true` (pointerdown/up final) = entrada de undo + dirty. */
  toggleMute: () => void;
  setVolumePct: (pct: number, commit: boolean) => void;
  /** Barra de sincronização ao vivo (-5000..+5000 ms, apenas em DEV): negativo adianta fogos, positivo atrasa. */
  setSyncOffsetMs?: (offsetMs: number, commit: boolean) => void;
}

function formatSyncOffsetMs(ms: number): string {
  const rounded = clampFireworkSyncOffsetMs(ms);
  if (rounded === 0) return '0 ms';
  return rounded > 0 ? `+${rounded} ms` : `${rounded} ms`;
}

function formatTimecode(sec: number): string {
  if (!Number.isFinite(sec)) return '0:00';
  if (sec < 0) {
    const absSeconds = Math.ceil(-sec - 1e-6);
    const minutes = Math.floor(absSeconds / 60);
    const seconds = absSeconds % 60;
    return `-${minutes}:${seconds.toString().padStart(2, '0')}`;
  }
  const totalSeconds = Math.floor(sec + 1e-6);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

const AUTO_HIDE_MS = 1200; // data-model §4: hide after 1.2s without pointer
const EDGE_ZONE_PX = 96; // data-model §4: reveal zone ≤ 96px from the bottom edge

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgIcon(paths: string[], viewBox = '0 0 24 24'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('class', 'psb-ico');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

// Ícones vetoriais nítidos (FR-010): seta dupla p/ trás, pausa, play, seta dupla p/ frente.
const ICON_BACK_10 = 'M11 19l-7-7 7-7M4 12h13a4 4 0 0 1 4 4v1';
const ICON_PAUSE = 'M8 5h3v14H8zM13 5h3v14h-3z';
const ICON_PLAY = 'M8 5l11 7-11 7z';
const ICON_FWD_10 = 'M13 5l7 7-7 7M20 12H7a4 4 0 0 0-4 4v-1';
const ICON_SOUND_ON =
  'M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14';
const ICON_SOUND_OFF = 'M11 5L6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6';

export class PlayShowBar {
  private root: HTMLDivElement;
  private playBtn: HTMLButtonElement;
  private playIcon: SVGSVGElement;
  private muteBtn: HTMLButtonElement;
  private muteIconOn: SVGSVGElement;
  private muteIconOff: SVGSVGElement;
  private volFill: HTMLDivElement;
  private syncFill: HTMLDivElement | null = null;
  private syncThumb: HTMLDivElement | null = null;
  private syncValueBtn: HTMLButtonElement | null = null;
  private timeCurrentEl: HTMLSpanElement;
  private timeTotalEl: HTMLSpanElement;
  private statusEl: HTMLSpanElement;
  private rail: HTMLDivElement;
  private progressFill: HTMLDivElement;
  private scrubThumb: HTMLDivElement;
  private hoverPreview: HTMLDivElement;
  private scrubTooltip: HTMLDivElement;
  private totalSec = 0;
  private currentTimeSec = 0;
  private syncOffsetMs = 0;
  private hideTimer = 0;
  private hidden = true;
  private pointerOverBar = false;
  private dragging = false;
  /** Drag de volume em curso: syncVolume não sobrescreve o fill local. */
  private volDragging = false;
  /** Drag de sincronização em curso: syncOffset não sobrescreve o fill local. */
  private syncDragging = false;

  constructor(private commands: PlayShowBarCommands) {
    this.root = document.createElement('div');
    this.root.className = 'playshow-bar playshow-bar-hidden';
    this.root.setAttribute('role', 'toolbar');
    this.root.setAttribute('aria-label', 'Controles de reprodução do show');

    // ---- Zona 1: linha de progresso (acima dos controles, FR-010) ----
    this.rail = document.createElement('div');
    this.rail.className = 'playshow-bar-rail';
    this.rail.title = 'Clique ou arraste para navegar no show';

    this.hoverPreview = document.createElement('div');
    this.hoverPreview.className = 'playshow-bar-hover-preview';
    this.hoverPreview.hidden = true;

    this.progressFill = document.createElement('div');
    this.progressFill.className = 'playshow-bar-progress-fill';

    this.scrubThumb = document.createElement('div');
    this.scrubThumb.className = 'playshow-bar-thumb';

    this.scrubTooltip = document.createElement('div');
    this.scrubTooltip.className = 'playshow-bar-tooltip';
    this.scrubTooltip.hidden = true;

    this.rail.append(this.hoverPreview, this.progressFill, this.scrubThumb);
    // Tooltip ancorado ao rail (position:relative) acompanhando o cursor.
    this.rail.appendChild(this.scrubTooltip);

    // ---- Zona 2/3: controles ----
    const controls = document.createElement('div');
    controls.className = 'playshow-bar-controls';

    const timeWrap = document.createElement('span');
    timeWrap.className = 'playshow-bar-time';
    this.timeCurrentEl = document.createElement('span');
    this.timeCurrentEl.className = 'playshow-bar-time-cur';
    this.timeCurrentEl.textContent = '0:00';
    this.timeTotalEl = document.createElement('span');
    this.timeTotalEl.className = 'playshow-bar-time-total';
    this.timeTotalEl.textContent = '0:00';
    const separator = document.createElement('span');
    separator.className = 'playshow-bar-sep';
    separator.textContent = '/';
    timeWrap.append(this.timeCurrentEl, separator, this.timeTotalEl);

    this.statusEl = document.createElement('span');
    this.statusEl.className = 'playshow-bar-status';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'playshow-bar-btn playshow-bar-side-btn';
    backBtn.title = 'Retroceder 10 segundos (←)';
    backBtn.setAttribute('aria-label', 'Retroceder 10 segundos');
    backBtn.appendChild(svgIcon([ICON_BACK_10]));
    backBtn.addEventListener('click', () => {
      this.commands.seekBy(-10);
      this.reveal();
    });

    this.playBtn = document.createElement('button');
    this.playBtn.type = 'button';
    this.playBtn.className = 'playshow-bar-btn playshow-bar-main-btn';
    this.playBtn.title = 'Pausar (Espaço)';
    this.playBtn.setAttribute('aria-label', 'Pausar');
    this.playIcon = svgIcon([ICON_PAUSE]);
    this.playBtn.appendChild(this.playIcon);
    this.playBtn.addEventListener('click', () => {
      this.commands.togglePause();
      this.reveal();
    });

    const fwdBtn = document.createElement('button');
    fwdBtn.type = 'button';
    fwdBtn.className = 'playshow-bar-btn playshow-bar-side-btn';
    fwdBtn.title = 'Avançar 10 segundos (→)';
    fwdBtn.setAttribute('aria-label', 'Avançar 10 segundos');
    fwdBtn.appendChild(svgIcon([ICON_FWD_10]));
    fwdBtn.addEventListener('click', () => {
      this.commands.seekBy(10);
      this.reveal();
    });

    const transport = document.createElement('div');
    transport.className = 'playshow-bar-transport';
    transport.append(backBtn, this.playBtn, fwdBtn);

    // Zona de volume (T011 / FR-005): megafone + barra arrastável 0..100%.
    // Alvo de clique generoso (~20px) com trilho visual fino centralizado —
    // o drag é preview ao vivo (`commit=false`) e só o pointerdown/release
    // commitam no store (uma entrada de undo por gesto, sem DOM storm).
    const volumeWrap = document.createElement('div');
    volumeWrap.className = 'playshow-bar-volume';

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.className = 'playshow-bar-btn playshow-bar-side-btn playshow-bar-mute';
    this.muteBtn.title = 'Alternar áudio';
    this.muteBtn.setAttribute('aria-label', 'Alternar áudio');
    this.muteIconOn = svgIcon([ICON_SOUND_ON]);
    this.muteIconOff = svgIcon([ICON_SOUND_OFF]);
    this.muteIconOff.style.display = 'none';
    this.muteBtn.append(this.muteIconOn, this.muteIconOff);
    this.muteBtn.addEventListener('click', () => {
      this.commands.toggleMute();
      this.reveal();
    });

    const volTrack = document.createElement('div');
    volTrack.className = 'playshow-bar-vol-track';
    const volRail = document.createElement('div');
    volRail.className = 'playshow-bar-vol-rail';
    this.volFill = document.createElement('div');
    this.volFill.className = 'playshow-bar-vol-fill';
    volRail.append(this.volFill);
    volTrack.append(volRail);
    let volDragging = false;
    const pctAt = (clientX: number): number => {
      const rect = volTrack.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.round(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * 100);
    };
    const paintVol = (pct: number): void => {
      this.volFill.style.width = `${pct}%`;
    };
    volTrack.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      volDragging = true;
      this.volDragging = true; // syncVolume não sobrescreve o fill local
      this.dragging = true; // permanece visível durante o arrasto (FR-010)
      volTrack.setPointerCapture(e.pointerId);
      const pct = pctAt(e.clientX);
      paintVol(pct);
      this.commands.setVolumePct(pct, false);
      e.preventDefault();
      e.stopPropagation();
    });
    volTrack.addEventListener('pointermove', (e) => {
      if (!volDragging) return;
      const pct = pctAt(e.clientX);
      paintVol(pct); // feedback visual instantâneo (taxa do evento)
      this.commands.setVolumePct(pct, false);
      e.stopPropagation();
    });
    const endVolDrag = (e: PointerEvent): void => {
      if (!volDragging) return;
      volDragging = false;
      this.volDragging = false;
      this.dragging = false;
      if (volTrack.hasPointerCapture(e.pointerId)) volTrack.releasePointerCapture(e.pointerId);
      // Commit final: UMA entrada de undo + dirty no store.
      this.commands.setVolumePct(pctAt(e.clientX), true);
      this.scheduleHide();
    };
    volTrack.addEventListener('pointerup', endVolDrag);
    volTrack.addEventListener('pointercancel', endVolDrag);

    volumeWrap.append(this.muteBtn, volTrack);

    controls.append(timeWrap, transport, volumeWrap, this.statusEl);
    this.root.append(this.rail, controls);

    // ---- Zona 4 (somente DEV): barra de sincronização ao vivo (-5000..+5000 ms) ----
    const onSyncOffset = import.meta.env.DEV ? this.commands.setSyncOffsetMs : undefined;
    if (import.meta.env.DEV && onSyncOffset) {
      const syncRow = document.createElement('div');
      syncRow.className = 'playshow-bar-sync';

      const syncLabel = document.createElement('span');
      syncLabel.className = 'playshow-bar-sync-label';
      syncLabel.textContent = 'Sincronia';

      const stepMinusBtn = document.createElement('button');
      stepMinusBtn.type = 'button';
      stepMinusBtn.className = 'playshow-bar-sync-step';
      stepMinusBtn.textContent = '−10';
      stepMinusBtn.title = 'Adiantar fogos em 10 ms (Shift: 100 ms)';
      stepMinusBtn.setAttribute('aria-label', 'Adiantar fogos em 10 milissegundos');

      const syncTrack = document.createElement('div');
      syncTrack.className = 'playshow-bar-sync-track';
      syncTrack.title = 'Arraste para sincronizar fogos (-5000 ms a +5000 ms; duplo clique zera)';
      syncTrack.setAttribute('role', 'slider');
      syncTrack.setAttribute('aria-label', 'Sincronização dos fogos em milissegundos');
      syncTrack.setAttribute('aria-valuemin', String(MIN_FIREWORK_SYNC_OFFSET_MS));
      syncTrack.setAttribute('aria-valuemax', String(MAX_FIREWORK_SYNC_OFFSET_MS));
      syncTrack.setAttribute('aria-valuenow', '0');

      const syncRail = document.createElement('div');
      syncRail.className = 'playshow-bar-sync-rail';

      const syncCenter = document.createElement('div');
      syncCenter.className = 'playshow-bar-sync-center';

      const syncFill = document.createElement('div');
      syncFill.className = 'playshow-bar-sync-fill';
      this.syncFill = syncFill;

      const syncThumb = document.createElement('div');
      syncThumb.className = 'playshow-bar-sync-thumb';
      this.syncThumb = syncThumb;

      syncRail.append(syncCenter, syncFill);
      syncTrack.append(syncRail, syncThumb);

      const stepPlusBtn = document.createElement('button');
      stepPlusBtn.type = 'button';
      stepPlusBtn.className = 'playshow-bar-sync-step';
      stepPlusBtn.textContent = '+10';
      stepPlusBtn.title = 'Atrasar fogos em 10 ms (Shift: 100 ms)';
      stepPlusBtn.setAttribute('aria-label', 'Atrasar fogos em 10 milissegundos');

      const syncValueBtn = document.createElement('button');
      syncValueBtn.type = 'button';
      syncValueBtn.className = 'playshow-bar-sync-value';
      syncValueBtn.textContent = '0 ms';
      syncValueBtn.title = 'Clique para zerar sincronia (0 ms)';
      syncValueBtn.setAttribute('aria-label', 'Zerar sincronia para 0 ms');
      this.syncValueBtn = syncValueBtn;

      const paintSync = (ms: number): void => {
        const clamped = clampFireworkSyncOffsetMs(ms);
        this.syncOffsetMs = clamped;
        const ratio =
          (clamped - MIN_FIREWORK_SYNC_OFFSET_MS) /
          (MAX_FIREWORK_SYNC_OFFSET_MS - MIN_FIREWORK_SYNC_OFFSET_MS);
        const pct = ratio * 100;
        syncThumb.style.left = `${pct.toFixed(3)}%`;
        if (clamped >= 0) {
          syncFill.style.left = '50%';
          syncFill.style.width = `${(pct - 50).toFixed(3)}%`;
          syncFill.classList.remove('playshow-bar-sync-fill-neg');
        } else {
          syncFill.style.left = `${pct.toFixed(3)}%`;
          syncFill.style.width = `${(50 - pct).toFixed(3)}%`;
          syncFill.classList.add('playshow-bar-sync-fill-neg');
        }
        syncValueBtn.textContent = formatSyncOffsetMs(clamped);
        syncValueBtn.classList.toggle('playshow-bar-sync-value-active', clamped !== 0);
        syncTrack.setAttribute('aria-valuenow', String(clamped));
      };

      const syncMsAt = (clientX: number, fine: boolean): number => {
        const rect = syncTrack.getBoundingClientRect();
        if (rect.width <= 0) return 0;
        const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        const raw =
          MIN_FIREWORK_SYNC_OFFSET_MS +
          ratio * (MAX_FIREWORK_SYNC_OFFSET_MS - MIN_FIREWORK_SYNC_OFFSET_MS);
        const step = fine ? 1 : 10;
        const snapped = Math.round(raw / step) * step;
        // Ímã suave perto de 0 ms (±25 ms) quando fora do modo fino.
        if (!fine && Math.abs(snapped) <= 25) return 0;
        return clampFireworkSyncOffsetMs(snapped);
      };

      const applySyncStep = (deltaMs: number): void => {
        const next = clampFireworkSyncOffsetMs(this.syncOffsetMs + deltaMs);
        paintSync(next);
        onSyncOffset(next, true);
        this.reveal();
      };

      stepMinusBtn.addEventListener('click', (e) => {
        applySyncStep(e.shiftKey ? -100 : -10);
      });
      stepPlusBtn.addEventListener('click', (e) => {
        applySyncStep(e.shiftKey ? 100 : 10);
      });
      syncValueBtn.addEventListener('click', () => {
        paintSync(0);
        onSyncOffset(0, true);
        this.reveal();
      });
      syncTrack.addEventListener('dblclick', (e) => {
        e.preventDefault();
        paintSync(0);
        onSyncOffset(0, true);
        this.reveal();
      });

      let syncDragActive = false;
      syncTrack.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        syncDragActive = true;
        this.syncDragging = true;
        this.dragging = true;
        syncTrack.setPointerCapture(e.pointerId);
        const ms = syncMsAt(e.clientX, e.shiftKey);
        paintSync(ms);
        onSyncOffset(ms, false);
        e.preventDefault();
        e.stopPropagation();
      });
      syncTrack.addEventListener('pointermove', (e) => {
        if (!syncDragActive) return;
        const ms = syncMsAt(e.clientX, e.shiftKey);
        paintSync(ms);
        onSyncOffset(ms, false);
        e.stopPropagation();
      });
      const endSyncDrag = (e: PointerEvent): void => {
        if (!syncDragActive) return;
        syncDragActive = false;
        this.syncDragging = false;
        this.dragging = false;
        if (syncTrack.hasPointerCapture(e.pointerId)) {
          syncTrack.releasePointerCapture(e.pointerId);
        }
        const ms = syncMsAt(e.clientX, e.shiftKey);
        paintSync(ms);
        onSyncOffset(ms, true);
        this.scheduleHide();
      };
      syncTrack.addEventListener('pointerup', endSyncDrag);
      syncTrack.addEventListener('pointercancel', endSyncDrag);

      paintSync(0);
      syncRow.append(syncLabel, stepMinusBtn, syncTrack, stepPlusBtn, syncValueBtn);
      this.root.append(syncRow);
    }

    // ---- Scrubbing (T007): clique busca, arrasto naveia continuamente ----
    let scrubbing = false;
    const ratioAt = (clientX: number): number => {
      const rect = this.rail.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    };
    const showTooltipAt = (clientX: number, ratio: number): void => {
      this.scrubTooltip.textContent = formatTimecode(ratio * this.totalSec);
      this.scrubTooltip.hidden = false;
      const railRect = this.rail.getBoundingClientRect();
      const clampedX = Math.min(
        Math.max(clientX - railRect.left, 14),
        railRect.width - 14
      );
      this.scrubTooltip.style.left = `${clampedX}px`;
    };
    this.rail.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      scrubbing = true;
      this.dragging = true; // permanece visível durante o scrub (FR-010)
      this.rail.setPointerCapture(e.pointerId);
      this.rail.classList.add('playshow-bar-rail-scrubbing');
      const ratio = ratioAt(e.clientX);
      showTooltipAt(e.clientX, ratio);
      this.commands.scrubStart();
      this.commands.scrubMove(ratio * this.totalSec);
      e.preventDefault();
    });
    this.rail.addEventListener('pointermove', (e) => {
      const ratio = ratioAt(e.clientX);
      if (!scrubbing) {
        // Prévia de hover: faixa na posição do cursor + tooltip M:SS.
        this.hoverPreview.hidden = false;
        this.hoverPreview.style.left = `${(ratio * 100).toFixed(2)}%`;
        showTooltipAt(e.clientX, ratio);
        return;
      }
      showTooltipAt(e.clientX, ratio);
      this.commands.scrubMove(ratio * this.totalSec);
    });
    this.rail.addEventListener('pointerleave', () => {
      if (scrubbing) return;
      this.hoverPreview.hidden = true;
      this.scrubTooltip.hidden = true;
    });
    const endScrub = (e: PointerEvent): void => {
      if (!scrubbing) return;
      scrubbing = false;
      this.dragging = false;
      this.rail.classList.remove('playshow-bar-rail-scrubbing');
      this.scrubTooltip.hidden = true;
      if (this.rail.hasPointerCapture(e.pointerId)) this.rail.releasePointerCapture(e.pointerId);
      this.commands.scrubEnd();
      this.scheduleHide();
    };
    this.rail.addEventListener('pointerup', endScrub);
    this.rail.addEventListener('pointercancel', endScrub);

    // Contrato atualizado (FR-010/Q12): o dock SOME IMEDIATAMENTE quando o
    // ponteiro sai da barra (sem grace de inatividade); permanece visível
    // durante scrub/arrasto de volume e com foco em controle.
    this.root.addEventListener('pointerenter', () => {
      this.pointerOverBar = true;
      window.clearTimeout(this.hideTimer);
    });
    this.root.addEventListener('pointerleave', () => {
      this.pointerOverBar = false;
      this.hideNow();
    });
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.root);
  }

  /** Hover/pointer near the bottom edge reveals the bar (FR-003/Q6). */
  public handlePointerMove(clientY: number, viewportHeight: number): void {
    if (viewportHeight - clientY <= EDGE_ZONE_PX) {
      this.reveal();
    } else if (!this.root.contains(document.activeElement ?? null)) {
      this.scheduleHide();
    }
  }

  /** Controls focused while hidden are always shown (Q6). */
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

  private scheduleHide(): void {
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      // Nunca oculta com foco em controle, ponteiro sobre a barra ou arrasto.
      if (this.root.contains(document.activeElement ?? null)) return;
      if (this.pointerOverBar || this.dragging) return;
      this.hidden = true;
      this.root.classList.add('playshow-bar-hidden');
    }, AUTO_HIDE_MS);
  }

  /** Q12: hide instantly (used when the pointer leaves the bar). */
  private hideNow(): void {
    window.clearTimeout(this.hideTimer);
    // Única guarda: arrasto em curso segur a barra até o release.
    if (this.dragging) return;
    this.hidden = true;
    this.root.classList.add('playshow-bar-hidden');
  }

  /** Refresh timecode + progress fill from the playback state each frame. */
  public syncTime(currentTimeSec: number, project: ShowProject): void {
    this.currentTimeSec = currentTimeSec;
    this.totalSec = computeTotalShowDurationSec(project);
    this.timeCurrentEl.textContent = formatTimecode(this.currentTimeSec);
    this.timeTotalEl.textContent = formatTimecode(this.totalSec);
    // Guard (Q9 / plan.md): zero duration collapses progress to 0 — never NaN.
    const ratio = this.totalSec > 0 ? Math.min(1, Math.max(0, currentTimeSec / this.totalSec)) : 0;
    this.progressFill.style.width = `${(ratio * 100).toFixed(3)}%`;
    this.scrubThumb.style.left = `${(ratio * 100).toFixed(3)}%`;
  }

  /** Reflect playback state in the play/pause icon + discrete status. */
  public syncState(state: string): void {
    const playing = state !== 'paused' && state !== 'finished-dark';
    this.playIcon.innerHTML = '';
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', playing ? ICON_PAUSE : ICON_PLAY);
    this.playIcon.appendChild(path);
    const title = playing
      ? 'Pausar (Espaço)'
      : state === 'finished-dark'
        ? 'Reproduzir novamente (Espaço)'
        : 'Retomar (Espaço)';
    this.playBtn.title = title;
    this.playBtn.setAttribute('aria-label', title);
    if (state === 'paused') {
      this.statusEl.textContent = 'Pausado';
      this.statusEl.hidden = false;
    } else if (state === 'finished-dark') {
      this.statusEl.textContent = 'Fim do show';
      this.statusEl.hidden = false;
    } else {
      this.statusEl.hidden = true;
    }
  }

  /** Espelha volume + mudo do projeto na zona de volume (T011). */
  public syncVolume(volumePct: number | undefined, muted: boolean): void {
    const pct = Math.min(100, Math.max(0, Math.round(volumePct ?? 100)));
    // Durante o arrasto o fill local já é pintado na taxa do evento — o
    // espelho do store (atrasado) não pode sobrescrevê-lo (lisura do drag).
    if (!this.volDragging) {
      this.volFill.style.width = `${pct}%`;
    }
    const silenced = muted || pct === 0;
    this.muteIconOn.style.display = silenced ? 'none' : '';
    this.muteIconOff.style.display = silenced ? '' : 'none';
    this.muteBtn.title = muted ? 'Desmutar áudio' : 'Alternar áudio';
    this.muteBtn.setAttribute('aria-label', this.muteBtn.title);
  }

  /** Espelha o atraso/adiantamento atual de sincronização (-5000..+5000 ms, apenas em DEV). */
  public syncOffset(offsetMs: number): void {
    if (!import.meta.env.DEV || this.syncDragging || !this.syncFill || !this.syncThumb || !this.syncValueBtn) return;
    const clamped = clampFireworkSyncOffsetMs(offsetMs);
    if (clamped === this.syncOffsetMs) return;
    this.syncOffsetMs = clamped;
    const ratio =
      (clamped - MIN_FIREWORK_SYNC_OFFSET_MS) /
      (MAX_FIREWORK_SYNC_OFFSET_MS - MIN_FIREWORK_SYNC_OFFSET_MS);
    const pct = ratio * 100;
    this.syncThumb.style.left = `${pct.toFixed(3)}%`;
    if (clamped >= 0) {
      this.syncFill.style.left = '50%';
      this.syncFill.style.width = `${(pct - 50).toFixed(3)}%`;
      this.syncFill.classList.remove('playshow-bar-sync-fill-neg');
    } else {
      this.syncFill.style.left = `${pct.toFixed(3)}%`;
      this.syncFill.style.width = `${(50 - pct).toFixed(3)}%`;
      this.syncFill.classList.add('playshow-bar-sync-fill-neg');
    }
    this.syncValueBtn.textContent = formatSyncOffsetMs(clamped);
    this.syncValueBtn.classList.toggle('playshow-bar-sync-value-active', clamped !== 0);
  }

  public dispose(): void {
    window.clearTimeout(this.hideTimer);
    this.root.remove();
  }

  public containsNode(node: Node): boolean {
    return this.root.contains(node);
  }

  /** Scrubbing visual state (T007): desliga transições durante o arrasto. */
  public setScrubbing(active: boolean): void {
    this.root.classList.toggle('playshow-bar-scrubbing', active);
  }
}