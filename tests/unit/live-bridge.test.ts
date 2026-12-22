import * as http from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveBridgeServer } from '../../src/mcp/LiveBridgeServer';
import { McpShowSession } from '../../src/mcp/ShowSession';
import { encodeFwFile } from '../../src/show/FwFormat';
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
});
