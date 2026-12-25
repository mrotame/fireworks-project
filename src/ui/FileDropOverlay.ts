export interface FileDropOverlayCallbacks {
  isDropEnabled(): boolean;
  onDropFwFile(file: File): void;
  onRejectInvalidFile(filename: string): void;
}

/**
 * 100% client-side drag-and-drop overlay allowing users to drop `.fw` show files
 * anywhere onto the PyroLab builder window. Disabled automatically during Play Show.
 */
export class FileDropOverlay {
  private readonly callbacks: FileDropOverlayCallbacks;
  private readonly overlayEl: HTMLDivElement;
  private dragDepth = 0;

  constructor(callbacks: FileDropOverlayCallbacks) {
    this.callbacks = callbacks;

    this.overlayEl = document.createElement('div');
    this.overlayEl.id = 'file-drop-overlay';
    this.overlayEl.className = 'file-drop-overlay';
    this.overlayEl.setAttribute('aria-hidden', 'true');
    this.overlayEl.innerHTML = `
      <div class="file-drop-card">
        <div class="file-drop-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
        </div>
        <div class="file-drop-title">Solte o arquivo .fw ou .fwc para abrir o show</div>
        <div class="file-drop-sub">Carregamento 100% local no navegador</div>
      </div>
    `;
    document.body.appendChild(this.overlayEl);

    this.bindEvents();
  }

  private hasFiles(dt: DataTransfer | null): boolean {
    if (!dt) return false;
    return Array.from(dt.types).includes('Files');
  }

  private show(): void {
    this.overlayEl.classList.add('visible');
    this.overlayEl.setAttribute('aria-hidden', 'false');
  }

  private hide(): void {
    this.dragDepth = 0;
    this.overlayEl.classList.remove('visible');
    this.overlayEl.setAttribute('aria-hidden', 'true');
  }

  private bindEvents(): void {
    window.addEventListener('dragenter', (e) => {
      if (!this.callbacks.isDropEnabled() || !this.hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      this.dragDepth += 1;
      this.show();
    });

    window.addEventListener('dragover', (e) => {
      if (!this.callbacks.isDropEnabled() || !this.hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
      if (!this.overlayEl.classList.contains('visible')) {
        this.show();
      }
    });

    window.addEventListener('dragleave', (e) => {
      if (!this.overlayEl.classList.contains('visible')) return;
      e.preventDefault();
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) {
        this.hide();
      }
    });

    window.addEventListener('drop', (e) => {
      if (!this.hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      const enabled = this.callbacks.isDropEnabled();
      this.hide();
      if (!enabled) return;

      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;

      const file = files[0];
      const lowerName = file.name.toLowerCase();
      // Feature 016 (FR-009): both save formats are droppable — .fw AND .fwc.
      if (!lowerName.endsWith('.fw') && !lowerName.endsWith('.fwc')) {
        this.callbacks.onRejectInvalidFile(file.name);
        return;
      }

      this.callbacks.onDropFwFile(file);
    });

    window.addEventListener('blur', () => {
      if (this.overlayEl.classList.contains('visible')) {
        this.hide();
      }
    });
  }
}
