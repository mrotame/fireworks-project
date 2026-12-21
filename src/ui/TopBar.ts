import { PlaybackState, ShowProject } from '../show/ShowTypes';
import { McpBridgeConnectionState } from './McpBridgeClient';

export interface TopBarCallbacks {
  onTitleChange(title: string): void;
  onPlayPreviewToggle(): void;
  onStopPreview(): void;
  onPlayShow(): void;
  onToggleLoop(enabled: boolean): void;
  onEnterSandbox(): void;
  onReturnToBuilder(): void;
  onNewShow(): void;
  onOpenFile(file: File): void;
  onSaveFile(): void;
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
  private previewBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private timeReadout!: HTMLSpanElement;
  private playShowBtn!: HTMLButtonElement;
  private loopBtn!: HTMLButtonElement;
  private fileInput!: HTMLInputElement;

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
        <div class="tb-title-wrap">
          <span class="tb-dirty-dot" id="tb-dirty-dot" title="Alterações não salvas" hidden></span>
          <input
            id="tb-show-title"
            class="tb-title-input"
            type="text"
            maxlength="120"
            value="Novo Show"
            aria-label="Título do show"
            title="Clique para renomear o show"
          />
        </div>
      </div>

      <div class="tb-group tb-center">
        <button id="tb-preview-btn" class="tb-btn tb-btn-preview" type="button" title="Pré-visualizar cena no editor (Espaço)">
          <svg class="tb-ico" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
          <span class="tb-btn-label">Play Preview</span>
        </button>

        <button id="tb-stop-btn" class="tb-btn tb-btn-icon" type="button" title="Parar pré-visualização" aria-label="Parar pré-visualização" disabled>
          <svg class="tb-ico" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>
        </button>

        <span id="tb-time-readout" class="tb-time" aria-label="Tempo atual do show">00:00.0 / 00:30.0</span>

        <span class="tb-sep" aria-hidden="true"></span>

        <button id="tb-playshow-btn" class="tb-btn tb-btn-show" type="button" title="Apresentar show em tela cheia sem HUD (ESC 2x para sair)">
          <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/>
            <line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>
          </svg>
          <span>Play Show</span>
        </button>

        <button id="tb-loop-btn" class="tb-btn tb-btn-toggle" type="button" aria-pressed="false" title="Repetir show em loop no Play Show (aguarda céu limpo + 3s)">
          <svg class="tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/>
            <polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>
          </svg>
          <span>Loop</span>
        </button>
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
                Opcional e desligada por padrão. Conecte com o código gerado pelo seu agente de IA local ou arraste arquivos <code>.fw</code> offline.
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

        <button id="tb-sandbox-btn" class="tb-btn tb-btn-secondary" type="button" title="Alternar para Modo Teste livre (idêntico ao MVP)">
          <span>Modo Teste</span>
        </button>

        <span class="tb-sep" aria-hidden="true"></span>

        <button id="tb-new-btn" class="tb-btn tb-btn-secondary" type="button" title="Criar novo show em branco">Novo</button>
        <button id="tb-open-btn" class="tb-btn tb-btn-secondary" type="button" title="Abrir arquivo de show .fw">Abrir .fw</button>
        <button id="tb-save-btn" class="tb-btn tb-btn-primary" type="button" title="Salvar show localmente em .fw (Ctrl+S)">Salvar .fw</button>
        <input id="tb-file-input" type="file" accept=".fw" hidden />
      </div>
    `;

    this.titleInput = document.getElementById('tb-show-title') as HTMLInputElement;
    this.dirtyDot = document.getElementById('tb-dirty-dot') as HTMLSpanElement;
    this.previewBtn = document.getElementById('tb-preview-btn') as HTMLButtonElement;
    this.stopBtn = document.getElementById('tb-stop-btn') as HTMLButtonElement;
    this.timeReadout = document.getElementById('tb-time-readout') as HTMLSpanElement;
    this.playShowBtn = document.getElementById('tb-playshow-btn') as HTMLButtonElement;
    this.loopBtn = document.getElementById('tb-loop-btn') as HTMLButtonElement;
    this.fileInput = document.getElementById('tb-file-input') as HTMLInputElement;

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
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.popoverOpen) {
        this.setMcpPopoverOpen(false);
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
      .addEventListener('click', () => this.callbacks.onNewShow());

    document
      .getElementById('tb-open-btn')!
      .addEventListener('click', () => {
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
      .addEventListener('click', () => this.callbacks.onSaveFile());
  }

  public setMcpPopoverOpen(open: boolean): void {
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

  public syncProject(project: ShowProject, isDirty: boolean): void {
    const titleChangedExternally = project.title !== this.currentTitle;
    this.currentTitle = project.title;
    this.currentDuration = project.durationSec;

    if (document.activeElement !== this.titleInput || titleChangedExternally) {
      this.titleInput.value = project.title;
    }
    this.dirtyDot.hidden = !isDirty;

    this.loopBtn.classList.toggle('active', project.settings.loopShow);
    this.loopBtn.setAttribute('aria-pressed', project.settings.loopShow ? 'true' : 'false');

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
    this.timeReadout.textContent = `${formatTimeDisplay(currentSec)} / ${formatTimeDisplay(this.currentDuration)}`;
  }

  public syncPlaybackState(state: PlaybackState): void {
    const label = this.previewBtn.querySelector('.tb-btn-label')!;
    const ico = this.previewBtn.querySelector('.tb-ico')!;

    if (state === 'playing') {
      label.textContent = 'Pausar';
      ico.innerHTML = '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>';
      this.previewBtn.classList.add('active');
      this.stopBtn.disabled = false;
    } else if (state === 'paused') {
      label.textContent = 'Retomar';
      ico.innerHTML = '<polygon points="6 4 20 12 6 20 6 4"/>';
      this.previewBtn.classList.add('active');
      this.stopBtn.disabled = false;
    } else {
      label.textContent = 'Play Preview';
      ico.innerHTML = '<polygon points="6 4 20 12 6 20 6 4"/>';
      this.previewBtn.classList.remove('active');
      this.stopBtn.disabled = true;
    }
  }
}
