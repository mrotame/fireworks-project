import { COLOR_OPTIONS, FIREWORK_PRESETS } from '../engine/presets';
import { ColorPaletteId, FireworkTypeId } from '../types';

export interface SidebarCallbacks {
  onSelectType(id: FireworkTypeId): void;
  onSelectColor(id: ColorPaletteId): void;
  onToggleMute(): boolean;
  onToggleWater(enabled: boolean): void;
}

const FIREWORK_ICONS: Record<FireworkTypeId, string> = {
  peony: `<svg viewBox="0 0 24 24" fill="currentColor">
    <circle cx="12" cy="12" r="1.4"/>
    <circle cx="12" cy="5.5" r="1.3"/><circle cx="12" cy="18.5" r="1.3"/>
    <circle cx="5.5" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>
    <circle cx="7.4" cy="7.4" r="1.2"/><circle cx="16.6" cy="7.4" r="1.2"/>
    <circle cx="7.4" cy="16.6" r="1.2"/><circle cx="16.6" cy="16.6" r="1.2"/>
  </svg>`,
  chrysanthemum: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
    <path d="M12 12V4.5M12 12v7.5M12 12H4.5M12 12h7.5"/>
    <path d="M12 12 6.8 6.8M12 12l5.2-5.2M12 12l-5.2 5.2M12 12l5.2 5.2"/>
  </svg>`,
  willow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
    <path d="M12 6c-3 0-6 3.5-6.5 11.5"/>
    <path d="M12 6c-1.5 0-3 4-3 12.5"/>
    <path d="M12 6c1.5 0 3 4 3 12.5"/>
    <path d="M12 6c3 0 6 3.5 6.5 11.5"/>
    <path d="M12 6v12"/>
  </svg>`,
  brocade: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-dasharray="1.5 2.1">
    <path d="M12 10c-4-2-7 1-7.5 8"/>
    <path d="M12 10c-2-4-4-2-4.5 9"/>
    <path d="M12 10c2-4 4-2 4.5 9"/>
    <path d="M12 10c4-2 7 1 7.5 8"/>
    <path d="M12 10V4"/>
  </svg>`,
  palm: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
    <path d="M12 20V9"/>
    <path d="M12 9c-3.5-2.5-6.5-1-8 2.5"/>
    <path d="M12 9c-2-4-4.5-4.5-6.5-3"/>
    <path d="M12 9c2-4 4.5-4.5 6.5-3"/>
    <path d="M12 9c3.5-2.5 6.5-1 8 2.5"/>
  </svg>`,
  crossette: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
    <path d="M7.5 5v5M5 7.5h5"/>
    <path d="M16.5 5v5M14 7.5h5"/>
    <path d="M7.5 14v5M5 16.5h5"/>
    <path d="M16.5 14v5M14 16.5h5"/>
  </svg>`,
  pistil: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
    <circle cx="12" cy="12" r="7.5" stroke-dasharray="2 2.4"/>
    <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>
  </svg>`,
  strobe: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 3l1 3.5L16.5 7.5 13 8.5 12 12l-1-3.5L7.5 7.5 11 6.5z"/>
    <path d="M6.5 13l.6 2 2 .6-2 .6-.6 2-.6-2-2-.6 2-.6z"/>
    <path d="M17.2 13.5l.7 2.2 2.2.7-2.2.7-.7 2.2-.7-2.2-2.2-.7 2.2-.7z"/>
  </svg>`,
  crackling: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
    <path d="M12 4v3M12 17v3M4 12h3M17 12h3"/>
    <path d="M6.5 6.5l2 2M15.5 15.5l2 2M17.5 6.5l-2 2M8.5 15.5l-2 2"/>
    <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>
  </svg>`,
  kamuro: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
    <path d="M12 5c-5 0-8 4-8 14"/>
    <path d="M12 5c-3 0-5 4-5 14"/>
    <path d="M12 5c-1 0-1.8 4-1.8 14"/>
    <path d="M12 5c1 0 1.8 4 1.8 14"/>
    <path d="M12 5c3 0 5 4 5 14"/>
    <path d="M12 5c5 0 8 4 8 14"/>
  </svg>`,
  'falling-leaves': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 5c2 3-2 6 0 11M12 4c2.5 3.5-2.5 7 0 14M16 6c2 3-2 6 0 11"/></svg>`,
  ring: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="7.2" stroke-dasharray="2.4 2.2"/></svg>`,
  heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 19s-6.8-4.4-6.8-9.2A3.9 3.9 0 0 1 12 7.2a3.9 3.9 0 0 1 6.8 2.6C18.8 14.6 12 19 12 19z"/></svg>`,
  saturn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="4"/><ellipse cx="12" cy="12" rx="9" ry="3.2" transform="rotate(-18 12 12)"/></svg>`,
  multibreak: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="12" cy="7.5" r="3.2" stroke-dasharray="1.8 1.8"/><path d="M12 11v3" stroke-dasharray="1 1.6"/><circle cx="12" cy="17" r="3.6" stroke-dasharray="1.8 1.8"/></svg>`,
  timerain: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="1.4 2.2"><path d="M12 6c-3 2-5.5 5-6 11M12 6v12M12 6c3 2 5.5 5 6 11"/></svg>`,
  mine: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 19h12M12 19L7 6M12 19V5M12 19l5-13"/></svg>`,
};

export class Sidebar {
  private selectedType: FireworkTypeId = 'chrysanthemum';
  private selectedColor: ColorPaletteId = 'authentic';
  private waterEnabled = false;

  private readonly sidebarEl: HTMLElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly waterBtn: HTMLButtonElement;
  private readonly listEl: HTMLElement;
  private readonly paletteEl: HTMLElement;
  private readonly colorCaptionLabel: HTMLElement;
  private readonly colorCaptionChem: HTMLElement;

  private readonly typeButtons = new Map<FireworkTypeId, HTMLButtonElement>();
  private readonly colorButtons = new Map<ColorPaletteId, HTMLButtonElement>();
  private readonly callbacks: SidebarCallbacks;

  constructor(callbacks: SidebarCallbacks) {
    this.callbacks = callbacks;

    this.sidebarEl = document.getElementById('sidebar')!;
    this.toggleBtn = document.getElementById('sidebar-toggle') as HTMLButtonElement;
    this.muteBtn = document.getElementById('mute-btn') as HTMLButtonElement;
    this.waterBtn = document.getElementById('water-toggle') as HTMLButtonElement;
    this.listEl = document.getElementById('firework-list')!;
    this.paletteEl = document.getElementById('color-palette')!;

    this.colorCaptionLabel = document.createElement('strong');
    this.colorCaptionChem = document.createElement('span');

    this.renderFireworkList();
    this.renderColorPalette();
    this.bindEvents();
    this.selectType(this.selectedType);
    this.selectColor(this.selectedColor);
  }

  public getSelectedType(): FireworkTypeId {
    return this.selectedType;
  }

  public getSelectedColor(): ColorPaletteId {
    return this.selectedColor;
  }

  private renderFireworkList(): void {
    this.listEl.innerHTML = '';
    for (const preset of FIREWORK_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fw-btn';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.style.setProperty('--fw-accent', preset.accentHex);

      btn.innerHTML = `
        <span class="fw-icon" aria-hidden="true">${FIREWORK_ICONS[preset.id]}</span>
        <span class="fw-meta">
          <span class="fw-name-row">
            <span class="fw-name">${preset.name}</span>
          </span>
          <span class="fw-desc">${preset.tagline}</span>
        </span>
        <span class="fw-key">${preset.shortcut}</span>
      `;

      btn.addEventListener('click', () => {
        this.selectType(preset.id);
      });

      this.listEl.appendChild(btn);
      this.typeButtons.set(preset.id, btn);
    }
  }

  private renderColorPalette(): void {
    this.paletteEl.innerHTML = '';
    for (const opt of COLOR_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-swatch';
      btn.title = `${opt.label} — ${opt.chemical}`;
      btn.setAttribute('aria-label', `${opt.label} (${opt.chemical})`);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.style.setProperty('--swatch', opt.swatchCss);

      btn.addEventListener('click', () => {
        this.selectColor(opt.id);
      });

      this.paletteEl.appendChild(btn);
      this.colorButtons.set(opt.id, btn);
    }

    const caption = document.createElement('div');
    caption.className = 'color-caption';
    caption.appendChild(this.colorCaptionLabel);
    caption.appendChild(this.colorCaptionChem);
    this.paletteEl.appendChild(caption);
  }

  private bindEvents(): void {
    this.toggleBtn.addEventListener('click', () => {
      this.toggleCollapsed();
    });

    this.muteBtn.addEventListener('click', () => {
      const isMuted = this.callbacks.onToggleMute();
      this.updateMuteUi(isMuted);
    });

    this.waterBtn.addEventListener('click', () => {
      this.waterEnabled = !this.waterEnabled;
      this.waterBtn.classList.toggle('active', this.waterEnabled);
      this.waterBtn.setAttribute('aria-pressed', this.waterEnabled ? 'true' : 'false');
      this.callbacks.onToggleWater(this.waterEnabled);
    });

    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        this.toggleCollapsed();
        return;
      }

      if (e.key === 'm' || e.key === 'M') {
        const isMuted = this.callbacks.onToggleMute();
        this.updateMuteUi(isMuted);
        return;
      }

      const preset = FIREWORK_PRESETS.find(
        (p) => p.shortcut.toLowerCase() === e.key.toLowerCase()
      );
      if (preset) {
        this.selectType(preset.id);
      }
    });
  }

  public selectType(id: FireworkTypeId): void {
    this.selectedType = id;
    for (const [key, btn] of this.typeButtons.entries()) {
      const active = key === id;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    this.callbacks.onSelectType(id);
  }

  public selectColor(id: ColorPaletteId): void {
    this.selectedColor = id;
    for (const [key, btn] of this.colorButtons.entries()) {
      const active = key === id;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }

    const opt = COLOR_OPTIONS.find((c) => c.id === id);
    if (opt) {
      this.colorCaptionLabel.textContent = opt.label;
      this.colorCaptionChem.textContent = opt.chemical;
    }

    this.callbacks.onSelectColor(id);
  }

  private updateMuteUi(isMuted: boolean): void {
    this.muteBtn.classList.toggle('muted', isMuted);
    this.muteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
  }

  private toggleCollapsed(): void {
    const collapsed = this.sidebarEl.classList.toggle('collapsed');
    this.toggleBtn.classList.toggle('collapsed', collapsed);
  }
}
