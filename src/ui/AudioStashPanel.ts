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
  /** Pointer-drag from stash item to timeline (FR-009 / T017). */
  onAssetDragStart?(assetId: string, clientX: number, clientY: number): void;
  onAssetDragMove?(clientX: number, clientY: number, altKey: boolean): void;
  onAssetDragEnd?(clientX: number, clientY: number, altKey: boolean): void;
  onAssetDragCancel?(): void;
}

const STASH_MUSIC_ICON_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
  </svg>
`;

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
  private dragState: {
    assetId: string;
    assetName: string;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null = null;
  private dragGhost: HTMLDivElement | null = null;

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

    // Pointer-based drag from stash item to timeline (matches Sidebar.ts,
    // never triggers the global .fw FileDropOverlay). The floating ghost and
    // grab/grabbing cursors mirror the fireworks library UX (feature 014 /
    // FR-009 parity): hovering shows `grab`, dragging shows a ghost chip
    // following the pointer plus `grabbing` on the source row.
    window.addEventListener('pointermove', (e) => {
      const ds = this.dragState;
      if (!ds) return;
      if (!ds.dragging) {
        if (Math.hypot(e.clientX - ds.startX, e.clientY - ds.startY) < 5) return;
        ds.dragging = true;
        document.body.classList.add('audio-asset-dragging');
        this.createDragGhost(ds.assetName, e.clientX, e.clientY);
        this.callbacks.onAssetDragStart?.(ds.assetId, e.clientX, e.clientY);
      }
      if (this.dragGhost) {
        this.dragGhost.style.left = `${e.clientX}px`;
        this.dragGhost.style.top = `${e.clientY}px`;
      }
      this.callbacks.onAssetDragMove?.(e.clientX, e.clientY, e.altKey);
    });

    const endDrag = (e: PointerEvent, cancel: boolean): void => {
      const ds = this.dragState;
      if (!ds) return;
      this.dragState = null;
      if (!ds.dragging) return;
      this.cleanupDrag();
      if (cancel) {
        this.callbacks.onAssetDragCancel?.();
      } else {
        this.callbacks.onAssetDragEnd?.(e.clientX, e.clientY, e.altKey);
      }
    };
    window.addEventListener('pointerup', (e) => endDrag(e, false));
    window.addEventListener('pointercancel', (e) => endDrag(e, true));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.dragState?.dragging) {
        this.dragState = null;
        this.cleanupDrag();
        this.callbacks.onAssetDragCancel?.();
      }
    });
  }

  private createDragGhost(assetName: string, clientX: number, clientY: number): void {
    const ghost = document.createElement('div');
    ghost.className = 'fw-drag-ghost audio-drag-ghost';
    ghost.innerHTML = `
      <span class="fw-drag-ghost-icon">${STASH_MUSIC_ICON_SVG}</span>
      <span>${escapeHtml(assetName)}</span>
    `;
    ghost.style.left = `${clientX}px`;
    ghost.style.top = `${clientY}px`;
    document.body.appendChild(ghost);
    this.dragGhost = ghost;
  }

  private cleanupDrag(): void {
    document.body.classList.remove('audio-asset-dragging');
    if (this.dragGhost) {
      this.dragGhost.remove();
      this.dragGhost = null;
    }
  }

  /** Toggles panel visibility + drop acceptance with the sidebar mode swap. */
  public setActive(active: boolean): void {
    this.active = active;
    this.panelEl.classList.toggle('stash-visible', active);
    if (!active) {
      this.panelEl.classList.remove('stash-drop-active');
      // Mode swap mid-drag (e.g. layer switch): never leave a stray ghost or
      // the global `grabbing` cursor behind.
      if (this.dragState?.dragging) {
        this.dragState = null;
        this.cleanupDrag();
        this.callbacks.onAssetDragCancel?.();
      }
    }
  }

  /**
   * Rebuilds the item list; guidance shows while empty and returns when empty
   * again. Feature 016 (T017/FR-003): `pendingAssetIds` marks stash items whose
   * audio blob is absent/empty (e.g. a light `.fw` reopened without the original
   * files) — they get `.stash-item-pending` + a discreet badge and tooltip.
   * Dragging to the timeline stays ALLOWED for pending items: the block remains
   * valid and the content returns on re-import by original name (014 rules).
   */
  public render(
    project: { audioAssets?: AudioAsset[] },
    pendingAssetIds?: ReadonlySet<string>
  ): void {
    const assets = project.audioAssets ?? [];
    this.guidanceEl.hidden = assets.length > 0;
    const hint = this.panelEl.querySelector('#audio-stash-hint');
    if (hint) {
      hint.textContent =
        assets.length === 0 ? '' : `${assets.length} ${assets.length === 1 ? 'música' : 'músicas'}`;
    }

    this.listEl.innerHTML = '';
    for (const asset of assets) {
      const pending = pendingAssetIds?.has(asset.id) ?? false;
      const row = document.createElement('div');
      row.className = pending ? 'stash-item stash-item-pending' : 'stash-item';
      row.setAttribute('role', 'listitem');
      if (pending) {
        row.title =
          'Sem conteúdo — reimporte o arquivo original para restaurar o áudio';
      }
      row.innerHTML = `
        <span class="stash-item-icon" aria-hidden="true">${STASH_MUSIC_ICON_SVG}</span>
        <span class="stash-item-name" title="${escapeHtml(asset.name)}">${escapeHtml(asset.name)}</span>
        ${pending ? '<span class="stash-item-pending-badge" aria-hidden="true">!</span>' : ''}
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
      row.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !this.active) return;
        if ((e.target as HTMLElement).closest('button')) return;
        this.dragState = {
          assetId: asset.id,
          assetName: asset.name,
          startX: e.clientX,
          startY: e.clientY,
          dragging: false,
        };
      });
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