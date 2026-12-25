import { decodeFwFile, encodeFwFile } from '../show/FwFormat';
import { cloneShowProject } from '../show/ShowStore';
import { AppMode, PlaybackState, ShowProject } from '../show/ShowTypes';

export type McpBridgeConnectionState = 'disconnected' | 'connecting' | 'connected';

export type PreviewCommandAction =
  | 'seek'
  | 'play_preview'
  | 'pause_preview'
  | 'stop_preview';

export interface AiUndoSnapshot {
  previousProject: ShowProject;
  previousDirty: boolean;
  receivedAtIso: string;
  label: string;
}

export interface PreviewCommandOutcome {
  applied: boolean;
  reason?: string;
  playheadSec: number;
  playbackState: PlaybackState;
  audioNeedsGesture?: boolean;
}

export interface EventSourceLike {
  addEventListener(type: string, listener: (ev: MessageEvent) => void): void;
  onerror: ((ev: Event) => void) | null;
  close(): void;
}

export interface AudioManifestEntry {
  assetId: string;
  blobHash: string;
  byteLength: number;
}

export type EventSourceFactory = (url: string) => EventSourceLike;
export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<{
  ok: boolean;
  status: number;
  json?: () => Promise<unknown>;
  arrayBuffer?: () => Promise<ArrayBuffer>;
}>;

export interface McpBridgeClientCallbacks {
  getProject(): ShowProject;
  isDirty(): boolean;
  getMode(): AppMode;
  getPlaybackState(): PlaybackState;
  getPlayheadSec(): number;
  isAudioUnlocked(): boolean;
  onApplyRemoteProject(project: ShowProject, summaryLabel: string): void;
  /** Optional read-only view of the local audio blob registry (Feature 016 / T032). */
  getAudioBlobs?(): ReadonlyMap<string, Uint8Array>;
  /**
   * Optional sink for blobs reconciled after a remote `show_update` (Feature 016 / T032).
   * Called both for locally reused hashes (relinking to the decoded `blobId`) and for
   * blobs downloaded via `GET /audio-blob/:blobHash`.
   */
  registerAudioBlob?(
    blobId: string,
    bytes: Uint8Array,
    assetId: string,
    blobHash: string
  ): void;
  /** Optional notification emitted after post-`show_update` audio reconciliation finishes. */
  onAudioManifestReconciled?(project: ShowProject): void;
  onPreviewCommand(
    action: PreviewCommandAction,
    timeSec?: number
  ): PreviewCommandOutcome;
  onConnectionStateChange(state: McpBridgeConnectionState, message?: string): void;
  onUndoStackChange(count: number, latestLabel: string | null): void;
}

export interface McpBridgeClientOptions {
  debounceMs?: number;
  maxUndoSnapshots?: number;
  eventSourceFactory?: EventSourceFactory;
  fetchFn?: FetchLike;
}

export interface ParsedMcpUrlParams {
  port: number;
  token: string;
}

const DEFAULT_BRIDGE_PORT = 47821;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out.buffer;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const clientBlobHashCache = new WeakMap<Uint8Array, string>();

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const cached = clientBlobHashCache.get(bytes);
  if (cached) return cached;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  clientBlobHashCache.set(bytes, hex);
  return hex;
}

function parseRemoteAudioManifest(raw: unknown): AudioManifestEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AudioManifestEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const assetId = typeof rec.assetId === 'string' ? rec.assetId : '';
    const blobHash =
      typeof rec.blobHash === 'string' ? rec.blobHash.trim().toLowerCase() : '';
    const byteLength =
      typeof rec.byteLength === 'number' && Number.isFinite(rec.byteLength) && rec.byteLength >= 0
        ? rec.byteLength
        : 0;
    if (assetId && SHA256_HEX_RE.test(blobHash)) {
      out.push({ assetId, blobHash, byteLength });
    }
  }
  return out;
}

/**
 * Extracts `?mcpPort=...&mcpToken=...` from URL search params and immediately
 * strips them from the browser URL via history.replaceState to prevent leakage.
 */
export function extractAndStripMcpParamsFromUrl(
  locationHref: string,
  replaceUrl?: (cleanUrl: string) => void
): ParsedMcpUrlParams | null {
  try {
    const url = new URL(locationHref);
    const rawToken = url.searchParams.get('mcpToken');
    const rawPort = url.searchParams.get('mcpPort');
    if (!rawToken && !rawPort) return null;

    url.searchParams.delete('mcpToken');
    url.searchParams.delete('mcpPort');

    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    if (replaceUrl) {
      replaceUrl(cleanUrl);
    }

    const token = (rawToken ?? '').trim().toUpperCase();
    if (token.length === 0) return null;

    const parsedPort = rawPort ? Number(rawPort) : DEFAULT_BRIDGE_PORT;
    const port =
      Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
        ? parsedPort
        : DEFAULT_BRIDGE_PORT;

    return { port, token };
  } catch {
    return null;
  }
}

/**
 * Optional 100% browser-side client for the local loopback PyroLab MCP bridge (`127.0.0.1`).
 * Starts strictly DISCONNECTED with ZERO network calls until the user explicitly calls connect().
 */
export class McpBridgeClient {
  private readonly callbacks: McpBridgeClientCallbacks;
  private readonly debounceMs: number;
  private readonly maxUndoSnapshots: number;
  private readonly createEventSource: EventSourceFactory;
  private readonly fetchFn: FetchLike;

  private state: McpBridgeConnectionState = 'disconnected';
  private port = DEFAULT_BRIDGE_PORT;
  private pairingCode = '';
  private eventSource: EventSourceLike | null = null;
  private manualEditTimer: ReturnType<typeof setTimeout> | null = null;
  private applyingRemoteUpdate = false;
  private readonly undoStack: AiUndoSnapshot[] = [];

  constructor(
    callbacks: McpBridgeClientCallbacks,
    options: McpBridgeClientOptions = {}
  ) {
    this.callbacks = callbacks;
    this.debounceMs = options.debounceMs ?? 150;
    this.maxUndoSnapshots = options.maxUndoSnapshots ?? 10;
    this.createEventSource =
      options.eventSourceFactory ?? ((url) => new EventSource(url));
    this.fetchFn =
      options.fetchFn ?? ((input, init) => window.fetch(input, init));
  }

  public getState(): McpBridgeConnectionState {
    return this.state;
  }

  public isApplyingRemoteUpdate(): boolean {
    return this.applyingRemoteUpdate;
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getLatestUndoLabel(): string | null {
    return this.undoStack.length > 0
      ? this.undoStack[this.undoStack.length - 1].label
      : null;
  }

  public popUndoSnapshot(): AiUndoSnapshot | null {
    const snap = this.undoStack.pop() ?? null;
    this.callbacks.onUndoStackChange(
      this.undoStack.length,
      this.getLatestUndoLabel()
    );
    return snap;
  }

  private pushUndoSnapshot(label: string): void {
    this.undoStack.push({
      previousProject: cloneShowProject(this.callbacks.getProject()),
      previousDirty: this.callbacks.isDirty(),
      receivedAtIso: new Date().toISOString(),
      label,
    });
    if (this.undoStack.length > this.maxUndoSnapshots) {
      this.undoStack.shift();
    }
    this.callbacks.onUndoStackChange(
      this.undoStack.length,
      this.getLatestUndoLabel()
    );
  }

  private setState(next: McpBridgeConnectionState, message?: string): void {
    this.state = next;
    this.callbacks.onConnectionStateChange(next, message);
  }

  private baseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  public async connect(port: number, rawPairingCode: string): Promise<boolean> {
    const code = rawPairingCode.trim().toUpperCase();
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      this.setState('disconnected', 'Porta inválida. Use uma porta local entre 1 e 65535.');
      return false;
    }
    if (code.length < 4) {
      this.setState('disconnected', 'Informe o código curto de pareamento exibido pela IA.');
      return false;
    }

    this.disconnect(true);
    this.port = port;
    this.pairingCode = code;
    this.setState('connecting');

    // Verify token and reachability before opening SSE stream
    try {
      const res = await this.fetchFn(`${this.baseUrl()}/ping`, {
        method: 'GET',
        headers: {
          'X-PyroLab-Token': this.pairingCode,
        },
      });
      if (res.status === 401) {
        this.setState(
          'disconnected',
          'Código de pareamento inválido. Confira o código gerado pelo MCP.'
        );
        return false;
      }
      if (!res.ok) {
        this.setState(
          'disconnected',
          'Não foi possível conectar ao MCP local. Abrir/arrastar arquivos .fw/.fwc continua disponível.'
        );
        return false;
      }
    } catch {
      this.setState(
        'disconnected',
        'MCP local não encontrado em 127.0.0.1. Abrir/arrastar arquivos .fw/.fwc continua 100% disponível.'
      );
      return false;
    }

    const esUrl = `${this.baseUrl()}/events?token=${encodeURIComponent(this.pairingCode)}`;
    const es = this.createEventSource(esUrl);
    this.eventSource = es;

    es.addEventListener('connected', () => {
      if (this.eventSource !== es) return;
      this.setState('connected', 'Conectado ao MCP local.');
      void this.postState('handshake', true);
    });

    es.addEventListener('show_update', (ev) => {
      if (this.eventSource !== es) return;
      void this.handleShowUpdateEvent(ev.data);
    });

    es.addEventListener('preview_command', (ev) => {
      if (this.eventSource !== es) return;
      void this.handlePreviewCommandEvent(ev.data);
    });

    es.addEventListener('session_replaced', (ev) => {
      if (this.eventSource !== es) return;
      let reason = 'Outra aba conectou ao MCP local.';
      try {
        const parsed = JSON.parse(String(ev.data)) as { reason?: string };
        if (parsed.reason) reason = parsed.reason;
      } catch {
        // Ignore
      }
      this.cleanupTransport();
      this.setState('disconnected', reason);
    });

    es.onerror = () => {
      if (this.eventSource !== es) return;
      this.cleanupTransport();
      this.setState(
        'disconnected',
        'Conexão com o MCP local encerrada. Seu show atual foi preservado intacto.'
      );
    };

    return true;
  }

  public disconnect(silent = false): void {
    const wasActive = this.state !== 'disconnected';
    this.cleanupTransport();
    if (!silent && wasActive) {
      this.setState(
        'disconnected',
        'MCP local desconectado. Seu show atual foi preservado intacto.'
      );
    } else if (wasActive) {
      this.state = 'disconnected';
    }
  }

  private cleanupTransport(): void {
    if (this.manualEditTimer) {
      clearTimeout(this.manualEditTimer);
      this.manualEditTimer = null;
    }
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
        // Ignore
      }
      this.eventSource = null;
    }
  }

  /**
   * Called by main.ts when ShowStore mutates locally.
   * Suppressed during remote update application to prevent echo loops,
   * and debounced by 150ms during interactive dragging.
   */
  public notifyManualEdit(): void {
    if (this.state !== 'connected' || this.applyingRemoteUpdate) return;
    if (this.manualEditTimer) {
      clearTimeout(this.manualEditTimer);
    }
    this.manualEditTimer = setTimeout(() => {
      this.manualEditTimer = null;
      if (this.state === 'connected' && !this.applyingRemoteUpdate) {
        void this.postState('manual_edit', true);
      }
    }, this.debounceMs);
  }

  public notifyStatusChange(): void {
    if (this.state !== 'connected') return;
    void this.postState('status', false);
  }

  private async buildLocalAudioManifestAndBytes(): Promise<{
    manifest: AudioManifestEntry[];
    bytesByHash: Map<string, Uint8Array>;
  }> {
    const manifest: AudioManifestEntry[] = [];
    const bytesByHash = new Map<string, Uint8Array>();
    const blobs = this.callbacks.getAudioBlobs?.();
    if (!blobs) return { manifest, bytesByHash };
    const assets = this.callbacks.getProject().audioAssets ?? [];
    for (const asset of assets) {
      const bytes = blobs.get(asset.blobId);
      if (!bytes || bytes.byteLength === 0) continue;
      const blobHash = await computeSha256Hex(bytes);
      manifest.push({
        assetId: asset.id,
        blobHash,
        byteLength: bytes.byteLength,
      });
      if (!bytesByHash.has(blobHash)) {
        bytesByHash.set(blobHash, bytes);
      }
    }
    return { manifest, bytesByHash };
  }

  private async uploadBlobWithRetry(hash: string, bytes: Uint8Array): Promise<void> {
    const url = `${this.baseUrl()}/audio-blob`;
    const bodyCopy = bytes.slice();
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.state !== 'connected') return;
      try {
        const res = await this.fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-PyroLab-Token': this.pairingCode,
            'X-PyroLab-Blob-Hash': hash,
          },
          body: bodyCopy,
        });
        if (res.ok) return;
      } catch {
        // Retry once; failure does not break control state.
      }
    }
  }

  private async postState(
    reason: 'handshake' | 'manual_edit' | 'status',
    includeProject: boolean
  ): Promise<void> {
    if (this.state !== 'connected') return;
    try {
      let fwBase64: string | undefined;
      let audioManifest: AudioManifestEntry[] = [];
      let bytesByHash = new Map<string, Uint8Array>();
      if (includeProject) {
        const buf = encodeFwFile(this.callbacks.getProject());
        fwBase64 = bytesToBase64(new Uint8Array(buf));
        const local = await this.buildLocalAudioManifestAndBytes();
        audioManifest = local.manifest;
        bytesByHash = local.bytesByHash;
      }
      const res = await this.fetchFn(`${this.baseUrl()}/state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-PyroLab-Token': this.pairingCode,
        },
        body: JSON.stringify({
          reason,
          ...(fwBase64 ? { fwBase64 } : {}),
          ...(includeProject ? { audioManifest } : {}),
          mode: this.callbacks.getMode(),
          playbackState: this.callbacks.getPlaybackState(),
          playheadSec: this.callbacks.getPlayheadSec(),
          isDirty: this.callbacks.isDirty(),
          audioUnlocked: this.callbacks.isAudioUnlocked(),
          includeProject,
        }),
      });
      if (includeProject && res.ok && audioManifest.length > 0 && typeof res.json === 'function') {
        try {
          const payload = (await res.json()) as { knownBlobHashes?: unknown };
          const known = new Set(
            Array.isArray(payload?.knownBlobHashes)
              ? payload.knownBlobHashes.filter((h): h is string => typeof h === 'string')
              : []
          );
          const seenUploads = new Set<string>();
          for (const entry of audioManifest) {
            if (known.has(entry.blobHash) || seenUploads.has(entry.blobHash)) continue;
            const bytes = bytesByHash.get(entry.blobHash);
            if (!bytes) continue;
            seenUploads.add(entry.blobHash);
            void this.uploadBlobWithRetry(entry.blobHash, bytes);
          }
        } catch {
          // Ignore malformed JSON response
        }
      }
    } catch {
      // Transport errors are handled by EventSource onerror without losing local show state
    }
  }

  private async postAck(payload: Record<string, unknown>): Promise<void> {
    try {
      await this.fetchFn(`${this.baseUrl()}/ack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-PyroLab-Token': this.pairingCode,
        },
        body: JSON.stringify(payload),
      });
    } catch {
      // Best-effort ack
    }
  }

  private async reconcileRemoteAudioManifest(
    nextProject: ShowProject,
    manifest: AudioManifestEntry[],
    localByHash: Map<string, Uint8Array>
  ): Promise<void> {
    if (manifest.length === 0 || !this.callbacks.registerAudioBlob) return;
    const assets = nextProject.audioAssets ?? [];
    for (const entry of manifest) {
      const target = assets.find((a) => a.id === entry.assetId);
      if (!target) continue;

      const localBytes = localByHash.get(entry.blobHash);
      if (localBytes && localBytes.byteLength > 0) {
        // Zero-download reuse: relink existing bytes to the decoded `blobId`.
        this.callbacks.registerAudioBlob(
          target.blobId,
          localBytes,
          target.id,
          entry.blobHash
        );
        continue;
      }

      if (this.state !== 'connected') continue;
      try {
        const res = await this.fetchFn(
          `${this.baseUrl()}/audio-blob/${encodeURIComponent(entry.blobHash)}`,
          {
            method: 'GET',
            headers: {
              'X-PyroLab-Token': this.pairingCode,
            },
          }
        );
        if (!res.ok || typeof res.arrayBuffer !== 'function') {
          // 404 or missing blob: keep item pending without breaking the apply (FR-016).
          continue;
        }
        const ab = await res.arrayBuffer();
        const bytes = new Uint8Array(ab);
        if (bytes.byteLength === 0) continue;
        clientBlobHashCache.set(bytes, entry.blobHash);
        localByHash.set(entry.blobHash, bytes);
        this.callbacks.registerAudioBlob(
          target.blobId,
          bytes,
          target.id,
          entry.blobHash
        );
      } catch {
        // Non-fatal: leave item pending.
      }
    }
    this.callbacks.onAudioManifestReconciled?.(nextProject);
  }

  private async handleShowUpdateEvent(rawData: unknown): Promise<void> {
    let parsed: {
      requestId?: string;
      fwBase64?: string;
      summaryLabel?: string;
      audioManifest?: unknown;
    };
    try {
      parsed = JSON.parse(String(rawData));
    } catch {
      return;
    }

    const requestId = parsed.requestId ?? '';
    const mode = this.callbacks.getMode();

    if (mode === 'play-show') {
      await this.postAck({
        requestId,
        status: 'rejected',
        reason: 'play-show-active',
        mode,
        playbackState: this.callbacks.getPlaybackState(),
        playheadSec: this.callbacks.getPlayheadSec(),
      });
      return;
    }

    if (!parsed.fwBase64) {
      await this.postAck({
        requestId,
        status: 'error',
        reason: 'missing-payload',
        mode,
      });
      return;
    }

    try {
      const ab = base64ToArrayBuffer(parsed.fwBase64);
      const nextProject = decodeFwFile(ab);
      const label = parsed.summaryLabel?.trim() || 'Show atualizado pela IA';
      const remoteManifest = parseRemoteAudioManifest(parsed.audioManifest);

      // Index existing local blobs by SHA-256 BEFORE applying so known hashes
      // can be relinked with zero download.
      const localByHash = new Map<string, Uint8Array>();
      if (remoteManifest.length > 0) {
        const blobs = this.callbacks.getAudioBlobs?.();
        if (blobs) {
          for (const bytes of blobs.values()) {
            if (!bytes || bytes.byteLength === 0) continue;
            const hash = await computeSha256Hex(bytes);
            if (!localByHash.has(hash)) {
              localByHash.set(hash, bytes);
            }
          }
        }
      }

      const missingEntries: AudioManifestEntry[] = [];
      if (remoteManifest.length > 0 && this.callbacks.registerAudioBlob) {
        const assets = nextProject.audioAssets ?? [];
        for (const entry of remoteManifest) {
          const target = assets.find((a) => a.id === entry.assetId);
          if (!target) continue;
          const localBytes = localByHash.get(entry.blobHash);
          if (localBytes && localBytes.byteLength > 0) {
            // Zero-download, zero-re-decode reuse: relink existing bytes to the
            // newly decoded `blobId` BEFORE onApplyRemoteProject runs so the
            // selective musicPlayer cache sees them immediately (contract §4.2/§5).
            this.callbacks.registerAudioBlob(
              target.blobId,
              localBytes,
              target.id,
              entry.blobHash
            );
          } else {
            missingEntries.push(entry);
          }
        }
      }

      this.pushUndoSnapshot(label);
      this.applyingRemoteUpdate = true;
      try {
        this.callbacks.onApplyRemoteProject(nextProject, label);
      } finally {
        this.applyingRemoteUpdate = false;
      }

      await this.postAck({
        requestId,
        status: 'applied',
        reason: null,
        mode: this.callbacks.getMode(),
        playbackState: this.callbacks.getPlaybackState(),
        playheadSec: this.callbacks.getPlayheadSec(),
      });

      // Pull missing blobs AFTER ack so network transfers never hit the 3s ack timeout.
      if (missingEntries.length > 0) {
        void this.reconcileRemoteAudioManifest(
          nextProject,
          missingEntries,
          localByHash
        );
      }
    } catch (err) {
      await this.postAck({
        requestId,
        status: 'error',
        reason: err instanceof Error ? err.message : 'decode-failed',
        mode: this.callbacks.getMode(),
      });
    }
  }

  private async handlePreviewCommandEvent(rawData: unknown): Promise<void> {
    let parsed: {
      requestId?: string;
      action?: PreviewCommandAction;
      timeSec?: number;
    };
    try {
      parsed = JSON.parse(String(rawData));
    } catch {
      return;
    }

    const requestId = parsed.requestId ?? '';
    const mode = this.callbacks.getMode();

    if (mode === 'play-show') {
      await this.postAck({
        requestId,
        status: 'rejected',
        reason: 'play-show-active',
        mode,
        playbackState: this.callbacks.getPlaybackState(),
        playheadSec: this.callbacks.getPlayheadSec(),
      });
      return;
    }

    if (mode !== 'builder') {
      await this.postAck({
        requestId,
        status: 'rejected',
        reason: 'not-in-builder-mode',
        mode,
        playbackState: this.callbacks.getPlaybackState(),
        playheadSec: this.callbacks.getPlayheadSec(),
      });
      return;
    }

    const allowed: readonly PreviewCommandAction[] = [
      'seek',
      'play_preview',
      'pause_preview',
      'stop_preview',
    ];
    if (!parsed.action || !allowed.includes(parsed.action)) {
      await this.postAck({
        requestId,
        status: 'rejected',
        reason: 'unsupported-action',
        mode,
      });
      return;
    }

    const outcome = this.callbacks.onPreviewCommand(parsed.action, parsed.timeSec);
    await this.postAck({
      requestId,
      status: outcome.applied ? 'applied' : 'rejected',
      reason: outcome.reason ?? null,
      mode: this.callbacks.getMode(),
      playbackState: outcome.playbackState,
      playheadSec: outcome.playheadSec,
      audioNeedsGesture: Boolean(outcome.audioNeedsGesture),
    });
  }
}
