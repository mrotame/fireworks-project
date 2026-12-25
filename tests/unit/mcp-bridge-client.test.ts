import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { encodeFwFile } from '../../src/show/FwFormat';
import { ShowStore } from '../../src/show/ShowStore';
import { AppMode, PlaybackState, ShowProject } from '../../src/show/ShowTypes';
import {
  EventSourceLike,
  McpBridgeClient,
  extractAndStripMcpParamsFromUrl,
} from '../../src/ui/McpBridgeClient';

// ---------------------------------------------------------------------------
// Feature 016 (T025 RED) — helpers for the binary audio channel client tests.
// MUST FAIL until T032 implements differential push (audioManifest + POST
// /audio-blob only for missing hashes) and post-show_update pull/reconciliation
// (contracts/live-bridge-binary.md §3, §4, §7).
// ---------------------------------------------------------------------------

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(Buffer.from(bytes)).digest('hex');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function bodyToBytes(body: unknown): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (body && typeof (body as Blob).arrayBuffer === 'function') {
    return new Uint8Array(await (body as Blob).arrayBuffer());
  }
  throw new Error(`tipo de corpo inesperado: ${String(body)}`);
}

class FakeEventSource implements EventSourceLike {
  public readonly url: string;
  public closed = false;
  public onerror: ((ev: Event) => void) | null = null;
  private readonly listeners = new Map<string, Array<(ev: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
  }

  public addEventListener(type: string, listener: (ev: MessageEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  public emit(type: string, data: unknown): void {
    const list = this.listeners.get(type) ?? [];
    const ev = { data: typeof data === 'string' ? data : JSON.stringify(data) } as MessageEvent;
    for (const fn of list) fn(ev);
  }

  public close(): void {
    this.closed = true;
  }
}

function projectToBase64(project: ShowProject): string {
  return Buffer.from(encodeFwFile(project)).toString('base64');
}

describe('McpBridgeClient (browser-side opt-in sync)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts strictly disconnected and makes 0 network calls until connect() is called', () => {
    const fetchFn = vi.fn();
    const esFactory = vi.fn();
    const store = new ShowStore();

    const client = new McpBridgeClient(
      {
        getProject: () => store.getProject(),
        isDirty: () => store.isDirty(),
        getMode: () => 'builder',
        getPlaybackState: () => 'stopped',
        getPlayheadSec: () => 0,
        isAudioUnlocked: () => true,
        onApplyRemoteProject: () => {},
        onPreviewCommand: () => ({ applied: true, playheadSec: 0, playbackState: 'stopped' }),
        onConnectionStateChange: () => {},
        onUndoStackChange: () => {},
      },
      { fetchFn, eventSourceFactory: esFactory }
    );

    expect(client.getState()).toBe('disconnected');
    client.notifyManualEdit();
    client.notifyStatusChange();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(esFactory).not.toHaveBeenCalled();
  });

  it('strips ?mcpPort and ?mcpToken from URL immediately while returning parsed pairing params', () => {
    let replacedUrl = '';
    const parsed = extractAndStripMcpParamsFromUrl(
      'http://localhost:5173/?debug=1&mcpPort=47821&mcpToken=k7m9p2#stage',
      (clean) => {
        replacedUrl = clean;
      }
    );

    expect(parsed).toEqual({ port: 47821, token: 'K7M9P2' });
    expect(replacedUrl).toBe('/?debug=1#stage');
    expect(replacedUrl).not.toContain('mcpToken');
    expect(replacedUrl).not.toContain('mcpPort');
  });

  it('applies remote updates with undo snapshot, suppresses echo loops, and protects Play Show', async () => {
    vi.useFakeTimers();

    const store = new ShowStore();
    store.setTitle('Show Original');
    let mode: AppMode = 'builder';
    const playbackState: PlaybackState = 'stopped';
    let fakeEs: FakeEventSource | null = null;
    const postedCalls: Array<{ url: string; body?: Record<string, unknown> }> = [];

    const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
      postedCalls.push({
        url: input,
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined,
      });
      return { ok: true, status: 200 };
    });

    const undoUpdates: Array<{ count: number; label: string | null }> = [];

    const client = new McpBridgeClient(
      {
        getProject: () => store.getProject(),
        isDirty: () => store.isDirty(),
        getMode: () => mode,
        getPlaybackState: () => playbackState,
        getPlayheadSec: () => store.getProject().view.playheadSec,
        isAudioUnlocked: () => true,
        onApplyRemoteProject: (proj) => {
          store.loadProject(proj);
          // Simulate main.ts store subscription calling notifyManualEdit during remote apply
          client.notifyManualEdit();
        },
        onPreviewCommand: () => ({
          applied: true,
          playheadSec: 5,
          playbackState: 'playing',
        }),
        onConnectionStateChange: () => {},
        onUndoStackChange: (count, label) => undoUpdates.push({ count, label }),
      },
      {
        debounceMs: 150,
        fetchFn,
        eventSourceFactory: (url) => {
          fakeEs = new FakeEventSource(url);
          return fakeEs;
        },
      }
    );

    const ok = await client.connect(47821, 'K7M9P2');
    expect(ok).toBe(true);
    fakeEs!.emit('connected', { protocolVersion: 1, serverRevision: 1, hasServerDraft: false });
    await Promise.resolve();
    expect(client.getState()).toBe('connected');

    // Clear initial ping + handshake calls
    postedCalls.length = 0;

    // 1. Remote show_update in builder mode applies and pushes undo snapshot without echoing POST /state
    const aiStore = new ShowStore();
    aiStore.setTitle('Show da IA');
    fakeEs!.emit('show_update', {
      requestId: 'req-1',
      revision: 2,
      fwBase64: projectToBase64(aiStore.getProject()),
      summaryLabel: 'Novo finale',
    });
    await Promise.resolve();
    vi.advanceTimersByTime(300);

    expect(store.getProject().title).toBe('Show da IA');
    expect(client.getUndoCount()).toBe(1);
    expect(undoUpdates[undoUpdates.length - 1]).toEqual({
      count: 1,
      label: 'Novo finale',
    });
    // Only POST /ack should have been sent — NO echoed POST /state!
    expect(postedCalls.some((c) => c.url.endsWith('/ack'))).toBe(true);
    expect(postedCalls.some((c) => c.url.endsWith('/state'))).toBe(false);

    // 2. Pop undo snapshot restores original project
    const snap = client.popUndoSnapshot();
    expect(snap?.previousProject.title).toBe('Show Original');

    // 3. Play Show mode rejects both show_update and preview_command without touching store
    postedCalls.length = 0;
    mode = 'play-show';
    const thirdStore = new ShowStore();
    thirdStore.setTitle('Bloqueado');
    fakeEs!.emit('show_update', {
      requestId: 'req-2',
      revision: 3,
      fwBase64: projectToBase64(thirdStore.getProject()),
      summaryLabel: 'Tentativa',
    });
    fakeEs!.emit('preview_command', {
      requestId: 'req-3',
      action: 'pause_preview',
    });
    await Promise.resolve();

    expect(store.getProject().title).toBe('Show da IA');
    const acks = postedCalls.filter((c) => c.url.endsWith('/ack'));
    expect(acks).toHaveLength(2);
    expect(acks[0].body?.status).toBe('rejected');
    expect(acks[0].body?.reason).toBe('play-show-active');
    expect(acks[1].body?.status).toBe('rejected');
    expect(acks[1].body?.reason).toBe('play-show-active');

    // 4. Disconnect closes EventSource cleanly and preserves store intact
    client.disconnect();
    expect(fakeEs!.closed).toBe(true);
    expect(client.getState()).toBe('disconnected');
    expect(store.getProject().title).toBe('Show da IA');
  });

  // -------------------------------------------------------------------------
  // Feature 016 (T025 RED) — push por diferença + pull/reconciliação.
  // FALHAM até T032 (contracts/live-bridge-binary.md §3, §4, §7).
  // -------------------------------------------------------------------------

  function buildBridgeTestClient(
    store: ShowStore,
    fetchFn: (input: string, init?: RequestInit) => Promise<{ ok: boolean; status: number }>
  ): { client: McpBridgeClient; getEs: () => FakeEventSource | null } {
    let fakeEs: FakeEventSource | null = null;
    const client = new McpBridgeClient(
      {
        getProject: () => store.getProject(),
        isDirty: () => store.isDirty(),
        getMode: () => 'builder',
        getPlaybackState: () => 'stopped',
        getPlayheadSec: () => 0,
        isAudioUnlocked: () => true,
        onApplyRemoteProject: (proj) => {
          store.loadProject(proj);
        },
        getAudioBlobs: () => store.getAudioBlobs(),
        registerAudioBlob: (blobId, bytes) => {
          store.registerAudioBlob(blobId, bytes);
        },
        onPreviewCommand: () => ({ applied: true, playheadSec: 0, playbackState: 'stopped' }),
        onConnectionStateChange: () => {},
        onUndoStackChange: () => {},
      },
      {
        debounceMs: 20,
        fetchFn,
        eventSourceFactory: (url) => {
          fakeEs = new FakeEventSource(url);
          return fakeEs;
        },
      }
    );
    return { client, getEs: () => fakeEs };
  }

  it('Feature 016 (T025): push por diferença — /state leva audioManifest e só faz POST /audio-blob para hashes faltantes', async () => {
    const store = new ShowStore();
    store.setTitle('Aba com música');
    const bytesA = new Uint8Array(2048).fill(11);
    const hashA = sha256Hex(bytesA);
    const importedA = store.importAudioAsset({
      name: 'trilha.wav',
      format: 'wav',
      durationSec: 2,
      bytes: bytesA,
    });
    const bytesB = new Uint8Array(1024).fill(22);
    const hashB = sha256Hex(bytesB);
    const importedB = store.importAudioAsset({
      name: 'trilha-b.wav',
      format: 'wav',
      durationSec: 1,
      bytes: bytesB,
    });
    if (!importedA.ok || !importedB.ok) throw new Error('imports locais falharam');

    const postedStates: Array<Record<string, unknown>> = [];
    const blobPosts: Array<{ hash: string | null; bytes: Uint8Array }> = [];
    let knownHashes: string[] = [hashA]; // servidor já conhece só o A

    const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/state')) {
        const body = init?.body
          ? (JSON.parse(String(init.body)) as Record<string, unknown>)
          : {};
        postedStates.push(body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            serverRevision: 1,
            knownBlobHashes: [...knownHashes],
          }),
        };
      }
      if (url.includes('/audio-blob')) {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        blobPosts.push({
          hash: headers['X-PyroLab-Blob-Hash'] ?? null,
          bytes: await bodyToBytes(init?.body),
        });
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });

    const { client, getEs } = buildBridgeTestClient(store, fetchFn);
    const ok = await client.connect(47821, 'K7M9P2');
    expect(ok).toBe(true);
    getEs()!.emit('connected', {
      protocolVersion: 1,
      serverRevision: 1,
      hasServerDraft: false,
    });
    await sleep(80);

    // 1) O /state do handshake carrega audioManifest com os hashes reais.
    const hs = postedStates.find((b) => b.reason === 'handshake');
    expect(hs).toBeDefined();
    const manifest = hs!.audioManifest as Array<{
      assetId: string;
      blobHash: string;
      byteLength: number;
    }>;
    expect(Array.isArray(manifest)).toBe(true);
    expect(manifest.map((m) => m.blobHash).sort()).toEqual([hashA, hashB].sort());
    expect(manifest.map((m) => m.byteLength).sort()).toEqual([1024, 2048]);

    // 2) POST /audio-blob SOMENTE para o hash faltante (B), com header certo.
    expect(blobPosts).toHaveLength(1);
    expect(blobPosts[0].hash).toBe(hashB);
    expect(Buffer.from(blobPosts[0].bytes).equals(Buffer.from(bytesB))).toBe(true);

    // 3) Edição de FOGOS (debounce) NÃO toca o canal binário: novo /state sem
    // reenvio de blob já conhecido pelo servidor.
    postedStates.length = 0;
    blobPosts.length = 0;
    knownHashes = [hashA, hashB];
    const fwTrackId = store.getProject().tracks[0].id;
    store.addCue({
      trackId: fwTrackId,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 4,
      x: 0.5,
      y: 0.3,
    });
    client.notifyManualEdit();
    await sleep(120);

    const fwStates = postedStates.filter((b) => b.reason === 'manual_edit');
    expect(fwStates.length).toBeGreaterThanOrEqual(1);
    expect(blobPosts).toHaveLength(0); // nenhum blob retransmitido
  });

  it('Feature 016 (T025): pull pós-show_update reconcilia por assetId/blobHash — reaproveita locais, baixa faltantes e tolera 404', async () => {
    const store = new ShowStore();
    store.setTitle('Aba Local');

    // Bytes que a aba JÁ possui localmente (importados antes da conexão —
    // o cache por hash do cliente os conhece sem novo download).
    const localBytes = new Uint8Array(1500).fill(33);
    const localHash = sha256Hex(localBytes);
    const localImport = store.importAudioAsset({
      name: 'local.wav',
      format: 'wav',
      durationSec: 1,
      bytes: localBytes,
    });
    if (!localImport.ok) throw new Error('import local falhou');

    // Projeto remoto LEVE (metadados sem bytes) com 3 assets: um cujo hash a
    // aba já tem, outro cujo hash só o servidor tem (download) e um com 404.
    const remoteStore = new ShowStore();
    remoteStore.setTitle('Show Remoto');
    const assetKnown = remoteStore.importAudioAsset({
      name: 'conhecida.wav',
      format: 'wav',
      durationSec: 1,
      bytes: localBytes,
    });
    const remoteOnly = new Uint8Array(900).fill(44);
    const assetDownload = remoteStore.importAudioAsset({
      name: 'download.wav',
      format: 'wav',
      durationSec: 1,
      bytes: remoteOnly,
    });
    const missingBytes = new Uint8Array(7).fill(55); // servidor NÃO tem estes
    const missingHash = sha256Hex(missingBytes);
    const assetMissing = remoteStore.importAudioAsset({
      name: 'perdida.wav',
      format: 'wav',
      durationSec: 1,
      bytes: missingBytes,
    });
    if (!assetKnown.ok || !assetDownload.ok || !assetMissing.ok) {
      throw new Error('imports remotos falharam');
    }
    const lightB64 = Buffer.from(
      encodeFwFile(remoteStore.getProject())
    ).toString('base64');

    const getBlobCalls: string[] = [];
    const fetchFn = vi.fn(async (input: string, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/audio-blob/')) {
        const hash = url.split('/audio-blob/')[1];
        getBlobCalls.push(hash);
        if (hash === sha256Hex(remoteOnly)) {
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () =>
              remoteOnly.buffer.slice(
                remoteOnly.byteOffset,
                remoteOnly.byteOffset + remoteOnly.byteLength
              ) as ArrayBuffer,
          };
        }
        return { ok: false, status: 404, json: async () => ({ error: 'BLOB_NOT_FOUND' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, serverRevision: 1, knownBlobHashes: [] }),
      };
    });

    const { client, getEs } = buildBridgeTestClient(store, fetchFn);
    const ok = await client.connect(47821, 'K7M9P2');
    expect(ok).toBe(true);
    getEs()!.emit('connected', {
      protocolVersion: 1,
      serverRevision: 1,
      hasServerDraft: false,
    });
    await sleep(60);

    getEs()!.emit('show_update', {
      requestId: 'req-100',
      revision: 7,
      fwBase64: lightB64,
      summaryLabel: 'Show remoto com música',
      audioManifest: [
        { assetId: assetKnown.asset!.id, blobHash: localHash, byteLength: localBytes.length },
        {
          assetId: assetDownload.asset!.id,
          blobHash: sha256Hex(remoteOnly),
          byteLength: remoteOnly.length,
        },
        { assetId: assetMissing.asset!.id, blobHash: missingHash, byteLength: 7 },
      ],
    });
    await sleep(150);

    // Apply aconteceu: projeto remoto substituiu o local.
    expect(store.getProject().title).toBe('Show Remoto');
    const applied = store.getProject().audioAssets ?? [];
    expect(applied).toHaveLength(3);

    // Hash conhecido localmente ⇒ reutilizado SEM GET (zero download).
    expect(getBlobCalls).not.toContain(localHash);
    const knownBlob = store.getAudioBlob(
      applied.find((a) => a.name === 'conhecida.wav')!.blobId
    );
    expect(knownBlob).not.toBeNull();
    expect(Buffer.from(knownBlob!).equals(Buffer.from(localBytes))).toBe(true);

    // Hash faltante no cliente ⇒ GET único com os bytes corretos registrados.
    expect(getBlobCalls.filter((h) => h === sha256Hex(remoteOnly))).toHaveLength(1);
    const dlBlob = store.getAudioBlob(
      applied.find((a) => a.name === 'download.wav')!.blobId
    );
    expect(dlBlob).not.toBeNull();
    expect(Buffer.from(dlBlob!).equals(Buffer.from(remoteOnly))).toBe(true);

    // 404 ⇒ item segue PENDENTE (sem bytes) sem quebrar o apply.
    const missingBlob = store.getAudioBlob(
      applied.find((a) => a.name === 'perdida.wav')!.blobId
    );
    expect(missingBlob === null || missingBlob.byteLength === 0).toBe(true);

    // Conexão permanece saudável após a pendência.
    expect(client.getState()).toBe('connected');
  });

  it('Feature 016 review fix: relinks locally known audio blobs BEFORE onApplyRemoteProject so cached buffers are not dropped', async () => {
    const store = new ShowStore();
    const localBytes = new Uint8Array(1200).fill(77);
    const localHash = sha256Hex(localBytes);
    const localImp = store.importAudioAsset({
      name: 'cached.wav',
      format: 'wav',
      durationSec: 2,
      bytes: localBytes,
    });
    if (!localImp.ok) throw new Error('import local falhou');

    const remoteStore = new ShowStore();
    const remoteImp = remoteStore.importAudioAsset({
      name: 'cached.wav',
      format: 'wav',
      durationSec: 2,
      bytes: localBytes,
    });
    if (!remoteImp.ok) throw new Error('import remoto falhou');
    const lightB64 = Buffer.from(encodeFwFile(remoteStore.getProject())).toString('base64');

    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, serverRevision: 1, knownBlobHashes: [localHash] }),
    }));

    let blobPresentDuringApply = false;
    const client = new McpBridgeClient(
      {
        getProject: () => store.getProject(),
        getMode: () => 'builder',
        getPlaybackState: () => 'stopped',
        getPlayheadSec: () => 0,
        isDirty: () => store.isDirty(),
        isAudioUnlocked: () => true,
        onApplyRemoteProject: (proj) => {
          store.loadProject(proj);
          const target = proj.audioAssets?.[0];
          const bytes = target ? store.getAudioBlob(target.blobId) : null;
          blobPresentDuringApply = Boolean(bytes && bytes.byteLength === localBytes.length);
        },
        getAudioBlobs: () => store.getAudioBlobs(),
        registerAudioBlob: (blobId, bytes) => {
          store.registerAudioBlob(blobId, bytes);
        },
        onPreviewCommand: () => ({ applied: true, playheadSec: 0, playbackState: 'stopped' }),
        onConnectionStateChange: () => {},
        onUndoStackChange: () => {},
      },
      {
        fetchFn: fetchFn as unknown as FetchLike,
        eventSourceFactory: (url) => {
          lastEs = new FakeEventSource(url);
          return lastEs;
        },
        debounceMs: 25,
      }
    );
    let lastEs: FakeEventSource | null = null;

    await client.connect(47821, 'K7M9P2');
    lastEs!.emit('connected', {
      protocolVersion: 1,
      serverRevision: 1,
      hasServerDraft: false,
    });
    await sleep(40);

    lastEs!.emit('show_update', {
      requestId: 'req-prelink',
      revision: 2,
      fwBase64: lightB64,
      summaryLabel: 'Só fogos alterados',
      audioManifest: [
        { assetId: remoteImp.asset!.id, blobHash: localHash, byteLength: localBytes.length },
      ],
    });
    await sleep(80);

    expect(blobPresentDuringApply).toBe(true);
  });
});
