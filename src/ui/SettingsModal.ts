import {
  LAUNCH_DEPTH_LANDMARKS,
  LAUNCH_DEPTH_LIMITS,
  describeLaunchDepthZone,
  formatLaunchDepthCm,
  resolveLayerLaunchDepth,
  resolveProjectLaunchDepth,
  sanitizeLaunchDepthCm,
} from '../show/LaunchDepth';
import {
  resolveLayerBurstDepth,
  resolveProjectBurstDepth,
} from '../show/BurstDepth';
import { getScenarioDefinition } from '../show/ScenarioCatalog';
import {
  SHOW_LIMITS,
  ShowProject,
  VisualGradeSettings,
  sanitizeShowOffsetSec,
  sanitizeVisualGrade,
} from '../show/ShowTypes';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type SettingsModalTarget =
  | { kind: 'project' }
  | { kind: 'layer'; layerId: string };

export interface SettingsModalCallbacks {
  onChangeProjectDepth(depthCm: number | null): void;
  onStartVisualProjectDepthDrag(): void;
  /** Feature 015 (T011): project burst (detonation) depth; null ⇒ automatic (= launch plane). */
  onChangeProjectBurstDepth(depthCm: number | null): void;
  /** Feature 015 (T011): starts the visual drag session targeting { kind:'project', plane:'burst' }. */
  onStartVisualProjectBurstDrag(): void;
  /** Per-layer launch depth (start plane); null ⇒ inherit from project. */
  onChangeLayerDepth(layerId: string, depthCm: number | null): void;
  /** Starts visual drag session targeting { kind:'layer', plane:'launch' }. */
  onStartVisualLayerDepthDrag(layerId: string): void;
  /** Per-layer burst depth (detonation plane); null ⇒ inherit from project. */
  onChangeLayerBurstDepth(layerId: string, depthCm: number | null): void;
  /** Starts visual drag session targeting { kind:'layer', plane:'burst' }. */
  onStartVisualLayerBurstDrag(layerId: string): void;
  /** Feature 019 (T009): toggle the project ascent-visual suppression option. */
  onChangeHideAscentVisuals?(enabled: boolean): void;
  /** Feature 019 (T009): toggle the project ascent-audio muting option. */
  onChangeMuteLaunchAudio?(enabled: boolean): void;
  /** Toggle the project explosion-audio muting option (burst/salute/mine/crossette/crackle). */
  onChangeMuteBurstAudio?(enabled: boolean): void;
  /** Project show start offset in seconds (negative = delay, positive = advance, null/0 = reset). */
  onChangeShowOffsetSec?(offsetSec: number | null): void;
  /** Runtime soft-max stacking gain [0..1] for combined firework illumination on beach/water. */
  getLightStackGain?(): number;
  onChangeLightStackGain?(gain: number): void;
  /** Project visual grade (brightness/contrast/saturation) — live preview + commit on release. */
  onPreviewVisualGrade?(rocket: VisualGradeSettings, firework: VisualGradeSettings): void;
  onChangeVisualGrade?(rocket: VisualGradeSettings, firework: VisualGradeSettings): void;
  /** Feature 023 (T012): per-layer ascent visual override; null ⇒ herdar do projeto. */
  onChangeLayerAscentVisuals?(layerId: string, value: boolean | null): void;
  /** Feature 023 (T012): per-layer ascent audio override; null ⇒ herdar do projeto. */
  onChangeLayerMuteLaunchAudio?(layerId: string, value: boolean | null): void;
  onClose?(): void;
}

export class SettingsModal {
  private readonly root: HTMLElement;
  private readonly callbacks: SettingsModalCallbacks;
  private currentProject: ShowProject | null = null;
  private target: SettingsModalTarget = { kind: 'project' };
  private openState = false;
  /** Feature 022 / T007: fingerprint of the last rendered display state (skip redundant rebuilds). */
  private lastDisplayKey: string | null = null;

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
    this.target = { kind: 'project' };
    this.openState = true;
    this.root.hidden = false;
    this.render();
    this.lastDisplayKey = this.displayKey(project);
    requestAnimationFrame(() => {
      const input = this.root.querySelector<HTMLInputElement>('#settings-depth-cm');
      input?.focus();
      input?.select();
    });
  }

  public openLayer(project: ShowProject, layerId: string): void {
    const layer = project.layers.find((l) => l.id === layerId);
    if (!layer || layer.kind === 'audio') return;
    this.currentProject = project;
    this.target = { kind: 'layer', layerId };
    this.openState = true;
    this.root.hidden = false;
    this.render();
    this.lastDisplayKey = this.displayKey(project);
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
    if (!this.openState) return; // Closed modal: nothing to rebuild (feature 022 / T007).
    if (this.target.kind === 'layer') {
      const layerId = this.target.layerId;
      const layer = project.layers.find((l) => l.id === layerId);
      if (!layer || layer.kind === 'audio') {
        this.close();
        return;
      }
    }
    // Feature 022 / T007: skip the innerHTML rebuild when nothing the modal
    // displays changed (selection/playhead/zoom emits must not re-render).
    const key = this.displayKey(project);
    if (key === this.lastDisplayKey) return;
    this.lastDisplayKey = key;
    this.render();
  }

  /** Serialized fingerprint of every value renderModal reads from the project. */
  private displayKey(project: ShowProject): string {
    const s = project.settings;
    const target = this.target;
    const layer =
      target.kind === 'layer'
        ? project.layers.find((l) => l.id === target.layerId) ?? null
        : null;
    return JSON.stringify({
      t: this.target,
      s: [
        s.scenario,
        s.camera ?? null,
        s.waterEnabled,
        s.loopShow,
        s.muted,
        s.volumePct ?? 100,
        s.lightStackPct ?? SHOW_LIMITS.DEFAULT_LIGHT_STACK_PCT,
        s.rocketGrade ?? null,
        s.fireworkGrade ?? null,
        s.launchDepthCm ?? null,
        s.burstDepthCm ?? null,
        s.hideAscentVisuals ?? false,
        s.muteLaunchAudio ?? false,
        s.muteBurstAudio ?? false,
        s.showOffsetSec ?? 0,
      ],
      l: layer
        ? [
            layer.id,
            layer.name,
            layer.kind ?? 'fireworks',
            layer.launchDepthCm ?? null,
            layer.burstDepthCm ?? null,
            layer.hideAscentVisuals ?? null,
            layer.muteLaunchAudio ?? null,
          ]
        : null,
    });
  }

  private render(): void {
    const project = this.currentProject;
    if (!project) return;

    if (this.target.kind === 'layer') {
      const layerId = this.target.layerId;
      const layer = project.layers.find((l) => l.id === layerId);
      if (!layer || layer.kind === 'audio') {
        this.close();
        return;
      }
      this.renderModal(project, layer);
      return;
    }

    this.renderModal(project, null);
  }

  private renderModal(
    project: ShowProject,
    layer: ShowProject['layers'][number] | null
  ): void {
    const isLayer = layer !== null;
    const scenario = project.settings.scenario;
    const scenarioDef = getScenarioDefinition(scenario);

    const layerLaunch = layer ? resolveLayerLaunchDepth(project, layer) : null;
    const projectLaunch = layer ? null : resolveProjectLaunchDepth(project.settings);
    const launchEffectiveCm = layerLaunch
      ? layerLaunch.effectiveCm
      : projectLaunch!.effectiveCm;
    const zoneLabel = describeLaunchDepthZone(launchEffectiveCm, scenario);
    const isFixed = layerLaunch
      ? layerLaunch.mode === 'fixed'
      : projectLaunch!.mode === 'fixed';

    // Feature 015 (T011): burst depth cascade — auto means "detonates on the
    // effective launch plane", preserving the legacy behavior exactly.
    const layerBurst = layer ? resolveLayerBurstDepth(project, layer) : null;
    const projectBurst = layer ? null : resolveProjectBurstDepth(project.settings);
    const burstIsFixed = layerBurst
      ? layerBurst.source === 'layer'
      : projectBurst!.mode === 'fixed';
    const burstDisplayCm = layerBurst
      ? layerBurst.effectiveCm
      : (projectBurst!.effectiveCm ?? launchEffectiveCm);
    const burstZoneLabel = describeLaunchDepthZone(burstDisplayCm, scenario);
    const burstStatusText = burstIsFixed
      ? `Personalizada · ${formatLaunchDepthCm(burstDisplayCm)} (${burstZoneLabel})`
      : layerBurst?.source === 'project'
        ? `Herdando do projeto · ${formatLaunchDepthCm(burstDisplayCm)} (${burstZoneLabel})`
        : `Automática · no plano de partida · ${formatLaunchDepthCm(burstDisplayCm)}`;

    const landmarks = LAUNCH_DEPTH_LANDMARKS.filter(
      (lm) => !lm.scenarios || lm.scenarios.includes(scenario)
    );

    const statusText = isFixed
      ? `Personalizada · ${formatLaunchDepthCm(launchEffectiveCm)} (${zoneLabel})`
      : layerLaunch?.source === 'project'
        ? `Herdando do projeto · ${formatLaunchDepthCm(launchEffectiveCm)} (${zoneLabel})`
        : `Padrão automático · ${formatLaunchDepthCm(launchEffectiveCm)} (${scenarioDef.name} · ${zoneLabel})`;
    const resolved = { effectiveCm: launchEffectiveCm };

    const titleText = isLayer
      ? 'Configurações da Camada'
      : 'Configurações do Projeto';

    // The store sync (syncProject → render) rebuilds this modal's innerHTML on
    // every change. Preserve the scroll position and focused element across the
    // rebuild, otherwise the card snaps back to the top after each click.
    const prevCard = this.root.querySelector<HTMLElement>('.settings-card');
    const prevScrollTop = prevCard ? prevCard.scrollTop : 0;
    const activeEl = document.activeElement as HTMLElement | null;
    const focusedId =
      activeEl && this.root.contains(activeEl) && activeEl.id
        ? activeEl.id
        : '';

    const subtitleHtml = isLayer
      ? `Camada: <strong>${escapeHtml(layer.name)}</strong> · Cenário ativo: <strong>${scenarioDef.name}</strong>`
      : `Cenário ativo: <strong>${scenarioDef.name}</strong>`;
    const launchSectionTitle = isLayer
      ? 'Profundidade de disparo (ponto de partida)'
      : 'Profundidade de disparo padrão';
    const launchHelpHtml = isLayer
      ? `Define a distância da linha de partida <strong>desta camada</strong> (sobrescreve o padrão do projeto quando definida).
              <br />
              <strong>Escala 1:10:</strong> cada <code>1 cm</code> equivale a <code>10 cm</code> no cenário 3D (limites: ${LAUNCH_DEPTH_LIMITS.MIN_CM} a ${LAUNCH_DEPTH_LIMITS.MAX_CM} cm).`
      : `Define a distância da linha de disparo para todas as camadas que herdam do projeto (cada camada também pode ter sua própria profundidade no menu da camada ou na timeline).
              <br />
              <strong>Escala 1:10:</strong> cada <code>1 cm</code> equivale a <code>10 cm</code> no cenário 3D (limites: ${LAUNCH_DEPTH_LIMITS.MIN_CM} a ${LAUNCH_DEPTH_LIMITS.MAX_CM} cm).`;
    const burstHelpHtml = isLayer
      ? `Define onde os fogos <strong>desta camada</strong> detonam, separada do ponto de partida (sobrescreve o padrão do projeto quando definida).
              <br />
              No modo automático, a detonação acontece no plano de partida efetivo da camada.
              <br />
              <strong>Escala 1:10:</strong> cada <code>1 cm</code> equivale a <code>10 cm</code> no cenário 3D (limites: ${LAUNCH_DEPTH_LIMITS.MIN_CM} a ${LAUNCH_DEPTH_LIMITS.MAX_CM} cm).`
      : `Define onde os fogos detonam, separada da linha de disparo (cada camada também pode ter sua própria explosão no menu da camada ou na timeline).
              <br />
              No modo automático, a detonação acontece no plano de partida efetivo — comportamento clássico preservado.
              <br />
              <strong>Escala 1:10:</strong> cada <code>1 cm</code> equivale a <code>10 cm</code> no cenário 3D (limites: ${LAUNCH_DEPTH_LIMITS.MIN_CM} a ${LAUNCH_DEPTH_LIMITS.MAX_CM} cm).`;
    const resetLabel = isLayer ? 'Herdar do projeto' : 'Usar padrão';
    const launchResetTitle = isLayer
      ? 'Voltar a herdar a profundidade de disparo do projeto'
      : 'Voltar à profundidade automática recomendada para cada cenário';
    const burstResetTitle = isLayer
      ? 'Voltar a herdar a profundidade de explosão do projeto'
      : 'Voltar ao modo automático (detonação no plano de partida)';

    this.root.innerHTML = `
      <div class="settings-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
        <div class="settings-card">
          <div class="settings-header">
            <div>
              <h2 id="settings-modal-title" class="settings-title">${titleText}</h2>
              <p class="settings-subtitle">${subtitleHtml}</p>
            </div>
            <button id="settings-close-btn" class="settings-close-btn" type="button" aria-label="Fechar configurações" title="Fechar (Esc)">×</button>
          </div>

          <section class="settings-section">
            <div class="settings-section-head">
              <span class="settings-section-title">${launchSectionTitle}</span>
              <span class="depth-status-pill ${isFixed ? 'is-fixed' : 'is-auto'}">${statusText}</span>
            </div>

            <p class="settings-help">${launchHelpHtml}</p>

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
                title="${launchResetTitle}"
              >
                ${resetLabel}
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

          <section class="settings-section">
            <div class="settings-section-head">
              <span class="settings-section-title">Profundidade de explosão</span>
              <span class="depth-status-pill ${burstIsFixed ? 'is-fixed' : 'is-auto'}">${burstStatusText}</span>
            </div>

            <p class="settings-help">${burstHelpHtml}</p>

            <div class="depth-input-row">
              <label class="depth-num-field" for="settings-burst-depth-cm">
                <span>Explosão</span>
                <input
                  id="settings-burst-depth-cm"
                  class="depth-num-input"
                  type="number"
                  min="${LAUNCH_DEPTH_LIMITS.MIN_CM}"
                  max="${LAUNCH_DEPTH_LIMITS.MAX_CM}"
                  step="${LAUNCH_DEPTH_LIMITS.STEP_CM}"
                  value="${burstDisplayCm}"
                />
                <span class="depth-unit">cm</span>
              </label>

              <button id="settings-burst-depth-apply" class="tb-btn tb-btn-secondary" type="button">
                Aplicar
              </button>

              <button
                id="settings-burst-depth-reset"
                class="tb-btn tb-btn-ghost"
                type="button"
                ${burstIsFixed ? '' : 'disabled'}
                title="${burstResetTitle}"
              >
                ${resetLabel}
              </button>
            </div>

            <div class="depth-landmarks" role="group" aria-label="Referências rápidas de distância de explosão">
              ${landmarks
                .map(
                  (lm) => `
                <button
                  type="button"
                  class="depth-landmark-btn${Math.abs(burstDisplayCm - lm.depthCm) < 1 ? ' active' : ''}"
                  data-burst-depth-cm="${lm.depthCm}"
                >
                  <span>${lm.label}</span>
                  <small>${lm.depthCm} cm</small>
                </button>
              `
                )
                .join('')}
            </div>

            <div class="depth-visual-cta">
              <button id="settings-burst-visual-drag-btn" class="tb-btn tb-btn-primary depth-visual-btn" type="button">
                <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <line x1="3" y1="12" x2="7" y2="12"/>
                  <line x1="10" y1="12" x2="14" y2="12"/>
                  <line x1="17" y1="12" x2="21" y2="12"/>
                  <polyline points="12 4 9 7 15 7 12 4"/>
                  <polyline points="12 20 9 17 15 17 12 20"/>
                </svg>
                <span>Arrastar no palco (barra tracejada)</span>
              </button>
              <span class="depth-visual-hint">Posiciona o plano de explosão no ar com a mesma barra <code>- - - - - - - -</code>.</span>
            </div>
          </section>

          <div class="settings-footer">
            <button id="settings-done-btn" class="tb-btn tb-btn-secondary" type="button">Fechar</button>
          </div>
        </div>
      </div>
    `;

    // Feature 019 (T009): project-level ascent presentation options — ONLY in the
    // project block (they are ShowSettings fields, never per-layer).
    if (!isLayer) {
      const currentOffset = sanitizeShowOffsetSec(project.settings.showOffsetSec ?? 0);
      const offsetStatusText =
        currentOffset === 0
          ? 'Sem offset · 0 s'
          : currentOffset < 0
            ? `Atraso · ${Math.abs(currentOffset).toFixed(3).replace(/\.?0+$/, '').replace('.', ',')} s`
            : `Adiantar · ${currentOffset.toFixed(3).replace(/\.?0+$/, '').replace('.', ',')} s`;
      const offsetSection = document.createElement('section');
      offsetSection.className = 'settings-section';
      offsetSection.innerHTML = `
        <div class="settings-section-head">
          <span class="settings-section-title">Show offset</span>
          <span class="depth-status-pill ${currentOffset !== 0 ? 'is-fixed' : 'is-auto'}">${offsetStatusText}</span>
        </div>
        <p class="settings-help">
          Adiciona um tempo de espera antes do show começar ou adianta o início para pular esperas desnecessárias no <strong>Play Show</strong>.
          <br />
          Use segundos com milissegundos decimais: <code>-20</code> atrasa 20 s, <code>-20.5</code> atrasa 20 s e 500 ms, <code>20</code> adianta 20 s.
        </p>
        <div class="depth-input-row">
          <label class="depth-num-field" for="settings-show-offset-sec">
            <span>Offset</span>
            <input
              id="settings-show-offset-sec"
              class="depth-num-input"
              type="number"
              min="${SHOW_LIMITS.MIN_SHOW_OFFSET_SEC}"
              max="${SHOW_LIMITS.MAX_SHOW_OFFSET_SEC}"
              step="0.001"
              value="${currentOffset}"
            />
            <span class="depth-unit">s</span>
          </label>
          <button id="settings-show-offset-apply" class="tb-btn tb-btn-secondary" type="button">
            Aplicar
          </button>
          <button
            id="settings-show-offset-reset"
            class="tb-btn tb-btn-ghost"
            type="button"
            ${currentOffset !== 0 ? '' : 'disabled'}
            title="Voltar para 0 s (sem atraso ou adiantamento)"
          >
            Zerar
          </button>
        </div>
      `;
      const footer = this.root.querySelector<HTMLElement>('.settings-footer')!;
      this.root.querySelector('.settings-card')!.insertBefore(offsetSection, footer);
      const offsetInput = offsetSection.querySelector<HTMLInputElement>(
        '#settings-show-offset-sec'
      )!;
      const offsetApplyBtn = offsetSection.querySelector<HTMLButtonElement>(
        '#settings-show-offset-apply'
      )!;
      const offsetResetBtn = offsetSection.querySelector<HTMLButtonElement>(
        '#settings-show-offset-reset'
      )!;
      const commitOffsetInput = (): void => {
        const rawText = offsetInput.value.trim().replace(',', '.');
        const parsed = Number(rawText);
        if (!Number.isFinite(parsed)) {
          offsetInput.value = String(currentOffset);
          return;
        }
        const sanitized = sanitizeShowOffsetSec(parsed);
        offsetInput.value = String(sanitized);
        this.callbacks.onChangeShowOffsetSec?.(sanitized === 0 ? null : sanitized);
      };
      offsetApplyBtn.addEventListener('click', commitOffsetInput);
      offsetInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitOffsetInput();
        }
      });
      offsetResetBtn.addEventListener('click', () => {
        this.callbacks.onChangeShowOffsetSec?.(null);
      });

      const hideVisuals = project.settings.hideAscentVisuals === true;
      const muteLaunch = project.settings.muteLaunchAudio === true;
      const muteBurst = project.settings.muteBurstAudio === true;
      const section = document.createElement('section');
      section.className = 'settings-section';
      section.innerHTML = `
        <div class="settings-section-head">
          <span class="settings-section-title">Apresentação da subida</span>
        </div>
        <p class="settings-help">Opções do projeto para toda a reprodução (pré-visualização, apresentação e Modo Teste). A simulação e as explosões permanecem intactas.</p>
        <label class="settings-check-row">
          <input id="settings-hide-ascent-visuals" type="checkbox" ${hideVisuals ? 'checked' : ''} />
          <span>Ocultar foguetes na subida</span>
        </label>
        <label class="settings-check-row">
          <input id="settings-mute-launch-audio" type="checkbox" ${muteLaunch ? 'checked' : ''} />
          <span>Silenciar áudio de subida</span>
        </label>
        <label class="settings-check-row">
          <input id="settings-mute-burst-audio" type="checkbox" ${muteBurst ? 'checked' : ''} />
          <span>Silenciar som das explosões</span>
        </label>
      `;
      this.root.querySelector('.settings-card')!.insertBefore(section, footer);
      section
        .querySelector<HTMLInputElement>('#settings-hide-ascent-visuals')!
        .addEventListener('change', (e) => {
          this.callbacks.onChangeHideAscentVisuals?.(
            (e.target as HTMLInputElement).checked
          );
        });
      section
        .querySelector<HTMLInputElement>('#settings-mute-launch-audio')!
        .addEventListener('change', (e) => {
          this.callbacks.onChangeMuteLaunchAudio?.(
            (e.target as HTMLInputElement).checked
          );
        });
      section
        .querySelector<HTMLInputElement>('#settings-mute-burst-audio')!
        .addEventListener('change', (e) => {
          this.callbacks.onChangeMuteBurstAudio?.(
            (e.target as HTMLInputElement).checked
          );
        });

      const currentStackPct = Math.round(
        Math.max(
          SHOW_LIMITS.MIN_LIGHT_STACK_PCT,
          Math.min(
            SHOW_LIMITS.MAX_LIGHT_STACK_PCT,
            project.settings.lightStackPct ?? SHOW_LIMITS.DEFAULT_LIGHT_STACK_PCT
          )
        )
      );
      const lightSection = document.createElement('section');
      lightSection.className = 'settings-section';
      lightSection.innerHTML = `
        <div class="settings-section-head">
          <span class="settings-section-title">Iluminação em conjunto</span>
          <span id="settings-light-stack-val" class="depth-badge">${currentStackPct}%</span>
        </div>
        <p class="settings-help">Controla o quanto a luz de múltiplos fogos soma na areia e no mar, preservando 100% do brilho de um fogo isolado.</p>
        <label class="settings-slider-row" for="settings-light-stack-gain">
          <input
            id="settings-light-stack-gain"
            type="range"
            min="0"
            max="100"
            step="1"
            value="${currentStackPct}"
          />
        </label>
      `;
      this.root.querySelector('.settings-card')!.insertBefore(lightSection, footer);
      const stackSlider = lightSection.querySelector<HTMLInputElement>(
        '#settings-light-stack-gain'
      )!;
      const stackBadge = lightSection.querySelector<HTMLElement>(
        '#settings-light-stack-val'
      )!;
      stackSlider.addEventListener('input', () => {
        const pct = Math.max(0, Math.min(100, Math.round(Number(stackSlider.value))));
        stackBadge.textContent = `${pct}%`;
      });
      stackSlider.addEventListener('change', () => {
        const pct = Math.max(0, Math.min(100, Math.round(Number(stackSlider.value))));
        stackBadge.textContent = `${pct}%`;
        this.callbacks.onChangeLightStackGain?.(pct / 100);
      });

      const rocketGrade = sanitizeVisualGrade(
        project.settings.rocketGrade,
        SHOW_LIMITS.DEFAULT_ROCKET_GRADE
      );
      const fireworkGrade = sanitizeVisualGrade(
        project.settings.fireworkGrade,
        SHOW_LIMITS.DEFAULT_FIREWORK_GRADE
      );
      const gradeSection = document.createElement('section');
      gradeSection.className = 'settings-section';
      const buildGradeGroup = (
        group: 'rocket' | 'firework',
        heading: string,
        hint: string,
        vals: VisualGradeSettings,
        defaults: Readonly<VisualGradeSettings>
      ): string => {
        const rows: Array<{ key: keyof VisualGradeSettings; label: string }> = [
          { key: 'brightnessPct', label: 'Brilho' },
          { key: 'contrastPct', label: 'Contraste' },
          { key: 'saturationPct', label: 'Saturação' },
        ];
        return `
          <div class="sandbox-visual-group">
            <div class="sandbox-visual-group-head">
              <div class="sandbox-visual-group-title">
                <strong>${heading}</strong>
                <span>${hint}</span>
              </div>
              <button
                type="button"
                class="sandbox-visual-reset-btn"
                data-grade-reset="${group}"
                title="Restaurar ${heading.toLowerCase()} para o padrão (${defaults.brightnessPct}% / ${defaults.contrastPct}% / ${defaults.saturationPct}%)"
              >Restaurar padrão</button>
            </div>
            ${rows
              .map(
                (r) => `
              <div class="sandbox-visual-row">
                <div class="sandbox-visual-row-top">
                  <label for="proj-vg-${group}-${r.key}" data-grade-default="${defaults[r.key]}" data-grade-group="${group}" data-grade-key="${r.key}" title="Duplo clique para restaurar padrão (${defaults[r.key]}%)">${r.label}</label>
                  <span class="sandbox-visual-readout" id="proj-vg-val-${group}-${r.key}">${vals[r.key]}%</span>
                </div>
                <input
                  id="proj-vg-${group}-${r.key}"
                  type="range"
                  min="${SHOW_LIMITS.MIN_VISUAL_GRADE_PCT}"
                  max="${SHOW_LIMITS.MAX_VISUAL_GRADE_PCT}"
                  step="1"
                  value="${vals[r.key]}"
                  class="sandbox-visual-slider"
                  data-grade-group="${group}"
                  data-grade-key="${r.key}"
                />
              </div>`
              )
              .join('')}
          </div>
        `;
      };
      gradeSection.innerHTML = `
        <div class="settings-section-head">
          <span class="settings-section-title">Ajustes de Imagem</span>
        </div>
        <p class="settings-help">Brilho, contraste e saturação dos foguetes e fogos do projeto (salvos no arquivo <code>.fw</code>/<code>.fwc</code>).</p>
        ${buildGradeGroup('rocket', 'Foguetes', 'Subida e rastro', rocketGrade, SHOW_LIMITS.DEFAULT_ROCKET_GRADE)}
        ${buildGradeGroup('firework', 'Fogos', 'Explosão e efeitos', fireworkGrade, SHOW_LIMITS.DEFAULT_FIREWORK_GRADE)}
      `;
      this.root.querySelector('.settings-card')!.insertBefore(gradeSection, footer);

      const curRocket: VisualGradeSettings = { ...rocketGrade };
      const curFirework: VisualGradeSettings = { ...fireworkGrade };
      const syncGroupDom = (group: 'rocket' | 'firework'): void => {
        const g = group === 'rocket' ? curRocket : curFirework;
        for (const key of ['brightnessPct', 'contrastPct', 'saturationPct'] as const) {
          const inp = gradeSection.querySelector<HTMLInputElement>(`#proj-vg-${group}-${key}`);
          const out = gradeSection.querySelector<HTMLElement>(`#proj-vg-val-${group}-${key}`);
          if (inp) inp.value = String(g[key]);
          if (out) out.textContent = `${g[key]}%`;
        }
      };

      gradeSection
        .querySelectorAll<HTMLInputElement>('input[data-grade-group]')
        .forEach((inp) => {
          const group = inp.dataset.gradeGroup as 'rocket' | 'firework';
          const key = inp.dataset.gradeKey as keyof VisualGradeSettings;
          const target = group === 'rocket' ? curRocket : curFirework;
          const readout = gradeSection.querySelector<HTMLElement>(
            `#proj-vg-val-${group}-${key}`
          )!;
          inp.addEventListener('input', () => {
            const val = Math.max(0, Math.min(200, Math.round(Number(inp.value))));
            target[key] = val;
            readout.textContent = `${val}%`;
            this.callbacks.onPreviewVisualGrade?.({ ...curRocket }, { ...curFirework });
          });
          inp.addEventListener('change', () => {
            const val = Math.max(0, Math.min(200, Math.round(Number(inp.value))));
            target[key] = val;
            readout.textContent = `${val}%`;
            this.callbacks.onChangeVisualGrade?.({ ...curRocket }, { ...curFirework });
          });
        });

      gradeSection
        .querySelectorAll<HTMLButtonElement>('button[data-grade-reset]')
        .forEach((btn) => {
          btn.addEventListener('click', () => {
            const group = btn.dataset.gradeReset as 'rocket' | 'firework';
            if (group === 'rocket') {
              Object.assign(curRocket, SHOW_LIMITS.DEFAULT_ROCKET_GRADE);
            } else {
              Object.assign(curFirework, SHOW_LIMITS.DEFAULT_FIREWORK_GRADE);
            }
            syncGroupDom(group);
            this.callbacks.onChangeVisualGrade?.({ ...curRocket }, { ...curFirework });
          });
        });

      gradeSection
        .querySelectorAll<HTMLLabelElement>('label[data-grade-default]')
        .forEach((lbl) => {
          lbl.addEventListener('dblclick', () => {
            const group = lbl.dataset.gradeGroup as 'rocket' | 'firework';
            const key = lbl.dataset.gradeKey as keyof VisualGradeSettings;
            const defVal = Number(lbl.dataset.gradeDefault);
            if (group === 'rocket') {
              curRocket[key] = defVal;
            } else {
              curFirework[key] = defVal;
            }
            syncGroupDom(group);
            this.callbacks.onChangeVisualGrade?.({ ...curRocket }, { ...curFirework });
          });
        });
    }

    // Feature 023 (T012): per-layer ascent tri-state selectors — ONLY in the
    // layer block (ShowLayer fields; cue-level lives in CueContextMenu/inspector).
    if (isLayer && layer) {
      const section = document.createElement('section');
      section.className = 'settings-section';
      const visVal =
        layer.hideAscentVisuals === undefined
          ? 'inherit'
          : layer.hideAscentVisuals
            ? 'true'
            : 'false';
      const audVal =
        layer.muteLaunchAudio === undefined
          ? 'inherit'
          : layer.muteLaunchAudio
            ? 'true'
            : 'false';
      section.innerHTML = `
        <div class="settings-section-head">
          <span class="settings-section-title">Apresentação da subida</span>
        </div>
        <p class="settings-help">Decisões <strong>desta camada</strong>: Herdar segue o projeto; cada estado é um override local (undo por mudança).</p>
        <label class="settings-check-row">
          <span>Esconder subida (visual)</span>
          <select id="settings-layer-ascent-visuals" class="settings-select">
            <option value="inherit"${visVal === 'inherit' ? ' selected' : ''}>Herdar do projeto</option>
            <option value="true"${visVal === 'true' ? ' selected' : ''}>Ativo</option>
            <option value="false"${visVal === 'false' ? ' selected' : ''}>Inativo</option>
          </select>
        </label>
        <label class="settings-check-row">
          <span>Silenciar subida (áudio)</span>
          <select id="settings-layer-ascent-audio" class="settings-select">
            <option value="inherit"${audVal === 'inherit' ? ' selected' : ''}>Herdar do projeto</option>
            <option value="true"${audVal === 'true' ? ' selected' : ''}>Ativo</option>
            <option value="false"${audVal === 'false' ? ' selected' : ''}>Inativo</option>
          </select>
        </label>
      `;
      const footer = this.root.querySelector<HTMLElement>('.settings-footer')!;
      this.root.querySelector('.settings-card')!.insertBefore(section, footer);
      const parseVal = (raw: string): boolean | null =>
        raw === 'inherit' ? null : raw === 'true';
      section
        .querySelector<HTMLSelectElement>('#settings-layer-ascent-visuals')!
        .addEventListener('change', (e) => {
          this.callbacks.onChangeLayerAscentVisuals?.(
            layer.id,
            parseVal((e.target as HTMLSelectElement).value)
          );
        });
      section
        .querySelector<HTMLSelectElement>('#settings-layer-ascent-audio')!
        .addEventListener('change', (e) => {
          this.callbacks.onChangeLayerMuteLaunchAudio?.(
            layer.id,
            parseVal((e.target as HTMLSelectElement).value)
          );
        });
    }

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

    const applyLaunchDepth = (value: number | null): void => {
      if (isLayer) {
        this.callbacks.onChangeLayerDepth(layer.id, value);
      } else {
        this.callbacks.onChangeProjectDepth(value);
      }
    };

    const applyBurstDepth = (value: number | null): void => {
      if (isLayer) {
        this.callbacks.onChangeLayerBurstDepth(layer.id, value);
      } else {
        this.callbacks.onChangeProjectBurstDepth(value);
      }
    };

    const commitInput = (): void => {
      const parsed = Number(input.value);
      if (!Number.isFinite(parsed)) {
        input.value = String(resolved.effectiveCm);
        return;
      }
      const clamped = sanitizeLaunchDepthCm(parsed);
      input.value = String(clamped);
      applyLaunchDepth(clamped);
    };

    applyBtn.addEventListener('click', commitInput);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitInput();
      }
    });

    resetBtn.addEventListener('click', () => {
      applyLaunchDepth(null);
    });

    this.root
      .querySelectorAll<HTMLButtonElement>('.depth-landmark-btn[data-depth-cm]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.depthCm);
          if (Number.isFinite(val)) {
            applyLaunchDepth(sanitizeLaunchDepthCm(val));
          }
        });
      });

    visualBtn.addEventListener('click', () => {
      const layerId = isLayer ? layer.id : null;
      this.close();
      if (layerId !== null) {
        this.callbacks.onStartVisualLayerDepthDrag(layerId);
      } else {
        this.callbacks.onStartVisualProjectDepthDrag();
      }
    });

    // Feature 015 (T011): burst depth section wiring.
    const burstInput = this.root.querySelector<HTMLInputElement>(
      '#settings-burst-depth-cm'
    )!;
    const burstApplyBtn = this.root.querySelector<HTMLButtonElement>(
      '#settings-burst-depth-apply'
    )!;
    const burstResetBtn = this.root.querySelector<HTMLButtonElement>(
      '#settings-burst-depth-reset'
    )!;
    const burstVisualBtn = this.root.querySelector<HTMLButtonElement>(
      '#settings-burst-visual-drag-btn'
    )!;

    const commitBurstInput = (): void => {
      const parsed = Number(burstInput.value);
      if (!Number.isFinite(parsed)) {
        burstInput.value = String(burstDisplayCm);
        return;
      }
      const clamped = sanitizeLaunchDepthCm(parsed);
      burstInput.value = String(clamped);
      applyBurstDepth(clamped);
    };

    burstApplyBtn.addEventListener('click', commitBurstInput);
    burstInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitBurstInput();
      }
    });

    burstResetBtn.addEventListener('click', () => {
      applyBurstDepth(null);
    });

    this.root
      .querySelectorAll<HTMLButtonElement>(
        '.depth-landmark-btn[data-burst-depth-cm]'
      )
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.burstDepthCm);
          if (Number.isFinite(val)) {
            applyBurstDepth(sanitizeLaunchDepthCm(val));
          }
        });
      });

    burstVisualBtn.addEventListener('click', () => {
      const layerId = isLayer ? layer.id : null;
      this.close();
      if (layerId !== null) {
        this.callbacks.onStartVisualLayerBurstDrag(layerId);
      } else {
        this.callbacks.onStartVisualProjectBurstDrag();
      }
    });

    // Restore scroll and focus AFTER the full DOM is assembled (including the
    // Feature 019 section), so scrollTop is not clamped against a shorter
    // layout. preventScroll avoids focus() pulling the card back to the top.
    const card = this.root.querySelector<HTMLElement>('.settings-card');
    if (card) {
      card.scrollTop = prevScrollTop;
    }
    if (focusedId) {
      const focusedEl = document.getElementById(focusedId);
      if (focusedEl && this.root.contains(focusedEl)) {
        focusedEl.focus({ preventScroll: true });
      }
    }
  }
}
