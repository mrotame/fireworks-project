import { PlaybackState, ScenarioId, ShowProject } from '../show/ShowTypes';
import {
  HEATMAP_DEFAULT_AREA_PCT,
  HEATMAP_DEFAULT_SENSITIVITY_PCT,
  HEATMAP_MAX_PCT,
  HEATMAP_MIN_PCT,
} from '../show/BurstHeatmap';
import {
  DEFAULT_SCENARIO_ID,
  SCENARIO_CATALOG,
  getScenarioDefinition,
} from '../show/ScenarioCatalog';
import { McpBridgeConnectionState } from './McpBridgeClient';

export interface TopBarCallbacks {
  onTitleChange(title: string): void;
  onPlayPreviewToggle(): void;
  onStopPreview(): void;
  onPlayShow(): void;
  onToggleLoop(enabled: boolean): void;
  onToggleMute(): boolean;
  /** Feature 021 / T010 — dropdown de volume (arrasto 0..100%).
   * Durante o arrasto: preview ao vivo (`commit=false`, sem store). No
   * pointerdown/release: commit (UMA entrada de undo + dirty no store). */
  onVolumeChange(pct: number, commit: boolean): void;
  onSelectScenario(scenario: ScenarioId): void;
  onToggleCameraMode(active: boolean): void;
  onResetCamera(): void;
  /** Feature 020 — burst heatmap overlay (builder only). The top-bar button
   *  only opens/closes the panel; enabling lives INSIDE the panel (Q9). */
  onHeatmapEnabledChange(active: boolean): void;
  onHeatmapViewChange(view: 'front' | 'top'): void;
  onHeatmapScopeChange(includeHiddenLayers: boolean): void;
  onHeatmapSensitivityChange(pct: number): void;
  onHeatmapAreaChange(pct: number): void;
  onEnterSandbox(): void;
  onReturnToBuilder(): void;
  onNewShow(): void;
  onOpenFile(file: File): void;
  /** Feature 016 (T014/FR-006): "Abrir existente…" — allows the File System
   * Access picker path (write handle) inside the click's user activation.
   * When absent, TopBar falls back to the legacy hidden `<input type="file">`. */
  onOpenFileRequest?: () => void;
  onSaveFile(): void;
  onSaveFileAs(): void;
  onOpenSettings(): void;
  onMcpConnect(port: number, pairingCode: string): void;
  onMcpDisconnect(): void;
  onMcpUndoAiUpdate(): void;
  onCopyAiInstallPrompt?: () => void;
}

export function formatTimeDisplay(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSec = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSec) * 10 + 1e-6);
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${tenths}`;
}

export class TopBar {
  private readonly container: HTMLElement;
  private readonly sandboxReturnBtn: HTMLButtonElement;
  private readonly callbacks: TopBarCallbacks;

  private titleInput!: HTMLInputElement;
  private dirtyDot!: HTMLSpanElement;
  private saveStatusEl!: HTMLSpanElement;
  private previewBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private timeCurEl!: HTMLSpanElement;
  private timeTotEl!: HTMLSpanElement;
  private playShowBtn!: HTMLButtonElement;
  private loopBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  // Feature 021 / T010 — volume dropdown on the mute button (hover reveal).
  private volumeWrap!: HTMLDivElement;
  private volumePopover!: HTMLDivElement;
  private volumePopValue!: HTMLSpanElement;
  private volumePopTrack!: HTMLDivElement;
  private volumePopFill!: HTMLDivElement;
  private volumePopThumb!: HTMLDivElement;
  private volumePopoverOpen = false;
  private volumeHideTimer = 0;
  private fileInput!: HTMLInputElement;

  private scenarioBtn!: HTMLButtonElement;
  private scenarioLabelEl!: HTMLSpanElement;
  private scenarioMenu!: HTMLDivElement;
  private scenarioOptionButtons = new Map<ScenarioId, HTMLButtonElement>();
  private currentScenario: ScenarioId = DEFAULT_SCENARIO_ID;
  private scenarioMenuOpen = false;
  private scenarioHighlightIdx = 0;

  private cameraBtn!: HTMLButtonElement;
  private cameraResetBtn!: HTMLButtonElement;
  private cameraModeActive = false;

  private heatmapBtn!: HTMLButtonElement;
  private heatmapPanel!: HTMLDivElement;
  private heatmapEnableButtons: HTMLButtonElement[] = [];
  private heatmapViewButtons: HTMLButtonElement[] = [];
  private heatmapScopeButtons: HTMLButtonElement[] = [];
  private heatmapSensitivityInput!: HTMLInputElement;
  private heatmapSensitivityReadout!: HTMLSpanElement;
  private heatmapAreaInput!: HTMLInputElement;
  private heatmapAreaReadout!: HTMLSpanElement;
  private heatmapEnabled = false;
  private heatmapPanelOpen = false;

  private fileMenuBtn!: HTMLButtonElement;
  private fileMenu!: HTMLDivElement;
  private fileMenuItems: HTMLButtonElement[] = [];
  private fileMenuOpen = false;
  private fileMenuHighlightIdx = 0;

  private mcpBtn!: HTMLButtonElement;
  private mcpDot!: HTMLSpanElement;
  private mcpPopover!: HTMLDivElement;
  private mcpStatusBadge!: HTMLSpanElement;
  private mcpPortInput!: HTMLInputElement;
  private mcpTokenInput!: HTMLInputElement;
  private mcpConnectBtn!: HTMLButtonElement;
  private mcpDisconnectBtn!: HTMLButtonElement;
  private mcpUndoWrap!: HTMLDivElement;
  private mcpUndoBtn!: HTMLButtonElement;
  private mcpUndoLabel!: HTMLSpanElement;
  private mcpCopyPromptBtn!: HTMLButtonElement;

  private currentTitle = 'Novo Show';
  private currentDuration = 30;
  private mcpState: McpBridgeConnectionState = 'disconnected';
  private popoverOpen = false;

  constructor(callbacks: TopBarCallbacks) {
    this.container = document.getElementById('top-bar')!;
    this.sandboxReturnBtn = document.getElementById(
      'sandbox-return-btn'
    ) as HTMLButtonElement;
    this.callbacks = callbacks;

    this.render();
    this.bindEvents();
  }

  private render(): void {
    this.container.innerHTML = `
      <div class="tb-group tb-left">
        <div class="tb-brand" aria-label="PyroLab">
          <span class="tb-brand-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <path d="M12 2.5v4.5M12 17v4.5M2.5 12H7M17 12h4.5"/>
              <path d="M5.3 5.3l3.2 3.2M15.5 15.5l3.2 3.2M18.7 5.3l-3.2 3.2M8.5 15.5l-3.2 3.2"/>
              <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>
            </svg>
          </span>
          <span class="tb-brand-name">PyroLab</span>
        </div>

        <span class="tb-sep" aria-hidden="true"></span>

        <div class="tb-title-wrap">
          <input
            id="tb-show-title"
            class="tb-title-input"
            type="text"
            maxlength="120"
            value="Novo Show"
            aria-label="Título do show"
            title="Clique para renomear o show"
          />
          <span class="tb-save-pill" id="tb-save-pill">
            <span class="tb-dirty-dot" id="tb-dirty-dot" title="Alterações não salvas" hidden></span>
            <span id="tb-save-status">Salvo</span>
          </span>
        </div>
      </div>

      <div class="tb-group tb-center">
        <div class="tb-mode-pill" role="group" aria-label="Modo de operação">
          <button
            id="tb-builder-btn"
            class="tb-seg-btn active"
            type="button"
            aria-pressed="true"
            title="Modo Planejador de Shows"
          >
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2"/>
              <path d="M3 10h18M9 10v10"/>
            </svg>
            <span>Planejador</span>
          </button>
          <button
            id="tb-sandbox-btn"
            class="tb-seg-btn"
            type="button"
            aria-pressed="false"
            title="Alternar para Modo Teste livre (idêntico ao MVP)"
          >
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="12 2 15 8.5 22 9.3 17 14 18.2 21 12 17.6 5.8 21 7 14 2 9.3 9 8.5 12 2"/>
            </svg>
            <span>Modo Teste</span>
          </button>
        </div>

        <span class="tb-sep" aria-hidden="true"></span>

        <div class="tb-transport">
          <button id="tb-preview-btn" class="tb-play-circle" type="button" title="Pré-visualizar cena no editor (Espaço)" aria-label="Play Preview">
            <svg class="tb-ico" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 5 19 12 7 19 7 5"/></svg>
          </button>

          <button id="tb-stop-btn" class="tb-icon-flat" type="button" title="Parar pré-visualização" aria-label="Parar pré-visualização" disabled>
            <svg class="tb-ico" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1.8"/></svg>
          </button>

          <button id="tb-loop-btn" class="tb-icon-flat tb-btn-toggle" type="button" aria-pressed="false" title="Repetir show em loop no Play Show (aguarda céu limpo + 3s)" aria-label="Alternar Loop">
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/>
              <polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>
            </svg>
          </button>

          <span id="tb-time-readout" class="tb-time" aria-label="Tempo atual do show">
            <span id="tb-time-cur" class="tb-time-cur">00:00.0</span>
            <span class="tb-time-sep">/</span>
            <span id="tb-time-tot" class="tb-time-tot">00:30.0</span>
          </span>

          <div class="tb-mute-wrap" id="tb-mute-wrap">
            <button
              id="tb-mute-btn"
              class="tb-icon-flat"
              type="button"
              title="Alternar áudio (M) — passe o mouse para ajustar o volume"
              aria-label="Alternar áudio"
              aria-pressed="false"
              aria-haspopup="slider"
            >
              <svg class="tb-ico icon-sound-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
              </svg>
              <svg class="tb-ico icon-sound-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                <line x1="23" y1="9" x2="17" y2="15"/>
                <line x1="17" y1="9" x2="23" y2="15"/>
              </svg>
            </button>
            <div id="volume-popover" class="volume-popover" role="slider" aria-label="Volume do show" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100" hidden>
              <span id="volume-pop-value" class="volume-pop-value">100%</span>
              <div id="volume-pop-track" class="volume-pop-track">
                <div id="volume-pop-fill" class="volume-pop-fill"></div>
                <div id="volume-pop-thumb" class="volume-pop-thumb"></div>
              </div>
            </div>
          </div>
        </div>

        <span class="tb-sep" aria-hidden="true"></span>

        <div class="scenario-control-wrap">
          <button
            id="tb-scenario-btn"
            class="tb-btn tb-btn-secondary tb-btn-scenario"
            type="button"
            aria-haspopup="listbox"
            aria-expanded="false"
            aria-controls="scenario-menu"
            title="Escolher cenário do palco 3D"
          >
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 17l5-5 4 4 4-6 5 7"/>
              <circle cx="8" cy="7.5" r="1.5"/>
              <path d="M2 20h20"/>
            </svg>
            <span id="tb-scenario-label" class="scenario-btn-label">Fundo Preto</span>
            <svg class="tb-ico scenario-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>

          <div
            id="scenario-menu"
            class="scenario-menu"
            role="listbox"
            aria-label="Selecionar cenário"
            hidden
          >
            <div class="scenario-menu-header">Cenários do Palco</div>
            ${SCENARIO_CATALOG.map(
              (sc, idx) => `
              <button
                type="button"
                class="scenario-option${idx === 0 ? ' active' : ''}"
                role="option"
                aria-selected="${idx === 0 ? 'true' : 'false'}"
                data-scenario-id="${sc.id}"
              >
                <span class="scenario-option-main">
                  <span class="scenario-option-title">${sc.name}</span>
                  <span class="scenario-option-desc">${sc.shortDescription}</span>
                </span>
                <svg class="scenario-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              </button>
            `
            ).join('')}
          </div>
        </div>

        <div class="camera-control-wrap">
          <button
            id="tb-camera-btn"
            class="tb-btn tb-btn-secondary tb-btn-camera"
            type="button"
            aria-pressed="false"
            title="Ativar ferramenta de câmera 3D (girar e mover em todas as dimensões)"
          >
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
              <circle cx="12" cy="13" r="4"/>
            </svg>
            <span>Câmera 3D</span>
          </button>
          <button
            id="tb-camera-reset-btn"
            class="tb-icon-flat tb-btn-camera-reset"
            type="button"
            title="Redefinir câmera para o enquadramento padrão"
            aria-label="Redefinir câmera"
            hidden
          >
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>
              <path d="M3 3v5h5"/>
            </svg>
          </button>
        </div>

        <div class="heatmap-control-wrap">
          <button
            id="tb-heatmap-btn"
            class="tb-btn tb-btn-secondary tb-btn-heatmap"
            type="button"
            aria-pressed="false"
            aria-expanded="false"
            aria-controls="heatmap-panel"
            title="Painel do mapa de calor das explosões (Planejador)"
          >
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2"/>
              <circle cx="9" cy="9" r="2.4"/>
              <circle cx="15.5" cy="14.5" r="3.4"/>
            </svg>
            <span>Mapa de calor</span>
          </button>
          <div id="heatmap-panel" class="heatmap-panel" hidden>
            <div class="heatmap-panel-row">
              <span class="heatmap-panel-label">Mapa</span>
              <div class="heatmap-seg" role="group" aria-label="Ativar/desativar mapa de calor">
                <button type="button" class="tb-seg-btn" data-heatmap-enabled="on" aria-pressed="false">Ativar</button>
                <button type="button" class="tb-seg-btn active" data-heatmap-enabled="off" aria-pressed="true">Desativar</button>
              </div>
            </div>
            <div class="heatmap-panel-row">
              <span class="heatmap-panel-label">Vista</span>
              <div class="heatmap-seg" role="group" aria-label="Vista do mapa de calor">
                <button type="button" class="tb-seg-btn active" data-heatmap-view="front" aria-pressed="true">Frontal</button>
                <button type="button" class="tb-seg-btn" data-heatmap-view="top" aria-pressed="false">Topo</button>
              </div>
            </div>
            <div class="heatmap-panel-row">
              <span class="heatmap-panel-label">Escopo</span>
              <div class="heatmap-seg" role="group" aria-label="Escopo de camadas do mapa de calor">
                <button type="button" class="tb-seg-btn active" data-heatmap-scope="visible" aria-pressed="true">Somente visíveis</button>
                <button type="button" class="tb-seg-btn" data-heatmap-scope="all" aria-pressed="false">Todas as camadas</button>
              </div>
            </div>
            <div class="heatmap-panel-row heatmap-panel-slider-row">
              <label class="heatmap-panel-label" for="tb-heatmap-sensitivity" title="Duplo clique para restaurar padrão (${HEATMAP_DEFAULT_SENSITIVITY_PCT}%)">Sensibilidade</label>
              <input
                id="tb-heatmap-sensitivity"
                class="heatmap-slider"
                type="range"
                min="${HEATMAP_MIN_PCT}"
                max="${HEATMAP_MAX_PCT}"
                step="1"
                value="${HEATMAP_DEFAULT_SENSITIVITY_PCT}"
                aria-label="Sensibilidade do mapa de calor"
              />
              <span id="tb-heatmap-sensitivity-readout" class="heatmap-slider-readout">${HEATMAP_DEFAULT_SENSITIVITY_PCT}%</span>
            </div>
            <div class="heatmap-panel-row heatmap-panel-slider-row">
              <label class="heatmap-panel-label" for="tb-heatmap-area" title="Duplo clique para restaurar padrão (${HEATMAP_DEFAULT_AREA_PCT}% — tamanho atual em relação à explosão)">Área</label>
              <input
                id="tb-heatmap-area"
                class="heatmap-slider"
                type="range"
                min="${HEATMAP_MIN_PCT}"
                max="${HEATMAP_MAX_PCT}"
                step="1"
                value="${HEATMAP_DEFAULT_AREA_PCT}"
                aria-label="Área do mapa de calor"
              />
              <span id="tb-heatmap-area-readout" class="heatmap-slider-readout">${HEATMAP_DEFAULT_AREA_PCT}%</span>
            </div>
          </div>
        </div>
      </div>

      <div class="tb-group tb-right">
        <div class="mcp-control-wrap">
          <button
            id="tb-mcp-btn"
            class="tb-btn tb-btn-secondary tb-btn-mcp"
            type="button"
            aria-expanded="false"
            aria-haspopup="dialog"
            title="Integração MCP com assistente de IA (opcional, 100% local)"
          >
            <span id="tb-mcp-dot" class="mcp-dot disconnected" aria-hidden="true"></span>
            <span>MCP</span>
          </button>

          <div
            id="mcp-popover"
            class="mcp-popover"
            role="dialog"
            aria-label="Integração MCP do PyroLab"
            hidden
          >
            <div class="mcp-pop-header">
              <span class="mcp-pop-title">PyroLab MCP</span>
              <span id="mcp-status-badge" class="mcp-status-badge disconnected">Desconectado</span>
            </div>

            <div class="mcp-pop-section">
              <div class="mcp-section-title">Sincronização ao vivo (127.0.0.1)</div>
              <p class="mcp-pop-desc">
                Opcional e desligada por padrão. Conecte com o código gerado pelo seu agente de IA local ou arraste arquivos <code>.fw</code>/<code>.fwc</code> offline.
              </p>

              <div class="mcp-form-row">
                <label class="mcp-field mcp-field-code">
                  <span>Código de pareamento</span>
                  <input
                    id="mcp-token-input"
                    class="mcp-input mcp-input-code"
                    type="text"
                    maxlength="12"
                    placeholder="EX: K7M9P2"
                    autocomplete="off"
                    spellcheck="false"
                  />
                </label>
                <label class="mcp-field mcp-field-port">
                  <span>Porta</span>
                  <input
                    id="mcp-port-input"
                    class="mcp-input"
                    type="number"
                    min="1"
                    max="65535"
                    value="47821"
                  />
                </label>
              </div>

              <div class="mcp-actions-row">
                <button id="mcp-connect-btn" class="tb-btn tb-btn-primary mcp-action-main" type="button">
                  Conectar
                </button>
                <button id="mcp-disconnect-btn" class="tb-btn tb-btn-secondary mcp-action-main" type="button" hidden>
                  Desconectar
                </button>
              </div>

              <div id="mcp-undo-wrap" class="mcp-undo-wrap" hidden>
                <span id="mcp-undo-label" class="mcp-undo-label"></span>
                <button id="mcp-undo-btn" class="tb-btn tb-btn-secondary mcp-undo-btn" type="button">
                  Desfazer alteração da IA
                </button>
              </div>
            </div>

            <div class="mcp-pop-divider"></div>

            <div class="mcp-pop-section">
              <div class="mcp-section-title">Instalar via IA</div>
              <p class="mcp-pop-desc">
                Copie o prompt pronto e cole no seu agente de IA local para baixar e configurar o MCP automaticamente (100% estático).
              </p>
              <button id="mcp-copy-prompt-btn" class="tb-btn tb-btn-secondary mcp-copy-btn" type="button">
                Copiar prompt para IA
              </button>
              <div class="mcp-static-links">
                <a href="./mcp/install.md" target="_blank" rel="noopener noreferrer">Guia de instalação (.md)</a>
                <span aria-hidden="true">•</span>
                <a href="./mcp/pyrolab-mcp.mjs" download="pyrolab-mcp.mjs">Baixar pacote (.mjs)</a>
              </div>
            </div>
          </div>
        </div>

        <div class="file-menu-wrap">
          <button
            id="tb-file-btn"
            class="tb-btn tb-btn-secondary tb-btn-file"
            type="button"
            aria-haspopup="menu"
            aria-expanded="false"
            aria-controls="file-menu"
            title="Arquivo e configurações do projeto"
          >
            <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
            <span>Arquivo</span>
            <svg class="tb-ico scenario-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>

          <div
            id="file-menu"
            class="file-menu"
            role="menu"
            aria-label="Menu do projeto"
            hidden
          >
            <button id="tb-new-btn" class="file-menu-item" type="button" role="menuitem">
              <span class="file-menu-label">Novo</span>
              <span class="file-menu-shortcut">Ctrl+N</span>
            </button>
            <button id="tb-open-btn" class="file-menu-item" type="button" role="menuitem">
              <span class="file-menu-label">Abrir existente…</span>
              <span class="file-menu-shortcut">.fw/.fwc</span>
            </button>
            <button id="tb-save-btn" class="file-menu-item" type="button" role="menuitem">
              <span class="file-menu-label">Salvar</span>
              <span class="file-menu-shortcut">Ctrl+S</span>
            </button>
            <button id="tb-save-as-btn" class="file-menu-item" type="button" role="menuitem">
              <span class="file-menu-label">Salvar como…</span>
              <span class="file-menu-shortcut">Ctrl+Shift+S</span>
            </button>
            <div class="file-menu-sep" role="separator"></div>
            <button id="tb-settings-btn" class="file-menu-item file-menu-item-accent" type="button" role="menuitem">
              <span class="file-menu-label">Configurações…</span>
              <span class="file-menu-shortcut">Profundidade</span>
            </button>
          </div>
        </div>
        <input id="tb-file-input" type="file" accept=".fw,.fwc" hidden />

        <button id="tb-playshow-btn" class="tb-btn tb-btn-show" type="button" title="Apresentar show em tela cheia sem HUD (ESC 2x para sair)">
          <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/>
            <line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>
          </svg>
          <span>Play Show</span>
        </button>
      </div>
    `;

    this.titleInput = document.getElementById('tb-show-title') as HTMLInputElement;
    this.dirtyDot = document.getElementById('tb-dirty-dot') as HTMLSpanElement;
    this.saveStatusEl = document.getElementById('tb-save-status') as HTMLSpanElement;
    this.previewBtn = document.getElementById('tb-preview-btn') as HTMLButtonElement;
    this.stopBtn = document.getElementById('tb-stop-btn') as HTMLButtonElement;
    this.timeCurEl = document.getElementById('tb-time-cur') as HTMLSpanElement;
    this.timeTotEl = document.getElementById('tb-time-tot') as HTMLSpanElement;
    this.playShowBtn = document.getElementById('tb-playshow-btn') as HTMLButtonElement;
    this.loopBtn = document.getElementById('tb-loop-btn') as HTMLButtonElement;
    this.muteBtn = document.getElementById('tb-mute-btn') as HTMLButtonElement;
    this.volumeWrap = document.getElementById('tb-mute-wrap') as HTMLDivElement;
    this.volumePopover = document.getElementById('volume-popover') as HTMLDivElement;
    this.volumePopValue = document.getElementById('volume-pop-value') as HTMLSpanElement;
    this.volumePopTrack = document.getElementById('volume-pop-track') as HTMLDivElement;
    this.volumePopFill = document.getElementById('volume-pop-fill') as HTMLDivElement;
    this.volumePopThumb = document.getElementById('volume-pop-thumb') as HTMLDivElement;
    this.fileInput = document.getElementById('tb-file-input') as HTMLInputElement;

    this.scenarioBtn = document.getElementById('tb-scenario-btn') as HTMLButtonElement;
    this.scenarioLabelEl = document.getElementById('tb-scenario-label') as HTMLSpanElement;
    this.scenarioMenu = document.getElementById('scenario-menu') as HTMLDivElement;
    this.scenarioOptionButtons.clear();
    this.scenarioMenu
      .querySelectorAll<HTMLButtonElement>('[data-scenario-id]')
      .forEach((btn) => {
        const id = btn.dataset.scenarioId as ScenarioId | undefined;
        if (id) this.scenarioOptionButtons.set(id, btn);
      });

    this.cameraBtn = document.getElementById('tb-camera-btn') as HTMLButtonElement;
    this.cameraResetBtn = document.getElementById('tb-camera-reset-btn') as HTMLButtonElement;

    this.heatmapBtn = document.getElementById('tb-heatmap-btn') as HTMLButtonElement;
    this.heatmapPanel = document.getElementById('heatmap-panel') as HTMLDivElement;
    this.heatmapEnableButtons = Array.from(
      this.heatmapPanel.querySelectorAll<HTMLButtonElement>('[data-heatmap-enabled]')
    );
    this.heatmapViewButtons = Array.from(
      this.heatmapPanel.querySelectorAll<HTMLButtonElement>('[data-heatmap-view]')
    );
    this.heatmapScopeButtons = Array.from(
      this.heatmapPanel.querySelectorAll<HTMLButtonElement>('[data-heatmap-scope]')
    );
    this.heatmapSensitivityInput = document.getElementById(
      'tb-heatmap-sensitivity'
    ) as HTMLInputElement;
    this.heatmapSensitivityReadout = document.getElementById(
      'tb-heatmap-sensitivity-readout'
    ) as HTMLSpanElement;
    this.heatmapAreaInput = document.getElementById('tb-heatmap-area') as HTMLInputElement;
    this.heatmapAreaReadout = document.getElementById(
      'tb-heatmap-area-readout'
    ) as HTMLSpanElement;

    this.fileMenuBtn = document.getElementById('tb-file-btn') as HTMLButtonElement;
    this.fileMenu = document.getElementById('file-menu') as HTMLDivElement;
    this.fileMenuItems = Array.from(
      this.fileMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    );

    this.mcpBtn = document.getElementById('tb-mcp-btn') as HTMLButtonElement;
    this.mcpDot = document.getElementById('tb-mcp-dot') as HTMLSpanElement;
    this.mcpPopover = document.getElementById('mcp-popover') as HTMLDivElement;
    this.mcpStatusBadge = document.getElementById('mcp-status-badge') as HTMLSpanElement;
    this.mcpPortInput = document.getElementById('mcp-port-input') as HTMLInputElement;
    this.mcpTokenInput = document.getElementById('mcp-token-input') as HTMLInputElement;
    this.mcpConnectBtn = document.getElementById('mcp-connect-btn') as HTMLButtonElement;
    this.mcpDisconnectBtn = document.getElementById('mcp-disconnect-btn') as HTMLButtonElement;
    this.mcpUndoWrap = document.getElementById('mcp-undo-wrap') as HTMLDivElement;
    this.mcpUndoBtn = document.getElementById('mcp-undo-btn') as HTMLButtonElement;
    this.mcpUndoLabel = document.getElementById('mcp-undo-label') as HTMLSpanElement;
    this.mcpCopyPromptBtn = document.getElementById('mcp-copy-prompt-btn') as HTMLButtonElement;
  }

  private bindEvents(): void {
    const commitTitle = (): void => {
      const value = this.titleInput.value.trim();
      if (value.length === 0) {
        this.titleInput.value = this.currentTitle;
        return;
      }
      this.callbacks.onTitleChange(value);
    };

    this.titleInput.addEventListener('blur', commitTitle);
    this.titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.titleInput.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.titleInput.value = this.currentTitle;
        this.titleInput.blur();
      }
    });

    this.previewBtn.addEventListener('click', () => this.callbacks.onPlayPreviewToggle());
    this.stopBtn.addEventListener('click', () => this.callbacks.onStopPreview());
    this.playShowBtn.addEventListener('click', () => this.callbacks.onPlayShow());

    this.loopBtn.addEventListener('click', () => {
      const next = this.loopBtn.getAttribute('aria-pressed') !== 'true';
      this.callbacks.onToggleLoop(next);
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute();
      this.setMuted(muted);
    });

    // Feature 021 / T010 (Q2): hover no botão abre o dropdown de volume com
    // grace period; o CLIQUE do botão continua sendo o toggle de mudo.
    this.volumeWrap.addEventListener('mouseenter', () => {
      window.clearTimeout(this.volumeHideTimer);
      this.setVolumePopoverOpen(true);
    });
    this.volumeWrap.addEventListener('mouseleave', () => {
      window.clearTimeout(this.volumeHideTimer);
      this.volumeHideTimer = window.setTimeout(
        () => this.setVolumePopoverOpen(false),
        220
      );
    });
    this.volumePopover.addEventListener('mouseenter', () => {
      window.clearTimeout(this.volumeHideTimer);
    });
    this.volumePopover.addEventListener('mouseleave', () => {
      this.volumeHideTimer = window.setTimeout(
        () => this.setVolumePopoverOpen(false),
        220
      );
    });

    // Arrasto vertical no trilho: 0% embaixo, 100% em cima. Preview ao vivo
    // durante o movimento (pinta local + consumidores de áudio sem store);
    // commit único no pointerdown/release.
    const applyVolumeFromPointer = (clientY: number, commit: boolean): void => {
      const rect = this.volumePopTrack.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = 1 - Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      const pct = Math.round(ratio * 100);
      this.setVolume(pct); // espelho local imediato (lisura do drag)
      this.callbacks.onVolumeChange(pct, commit);
    };
    let volumeDragging = false;
    let lastDragPct = -1;
    this.volumePopTrack.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      volumeDragging = true;
      this.volumePopTrack.setPointerCapture(e.pointerId);
      applyVolumeFromPointer(e.clientY, false);
      e.preventDefault();
      e.stopPropagation();
    });
    this.volumePopTrack.addEventListener('pointermove', (e) => {
      if (!volumeDragging) return;
      const rect = this.volumePopTrack.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = 1 - Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      lastDragPct = Math.round(ratio * 100);
      this.setVolume(lastDragPct);
      this.callbacks.onVolumeChange(lastDragPct, false);
      e.stopPropagation();
    });
    const endVolumeDrag = (e: PointerEvent): void => {
      if (!volumeDragging) return;
      volumeDragging = false;
      if (this.volumePopTrack.hasPointerCapture(e.pointerId)) {
        this.volumePopTrack.releasePointerCapture(e.pointerId);
      }
      // Commit final do gesto (clique simples = down+up no mesmo ponto).
      const rect = this.volumePopTrack.getBoundingClientRect();
      if (rect.height > 0) {
        const ratio = 1 - Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
        this.callbacks.onVolumeChange(Math.round(ratio * 100), true);
      } else if (lastDragPct >= 0) {
        this.callbacks.onVolumeChange(lastDragPct, true);
      }
      lastDragPct = -1;
    };
    this.volumePopTrack.addEventListener('pointerup', endVolumeDrag);
    this.volumePopTrack.addEventListener('pointercancel', endVolumeDrag);

    this.scenarioBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setScenarioMenuOpen(!this.scenarioMenuOpen);
    });

    this.scenarioBtn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!this.scenarioMenuOpen) {
          this.setScenarioMenuOpen(true);
        } else {
          this.moveScenarioHighlight(e.key === 'ArrowDown' ? 1 : -1);
        }
      }
    });

    this.scenarioMenu.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    this.scenarioMenu.addEventListener('keydown', (e) => {
      if (!this.scenarioMenuOpen) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.moveScenarioHighlight(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.moveScenarioHighlight(-1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        this.focusScenarioOptionByIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        this.focusScenarioOptionByIndex(SCENARIO_CATALOG.length - 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.setScenarioMenuOpen(false);
        this.scenarioBtn.focus();
      }
    });

    this.scenarioOptionButtons.forEach((btn, id) => {
      btn.addEventListener('click', () => {
        this.setScenarioMenuOpen(false);
        this.callbacks.onSelectScenario(id);
      });
    });

    this.cameraBtn.addEventListener('click', () => {
      this.closeAllPopovers();
      this.callbacks.onToggleCameraMode(!this.cameraModeActive);
    });

    this.cameraResetBtn.addEventListener('click', () => {
      this.callbacks.onResetCamera();
    });

    this.heatmapBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setHeatmapPanelOpen(!this.heatmapPanelOpen);
    });

    for (const btn of this.heatmapEnableButtons) {
      btn.addEventListener('click', () => {
        const enabled = btn.dataset.heatmapEnabled === 'on';
        if (enabled === this.heatmapEnabled) return;
        this.syncHeatmapEnabled(enabled);
        this.callbacks.onHeatmapEnabledChange(enabled);
      });
    }
    for (const btn of this.heatmapViewButtons) {
      btn.addEventListener('click', () => {
        const view = btn.dataset.heatmapView === 'top' ? 'top' : 'front';
        this.syncHeatmapView(view);
        this.callbacks.onHeatmapViewChange(view);
      });
    }
    for (const btn of this.heatmapScopeButtons) {
      btn.addEventListener('click', () => {
        const all = btn.dataset.heatmapScope === 'all';
        this.syncHeatmapScope(all);
        this.callbacks.onHeatmapScopeChange(all);
      });
    }

    this.heatmapSensitivityInput.addEventListener('input', () => {
      const pct = Number(this.heatmapSensitivityInput.value);
      this.syncHeatmapSensitivity(pct);
      this.callbacks.onHeatmapSensitivityChange(pct);
    });
    const sensLabel = this.heatmapPanel.querySelector('label[for="tb-heatmap-sensitivity"]');
    sensLabel?.addEventListener('dblclick', () => {
      this.syncHeatmapSensitivity(HEATMAP_DEFAULT_SENSITIVITY_PCT);
      this.callbacks.onHeatmapSensitivityChange(HEATMAP_DEFAULT_SENSITIVITY_PCT);
    });

    this.heatmapAreaInput.addEventListener('input', () => {
      const pct = Number(this.heatmapAreaInput.value);
      this.syncHeatmapArea(pct);
      this.callbacks.onHeatmapAreaChange(pct);
    });
    const areaLabel = this.heatmapPanel.querySelector('label[for="tb-heatmap-area"]');
    areaLabel?.addEventListener('dblclick', () => {
      this.syncHeatmapArea(HEATMAP_DEFAULT_AREA_PCT);
      this.callbacks.onHeatmapAreaChange(HEATMAP_DEFAULT_AREA_PCT);
    });

    this.fileMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setFileMenuOpen(!this.fileMenuOpen);
    });

    this.fileMenuBtn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!this.fileMenuOpen) {
          this.setFileMenuOpen(true);
        } else {
          this.moveFileMenuHighlight(e.key === 'ArrowDown' ? 1 : -1);
        }
      }
    });

    this.fileMenu.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    this.fileMenu.addEventListener('keydown', (e) => {
      if (!this.fileMenuOpen) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.moveFileMenuHighlight(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.moveFileMenuHighlight(-1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        this.focusFileMenuItemByIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        this.focusFileMenuItemByIndex(this.fileMenuItems.length - 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.setFileMenuOpen(false);
        this.fileMenuBtn.focus();
      }
    });

    this.mcpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setMcpPopoverOpen(!this.popoverOpen);
    });

    this.mcpPopover.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    document.addEventListener('click', () => {
      if (this.popoverOpen) {
        this.setMcpPopoverOpen(false);
      }
      if (this.scenarioMenuOpen) {
        this.setScenarioMenuOpen(false);
      }
      if (this.fileMenuOpen) {
        this.setFileMenuOpen(false);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.popoverOpen) {
        this.setMcpPopoverOpen(false);
      }
      if (e.key === 'Escape' && this.scenarioMenuOpen) {
        e.stopPropagation();
        this.setScenarioMenuOpen(false);
        this.scenarioBtn.focus();
      }
      if (e.key === 'Escape' && this.fileMenuOpen) {
        e.stopPropagation();
        this.setFileMenuOpen(false);
        this.fileMenuBtn.focus();
      }
    });

    const submitConnect = (): void => {
      const port = Number(this.mcpPortInput.value);
      const token = this.mcpTokenInput.value.trim().toUpperCase();
      this.mcpTokenInput.value = token;
      this.callbacks.onMcpConnect(port, token);
    };

    this.mcpConnectBtn.addEventListener('click', submitConnect);
    this.mcpTokenInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitConnect();
      }
    });

    this.mcpDisconnectBtn.addEventListener('click', () => {
      this.callbacks.onMcpDisconnect();
    });

    this.mcpUndoBtn.addEventListener('click', () => {
      this.callbacks.onMcpUndoAiUpdate();
    });

    this.mcpCopyPromptBtn.addEventListener('click', () => {
      this.callbacks.onCopyAiInstallPrompt?.();
    });

    document
      .getElementById('tb-sandbox-btn')!
      .addEventListener('click', () => this.callbacks.onEnterSandbox());

    this.sandboxReturnBtn.addEventListener('click', () =>
      this.callbacks.onReturnToBuilder()
    );

    document
      .getElementById('tb-new-btn')!
      .addEventListener('click', () => {
        this.setFileMenuOpen(false);
        this.callbacks.onNewShow();
      });

    document
      .getElementById('tb-open-btn')!
      .addEventListener('click', () => {
        this.setFileMenuOpen(false);
        // Feature 016 (T014/FR-006): when the host provides the picker path,
        // delegate HERE — inside the click's user activation — so
        // showOpenFilePicker can run and grant a write handle. The legacy
        // <input type="file"> stays as the fallback (drag-and-drop also uses
        // onOpenFile directly with no handle).
        if (this.callbacks.onOpenFileRequest) {
          this.callbacks.onOpenFileRequest();
          return;
        }
        this.fileInput.value = '';
        this.fileInput.click();
      });

    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) {
        this.callbacks.onOpenFile(file);
      }
    });

    document
      .getElementById('tb-save-btn')!
      .addEventListener('click', () => {
        this.setFileMenuOpen(false);
        this.callbacks.onSaveFile();
      });

    document
      .getElementById('tb-save-as-btn')!
      .addEventListener('click', () => {
        this.setFileMenuOpen(false);
        this.callbacks.onSaveFileAs();
      });

    document
      .getElementById('tb-settings-btn')!
      .addEventListener('click', () => {
        this.setFileMenuOpen(false);
        this.callbacks.onOpenSettings();
      });
  }

  private focusFileMenuItemByIndex(idx: number): void {
    const count = this.fileMenuItems.length;
    if (count === 0) return;
    this.fileMenuHighlightIdx = ((idx % count) + count) % count;
    this.fileMenuItems[this.fileMenuHighlightIdx]?.focus();
  }

  private moveFileMenuHighlight(delta: number): void {
    this.focusFileMenuItemByIndex(this.fileMenuHighlightIdx + delta);
  }

  public setFileMenuOpen(open: boolean): void {
    if (open) {
      if (this.popoverOpen) this.setMcpPopoverOpen(false);
      if (this.scenarioMenuOpen) this.setScenarioMenuOpen(false);
    }
    this.fileMenuOpen = open;
    this.fileMenu.hidden = !open;
    this.fileMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.fileMenuBtn.classList.toggle('open', open);
    if (open) {
      requestAnimationFrame(() => this.focusFileMenuItemByIndex(0));
    }
  }

  public closeAllPopovers(): void {
    if (this.fileMenuOpen) this.setFileMenuOpen(false);
    if (this.scenarioMenuOpen) this.setScenarioMenuOpen(false);
    if (this.popoverOpen) this.setMcpPopoverOpen(false);
    if (this.heatmapPanelOpen) this.setHeatmapPanelOpen(false);
    this.setVolumePopoverOpen(false);
  }

  /** Feature 021 / T010 — exclusão mútua com os demais popovers. */
  public setVolumePopoverOpen(open: boolean): void {
    if (open) {
      if (this.popoverOpen) this.setMcpPopoverOpen(false);
      if (this.scenarioMenuOpen) this.setScenarioMenuOpen(false);
      if (this.fileMenuOpen) this.setFileMenuOpen(false);
      if (this.heatmapPanelOpen) this.setHeatmapPanelOpen(false);
    }
    this.volumePopoverOpen = open;
    this.volumePopover.hidden = !open;
    this.muteBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  public isVolumePopoverOpen(): boolean {
    return this.volumePopoverOpen;
  }

  /** Espelha settings.volumePct no dropdown (Q6: nunca sobrescreve o nível salvo). */
  public setVolume(pct: number): void {
    const clamped = Math.min(100, Math.max(0, Math.round(pct)));
    this.volumePopValue.textContent = `${clamped}%`;
    this.volumePopFill.style.height = `${clamped}%`;
    this.volumePopThumb.style.bottom = `calc(${clamped}% - 5px)`;
    this.volumePopover.setAttribute('aria-valuenow', String(clamped));
  }

  private focusScenarioOptionByIndex(idx: number): void {
    const count = SCENARIO_CATALOG.length;
    if (count === 0) return;
    this.scenarioHighlightIdx = ((idx % count) + count) % count;
    const sc = SCENARIO_CATALOG[this.scenarioHighlightIdx];
    this.scenarioOptionButtons.get(sc.id)?.focus();
  }

  private moveScenarioHighlight(delta: number): void {
    this.focusScenarioOptionByIndex(this.scenarioHighlightIdx + delta);
  }

  public setScenarioMenuOpen(open: boolean): void {
    if (open) {
      if (this.popoverOpen) this.setMcpPopoverOpen(false);
      if (this.fileMenuOpen) this.setFileMenuOpen(false);
      if (this.heatmapPanelOpen) this.setHeatmapPanelOpen(false);
    }
    this.scenarioMenuOpen = open;
    this.scenarioMenu.hidden = !open;
    this.scenarioBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.scenarioBtn.classList.toggle('open', open);
    if (open) {
      const activeIdx = Math.max(
        0,
        SCENARIO_CATALOG.findIndex((s) => s.id === this.currentScenario)
      );
      requestAnimationFrame(() => this.focusScenarioOptionByIndex(activeIdx));
    }
  }

  public syncScenario(scenario: ScenarioId): void {
    this.currentScenario = scenario;
    const def = getScenarioDefinition(scenario);
    this.scenarioLabelEl.textContent = def.name;
    this.scenarioBtn.classList.toggle('scenario-rich', scenario !== 'black');
    this.scenarioOptionButtons.forEach((btn, id) => {
      const isSelected = id === scenario;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
  }

  public syncCameraControls(isCameraActive: boolean, isCustomCamera: boolean): void {
    this.cameraModeActive = isCameraActive;
    this.cameraBtn.classList.toggle('active', isCameraActive);
    this.cameraBtn.setAttribute('aria-pressed', isCameraActive ? 'true' : 'false');
    this.cameraResetBtn.hidden = !isCustomCamera;
  }

  /** Feature 020 — mirror the ephemeral heatmap state into the toggle + panel. */
  public syncHeatmapEnabled(enabled: boolean): void {
    this.heatmapEnabled = enabled;
    this.heatmapBtn.classList.toggle('active', enabled);
    this.heatmapBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    for (const btn of this.heatmapEnableButtons) {
      const selected = (btn.dataset.heatmapEnabled === 'on') === enabled;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
  }

  public setHeatmapPanelOpen(open: boolean): void {
    if (open) {
      if (this.popoverOpen) this.setMcpPopoverOpen(false);
      if (this.fileMenuOpen) this.setFileMenuOpen(false);
      if (this.scenarioMenuOpen) this.setScenarioMenuOpen(false);
    }
    this.heatmapPanelOpen = open;
    this.heatmapPanel.hidden = !open;
    this.heatmapBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.heatmapBtn.classList.toggle('open', open);
  }

  public isHeatmapPanelOpen(): boolean {
    return this.heatmapPanelOpen;
  }

  public syncHeatmapView(view: 'front' | 'top'): void {
    for (const btn of this.heatmapViewButtons) {
      const selected = btn.dataset.heatmapView === view;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
  }

  public syncHeatmapScope(includeHiddenLayers: boolean): void {
    for (const btn of this.heatmapScopeButtons) {
      const selected = (btn.dataset.heatmapScope === 'all') === includeHiddenLayers;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
  }

  public syncHeatmapSensitivity(pct: number): void {
    const clamped = Math.max(HEATMAP_MIN_PCT, Math.min(HEATMAP_MAX_PCT, Math.round(pct)));
    this.heatmapSensitivityInput.value = String(clamped);
    this.heatmapSensitivityReadout.textContent = `${clamped}%`;
  }

  public syncHeatmapArea(pct: number): void {
    const clamped = Math.max(HEATMAP_MIN_PCT, Math.min(HEATMAP_MAX_PCT, Math.round(pct)));
    this.heatmapAreaInput.value = String(clamped);
    this.heatmapAreaReadout.textContent = `${clamped}%`;
  }

  public setMcpPopoverOpen(open: boolean): void {
    if (open) {
      if (this.scenarioMenuOpen) this.setScenarioMenuOpen(false);
      if (this.fileMenuOpen) this.setFileMenuOpen(false);
      if (this.heatmapPanelOpen) this.setHeatmapPanelOpen(false);
    }
    this.popoverOpen = open;
    this.mcpPopover.hidden = !open;
    this.mcpBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && this.mcpState === 'disconnected') {
      requestAnimationFrame(() => this.mcpTokenInput.focus());
    }
  }

  public prefillAndOpenMcpPopover(port: number, token: string): void {
    this.mcpPortInput.value = String(port);
    this.mcpTokenInput.value = token.toUpperCase();
    this.setMcpPopoverOpen(true);
    requestAnimationFrame(() => this.mcpConnectBtn.focus());
  }

  public syncMcpState(state: McpBridgeConnectionState): void {
    this.mcpState = state;
    this.mcpDot.className = `mcp-dot ${state}`;
    this.mcpStatusBadge.className = `mcp-status-badge ${state}`;
    this.mcpBtn.classList.toggle('active', state === 'connected');

    if (state === 'connected') {
      this.mcpStatusBadge.textContent = 'Conectado';
      this.mcpConnectBtn.hidden = true;
      this.mcpDisconnectBtn.hidden = false;
      this.mcpPortInput.disabled = true;
      this.mcpTokenInput.disabled = true;
    } else if (state === 'connecting') {
      this.mcpStatusBadge.textContent = 'Conectando…';
      this.mcpConnectBtn.hidden = false;
      this.mcpConnectBtn.disabled = true;
      this.mcpDisconnectBtn.hidden = true;
      this.mcpPortInput.disabled = true;
      this.mcpTokenInput.disabled = true;
    } else {
      this.mcpStatusBadge.textContent = 'Desconectado';
      this.mcpConnectBtn.hidden = false;
      this.mcpConnectBtn.disabled = false;
      this.mcpDisconnectBtn.hidden = true;
      this.mcpPortInput.disabled = false;
      this.mcpTokenInput.disabled = false;
    }
  }

  public syncMcpUndoState(count: number, latestLabel: string | null): void {
    this.mcpUndoWrap.hidden = count === 0;
    if (count > 0) {
      this.mcpUndoLabel.textContent = latestLabel
        ? `Última alteração da IA: ${latestLabel} (${count})`
        : `${count} alteração(ões) da IA disponível(is) para desfazer`;
    }
  }

  public setMuted(muted: boolean): void {
    this.muteBtn.classList.toggle('muted', muted);
    this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  }

  public syncProject(project: ShowProject, isDirty: boolean): void {
    const titleChangedExternally = project.title !== this.currentTitle;
    this.currentTitle = project.title;
    this.currentDuration = project.durationSec;

    if (document.activeElement !== this.titleInput || titleChangedExternally) {
      this.titleInput.value = project.title;
    }
    this.dirtyDot.hidden = !isDirty;
    this.saveStatusEl.textContent = isDirty ? 'Editado' : 'Salvo';
    this.saveStatusEl.classList.toggle('dirty', isDirty);

    this.loopBtn.classList.toggle('active', project.settings.loopShow);
    this.loopBtn.setAttribute('aria-pressed', project.settings.loopShow ? 'true' : 'false');

    this.syncScenario(project.settings.scenario);

    this.updateTimeReadout(project.view.playheadSec);
  }

  public syncMeasuredHeight(): number {
    const measured = Math.round(this.container.getBoundingClientRect().height);
    if (measured > 0) {
      document.documentElement.style.setProperty('--topbar-height', `${measured}px`);
    }
    return measured;
  }

  public updateTimeReadout(currentSec: number): void {
    this.timeCurEl.textContent = formatTimeDisplay(currentSec);
    this.timeTotEl.textContent = formatTimeDisplay(this.currentDuration);
  }

  public syncPlaybackState(state: PlaybackState): void {
    const ico = this.previewBtn.querySelector('.tb-ico')!;

    if (state === 'playing') {
      this.previewBtn.title = 'Pausar pré-visualização (Espaço)';
      this.previewBtn.setAttribute('aria-label', 'Pausar pré-visualização');
      ico.innerHTML = '<rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/>';
      this.previewBtn.classList.add('active');
      this.stopBtn.disabled = false;
    } else if (state === 'paused') {
      this.previewBtn.title = 'Retomar pré-visualização (Espaço)';
      this.previewBtn.setAttribute('aria-label', 'Retomar pré-visualização');
      ico.innerHTML = '<polygon points="7 5 19 12 7 19 7 5"/>';
      this.previewBtn.classList.add('active');
      this.stopBtn.disabled = false;
    } else {
      this.previewBtn.title = 'Pré-visualizar cena no editor (Espaço)';
      this.previewBtn.setAttribute('aria-label', 'Play Preview');
      ico.innerHTML = '<polygon points="7 5 19 12 7 19 7 5"/>';
      this.previewBtn.classList.remove('active');
      this.stopBtn.disabled = true;
    }
  }
}
