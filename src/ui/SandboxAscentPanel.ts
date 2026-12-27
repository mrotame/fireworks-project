/**
 * Feature 023 (T011) — Modo Teste session-only ascent toggles (FR-007).
 *
 * Two independent session toggles (visual hiding / launch-audio muting) that NEVER
 * touch the show, the store or undo: sandbox launches always start visible+audible
 * regardless of project settings and layer/cue overrides. The panel self-injects
 * its button + popover into `#sandbox-controls` so no index.html change is needed.
 */

export interface SandboxAscentState {
  hideVisuals: boolean;
  muteAudio: boolean;
}

export function createDefaultSandboxAscent(): SandboxAscentState {
  // FR-007: sempre iniciar visível + áudio ligado no Modo Teste.
  return { hideVisuals: false, muteAudio: false };
}

const ROCKET_SVG = `<svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2c3 2.5 4.5 6 4.5 10L12 16l-4.5-4C7.5 8 9 4.5 12 2z"/><path d="M8.5 14.5 6 21l4.5-2.5"/><path d="m15.5 14.5 2.5 6.5-4.5-2.5"/><circle cx="12" cy="9" r="1.6"/></svg>`;

export class SandboxAscentPanel {
  private state: SandboxAscentState = createDefaultSandboxAscent();
  private readonly onChange: (state: SandboxAscentState) => void;
  private btn: HTMLButtonElement | null = null;
  private popover: HTMLDivElement | null = null;
  private visualInput: HTMLInputElement | null = null;
  private audioInput: HTMLInputElement | null = null;
  private isOpen = false;

  private readonly onDocPointerDown = (e: PointerEvent): void => {
    if (!this.isOpen) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (
      this.popover?.contains(target) ||
      this.btn?.contains(target)
    ) {
      return;
    }
    this.close();
  };

  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      this.close();
    }
  };

  constructor(containerSelector: string, onChange: (state: SandboxAscentState) => void) {
    this.onChange = onChange;
    const container = document.querySelector<HTMLElement>(containerSelector);
    if (!container) return;
    this.build(container);
    document.addEventListener('pointerdown', this.onDocPointerDown);
    document.addEventListener('keydown', this.onDocKeyDown, true);
  }

  public getState(): SandboxAscentState {
    return { ...this.state };
  }

  /** Reset to FR-007 defaults (called on every sandbox entry). */
  public resetToDefaults(): void {
    this.state = createDefaultSandboxAscent();
    this.syncInputs();
    this.close();
    this.onChange(this.getState());
  }

  public toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  public open(): void {
    if (!this.popover) return;
    this.isOpen = true;
    this.popover.hidden = false;
    this.btn?.classList.add('active');
    this.btn?.setAttribute('aria-expanded', 'true');
  }

  public close(): void {
    if (!this.popover) return;
    this.isOpen = false;
    this.popover.hidden = true;
    this.btn?.classList.remove('active');
    this.btn?.setAttribute('aria-expanded', 'false');
  }

  private build(container: HTMLElement): void {
    const btn = document.createElement('button');
    btn.id = 'sandbox-ascent-btn';
    btn.type = 'button';
    btn.className = 'sandbox-pill-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.title = 'Esconder/silenciar a subida dos fogos no Modo Teste (apenas esta sessão)';
    btn.innerHTML = `${ROCKET_SVG}<span>Subida</span>`;
    btn.addEventListener('click', () => this.toggle());

    const pop = document.createElement('div');
    pop.id = 'sandbox-ascent-popover';
    pop.className = 'sandbox-visual-popover';
    pop.hidden = true;
    pop.setAttribute('role', 'group');
    pop.setAttribute('aria-label', 'Opções de subida do Modo Teste');
    pop.innerHTML = `
      <div class="settings-check-row">
        <label><input type="checkbox" data-role="visual" /> Esconder subida (visual)</label>
      </div>
      <div class="settings-check-row">
        <label><input type="checkbox" data-role="audio" /> Silenciar áudio de subida</label>
      </div>
    `;
    this.visualInput = pop.querySelector(
      'input[data-role="visual"]'
    ) as HTMLInputElement | null;
    this.audioInput = pop.querySelector('input[data-role="audio"]') as HTMLInputElement | null;
    const apply = (): void => {
      if (!this.visualInput || !this.audioInput) return;
      this.state.hideVisuals = this.visualInput.checked;
      this.state.muteAudio = this.audioInput.checked;
      this.onChange(this.getState());
    };
    this.visualInput?.addEventListener('change', apply);
    this.audioInput?.addEventListener('change', apply);

    // Insert BEFORE the "Voltar ao Planejador" button to keep it last.
    const returnBtn = container.querySelector('.sandbox-return-btn');
    if (returnBtn) {
      container.insertBefore(pop, returnBtn);
      container.insertBefore(btn, returnBtn);
    } else {
      container.appendChild(btn);
      container.appendChild(pop);
    }
    this.btn = btn;
    this.popover = pop;
    this.syncInputs();
  }

  private syncInputs(): void {
    if (this.visualInput) this.visualInput.checked = this.state.hideVisuals;
    if (this.audioInput) this.audioInput.checked = this.state.muteAudio;
  }
}