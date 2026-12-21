import { randomBytes, timingSafeEqual } from 'node:crypto';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { inspectShow, ShowInspectionSummary } from '../show/ShowDiagnostics';
import { AppMode, PlaybackState, ShowProject } from '../show/ShowTypes';
import { McpDomainError } from './McpError';
import { McpShowSession } from './ShowSession';

export type PreviewCommandAction =
  | 'seek'
  | 'play_preview'
  | 'pause_preview'
  | 'stop_preview';

export interface BrowserTabStatus {
  mode: AppMode;
  playbackState: PlaybackState;
  playheadSec: number;
  isDirty: boolean;
  browserRevision: number;
  audioUnlocked: boolean;
  lastHeartbeatAt: number;
}

export interface LiveBridgeState {
  running: boolean;
  host: '127.0.0.1';
  port: number;
  pairingCode: string;
  connectUrl: string;
  connected: boolean;
  tabStatus: BrowserTabStatus | null;
}

export interface BridgeAckPayload {
  requestId: string;
  status: 'applied' | 'rejected' | 'error';
  reason?: string | null;
  mode?: AppMode;
  playbackState?: PlaybackState;
  playheadSec?: number;
  audioNeedsGesture?: boolean;
}

export interface LiveBridgeOptions {
  preferredPort?: number;
  appBaseUrl?: string;
  ackTimeoutMs?: number;
  heartbeatIntervalMs?: number;
}

const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_BRIDGE_PORT = 47821;

export function generatePairingCode(length = 6): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  return out;
}

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function isValidHttpOrigin(origin: string): boolean {
  return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(origin);
}

export class LiveBridgeServer {
  private readonly session: McpShowSession;
  private readonly preferredPort: number;
  private readonly appBaseUrl: string;
  private readonly ackTimeoutMs: number;
  private readonly heartbeatIntervalMs: number;

  private server: http.Server | null = null;
  private running = false;
  private boundPort = 0;
  private readonly pairingCode: string;

  private sseResponse: http.ServerResponse | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private tabStatus: BrowserTabStatus | null = null;
  private lastBrowserProject: ShowProject | null = null;
  private requestSeq = 1;
  private readonly pendingAcks = new Map<
    string,
    {
      resolve: (ack: BridgeAckPayload) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  constructor(session: McpShowSession, options: LiveBridgeOptions = {}) {
    this.session = session;
    const envPort = process.env.PYROLAB_BRIDGE_PORT
      ? Number(process.env.PYROLAB_BRIDGE_PORT)
      : NaN;
    this.preferredPort =
      options.preferredPort !== undefined
        ? options.preferredPort
        : Number.isInteger(envPort) && envPort >= 0 && envPort <= 65535
          ? envPort
          : DEFAULT_BRIDGE_PORT;
    const rawAppUrl =
      options.appBaseUrl ?? process.env.PYROLAB_APP_URL ?? 'http://localhost:5173';
    this.appBaseUrl = rawAppUrl.replace(/\/+$/, '');
    this.ackTimeoutMs = options.ackTimeoutMs ?? 3000;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15000;
    this.pairingCode = generatePairingCode(6);
  }

  public getPairingCode(): string {
    return this.pairingCode;
  }

  public getPort(): number {
    return this.boundPort;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public isConnected(): boolean {
    return this.sseResponse !== null && !this.sseResponse.writableEnded;
  }

  public getStatus(): LiveBridgeState {
    const port = this.boundPort;
    const connectUrl = this.running
      ? `${this.appBaseUrl}/?mcpPort=${port}&mcpToken=${this.pairingCode}`
      : '';
    return {
      running: this.running,
      host: '127.0.0.1',
      port,
      pairingCode: this.pairingCode,
      connectUrl,
      connected: this.isConnected(),
      tabStatus: this.tabStatus ? { ...this.tabStatus } : null,
    };
  }

  public async ensureStarted(): Promise<LiveBridgeState> {
    if (this.running && this.server) {
      return this.getStatus();
    }

    const listenOnPort = (port: number): Promise<http.Server> =>
      new Promise((resolve, reject) => {
        const srv = http.createServer((req, res) => {
          void this.handleRequest(req, res);
        });
        srv.once('error', (err) => {
          srv.close();
          reject(err);
        });
        srv.listen(port, '127.0.0.1', () => {
          srv.removeAllListeners('error');
          resolve(srv);
        });
      });

    try {
      this.server = await listenOnPort(this.preferredPort);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'EADDRINUSE' && this.preferredPort !== 0) {
        this.server = await listenOnPort(0);
      } else {
        throw err;
      }
    }

    const addr = this.server.address() as AddressInfo;
    this.boundPort = addr.port;
    this.running = true;
    return this.getStatus();
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    for (const [, pending] of this.pendingAcks) {
      clearTimeout(pending.timer);
      pending.reject(
        new McpDomainError(
          'BRIDGE_CLOSED',
          'A ponte de sincronização local foi encerrada.'
        )
      );
    }
    this.pendingAcks.clear();

    if (this.sseResponse && !this.sseResponse.writableEnded) {
      try {
        this.sseResponse.end();
      } catch {
        // Ignore
      }
    }
    this.sseResponse = null;
    this.tabStatus = null;

    if (this.server) {
      const srv = this.server;
      this.server = null;
      this.running = false;
      this.boundPort = 0;
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
      });
    } else {
      this.running = false;
      this.boundPort = 0;
    }
  }

  private setCorsHeaders(req: http.IncomingMessage, res: http.ServerResponse): void {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && isValidHttpOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, X-PyroLab-Token'
    );
  }

  private sendJson(
    res: http.ServerResponse,
    status: number,
    payload: Record<string, unknown>
  ): void {
    const body = JSON.stringify(payload);
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  }

  private readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let aborted = false;

      req.on('data', (chunk: Buffer) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > MAX_BODY_BYTES) {
          aborted = true;
          reject(
            new McpDomainError(
              'PAYLOAD_TOO_LARGE',
              'Corpo da requisição excede o limite de 2 MB.'
            )
          );
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        if (aborted) return;
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          const parsed = text.trim().length > 0 ? JSON.parse(text) : {};
          if (typeof parsed !== 'object' || parsed === null) {
            reject(new McpDomainError('INVALID_INPUT', 'JSON inválido.'));
            return;
          }
          resolve(parsed as Record<string, unknown>);
        } catch {
          reject(new McpDomainError('INVALID_INPUT', 'JSON malformado.'));
        }
      });

      req.on('error', (err) => {
        if (!aborted) reject(err);
      });
    });
  }

  private authenticateHeader(req: http.IncomingMessage): boolean {
    const raw = req.headers['x-pyrolab-token'];
    const token = Array.isArray(raw) ? raw[0] : raw;
    if (typeof token !== 'string' || token.length === 0) return false;
    return safeTokenEquals(token.trim().toUpperCase(), this.pairingCode);
  }

  private authenticateQueryToken(token: string | null): boolean {
    if (!token || token.length === 0) return false;
    return safeTokenEquals(token.trim().toUpperCase(), this.pairingCode);
  }

  private writeSseEvent(
    res: http.ServerResponse,
    event: string,
    data: Record<string, unknown>
  ): void {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    this.setCorsHeaders(req, res);

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/ping') {
      if (!this.authenticateHeader(req)) {
        this.sendJson(res, 401, { error: 'INVALID_PAIRING_CODE' });
        return;
      }
      this.sendJson(res, 200, {
        ok: true,
        protocolVersion: 1,
        serverRevision: this.session.revision,
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/events') {
      const token = url.searchParams.get('token');
      if (!this.authenticateQueryToken(token)) {
        this.sendJson(res, 401, { error: 'INVALID_PAIRING_CODE' });
        return;
      }

      // Replace previous SSE session cleanly if a new tab pairs
      if (this.sseResponse && !this.sseResponse.writableEnded) {
        this.writeSseEvent(this.sseResponse, 'session_replaced', {
          reason: 'Outra aba do PyroLab conectou com o código de pareamento.',
        });
        this.sseResponse.end();
      }
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      this.sseResponse = res;
      this.writeSseEvent(res, 'connected', {
        protocolVersion: 1,
        serverRevision: this.session.revision,
        hasServerDraft: !this.session.isUntouchedEmptyDraft(),
      });

      this.heartbeatTimer = setInterval(() => {
        if (this.sseResponse && !this.sseResponse.writableEnded) {
          this.sseResponse.write(': ping\n\n');
        }
      }, this.heartbeatIntervalMs);
      this.heartbeatTimer.unref?.();

      req.on('close', () => {
        if (this.sseResponse === res) {
          this.sseResponse = null;
          this.tabStatus = null;
          if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
          }
        }
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/state') {
      if (!this.authenticateHeader(req)) {
        this.sendJson(res, 401, { error: 'INVALID_PAIRING_CODE' });
        return;
      }
      try {
        const body = await this.readJsonBody(req);
        const reason =
          body.reason === 'handshake' ||
          body.reason === 'manual_edit' ||
          body.reason === 'status'
            ? body.reason
            : 'status';
        const mode: AppMode =
          body.mode === 'builder' ||
          body.mode === 'sandbox' ||
          body.mode === 'play-show'
            ? body.mode
            : 'builder';
        const playbackState: PlaybackState =
          typeof body.playbackState === 'string'
            ? (body.playbackState as PlaybackState)
            : 'stopped';
        const playheadSec =
          typeof body.playheadSec === 'number' && Number.isFinite(body.playheadSec)
            ? body.playheadSec
            : 0;
        const isDirty = Boolean(body.isDirty);
        const audioUnlocked = Boolean(body.audioUnlocked);
        const includeProject = Boolean(body.includeProject);

        if (includeProject && typeof body.fwBase64 === 'string' && body.fwBase64.length > 0) {
          const decoded = McpShowSession.decodeFromFwBase64(body.fwBase64);
          this.lastBrowserProject = decoded;

          if (reason === 'manual_edit') {
            this.session.loadProjectFromBrowser(decoded);
          } else if (
            reason === 'handshake' &&
            this.session.isUntouchedEmptyDraft()
          ) {
            this.session.loadProjectFromBrowser(decoded);
          }
        }

        const prevRev = this.tabStatus?.browserRevision ?? 0;
        this.tabStatus = {
          mode,
          playbackState,
          playheadSec,
          isDirty,
          browserRevision:
            reason === 'manual_edit' ? prevRev + 1 : prevRev || 1,
          audioUnlocked,
          lastHeartbeatAt: Date.now(),
        };

        this.sendJson(res, 200, {
          ok: true,
          serverRevision: this.session.revision,
        });
      } catch (err) {
        if (err instanceof McpDomainError && err.code === 'PAYLOAD_TOO_LARGE') {
          this.sendJson(res, 413, { error: err.code, message: err.message });
          return;
        }
        this.sendJson(res, 400, {
          error: 'INVALID_STATE_PAYLOAD',
          message: err instanceof Error ? err.message : 'Estado inválido.',
        });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/ack') {
      if (!this.authenticateHeader(req)) {
        this.sendJson(res, 401, { error: 'INVALID_PAIRING_CODE' });
        return;
      }
      try {
        const body = await this.readJsonBody(req);
        const requestId =
          typeof body.requestId === 'string' ? body.requestId : '';
        const status =
          body.status === 'applied' ||
          body.status === 'rejected' ||
          body.status === 'error'
            ? body.status
            : 'error';
        const ack: BridgeAckPayload = {
          requestId,
          status,
          reason: typeof body.reason === 'string' ? body.reason : null,
          mode:
            body.mode === 'builder' ||
            body.mode === 'sandbox' ||
            body.mode === 'play-show'
              ? body.mode
              : undefined,
          playbackState:
            typeof body.playbackState === 'string'
              ? (body.playbackState as PlaybackState)
              : undefined,
          playheadSec:
            typeof body.playheadSec === 'number' ? body.playheadSec : undefined,
          audioNeedsGesture: Boolean(body.audioNeedsGesture),
        };

        if (this.tabStatus) {
          if (ack.mode) this.tabStatus.mode = ack.mode;
          if (ack.playbackState) this.tabStatus.playbackState = ack.playbackState;
          if (ack.playheadSec !== undefined) {
            this.tabStatus.playheadSec = ack.playheadSec;
          }
          this.tabStatus.lastHeartbeatAt = Date.now();
        }

        const pending = this.pendingAcks.get(requestId);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingAcks.delete(requestId);
          pending.resolve(ack);
        }

        this.sendJson(res, 200, { ok: true });
      } catch (err) {
        this.sendJson(res, 400, {
          error: 'INVALID_ACK',
          message: err instanceof Error ? err.message : 'Ack inválido.',
        });
      }
      return;
    }

    this.sendJson(res, 404, { error: 'NOT_FOUND' });
  }

  private waitForAck(requestId: string): Promise<BridgeAckPayload> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(requestId);
        reject(
          new McpDomainError(
            'BROWSER_ACK_TIMEOUT',
            'A aba do PyroLab não confirmou o comando dentro do tempo limite.',
            'Verifique se a aba do PyroLab ainda está aberta e conectada.'
          )
        );
      }, this.ackTimeoutMs);
      timer.unref?.();

      this.pendingAcks.set(requestId, { resolve, reject, timer });
    });
  }

  public async syncToBrowser(summaryLabel?: string): Promise<{
    synced: true;
    revision: number;
    tabMode: AppMode;
    undoSnapshotSaved: true;
  }> {
    if (!this.isConnected() || !this.sseResponse) {
      throw new McpDomainError(
        'NO_BROWSER_CONNECTED',
        'Nenhuma aba do PyroLab está conectada à ponte local no momento.',
        'Chame get_live_bridge_status para obter o código/link de pareamento ou salve o show em arquivo .fw com save_fw_show.'
      );
    }

    if (this.tabStatus?.mode === 'play-show') {
      throw new McpDomainError(
        'PLAY_SHOW_ACTIVE',
        'Apresentação em tela cheia (Play Show) em andamento no navegador — atualização recusada sem interromper o show.',
        'Aguarde o usuário sair do Play Show (ESC 2x) antes de sincronizar alterações ao vivo.'
      );
    }

    const requestId = `req-${Date.now()}-${this.requestSeq++}`;
    const fwBase64 = this.session.encodeToFwBase64();
    const ackPromise = this.waitForAck(requestId);

    this.writeSseEvent(this.sseResponse, 'show_update', {
      requestId,
      revision: this.session.revision,
      fwBase64,
      summaryLabel: summaryLabel?.trim() || 'Show atualizado pela IA',
    });

    const ack = await ackPromise;
    if (ack.status === 'rejected') {
      if (ack.reason === 'play-show-active') {
        throw new McpDomainError(
          'PLAY_SHOW_ACTIVE',
          'Apresentação em tela cheia (Play Show) em andamento — atualização recusada de forma segura sem interromper o show.'
        );
      }
      throw new McpDomainError(
        'SYNC_REJECTED',
        `A aba do PyroLab recusou a sincronização (${ack.reason ?? 'unknown'}).`
      );
    }
    if (ack.status === 'error') {
      throw new McpDomainError(
        'SYNC_ERROR',
        `Erro na aba do PyroLab ao aplicar a atualização (${ack.reason ?? 'unknown'}).`
      );
    }

    return {
      synced: true,
      revision: this.session.revision,
      tabMode: ack.mode ?? this.tabStatus?.mode ?? 'builder',
      undoSnapshotSaved: true,
    };
  }

  public pullFromBrowser(): {
    revision: number;
    syncedFromBrowser: boolean;
    show: ShowInspectionSummary;
  } {
    if (!this.isConnected() && !this.lastBrowserProject) {
      throw new McpDomainError(
        'NO_BROWSER_CONNECTED',
        'Nenhuma aba do PyroLab conectada nem snapshot recebido do navegador.',
        'Conecte a aba usando get_live_bridge_status ou abra um arquivo .fw com open_fw_show.'
      );
    }

    let syncedFromBrowser = false;
    if (this.lastBrowserProject) {
      this.session.loadProjectFromBrowser(this.lastBrowserProject);
      syncedFromBrowser = true;
    }

    return {
      revision: this.session.revision,
      syncedFromBrowser,
      show: inspectShow(this.session.getProject(), {
        sourceFilePath: this.session.lastSavedPath,
        isDirty: this.session.isDirty(),
      }),
    };
  }

  public async controlBrowserPreview(
    action: PreviewCommandAction,
    timeSec?: number
  ): Promise<{
    executed: true;
    action: PreviewCommandAction;
    playheadSec: number;
    playbackState: PlaybackState;
    audioNeedsGesture?: boolean;
  }> {
    if (!this.isConnected() || !this.sseResponse) {
      throw new McpDomainError(
        'NO_BROWSER_CONNECTED',
        'Nenhuma aba do PyroLab está conectada à ponte local no momento.',
        'Chame get_live_bridge_status e oriente o usuário a conectar pelo botão MCP na barra superior.'
      );
    }

    if (this.tabStatus?.mode === 'play-show') {
      throw new McpDomainError(
        'PLAY_SHOW_ACTIVE',
        'Apresentação em tela cheia (Play Show) em andamento — comandos de pré-visualização estão bloqueados.'
      );
    }

    if (this.tabStatus && this.tabStatus.mode !== 'builder') {
      throw new McpDomainError(
        'NOT_IN_BUILDER_MODE',
        `A aba conectada está no modo "${this.tabStatus.mode}".`,
        'Peça ao usuário para voltar ao Planejador antes de controlar o Play Preview.'
      );
    }

    const requestId = `req-${Date.now()}-${this.requestSeq++}`;
    const ackPromise = this.waitForAck(requestId);

    this.writeSseEvent(this.sseResponse, 'preview_command', {
      requestId,
      action,
      ...(timeSec !== undefined ? { timeSec } : {}),
    });

    const ack = await ackPromise;
    if (ack.status === 'rejected') {
      if (ack.reason === 'play-show-active') {
        throw new McpDomainError(
          'PLAY_SHOW_ACTIVE',
          'Apresentação em tela cheia (Play Show) em andamento — comando recusado sem interromper o show.'
        );
      }
      if (ack.reason === 'not-in-builder-mode') {
        throw new McpDomainError(
          'NOT_IN_BUILDER_MODE',
          'A aba conectada não está no modo Planejador (builder).',
          'Oriente o usuário a clicar em "Voltar ao Planejador".'
        );
      }
      throw new McpDomainError(
        'PREVIEW_COMMAND_REJECTED',
        `Comando recusado pelo navegador (${ack.reason ?? 'unknown'}).`
      );
    }

    return {
      executed: true,
      action,
      playheadSec: ack.playheadSec ?? this.tabStatus?.playheadSec ?? 0,
      playbackState: ack.playbackState ?? this.tabStatus?.playbackState ?? 'stopped',
      ...(ack.audioNeedsGesture ? { audioNeedsGesture: true } : {}),
    };
  }
}
