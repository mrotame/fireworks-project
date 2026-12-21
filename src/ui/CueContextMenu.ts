import { COLOR_OPTIONS, FIREWORK_PRESETS } from '../engine/presets';
import { DEFAULT_CUSTOM_COLOR_HEX, generateRandomSeed, sanitizeSeed } from '../show/SeededRandom';
import { SHOW_LIMITS, ShowCue } from '../show/ShowTypes';
import { ColorPaletteId, FireworkTypeId } from '../types';

export interface CueContextMenuCallbacks {
  /** Returns false when the type switch cannot fit the available track gap */
  onChangeType(cueId: string, nextType: FireworkTypeId): boolean;
  onChangeSeed(cueId: string, nextSeed: number): void;
  onChangeColor(cueId: string, palette: ColorPaletteId, customColorHex?: string): void;
  onDuplicate(cueId: string): void;
  onDelete(cueId: string): void;
  getCue(cueId: string): ShowCue | null;
  onClose(): void;
}

export class CueContextMenu {
  private menuEl: HTMLDivElement | null = null;
  private cueId: string | null = null;
  private readonly callbacks: CueContextMenuCallbacks;
  private readonly onDocPointerDown = (e: PointerEvent): void => {
    if (this.menuEl && !this.menuEl.contains(e.target as Node)) this.close();
  };
  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  };

  constructor(callbacks: CueContextMenuCallbacks) {
    this.callbacks = callbacks;
  }

  public isOpen(): boolean {
    return this.menuEl !== null;
  }

  public getOpenCueId(): string | null {
    return this.cueId;
  }

  public open(cueId: string, clientX: number, clientY: number): void {
    this.close(false);
    const cue = this.callbacks.getCue(cueId);
    if (!cue) return;
    this.cueId = cueId;

    const menu = document.createElement('div');
    menu.className = 'cue-context-menu';
    menu.setAttribute('role', 'menu');
    menu.addEventListener('contextmenu', (e) => e.preventDefault());
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());

    const typeOptions = FIREWORK_PRESETS.map(
      (p) =>
        `<option value="${p.id}" ${p.id === cue.type ? 'selected' : ''}>${p.name}</option>`
    ).join('');

    const swatches = COLOR_OPTIONS.filter((o) => o.id !== 'custom')
      .map(
        (o) =>
          `<button type="button" class="ccm-swatch ${o.id === 'random' ? 'ccm-swatch-random' : ''} ${o.id === cue.colorPalette ? 'active' : ''}" data-color="${o.id}" style="--swatch:${o.swatchCss}" title="${o.label}" aria-label="${o.label}">${o.id === 'random' ? '?' : ''}</button>`
      )
      .join('');
    const customHex = cue.customColorHex ?? DEFAULT_CUSTOM_COLOR_HEX;

    menu.innerHTML = `
      <div class="ccm-row">
        <label class="ccm-label" for="ccm-type">Tipo</label>
        <select id="ccm-type" class="ccm-select">${typeOptions}</select>
      </div>
      <div class="ccm-row ccm-seed-row">
        <label class="ccm-label" for="ccm-seed-num">Seed</label>
        <input id="ccm-seed-range" class="ccm-range" type="range" min="${SHOW_LIMITS.MIN_SEED}" max="${SHOW_LIMITS.MAX_SEED}" step="1" value="${cue.seed}" aria-label="Seed (barra deslizante)" />
        <input id="ccm-seed-num" class="ccm-num" type="number" min="${SHOW_LIMITS.MIN_SEED}" max="${SHOW_LIMITS.MAX_SEED}" step="1" value="${cue.seed}" />
        <button id="ccm-seed-rand" class="ccm-icon-btn" type="button" title="Sortear nova seed" aria-label="Sortear nova seed">&#x21BB;</button>
      </div>
      <div class="ccm-row ccm-color-row">
        <span class="ccm-label">Cor</span>
        <div class="ccm-swatches">${swatches}
          <label class="ccm-swatch ccm-swatch-custom ${cue.colorPalette === 'custom' ? 'active' : ''}" style="--swatch:${customHex}" title="Cor livre">
            <input id="ccm-custom" class="color-picker-input" type="color" value="${customHex}" aria-label="Cor livre" />
          </label>
        </div>
      </div>
      <div class="ccm-actions">
        <button id="ccm-dup" class="tl-btn" type="button">Duplicar</button>
        <button id="ccm-del" class="tl-btn tl-btn-danger" type="button">Excluir</button>
      </div>
    `;

    document.body.appendChild(menu);
    this.menuEl = menu;
    this.position(clientX, clientY);

    const q = <T extends HTMLElement>(sel: string): T => menu.querySelector<T>(sel)!;
    const typeSel = q<HTMLSelectElement>('#ccm-type');
    const range = q<HTMLInputElement>('#ccm-seed-range');
    const num = q<HTMLInputElement>('#ccm-seed-num');

    const commitSeed = (raw: unknown): void => {
      const seed = sanitizeSeed(raw, cue.seed);
      range.value = String(seed);
      num.value = String(seed);
      this.callbacks.onChangeSeed(cueId, seed);
    };

    typeSel.addEventListener('change', () => {
      const ok = this.callbacks.onChangeType(cueId, typeSel.value as FireworkTypeId);
      if (!ok) {
        const current = this.callbacks.getCue(cueId);
        if (current) typeSel.value = current.type;
      }
    });
    range.addEventListener('input', () => commitSeed(range.value));
    num.addEventListener('change', () => commitSeed(num.value));
    q<HTMLButtonElement>('#ccm-seed-rand').addEventListener('click', () =>
      commitSeed(generateRandomSeed(Number(num.value)))
    );

    menu.querySelectorAll<HTMLButtonElement>('.ccm-swatch[data-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onChangeColor(cueId, btn.dataset.color as ColorPaletteId);
        menu.querySelectorAll('.ccm-swatch').forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
      });
    });
    const custom = q<HTMLInputElement>('#ccm-custom');
    custom.addEventListener('input', () => {
      this.callbacks.onChangeColor(cueId, 'custom', custom.value);
      menu.querySelectorAll('.ccm-swatch').forEach((s) => s.classList.remove('active'));
      custom.parentElement?.classList.add('active');
      custom.parentElement?.style.setProperty('--swatch', custom.value);
    });

    q<HTMLButtonElement>('#ccm-dup').addEventListener('click', () => {
      this.callbacks.onDuplicate(cueId);
      this.close();
    });
    q<HTMLButtonElement>('#ccm-del').addEventListener('click', () => {
      this.callbacks.onDelete(cueId);
      this.close();
    });

    window.setTimeout(() => {
      document.addEventListener('pointerdown', this.onDocPointerDown, true);
      document.addEventListener('keydown', this.onDocKeyDown, true);
    }, 0);
  }

  private position(clientX: number, clientY: number): void {
    const menu = this.menuEl;
    if (!menu) return;
    const margin = 8;
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const x = Math.max(margin, Math.min(clientX, window.innerWidth - w - margin));
    const y = Math.max(margin, Math.min(clientY, window.innerHeight - h - margin));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
  }

  public close(notify = true): void {
    document.removeEventListener('pointerdown', this.onDocPointerDown, true);
    document.removeEventListener('keydown', this.onDocKeyDown, true);
    const wasOpen = this.menuEl !== null;
    this.menuEl?.remove();
    this.menuEl = null;
    this.cueId = null;
    if (wasOpen && notify) this.callbacks.onClose();
  }
}
