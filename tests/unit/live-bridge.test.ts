import * as http from 'node:http';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveBridgeServer } from '../../src/mcp/LiveBridgeServer';
import { McpShowSession } from '../../src/mcp/ShowSession';
import { decodeFwFileWithBlobs, encodeFwFile } from '../../src/show/FwFormat';
import { ShowStore } from '../../src/show/ShowStore';

interface ParsedSseEvent {
  event: string;
  data: Record<string, unknown>;
}

function openSseStream(
  port: number,
  token: string
): Promise<{
  req: http.ClientRequest;
  res: http.IncomingMessage;
  events: ParsedSseEvent[];
  waitForEvent: (name: string, timeoutMs?: number) => Promise<ParsedSseEvent>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: `/events?token=${encodeURIComponent(token)}`,
        method: 'GET',
      },
      (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Unexpected SSE status ${res.statusCode}`));
          return;
        }
        const events: ParsedSseEvent[] = [];
        const waiters: Array<{
          name: string;
          resolve: (ev: ParsedSseEvent) => void;
        }> = [];
        let buffer = '';

        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          let idx: number;
          while ((idx = buffer.indexOf('\n\n')) !== -1) {
            const raw = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            if (!raw.trim() || raw.startsWith(':')) continue;
            let eventName = 'message';
            let dataText = '';
            for (const line of raw.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataText += line.slice(5).trim();
              }
            }
            if (!dataText) continue;
            const parsed: ParsedSseEvent = {
              event: eventName,
              data: JSON.parse(dataText) as Record<string, unknown>,
            };
            events.push(parsed);
            for (let i = waiters.length - 1; i >= 0; i--) {
              if (waiters[i].name === eventName) {
                const w = waiters.splice(i, 1)[0];
                w.resolve(parsed);
              }
            }
          }
        });

        const waitForEvent = (
          name: string,
          timeoutMs = 2000
        ): Promise<ParsedSseEvent> => {
          const existing = events.find((e) => e.event === name);
          if (existing) return Promise.resolve(existing);
          return new Promise((resEv, rejEv) => {
            const timer = setTimeout(
              () => rejEv(new Error(`Timeout waiting for SSE event "${name}"`)),
              timeoutMs
            );
            waiters.push({
              name,
              resolve: (ev) => {
                clearTimeout(timer);
                resEv(ev);
              },
            });
          });
        };

        resolve({
          req,
          res,
          events,
          waitForEvent,
          close: () => {
            req.destroy();
            res.destroy();
          },
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function postJson(
  port: number,
  pathname: string,
  token: string | null,
  body: Record<string, unknown>
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-PyroLab-Token': token } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

// ---------------------------------------------------------------------------
// Feature 016 (T025 RED) — helpers for the binary audio channel tests.
// MUST FAIL until T031a/T031b implement POST/GET /audio-blob, the CORS header
// release, /state manifest reconciliation + knownBlobHashes and the LIGHT
// syncToBrowser (contracts/live-bridge-binary.md §2–§4, §7).
// ---------------------------------------------------------------------------

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(Buffer.from(bytes)).digest('hex');
}

function buildAudioBytes(seed: number, length = 1024): Uint8Array {
  return new Uint8Array(length).fill(seed);
}

async function postAudioBlob(
  port: number,
  token: string | null,
  hash: string | null,
  body: Uint8Array
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
  };
  if (token) headers['X-PyroLab-Token'] = token;
  if (hash !== null) headers['X-PyroLab-Blob-Hash'] = hash;
  return fetch(`http://127.0.0.1:${port}/audio-blob`, {
    method: 'POST',
    headers,
    body: Buffer.from(body),
  });
}

describe('LiveBridgeServer (127.0.0.1 loopback HTTP+SSE)', () => {
  let session: McpShowSession;
  let bridge: LiveBridgeServer;

  beforeEach(async () => {
    session = new McpShowSession();
    bridge = new LiveBridgeServer(session, {
      preferredPort: 0,
      ackTimeoutMs: 1500,
      heartbeatIntervalMs: 60000,
    });
    await bridge.ensureStarted();
  });

  afterEach(async () => {
    await bridge.close();
  });

  it('binds strictly to 127.0.0.1 and enforces pairing code auth (401 vs 200)', async () => {
    const status = bridge.getStatus();
    expect(status.running).toBe(true);
    expect(status.host).toBe('127.0.0.1');
    expect(status.port).toBeGreaterThan(0);
    expect(status.pairingCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(status.connectUrl).toContain(`mcpPort=${status.port}`);
    expect(status.connectUrl).toContain(`mcpToken=${status.pairingCode}`);

    const badPing = await fetch(`http://127.0.0.1:${status.port}/ping`, {
      headers: { 'X-PyroLab-Token': 'WRONG1' },
    });
    expect(badPing.status).toBe(401);

    const badSse = await fetch(
      `http://127.0.0.1:${status.port}/events?token=WRONG1`
    );
    expect(badSse.status).toBe(401);

    const badState = await postJson(status.port, '/state', null, {
      reason: 'status',
    });
    expect(badState.status).toBe(401);

    const okPing = await fetch(`http://127.0.0.1:${status.port}/ping`, {
      headers: { 'X-PyroLab-Token': status.pairingCode },
    });
    expect(okPing.status).toBe(200);
  });

  it('preserves non-empty MCP draft on handshake, mirrors manual_edit immediately, and supports sync + preview ack', async () => {
    // AI already built a draft before browser connects
    session.createShow({ title: 'Rascunho da IA', durationSec: 40 });
    session.addCues({
      cues: [{ type: 'peony', colorPalette: 'gold', startTime: 2.0, x: 0.5, y: 0.25 }],
    });

    const { port, pairingCode } = bridge.getStatus();
    const sse = await openSseStream(port, pairingCode);

    try {
      const connEv = await sse.waitForEvent('connected');
      expect(connEv.data.hasServerDraft).toBe(true);
      expect(bridge.isConnected()).toBe(true);

      // Browser sends empty handshake -> MUST NOT overwrite AI draft!
      const emptyBrowser = new ShowStore();
      emptyBrowser.setTitle('Aba Vazia');
      const emptyB64 = Buffer.from(encodeFwFile(emptyBrowser.getProject())).toString(
        'base64'
      );

      const hsRes = await postJson(port, '/state', pairingCode, {
        reason: 'handshake',
        fwBase64: emptyB64,
        mode: 'builder',
        playbackState: 'stopped',
        playheadSec: 0,
        isDirty: false,
        audioUnlocked: true,
        includeProject: true,
      });
      expect(hsRes.status).toBe(200);
      expect(session.getProject().title).toBe('Rascunho da IA');
      expect(session.getProject().cues).toHaveLength(1);

      // Push AI draft to browser and verify SSE show_update + ack round-trip
      const syncPromise = bridge.syncToBrowser('Show inicial');
      const updateEv = await sse.waitForEvent('show_update');
      expect(updateEv.data.summaryLabel).toBe('Show inicial');
      expect(typeof updateEv.data.fwBase64).toBe('string');

      await postJson(port, '/ack', pairingCode, {
        requestId: updateEv.data.requestId,
        status: 'applied',
        reason: null,
        mode: 'builder',
        playbackState: 'stopped',
        playheadSec: 0,
      });

      const synced = await syncPromise;
      expect(synced.synced).toBe(true);
      expect(synced.undoSnapshotSaved).toBe(true);

      // Browser manual edit with fixed trajectory, night-beach scenario, custom 3D camera & v6 launch depths MUST immediately update MCP session
      const editedStore = new ShowStore();
      editedStore.setTitle('Editado Manualmente');
      editedStore.updateSettings({
        scenario: 'night-beach',
        camera: { x: -16, y: 20, z: 54, yawDeg: 25, pitchDeg: -3 },
        launchDepthCm: 2100,
      });
      const layer2 = editedStore.addLayer('Camada Distante', {
        launchDepthCm: 3400,
      })!;
      const trackId = editedStore.getProject().tracks[0].id;
      editedStore.addCue({
        trackId,
        type: 'chrysanthemum',
        colorPalette: 'gold',
        startTime: 1.0,
        x: 0.65,
        y: 0.24,
        launchX: 0.2,
        launchAngleDeg: 38,
        swayIntensity: 0,
      });
      const editedB64 = Buffer.from(encodeFwFile(editedStore.getProject())).toString(
        'base64'
      );
      await postJson(port, '/state', pairingCode, {
        reason: 'manual_edit',
        fwBase64: editedB64,
        mode: 'builder',
        playbackState: 'stopped',
        playheadSec: 4.5,
        isDirty: true,
        audioUnlocked: true,
        includeProject: true,
      });
      expect(session.getProject().title).toBe('Editado Manualmente');
      expect(session.lastMutationSource).toBe('browser');
      expect(session.getProject().settings.scenario).toBe('night-beach');
      expect(session.getProject().settings.launchDepthCm).toBe(2100);
      expect(
        session.getProject().layers.find((l) => l.id === layer2.layer.id)?.launchDepthCm
      ).toBe(3400);
      expect(session.getProject().settings.camera).toEqual({
        x: -16,
        y: 20,
        z: 54,
        yawDeg: 25,
        pitchDeg: -3,
      });
      expect(session.getProject().cues[0]).toMatchObject({
        launchX: 0.2,
        launchAngleDeg: 38,
        swayIntensity: 0,
      });

      // Preview command round-trip
      const prevPromise = bridge.controlBrowserPreview('play_preview', 5.0);
      const prevEv = await sse.waitForEvent('preview_command');
      expect(prevEv.data.action).toBe('play_preview');
      expect(prevEv.data.timeSec).toBe(5.0);

      await postJson(port, '/ack', pairingCode, {
        requestId: prevEv.data.requestId,
        status: 'applied',
        mode: 'builder',
        playbackState: 'playing',
        playheadSec: 5.0,
        audioNeedsGesture: true,
      });

      const prevRes = await prevPromise;
      expect(prevRes.executed).toBe(true);
      expect(prevRes.playbackState).toBe('playing');
      expect(prevRes.audioNeedsGesture).toBe(true);
    } finally {
      sse.close();
    }
  });

  it('rejects sync_to_browser and control_browser_preview safely when Play Show is active', async () => {
    const { port, pairingCode } = bridge.getStatus();
    const sse = await openSseStream(port, pairingCode);

    try {
      await sse.waitForEvent('connected');
      await postJson(port, '/state', pairingCode, {
        reason: 'status',
        mode: 'play-show',
        playbackState: 'playing',
        playheadSec: 12.0,
        isDirty: false,
        audioUnlocked: true,
        includeProject: false,
      });

      await expect(bridge.syncToBrowser('Tentativa')).rejects.toMatchObject({
        code: 'PLAY_SHOW_ACTIVE',
      });
      await expect(
        bridge.controlBrowserPreview('pause_preview')
      ).rejects.toMatchObject({
        code: 'PLAY_SHOW_ACTIVE',
      });
    } finally {
      sse.close();
    }
  });

  // -----------------------------------------------------------------------
  // Feature 016 (T025 RED) — canal binário de áudio (contracts §2, §6, §7).
  // Estes testes FALHAM até T031a/T031b implementarem POST/GET /audio-blob,
  // a liberação do header CORS, a reconciliação de /state com knownBlobHashes
  // e o syncToBrowser LEVE + audioManifest.
  // -----------------------------------------------------------------------

  it('Feature 016 (T025): POST /audio-blob exige auth e hash SHA-256 válido; limite generoso (> 2 MB)', async () => {
    const { port, pairingCode } = bridge.getStatus();
    const bytes = buildAudioBytes(7, 2048);
    const hash = sha256Hex(bytes);

    // Sem token ⇒ 401 (auth idêntica ao restante da ponte).
    const noToken = await postAudioBlob(port, null, hash, bytes);
    expect(noToken.status).toBe(401);

    // Header ausente/vazio/inválido ⇒ recusa 4xx.
    const missingHash = await postAudioBlob(port, pairingCode, null, bytes);
    expect(missingHash.status).toBeGreaterThanOrEqual(400);
    expect(missingHash.status).toBeLessThan(500);

    const emptyHash = await postAudioBlob(port, pairingCode, '', bytes);
    expect(emptyHash.status).toBeGreaterThanOrEqual(400);
    expect(emptyHash.status).toBeLessThan(500);

    const badHash = await postAudioBlob(port, pairingCode, 'nao-e-sha256', bytes);
    expect(badHash.status).toBeGreaterThanOrEqual(400);
    expect(badHash.status).toBeLessThan(500);

    // Upload válido ⇒ 200 (staging transitório aguardando o próximo /state).
    const ok = await postAudioBlob(port, pairingCode, hash, bytes);
    expect(ok.status).toBe(200);
    const okJson = (await ok.json()) as { ok?: boolean };
    expect(okJson.ok).toBe(true);

    // Limite PRÓPRIO generoso: NÃO o MAX_BODY_BYTES de 2 MB do JSON de controle.
    const bigBytes = buildAudioBytes(3, 3 * 1024 * 1024);
    const bigHash = sha256Hex(bigBytes);
    const big = await postAudioBlob(port, pairingCode, bigHash, bigBytes);
    expect(big.status).toBe(200);

    // GET devolve os bytes exatos (octet-stream) — somente com auth.
    const got = await fetch(`http://127.0.0.1:${port}/audio-blob/${hash}`, {
      headers: { 'X-PyroLab-Token': pairingCode },
    });
    expect(got.status).toBe(200);
    expect((got.headers.get('content-type') ?? '').toLowerCase()).toContain(
      'octet-stream'
    );
    const gotBytes = new Uint8Array(await got.arrayBuffer());
    expect(Buffer.from(gotBytes).equals(Buffer.from(bytes))).toBe(true);

    const gotNoToken = await fetch(`http://127.0.0.1:${port}/audio-blob/${hash}`);
    expect(gotNoToken.status).toBe(401);

    // Hash desconhecido ⇒ 404.
    const unknownHash = sha256Hex(buildAudioBytes(99, 8));
    const missing = await fetch(`http://127.0.0.1:${port}/audio-blob/${unknownHash}`, {
      headers: { 'X-PyroLab-Token': pairingCode },
    });
    expect(missing.status).toBe(404);
  });

  it('Feature 016 (T025): preflight OPTIONS libera X-PyroLab-Blob-Hash em Access-Control-Allow-Headers', async () => {
    const { port } = bridge.getStatus();
    const res = await fetch(`http://127.0.0.1:${port}/audio-blob`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers':
          'content-type, x-pyrolab-token, x-pyrolab-blob-hash',
      },
    });
    expect(res.status).toBe(204);
    const allowHeaders = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    expect(allowHeaders).toContain('x-pyrolab-blob-hash');
  });

  it('Feature 016 (T025): /state reconcilia audioManifest com os blob-fw-* do decode e devolve knownBlobHashes', async () => {
    const { port, pairingCode } = bridge.getStatus();

    // Bytes enviados ANTES do /state ficam em staging aguardando a associação.
    const bytes = buildAudioBytes(11, 4096);
    const hash = sha256Hex(bytes);
    const staged = await postAudioBlob(port, pairingCode, hash, bytes);
    expect(staged.status).toBe(200);

    // Projeto LEVE do navegador: metadados do asset presentes, bytes fora.
    const remoteStore = new ShowStore();
    remoteStore.setTitle('Show com música');
    const imported = remoteStore.importAudioAsset({
      name: 'trilha.wav',
      format: 'wav',
      durationSec: 2,
      bytes,
    });
    if (!imported.ok) throw new Error('import local falhou');
    const assetId = imported.asset!.id;
    const lightB64 = Buffer.from(encodeFwFile(remoteStore.getProject())).toString('base64');

    const stateRes = await postJson(port, '/state', pairingCode, {
      reason: 'manual_edit',
      fwBase64: lightB64,
      mode: 'builder',
      playbackState: 'stopped',
      playheadSec: 0,
      isDirty: true,
      audioUnlocked: true,
      includeProject: true,
      audioManifest: [{ assetId, blobHash: hash, byteLength: bytes.length }],
    });
    expect(stateRes.status).toBe(200);

    // Resposta do /state ganha knownBlobHashes (registro vivo + staging).
    const known = stateRes.json.knownBlobHashes;
    expect(Array.isArray(known)).toBe(true);
    expect(known as string[]).toContain(hash);

    // Reconciliação: bytes do staging ligados ao blob-fw-* regenerado pelo decode.
    const decodedAsset = session.getProject().audioAssets?.[0];
    expect(decodedAsset?.name).toBe('trilha.wav');
    const registered = session.store.getAudioBlob(decodedAsset!.blobId);
    expect(registered).not.toBeNull();
    expect(Buffer.from(registered!).equals(Buffer.from(bytes))).toBe(true);
  });

  it('Feature 016 (T025): reconexão/nova pareagem nunca apaga áudio já importado na ShowSession', async () => {
    const { port, pairingCode } = bridge.getStatus();

    // Áudio importado direto na sessão (ex.: via manage_audio) ANTES de qualquer aba.
    const bytes = buildAudioBytes(23, 3072);
    const hash = sha256Hex(bytes);
    const imported = session.store.importAudioAsset({
      name: 'importada-mcp.wav',
      format: 'wav',
      durationSec: 1.5,
      bytes,
    });
    if (!imported.ok) throw new Error('import inicial falhou');
    const blobId = imported.asset!.blobId;

    // Aba 1 conecta e é substituída pela aba 2 (session_replaced).
    const sse1 = await openSseStream(port, pairingCode);
    await sse1.waitForEvent('connected');
    sse1.close();
    const sse2 = await openSseStream(port, pairingCode);
    try {
      await sse2.waitForEvent('connected');

      // /state de status NÃO apaga o registro vivo de áudio.
      const stateRes = await postJson(port, '/state', pairingCode, {
        reason: 'status',
        mode: 'builder',
        playbackState: 'stopped',
        playheadSec: 0,
        isDirty: false,
        audioUnlocked: true,
        includeProject: false,
      });
      expect(stateRes.status).toBe(200);
      const known = stateRes.json.knownBlobHashes as string[] | undefined;
      expect(Array.isArray(known)).toBe(true);
      expect(known!).toContain(hash);

      // O áudio continua íntegro na ShowSession após a troca de aba...
      const stillThere = session.store.getAudioBlob(blobId);
      expect(stillThere).not.toBeNull();
      expect(Buffer.from(stillThere!).equals(Buffer.from(bytes))).toBe(true);

      // ...e continua servível pelo canal binário (fonte única da verdade: store).
      const got = await fetch(`http://127.0.0.1:${port}/audio-blob/${hash}`, {
        headers: { 'X-PyroLab-Token': pairingCode },
      });
      expect(got.status).toBe(200);
    } finally {
      sse2.close();
    }
  });

  it('Feature 016 (T025): syncToBrowser envia fwBase64 LEVE (zero bytes de áudio no SSE) + audioManifest', async () => {
    session.createShow({ title: 'Show com trilha', durationSec: 30 });
    const bytes = buildAudioBytes(31, 5120);
    const hash = sha256Hex(bytes);
    const imported = session.store.importAudioAsset({
      name: 'trilha.wav',
      format: 'wav',
      durationSec: 2.5,
      bytes,
    });
    if (!imported.ok) throw new Error('import falhou');
    const assetId = imported.asset!.id;

    const { port, pairingCode } = bridge.getStatus();
    const sse = await openSseStream(port, pairingCode);
    try {
      await sse.waitForEvent('connected');
      const syncPromise = bridge.syncToBrowser('Trilha pronta');
      // Evita unhandled rejection caso um assert falhe antes do ack.
      syncPromise.catch(() => {});
      const ev = await sse.waitForEvent('show_update');

      // Manifest com o hash real do asset (bytes > 0 no servidor).
      const manifest = ev.data.audioManifest as
        | Array<{ assetId: string; blobHash: string; byteLength: number }>
        | undefined;
      expect(Array.isArray(manifest)).toBe(true);
      expect(manifest).toContainEqual(
        expect.objectContaining({ assetId, blobHash: hash, byteLength: bytes.length })
      );

      // fwBase64 LEVE: o decode NÃO pode trazer os bytes de áudio no SSE.
      const raw = Buffer.from(String(ev.data.fwBase64), 'base64');
      const decoded = decodeFwFileWithBlobs(
        raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer
      );
      const decodedAsset = decoded.project.audioAssets?.find((a) => a.id === assetId);
      expect(decodedAsset).toBeDefined();
      const embedded = decoded.audioBlobs.get(decodedAsset!.blobId);
      expect(embedded ? embedded.byteLength : 0).toBe(0);

      await postJson(port, '/ack', pairingCode, {
        requestId: ev.data.requestId,
        status: 'applied',
        reason: null,
        mode: 'builder',
        playbackState: 'stopped',
        playheadSec: 0,
      });
      await expect(syncPromise).resolves.toMatchObject({ synced: true });
    } finally {
      sse.close();
    }
  });
});
