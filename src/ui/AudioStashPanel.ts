// Feature 014 / T011 — Audio stash panel (FR-003..FR-007, FR-014, FR-017).
// Dark minimalist panel occupying the sidebar container while the active layer
// is `kind === 'audio'`; the fireworks library hides in that mode. Owns ONLY
// presentation + raw File collection: detection/decode/store mutations and the
// Substituir/cópia prompt are orchestrated by main.ts (T012). Drop handling is
// scoped to this element (FR-005): events stop propagation so the global
// .fw FileDropOverlay never sees audio drops (contracts §5).
import { AudioAsset } from '../show/ShowTypes';
import { AUDIO_ACCEPT_ATTRIBUTE } from '../show/AudioStash';

export interface AudioStashPanelCallbacks {
  /** Raw files from drop or "Abrir arquivos…" — same validation pipeline (FR-007). */
  onFilesPicked(files: File[]): void;
  /** Per-item delete action (FR-014); main.ts owns undo capture + Desfazer toast. */
  onDeleteAsset(assetId: string): void;
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export class AudioStashPanel {
  private readonly panelEl: HTMLElement;
  private readonly guidanceEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly fileInputEl: HTMLInputElement;
  private readonly callbacks: AudioStashPanelCallbacks;
  private active = false;

  constructor(container: HTMLElement, callbacks: AudioStashPanelCallbacks) {
    this.callbacks = callbacks;

    this.panelEl = document.createElement('section');
    this.panelEl.className = 'section section-audio-stash';
    this.panelEl.id = 'audio-stash-panel';
    this.panelEl.setAttribute('aria-label', 'Stash de músicas');
    this.panelEl.innerHTML = `
      <div class="section-title">
        <span>Musicas do Stash</span>
        <span class="section-hint" id="audio-stash-hint"></span>
      </div>
      <p class="stash-guidance" id="stash-guidance">
        Arraste arquivos de áudio (MP3, WAV, OGG, M4A/AAC ou FLAC) para cá — ou
        clique em "Abrir arquivos…" para importar músicas ao stash compartilhado.
      </p>
      <button class="stash-open-btn" id="stash-open-btn" type="button">
        Abrir arquivos…
      </button>
      <div class="stash-list" id="stash-list" role="list"></div>
    `;

    this.guidanceEl = this.panelEl.querySelector('#stash-guidance')!;
    this.listEl = this.panelEl.querySelector('#stash-list')!;
    this.fileInputEl = document.createElement('input');
    this.fileInputEl.type = 'file';
    this.fileInputEl.multiple = true;
    this.fileInputEl.accept = AUDIO_ACCEPT_ATTRIBUTE;
    this.fileInputEl.hidden = true;
    this.panelEl.appendChild(this.fileInputEl);

    container.appendChild(this.panelEl);

    this.panelEl
      .querySelector('#stash-open-btn')!
      .addEventListener('click', () => this.fileInputEl.click());
    this.fileInputEl.addEventListener('change', () => {
      const files = Array.from(this.fileInputEl.files ?? []);
      this.fileInputEl.value = ''; // Same file twice still fires change.
      if (files.length > 0) this.callbacks.onFilesPicked(files);
    });

    // Drop zone: ONLY while active (audio-layer mode) and ONLY over the panel.
    // stopPropagation keeps the global .fw overlay untouched (contracts §5).
    const isFileDrag = (e: DragEvent): boolean =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    this.panelEl.addEventListener('dragenter', (e) => {
      if (!this.active || !isFileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.panelEl.classList.add('stash-drop-active');
    });
    this.panelEl.addEventListener('dragover', (e) => {
      if (!this.active || !isFileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      this.panelEl.classList.add('stash-drop-active');
    });
    this.panelEl.addEventListener('dragleave', (e) => {
      e.stopPropagation();
      if (!this.panelEl.contains(e.relatedTarget as Node | null)) {
        this.panelEl.classList.remove('stash-drop-active');
      }
    });
    this.panelEl.addEventListener('drop', (e) => {
      this.panelEl.classList.remove('stash-drop-active');
      if (!this.active || !isFileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) this.callbacks.onFilesPicked(files);
    });
  }

  /** Toggles panel visibility + drop acceptance with the sidebar mode swap. */
  public setActive(active: boolean): void {
    this.active = active;
    this.panelEl.classList.toggle('stash-visible', active);
    if (!active) this.panelEl.classList.remove('stash-drop-active');
  }

  /** Rebuilds the item list; guidance shows while empty and returns when empty again. */
  public render(project: { audioAssets?: AudioAsset[] }): void {
    const assets = project.audioAssets ?? [];
    this.guidanceEl.hidden = assets.length > 0;
    const hint = this.panelEl.querySelector('#audio-stash-hint');
    if (hint) {
      hint.textContent =
        assets.length === 0 ? '' : `${assets.length} ${assets.length === 1 ? 'música' : 'músicas'}`;
    }

    this.listEl.innerHTML = '';
    for (const asset of assets) {
      const row = document.createElement('div');
      row.className = 'stash-item';
      row.setAttribute('role', 'listitem');
      row.innerHTML = `
        <span class="stash-item-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
          </svg>
        </span>
        <span class="stash-item-name" title="${escapeHtml(asset.name)}">${escapeHtml(asset.name)}</span>
        <span class="stash-item-dur">${formatDuration(asset.durationSec)}</span>
      `;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'stash-item-remove';
      removeBtn.title = 'Remover do stash';
      removeBtn.setAttribute('aria-label', `Remover "${asset.name}" do stash`);
      removeBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      `;
      removeBtn.addEventListener('click', () => this.callbacks.onDeleteAsset(asset.id));
      row.appendChild(removeBtn);
      this.listEl.appendChild(row);
    }
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}