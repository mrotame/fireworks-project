import {
  LAUNCH_DEPTH_LANDMARKS,
  LAUNCH_DEPTH_LIMITS,
  describeLaunchDepthZone,
  formatLaunchDepthCm,
  resolveProjectLaunchDepth,
  sanitizeLaunchDepthCm,
} from '../show/LaunchDepth';
import { getScenarioDefinition } from '../show/ScenarioCatalog';
import { ShowProject } from '../show/ShowTypes';

export interface SettingsModalCallbacks {
  onChangeProjectDepth(depthCm: number | null): void;
  onStartVisualProjectDepthDrag(): void;
  onClose?(): void;
}

export class SettingsModal {
  private readonly root: HTMLElement;
  private readonly callbacks: SettingsModalCallbacks;
  private currentProject: ShowProject | null = null;
  private openState = false;

  constructor(callbacks: SettingsModalCallbacks) {
    this.root = document.getElementById('settings-modal-root')!;
    this.callbacks = callbacks;

    window.addEventListener('keydown', (e) => {
      if (!this.openState) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(project: ShowProject): void {
    this.currentProject = project;
    this.openState = true;
    this.root.hidden = false;
    this.render();
    requestAnimationFrame(() => {
      const input = this.root.querySelector<HTMLInputElement>('#settings-depth-cm');
      input?.focus();
      input?.select();
    });
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.hidden = true;
    this.root.innerHTML = '';
    this.callbacks.onClose?.();
  }

  public syncProject(project: ShowProject): void {
    this.currentProject = project;
    if (this.openState) {
      this.render();
    }
  }

  private render(): void {
    const project = this.currentProject;
    if (!project) return;

    const scenario = project.settings.scenario;
    const scenarioDef = getScenarioDefinition(scenario);
    const resolved = resolveProjectLaunchDepth(project.settings);
    const zoneLabel = describeLaunchDepthZone(resolved.effectiveCm, scenario);
    const isFixed = resolved.mode === 'fixed';

    const landmarks = LAUNCH_DEPTH_LANDMARKS.filter(
      (lm) => !lm.scenarios || lm.scenarios.includes(scenario)
    );

    const statusText = isFixed
      ? `Personalizada · ${formatLaunchDepthCm(resolved.effectiveCm)} (${zoneLabel})`
      : `Padrão automático · ${formatLaunchDepthCm(resolved.effectiveCm)} (${scenarioDef.name} · ${zoneLabel})`;

    this.root.innerHTML = `
      <div class="settings-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
        <div class="settings-card">
          <div class="settings-header">
            <div>
              <h2 id="settings-modal-title" class="settings-title">Configurações do Projeto</h2>
              <p class="settings-subtitle">Cenário ativo: <strong>${scenarioDef.name}</strong></p>
            </div>
            <button id="settings-close-btn" class="settings-close-btn" type="button" aria-label="Fechar configurações" title="Fechar (Esc)">×</button>
          </div>

          <section class="settings-section">
            <div class="settings-section-head">
              <span class="settings-section-title">Profundidade de disparo padrão</span>
              <span class="depth-status-pill ${isFixed ? 'is-fixed' : 'is-auto'}">${statusText}</span>
            </div>

            <p class="settings-help">
              Define a distância da linha de disparo para todas as camadas que herdam do projeto (cada camada também pode ter sua própria profundidade na timeline).
              <br />
              <strong>Escala 1:10:</strong> cada <code>1 cm</code> equivale a <code>10 cm</code> no cenário 3D (limites: ${LAUNCH_DEPTH_LIMITS.MIN_CM} a ${LAUNCH_DEPTH_LIMITS.MAX_CM} cm).
            </p>

            <div class="depth-input-row">
              <label class="depth-num-field" for="settings-depth-cm">
                <span>Profundidade</span>
                <input
                  id="settings-depth-cm"
                  class="depth-num-input"
                  type="number"
                  min="${LAUNCH_DEPTH_LIMITS.MIN_CM}"
                  max="${LAUNCH_DEPTH_LIMITS.MAX_CM}"
                  step="${LAUNCH_DEPTH_LIMITS.STEP_CM}"
                  value="${resolved.effectiveCm}"
                />
                <span class="depth-unit">cm</span>
              </label>

              <button id="settings-depth-apply" class="tb-btn tb-btn-secondary" type="button">
                Aplicar
              </button>

              <button
                id="settings-depth-reset"
                class="tb-btn tb-btn-ghost"
                type="button"
                ${isFixed ? '' : 'disabled'}
                title="Voltar à profundidade automática recomendada para cada cenário"
              >
                Usar padrão
              </button>
            </div>

            <div class="depth-landmarks" role="group" aria-label="Referências rápidas de distância">
              ${landmarks
                .map(
                  (lm) => `
                <button
                  type="button"
                  class="depth-landmark-btn${Math.abs(resolved.effectiveCm - lm.depthCm) < 1 ? ' active' : ''}"
                  data-depth-cm="${lm.depthCm}"
                >
                  <span>${lm.label}</span>
                  <small>${lm.depthCm} cm</small>
                </button>
              `
                )
                .join('')}
            </div>

            <div class="depth-visual-cta">
              <button id="settings-visual-drag-btn" class="tb-btn tb-btn-primary depth-visual-btn" type="button">
                <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <line x1="3" y1="12" x2="7" y2="12"/>
                  <line x1="10" y1="12" x2="14" y2="12"/>
                  <line x1="17" y1="12" x2="21" y2="12"/>
                  <polyline points="12 4 9 7 15 7 12 4"/>
                  <polyline points="12 20 9 17 15 17 12 20"/>
                </svg>
                <span>Posicionar no palco (barra tracejada)</span>
              </button>
              <span class="depth-visual-hint">Oculta a interface e permite arrastar a linha <code>- - - - - - - -</code> com o mouse sobre o cenário 3D.</span>
            </div>
          </section>

          <div class="settings-footer">
            <button id="settings-done-btn" class="tb-btn tb-btn-secondary" type="button">Fechar</button>
          </div>
        </div>
      </div>
    `;

    const backdrop = this.root.querySelector<HTMLElement>('.settings-backdrop')!;
    const closeBtn = this.root.querySelector<HTMLButtonElement>('#settings-close-btn')!;
    const doneBtn = this.root.querySelector<HTMLButtonElement>('#settings-done-btn')!;
    const input = this.root.querySelector<HTMLInputElement>('#settings-depth-cm')!;
    const applyBtn = this.root.querySelector<HTMLButtonElement>('#settings-depth-apply')!;
    const resetBtn = this.root.querySelector<HTMLButtonElement>('#settings-depth-reset')!;
    const visualBtn = this.root.querySelector<HTMLButtonElement>('#settings-visual-drag-btn')!;

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) this.close();
    });
    closeBtn.addEventListener('click', () => this.close());
    doneBtn.addEventListener('click', () => this.close());

    const commitInput = (): void => {
      const parsed = Number(input.value);
      if (!Number.isFinite(parsed)) {
        input.value = String(resolved.effectiveCm);
        return;
      }
      const clamped = sanitizeLaunchDepthCm(parsed);
      input.value = String(clamped);
      this.callbacks.onChangeProjectDepth(clamped);
    };

    applyBtn.addEventListener('click', commitInput);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitInput();
      }
    });

    resetBtn.addEventListener('click', () => {
      this.callbacks.onChangeProjectDepth(null);
    });

    this.root
      .querySelectorAll<HTMLButtonElement>('.depth-landmark-btn[data-depth-cm]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.depthCm);
          if (Number.isFinite(val)) {
            this.callbacks.onChangeProjectDepth(sanitizeLaunchDepthCm(val));
          }
        });
      });

    visualBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onStartVisualProjectDepthDrag();
    });
  }
}
