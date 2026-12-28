import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPyroLabMcpServer } from '../../src/mcp/createMcpServer';
import { readFwFileFromDisk } from '../../src/mcp/FwFileAccess';
import { LiveBridgeServer } from '../../src/mcp/LiveBridgeServer';
import { McpShowSession } from '../../src/mcp/ShowSession';
import { computeCrc32, decodeFwFile, encodeFwFile } from '../../src/show/FwFormat';
import { resolveCueTiming } from '../../src/show/FireworkTiming';
import { SHOW_LIMITS } from '../../src/show/ShowTypes';
import { ShowStore } from '../../src/show/ShowStore';

function parseToolJson(result: Awaited<ReturnType<Client['callTool']>>): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text?: string }>;
  const textBlock = content.find((c) => c.type === 'text');
  expect(textBlock?.text).toBeDefined();
  return JSON.parse(textBlock!.text!);
}

/** Build a valid v1 .fw binary buffer to test v1 backwards-compatible editing via MCP */
function buildMinimalV1FwBuffer(title: string): Buffer {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushU8 = (v: number) => chunks.push(new Uint8Array([v]));
  const pushU16 = (v: number) => {
    const b = new ArrayBuffer(2);
    new DataView(b).setUint16(0, v, true);
    chunks.push(new Uint8Array(b));
  };
  const pushU32 = (v: number) => {
    const b = new ArrayBuffer(4);
    new DataView(b).setUint32(0, v, true);
    chunks.push(new Uint8Array(b));
  };
  const pushF64 = (v: number) => {
    const b = new ArrayBuffer(8);
    new DataView(b).setFloat64(0, v, true);
    chunks.push(new Uint8Array(b));
  };
  const pushStr = (s: string) => {
    const bytes = enc.encode(s);
    pushU16(bytes.length);
    chunks.push(bytes);
  };

  pushStr(title);
  pushStr('2026-01-01T00:00:00.000Z');
  pushStr('2026-01-01T00:00:00.000Z');
  pushF64(30);
  pushU8(0x01 | 0x08); // waterEnabled + snapEnabled
  pushF64(0);
  pushF64(64);
  pushStr(''); // selectedCueId
  pushU16(1); // 1 track
  pushStr('track-v1');
  pushStr('Faixa Legada');
  pushU32(1); // 1 cue
  pushStr('cue-v1');
  pushU16(0); // trackIndex
  pushU8(0); // peony
  pushU8(1); // gold
  pushF64(2.5);
  pushF64(0.5);
  pushF64(0.28);

  const payloadLen = chunks.reduce((s, c) => s + c.length, 0);
  const payload = new Uint8Array(payloadLen);
  let off = 0;
  for (const c of chunks) {
    payload.set(c, off);
    off += c.length;
  }

  const out = new Uint8Array(16 + payloadLen + 4);
  const view = new DataView(out.buffer);
  out.set([0x50, 0x59, 0x46, 0x57], 0); // PYFW
  view.setUint16(4, 1, true); // version 1
  view.setUint16(6, 0, true);
  view.setUint32(8, payloadLen, true);
  out.set(payload, 16);
  const crc = computeCrc32([out.subarray(4, 12), out.subarray(16, 16 + payloadLen)]);
  view.setUint32(12, crc, true);
  out.set([0x46, 0x57, 0x45, 0x4e], 16 + payloadLen); // FWEN
  return Buffer.from(out);
}

describe('PyroLab MCP Server Tools, Resources & Prompts (US1–US4)', () => {
  let client: Client;
  let serverClose: () => Promise<void>;
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pyrolab-mcp-tools-'));
    const { server, liveBridge } = createPyroLabMcpServer({
      liveBridge: new LiveBridgeServer(new McpShowSession(), {
        preferredPort: 0,
        ackTimeoutMs: 1500,
      }),
    });
    // Use shared session between server and bridge
    await liveBridge.close();
    const sharedSession = new McpShowSession();
    const sharedBridge = new LiveBridgeServer(sharedSession, {
      preferredPort: 0,
      ackTimeoutMs: 1500,
    });
    const ctx = createPyroLabMcpServer({
      session: sharedSession,
      liveBridge: sharedBridge,
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'test-client', version: '1.0.0' });
    await Promise.all([
      ctx.server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    serverClose = async () => {
      await sharedBridge.close();
      await client.close();
      await ctx.server.close();
      await server.close();
    };
  });

  afterEach(async () => {
    await serverClose();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('US2: exposes get_pyrolab_catalog tool, pyrolab://catalog resource, and guided prompt', async () => {
    const toolRes = await client.callTool({
      name: 'get_pyrolab_catalog',
      arguments: {},
    });
    expect(toolRes.isError).toBeFalsy();
    const catalog = parseToolJson(toolRes);
    expect(catalog.fireworks).toHaveLength(17);
    expect(catalog.colors).toHaveLength(11);
    expect(catalog.limits.maxSeed).toBe(999999);

    const resRead = await client.readResource({ uri: 'pyrolab://catalog' });
    const parsedRes = JSON.parse((resRead.contents[0] as { text: string }).text);
    expect(parsedRes.fireworks).toHaveLength(17);

    const promptRes = await client.getPrompt({
      name: 'create_custom_fireworks_show',
      arguments: { theme: 'Réveillon', durationSec: '45', colors: 'gold, copper' },
    });
    expect(promptRes.messages.length).toBeGreaterThan(0);
    const promptText = (promptRes.messages[0].content as { text: string }).text;
    expect(promptText).toContain('Réveillon');
    expect(promptText).toContain('save_fw_show');
  });

  it('US2: returns clear actionable errors for invalid type, palette, coordinates, and mine ascent', async () => {
    const badType = await client.callTool({
      name: 'add_cues',
      arguments: {
        cues: [{ type: 'supernova', startTime: 1 }],
      },
    });
    expect(badType.isError).toBe(true);
    expect(parseToolJson(badType).code).toBe('INVALID_FIREWORK_TYPE');

    const badColor = await client.callTool({
      name: 'add_cues',
      arguments: {
        cues: [{ type: 'peony', colorPalette: 'neon-pink', startTime: 1 }],
      },
    });
    expect(badColor.isError).toBe(true);
    expect(parseToolJson(badColor).code).toBe('INVALID_COLOR_PALETTE');

    const badCoord = await client.callTool({
      name: 'add_cues',
      arguments: {
        cues: [{ type: 'peony', startTime: 1, x: 0.99, y: 0.25 }],
      },
    });
    expect(badCoord.isError).toBe(true);
    expect(parseToolJson(badCoord).code).toBe('COORDINATE_OUT_OF_RANGE');

    const badMine = await client.callTool({
      name: 'add_cues',
      arguments: {
        cues: [{ type: 'mine', startTime: 1, customAscentSec: 1.2 }],
      },
    });
    expect(badMine.isError).toBe(true);
    expect(parseToolJson(badMine).code).toBe('MINE_HAS_NO_ASCENT');
  });

  it('US1: creates multi-layer show with burstTime sync, custom timings, and saves valid .fw with overwrite protection', async () => {
    const created = parseToolJson(
      await client.callTool({
        name: 'create_show',
        arguments: {
          title: 'Sinfonia Ouro e Azul',
          durationSec: 45,
          settings: { waterEnabled: true, loopShow: false, muted: false },
          initialLayers: ['Abertura', 'Salgueiros Lentos'],
        },
      })
    );
    expect((created.show as { layers: unknown[] }).layers).toHaveLength(2);

    const updatedSettings = parseToolJson(
      await client.callTool({
        name: 'update_show_settings',
        arguments: { loopShow: true },
      })
    );
    expect((updatedSettings.settings as { loopShow: boolean }).loopShow).toBe(true);

    // Add 3 simultaneous mines + 1 slow-motion willow synced by burstTime
    const added = parseToolJson(
      await client.callTool({
        name: 'add_cues',
        arguments: {
          layerName: 'Salgueiros Lentos',
          responseMode: 'full',
          cues: [
            {
              type: 'willow',
              colorPalette: 'gold',
              burstTime: 12.0,
              x: 0.5,
              y: 0.22,
              customAscentSec: 2.0,
              customAfterglowSec: 7.5,
            },
            { type: 'mine', colorPalette: 'copper', startTime: 1.0, x: 0.2, y: 0.7 },
            { type: 'mine', colorPalette: 'copper', startTime: 1.0, x: 0.5, y: 0.7 },
            { type: 'mine', colorPalette: 'copper', startTime: 1.0, x: 0.8, y: 0.7 },
          ],
        },
      })
    );
    expect(added.createdCount).toBe(4);
    const addedCues = added.cues as Array<{
      trackId: string;
      startTime: number;
      burstTime: number;
      type: string;
    }>;
    // Willow with burstTime 12.0 and customAscentSec 2.0 must start at 10.0
    expect(addedCues[0].startTime).toBeCloseTo(10.0, 2);
    expect(addedCues[0].burstTime).toBeCloseTo(12.0, 2);
    // 3 simultaneous mines must occupy 3 distinct tracks
    const mineTracks = new Set(addedCues.slice(1).map((c) => c.trackId));
    expect(mineTracks.size).toBe(3);

    const outPath = path.join(tmpDir, 'sinfonia.fw');
    const saved = parseToolJson(
      await client.callTool({
        name: 'save_fw_show',
        arguments: { filePath: outPath },
      })
    );
    expect(saved.filePath).toBe(outPath);
    expect(saved.cueCount).toBe(4);

    // Overwrite refused by default
    const refused = await client.callTool({
      name: 'save_fw_show',
      arguments: { filePath: outPath },
    });
    expect(refused.isError).toBe(true);
    expect(parseToolJson(refused).code).toBe('FILE_ALREADY_EXISTS');

    // Verify saved .fw decodes cleanly with all authorial state intact
    const readBack = await readFwFileFromDisk(outPath);
    expect(readBack.project.title).toBe('Sinfonia Ouro e Azul');
    expect(readBack.project.settings.waterEnabled).toBe(true);
    expect(readBack.project.settings.loopShow).toBe(true);
    const willow = readBack.project.cues.find((c) => c.type === 'willow')!;
    expect(willow.customAscentSec).toBe(2.0);
    expect(willow.customAfterglowSec).toBe(7.5);
    expect(resolveCueTiming(willow).totalDurationSec).toBeCloseTo(9.5, 2);
  });

  it('US3: composes choreography, inspects show + resource, and runs non-blocking diagnose_show', async () => {
    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Espetáculo Completo', durationSec: 45 },
    });

    const fanRes = parseToolJson(
      await client.callTool({
        name: 'compose_choreography',
        arguments: {
          layerName: 'Abertura Leque',
          responseMode: 'full',
          pattern: 'fan',
          count: 5,
          startTime: 0.5,
          stepSec: 0.2,
          direction: 'outward',
          types: ['mine'],
          colors: ['gold', 'copper'],
        },
      })
    );
    expect((fanRes.result as { cueCount: number }).cueCount).toBe(5);

    const finaleRes = parseToolJson(
      await client.callTool({
        name: 'compose_choreography',
        arguments: {
          layerName: 'Gran Finale',
          responseMode: 'full',
          pattern: 'finale',
          startTime: 28,
          durationSec: 12,
          intensity: 'high',
          colors: ['gold', 'silver'],
        },
      })
    );
    expect((finaleRes.result as { cueCount: number }).cueCount).toBeGreaterThan(15);

    const inspected = parseToolJson(
      await client.callTool({
        name: 'inspect_show',
        arguments: { includeCues: true },
      })
    );
    expect(inspected.title).toBe('Espetáculo Completo');
    expect((inspected.layers as unknown[]).length).toBe(3);

    const currentRes = await client.readResource({ uri: 'pyrolab://show/current' });
    expect(JSON.parse((currentRes.contents[0] as { text: string }).text).title).toBe(
      'Espetáculo Completo'
    );

    // Diagnose should detect the long gap between ~3.5s and 28s, yet still allow saving!
    const diag = parseToolJson(
      await client.callTool({ name: 'diagnose_show', arguments: {} })
    );
    expect(diag.ok).toBe(false);
    expect(
      (diag.issues as Array<{ category: string }>).some(
        (i) => i.category === 'long_gap'
      )
    ).toBe(true);

    const outPath = path.join(tmpDir, 'with-warnings.fw');
    const saved = await client.callTool({
      name: 'save_fw_show',
      arguments: { filePath: outPath },
    });
    expect(saved.isError).toBeFalsy();
  });

  it('US4: opens existing v1 and v2 .fw files, selectively updates/removes cues, and preserves untouched state 100%', async () => {
    // 1. Test v1 backwards-compatible open + edit + save as v2
    const v1Path = path.join(tmpDir, 'legacy-v1.fw');
    await fs.writeFile(v1Path, buildMinimalV1FwBuffer('Show Legado V1'));

    const openedV1 = parseToolJson(
      await client.callTool({
        name: 'open_fw_show',
        arguments: { filePath: v1Path },
      })
    );
    expect((openedV1.show as { title: string }).title).toBe('Show Legado V1');
    expect((openedV1.show as { totalCues: number }).totalCues).toBe(1);

    // 2. Build a v2 show with hidden+collapsed layer and custom timings, save, reopen, edit selectively
    await client.callTool({
      name: 'create_show',
      arguments: {
        title: 'Show Editável',
        durationSec: 40,
        settings: { waterEnabled: true, loopShow: false, muted: true },
        initialLayers: ['Ativa', 'Preservada'],
      },
    });

    const inspectInit = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const layers = inspectInit.layers as Array<{ id: string; name: string }>;
    const activeLayerId = layers[0].id;
    const preservedLayerId = layers[1].id;

    await client.callTool({
      name: 'add_cues',
      arguments: {
        layerId: activeLayerId,
        cues: [
          { type: 'peony', colorPalette: 'strontium', startTime: 2.0, x: 0.3, y: 0.3 },
          { type: 'peony', colorPalette: 'strontium', startTime: 5.0, x: 0.7, y: 0.3 },
        ],
      },
    });
    await client.callTool({
      name: 'add_cues',
      arguments: {
        layerId: preservedLayerId,
        cues: [
          {
            type: 'willow',
            colorPalette: 'gold',
            startTime: 10.0,
            x: 0.5,
            y: 0.22,
            customAscentSec: 2.5,
            customAfterglowSec: 8.0,
          },
        ],
      },
    });

    await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_visibility', layerId: preservedLayerId, visible: false },
    });
    await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_collapsed', layerId: preservedLayerId, collapsed: true },
    });

    const v2Path = path.join(tmpDir, 'original-v2.fw');
    await client.callTool({
      name: 'save_fw_show',
      arguments: { filePath: v2Path },
    });

    // Reopen and selectively edit only activeLayerId
    await client.callTool({
      name: 'open_fw_show',
      arguments: { filePath: v2Path },
    });
    const upd = parseToolJson(
      await client.callTool({
        name: 'update_cues',
        arguments: {
          filter: { layerId: activeLayerId },
          patch: { colorPalette: 'copper', shiftTimeSec: 1.5 },
          responseMode: 'full',
        },
      })
    );
    expect(upd.updatedCount).toBe(2);

    const inspectedAfter = parseToolJson(
      await client.callTool({
        name: 'inspect_show',
        arguments: { includeCues: true },
      })
    );
    const activeCues = (
      inspectedAfter.cues as Array<{ id: string; layerId: string; startTime: number }>
    ).filter((c) => c.layerId === activeLayerId);

    // Remove one cue from activeLayerId
    const rem = parseToolJson(
      await client.callTool({
        name: 'remove_cues',
        arguments: { cueIds: [activeCues[1].id], responseMode: 'full' },
      })
    );
    expect(rem.removedCount).toBe(1);
    expect(rem.remainingCueCount).toBe(2);

    const editedPath = path.join(tmpDir, 'edited-v2.fw');
    await client.callTool({
      name: 'save_fw_show',
      arguments: { filePath: editedPath },
    });

    const rawBytes = await fs.readFile(editedPath);
    const ab = new ArrayBuffer(rawBytes.byteLength);
    new Uint8Array(ab).set(rawBytes);
    const decoded = decodeFwFile(ab);

    // Verify edited cue changed while preserved layer/cue/settings stayed 100% intact
    expect(decoded.settings).toEqual({
      waterEnabled: true,
      loopShow: false,
      muted: true,
      scenario: 'black',
    });
    const preservedLayer = decoded.layers.find((l) => l.name === 'Preservada')!;
    expect(preservedLayer.visible).toBe(false);
    expect(preservedLayer.collapsed).toBe(true);

    const willowCue = decoded.cues.find((c) => c.type === 'willow')!;
    expect(willowCue.colorPalette).toBe('gold');
    expect(willowCue.startTime).toBe(10.0);
    expect(willowCue.customAscentSec).toBe(2.5);
    expect(willowCue.customAfterglowSec).toBe(8.0);

    const peonyCue = decoded.cues.find((c) => c.type === 'peony')!;
    expect(peonyCue.colorPalette).toBe('copper');
    expect(peonyCue.startTime).toBeCloseTo(3.5, 2);
  });

  it('enforces minimum 1 layer and 1 track per layer invariants in manage_layer / manage_track', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });
    const summary = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const l1 = (summary.layers as Array<{ id: string; tracks: Array<{ id: string }> }>)[0];

    const remLastLayer = await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'remove', layerId: l1.id },
    });
    expect(remLastLayer.isError).toBe(true);
    expect(parseToolJson(remLastLayer).code).toBe('LAST_LAYER_PROTECTED');

    const remLastTrack = await client.callTool({
      name: 'manage_track',
      arguments: { action: 'remove', trackId: l1.tracks[0].id },
    });
    expect(remLastTrack.isError).toBe(true);
    expect(parseToolJson(remLastTrack).code).toBe('LAST_TRACK_PROTECTED');
  });

  it('US5: exposes get_live_bridge_status, sync_to_browser, pull_from_browser, and control_browser_preview', async () => {
    const status = parseToolJson(
      await client.callTool({ name: 'get_live_bridge_status', arguments: {} })
    );
    expect(status.running).toBe(true);
    expect(status.host).toBe('127.0.0.1');
    expect(status.connected).toBe(false);

    // Without a connected browser, sync_to_browser and control_browser_preview return NO_BROWSER_CONNECTED
    const noConnSync = await client.callTool({
      name: 'sync_to_browser',
      arguments: { summaryLabel: 'Teste' },
    });
    expect(noConnSync.isError).toBe(true);
    expect(parseToolJson(noConnSync).code).toBe('NO_BROWSER_CONNECTED');

    const noConnPrev = await client.callTool({
      name: 'control_browser_preview',
      arguments: { action: 'play_preview' },
    });
    expect(noConnPrev.isError).toBe(true);
    expect(parseToolJson(noConnPrev).code).toBe('NO_BROWSER_CONNECTED');

    // Connect a simulated browser tab via SSE + POST /state + POST /ack
    const port = status.port as number;
    const token = status.pairingCode as string;
    const ac = new AbortController();
    const sseRes = await fetch(
      `http://127.0.0.1:${port}/events?token=${encodeURIComponent(token)}`,
      { signal: ac.signal }
    );
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const dec = new TextDecoder();

    // Read initial connected event
    await reader.read();

    // Browser sends a manual show snapshot
    const browserStore = new ShowStore();
    browserStore.setTitle('Show do Navegador');
    const b64 = Buffer.from(encodeFwFile(browserStore.getProject())).toString('base64');
    await fetch(`http://127.0.0.1:${port}/state`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-PyroLab-Token': token,
      },
      body: JSON.stringify({
        reason: 'manual_edit',
        fwBase64: b64,
        mode: 'builder',
        playbackState: 'stopped',
        playheadSec: 3.0,
        isDirty: true,
        audioUnlocked: true,
        includeProject: true,
      }),
    });

    const pulled = parseToolJson(
      await client.callTool({ name: 'pull_from_browser', arguments: {} })
    );
    expect(pulled.syncedFromBrowser).toBe(true);
    expect((pulled.show as { title: string }).title).toBe('Show do Navegador');

    // Helper to read next SSE event and ack it
    const ackNextEvent = async (extra: Record<string, unknown> = {}) => {
      let text = '';
      while (!text.includes('requestId')) {
        const chunk = await reader.read();
        text += dec.decode(chunk.value, { stream: true });
      }
      const dataLine = text
        .split('\n')
        .find((l) => l.startsWith('data:'))!
        .slice(5)
        .trim();
      const payload = JSON.parse(dataLine) as { requestId: string };
      await fetch(`http://127.0.0.1:${port}/ack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-PyroLab-Token': token,
        },
        body: JSON.stringify({
          requestId: payload.requestId,
          status: 'applied',
          mode: 'builder',
          playbackState: 'playing',
          playheadSec: 8.0,
          ...extra,
        }),
      });
    };

    const [syncResult] = await Promise.all([
      client.callTool({
        name: 'sync_to_browser',
        arguments: { summaryLabel: 'Atualizado' },
      }),
      ackNextEvent({ playbackState: 'stopped', playheadSec: 3.0 }),
    ]);
    expect(syncResult.isError).toBeFalsy();
    expect(parseToolJson(syncResult).synced).toBe(true);

    const [previewResult] = await Promise.all([
      client.callTool({
        name: 'control_browser_preview',
        arguments: { action: 'seek', timeSec: 8.0 },
      }),
      ackNextEvent({ playbackState: 'stopped', playheadSec: 8.0 }),
    ]);
    expect(previewResult.isError).toBeFalsy();
    expect(parseToolJson(previewResult).executed).toBe(true);

    ac.abort();
  });

  it('Feature 008 (US6): exposes trajectory/sway limits, sets/resets fixed params, warns on mine, auto-allocates first visible layer, and round-trips .fw v4', async () => {
    const catalog = parseToolJson(
      await client.callTool({ name: 'get_pyrolab_catalog', arguments: {} })
    );
    const limits = catalog.limits as {
      launchX: { min: number; max: number };
      launchAngleDeg: { min: number; max: number };
      swayIntensity: { min: number; max: number };
    };
    expect(limits.launchX).toMatchObject({ min: 0.04, max: 0.96 });
    expect(limits.launchAngleDeg).toMatchObject({ min: -60, max: 60 });
    expect(limits.swayIntensity).toMatchObject({ min: 0, max: 1 });

    await client.callTool({
      name: 'create_show',
      arguments: {
        title: 'Trajetórias Coreografadas',
        durationSec: 30,
        initialLayers: ['Oculta', 'Principal', 'Finale'],
      },
    });

    const initShow = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const layers = initShow.layers as Array<{ id: string; name: string }>;
    // Hide Layer 1 so first visible layer is "Principal" (layers[1])
    await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_visibility', layerId: layers[0].id, visible: false },
    });

    // Insert 3 simultaneous cues WITHOUT layerId/trackId:
    // 1) Fixed curved straight-sway rocket, 2) Automatic seed rocket, 3) Mine with ascent params (should warn, NOT fail!)
    const added = parseToolJson(
      await client.callTool({
        name: 'add_cues',
        arguments: {
          responseMode: 'full',
          cues: [
            {
              type: 'chrysanthemum',
              colorPalette: 'gold',
              seed: 10001,
              startTime: 2.0,
              x: 0.72,
              y: 0.24,
              launchX: 0.18,
              launchAngleDeg: 42,
              swayIntensity: 0,
            },
            {
              type: 'peony',
              colorPalette: 'copper',
              seed: 20002,
              startTime: 2.0,
              x: 0.45,
              y: 0.28,
            },
            {
              type: 'mine',
              colorPalette: 'strontium',
              startTime: 2.0,
              x: 0.5,
              y: 0.75,
              launchX: 0.2,
              launchAngleDeg: 30,
              swayIntensity: 0.5,
            },
          ],
        },
      })
    );

    expect(added.layerId).toBe(layers[1].id); // auto-targeted first visible layer
    expect(added.createdCount).toBe(3);
    expect(Array.isArray(added.warnings)).toBe(true);
    expect((added.warnings as string[])[0]).toContain('mine');

    const createdCues = added.cues as Array<{
      id: string;
      trackId: string;
      launchX: number;
      launchAngleDeg: number;
      swayIntensity: number;
      launchXMode: string;
      launchAngleMode: string;
      swayMode: string;
    }>;
    // All 3 allocated to distinct tracks inside "Principal" (did not jump into "Finale")
    expect(new Set(createdCues.map((c) => c.trackId)).size).toBe(3);
    expect(createdCues[0]).toMatchObject({
      launchX: 0.18,
      launchAngleDeg: 42,
      swayIntensity: 0,
      launchXMode: 'fixed',
      launchAngleMode: 'fixed',
      swayMode: 'fixed',
    });
    expect(createdCues[1]).toMatchObject({
      launchXMode: 'auto',
      launchAngleMode: 'auto',
      swayMode: 'auto',
    });

    // Update cue 0: reset launchAngleDeg to auto via null, keep launchX & swayIntensity=0 fixed
    const updated = parseToolJson(
      await client.callTool({
        name: 'update_cues',
        arguments: {
          cueIds: [createdCues[0].id],
          patch: { launchAngleDeg: null, seed: 555555 },
          responseMode: 'full',
        },
      })
    );
    expect(updated.updatedCount).toBe(1);

    // Update mine with swayIntensity -> non-blocking warning
    const mineUpd = parseToolJson(
      await client.callTool({
        name: 'update_cues',
        arguments: {
          cueIds: [createdCues[2].id],
          patch: { swayIntensity: 0.8 },
          responseMode: 'full',
        },
      })
    );
    expect(mineUpd.updatedCount).toBe(1);
    expect((mineUpd.warnings as string[])[0]).toContain('swayIntensity');

    // Inspect verifies resolved values and auto/fixed modes
    const inspected = parseToolJson(
      await client.callTool({
        name: 'inspect_show',
        arguments: { includeCues: true },
      })
    );
    const inspectedCues = inspected.cues as Array<{
      id: string;
      launchX: number;
      launchAngleDeg: number;
      swayIntensity: number;
      launchXMode: string;
      launchAngleMode: string;
      swayMode: string;
    }>;
    const c0 = inspectedCues.find((c) => c.id === createdCues[0].id)!;
    expect(c0.launchX).toBe(0.18);
    expect(c0.launchXMode).toBe('fixed');
    expect(c0.launchAngleMode).toBe('auto');
    expect(c0.swayIntensity).toBe(0);
    expect(c0.swayMode).toBe('fixed');

    // Save & reopen .fw v4 preserves fixed/auto state 100%
    const outPath = path.join(tmpDir, 'traj-v4.fw');
    await client.callTool({
      name: 'save_fw_show',
      arguments: { filePath: outPath },
    });
    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Temp' },
    });
    await client.callTool({
      name: 'open_fw_show',
      arguments: { filePath: outPath },
    });

    const reopened = parseToolJson(
      await client.callTool({
        name: 'inspect_show',
        arguments: { includeCues: true },
      })
    );
    const c0After = (reopened.cues as typeof inspectedCues).find(
      (c) => c.id === createdCues[0].id
    )!;
    expect(c0After.launchX).toBe(0.18);
    expect(c0After.launchXMode).toBe('fixed');
    expect(c0After.launchAngleMode).toBe('auto');
    expect(c0After.swayIntensity).toBe(0);
    expect(c0After.swayMode).toBe('fixed');
  });

  it('Feature 009 (US6): exposes scenarios & 3D camera in catalog, create_show, update_show_settings, inspect_show, and .fw v5 save/open', async () => {
    const catalog = parseToolJson(
      await client.callTool({ name: 'get_pyrolab_catalog', arguments: {} })
    );
    const scenarios = catalog.scenarios as Array<{ id: string; name: string }>;
    expect(scenarios.map((s) => s.id)).toEqual(['black', 'night-beach']);
    expect((catalog.limits as { camera: { defaultPose: { z: number } } }).camera.defaultPose.z).toBe(66);

    // Create show directly on night-beach with custom camera
    const created = parseToolJson(
      await client.callTool({
        name: 'create_show',
        arguments: {
          title: 'Show na Praia 3D',
          durationSec: 40,
          settings: {
            scenario: 'night-beach',
            camera: { x: 18, y: 24, z: 50, yawDeg: -22, pitchDeg: -5 },
          },
        },
      })
    );
    const createdShow = created.show as {
      settings: { scenario: string; camera?: { x: number; yawDeg: number } };
      cameraView: { mode: string; pose: { x: number; y: number; yawDeg: number } };
    };
    expect(createdShow.settings.scenario).toBe('night-beach');
    expect(createdShow.cameraView.mode).toBe('custom');
    expect(createdShow.cameraView.pose.x).toBe(18);
    expect(createdShow.cameraView.pose.yawDeg).toBe(-22);

    // Partial camera merge + non-blocking warning when pairing waterEnabled=true with night-beach
    const updated = parseToolJson(
      await client.callTool({
        name: 'update_show_settings',
        arguments: {
          waterEnabled: true,
          camera: { yawDeg: 40 },
        },
      })
    );
    const updatedCamView = updated.cameraView as {
      mode: string;
      pose: { x: number; yawDeg: number };
    };
    expect(updatedCamView.mode).toBe('custom');
    expect(updatedCamView.pose.x).toBe(18); // preserved from previous pose
    expect(updatedCamView.pose.yawDeg).toBe(40);
    expect((updated.warnings as string[])[0]).toContain('night-beach');

    // Invalid scenario & out-of-range camera return actionable errors
    const badScenario = await client.callTool({
      name: 'update_show_settings',
      arguments: { scenario: 'deserto' },
    });
    expect(badScenario.isError).toBe(true);
    expect(parseToolJson(badScenario).code).toBe('INVALID_SCENARIO');

    const badCamera = await client.callTool({
      name: 'update_show_settings',
      arguments: { camera: { pitchDeg: 150 } },
    });
    expect(badCamera.isError).toBe(true);
    expect(parseToolJson(badCamera).code).toBe('INVALID_INPUT');

    // Save & reopen .fw v5 preserves scenario + custom camera
    const outPath = path.join(tmpDir, 'praia-v5.fw');
    await client.callTool({
      name: 'save_fw_show',
      arguments: { filePath: outPath },
    });
    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Outro' },
    });
    const reopened = parseToolJson(
      await client.callTool({
        name: 'open_fw_show',
        arguments: { filePath: outPath },
      })
    );
    const reopenedShow = reopened.show as typeof createdShow;
    expect(reopenedShow.settings.scenario).toBe('night-beach');
    expect(reopenedShow.cameraView.mode).toBe('custom');
    expect(reopenedShow.cameraView.pose.yawDeg).toBe(40);

    // Reset camera to default via null
    const resetRes = parseToolJson(
      await client.callTool({
        name: 'update_show_settings',
        arguments: { camera: null },
      })
    );
    expect((resetRes.cameraView as { mode: string }).mode).toBe('default');
  });

  it('Feature 010: exposes launch depth 1:10 cm in catalog, create_show, update_show_settings, manage_layer, compose_choreography, inspect_show, and .fw v6 save/open', async () => {
    const catalog = parseToolJson(
      await client.callTool({ name: 'get_pyrolab_catalog', arguments: {} })
    );
    const launchLimits = (
      catalog.limits as {
        launchDepthCm: {
          unit: string;
          scaleRatio: string;
          min: number;
          max: number;
          defaultsByScenario: Record<string, number>;
        };
      }
    ).launchDepthCm;
    expect(launchLimits).toMatchObject({
      unit: 'cm',
      min: 250,
      max: 100000,
      defaultsByScenario: {
        black: 660,
        'night-beach': 1500,
      },
    });
    expect(launchLimits.scaleRatio).toContain('1:10');

    // 1. Create show on night-beach with explicit project launchDepthCm = 2000
    const created = parseToolJson(
      await client.callTool({
        name: 'create_show',
        arguments: {
          title: 'Show Profundidade 3D',
          durationSec: 35,
          settings: {
            scenario: 'night-beach',
            launchDepthCm: 2000,
          },
          initialLayers: ['Base Mar'],
        },
      })
    );
    const createdShow = created.show as {
      launchDepth: { mode: string; effectiveCm: number; worldZ: number };
      layers: Array<{
        id: string;
        name: string;
        launchDepth: { mode: string; source: string; effectiveCm: number };
      }>;
    };
    expect(createdShow.launchDepth).toMatchObject({
      mode: 'fixed',
      effectiveCm: 2000,
      worldZ: -134,
    });
    expect(createdShow.layers[0].launchDepth).toMatchObject({
      mode: 'inherit',
      source: 'project',
      effectiveCm: 2000,
    });

    // 2. Create a layer with its own launchDepthCm = 3200 via manage_layer
    const createdLayerRes = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: {
          action: 'create',
          name: 'Alto-Mar Finale',
          launchDepthCm: 3200,
        },
      })
    );
    const l2Id = (createdLayerRes.layer as { id: string }).id;
    expect(
      createdLayerRes.launchDepth as { mode: string; effectiveCm: number }
    ).toMatchObject({
      mode: 'fixed',
      effectiveCm: 3200,
    });

    // 3. Update layer depth via set_launch_depth, then reset to inherit via null
    const updLayerRes = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: {
          action: 'set_launch_depth',
          layerId: l2Id,
          launchDepthCm: 1400,
        },
      })
    );
    expect(
      updLayerRes.launchDepth as { mode: string; source: string; effectiveCm: number }
    ).toMatchObject({
      mode: 'fixed',
      source: 'layer',
      effectiveCm: 1400,
    });

    const resetLayerRes = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: {
          action: 'set_launch_depth',
          layerId: l2Id,
          launchDepthCm: null,
        },
      })
    );
    expect(
      resetLayerRes.launchDepth as { mode: string; source: string; effectiveCm: number }
    ).toMatchObject({
      mode: 'inherit',
      source: 'project',
      effectiveCm: 2000,
    });

    // Set layer 2 to 50000 cm (behind Earth's horizon curvature!) for persistence check
    await client.callTool({
      name: 'manage_layer',
      arguments: {
        action: 'set_launch_depth',
        layerId: l2Id,
        launchDepthCm: 50000,
      },
    });

    // 4. Compose choreography with layerLaunchDepthCm creates a layer anchored at 2600 cm
    const compRes = parseToolJson(
      await client.callTool({
        name: 'compose_choreography',
        arguments: {
          layerName: 'Leque Oceano',
          layerLaunchDepthCm: 2600,
          responseMode: 'full',
          pattern: 'fan',
          count: 3,
          startTime: 2.0,
          stepSec: 0.25,
          types: ['peony'],
          colors: ['gold'],
        },
      })
    );
    expect((compRes.result as { cueCount: number }).cueCount).toBe(3);

    // 5. Validation errors for out-of-range launchDepthCm
    const badProjDepth = await client.callTool({
      name: 'update_show_settings',
      arguments: { launchDepthCm: 100 },
    });
    expect(badProjDepth.isError).toBe(true);
    expect(parseToolJson(badProjDepth).code).toBe('INVALID_INPUT');

    const badLayerDepth = await client.callTool({
      name: 'manage_layer',
      arguments: {
        action: 'set_launch_depth',
        layerId: l2Id,
        launchDepthCm: 150000,
      },
    });
    expect(badLayerDepth.isError).toBe(true);
    expect(parseToolJson(badLayerDepth).code).toBe('INVALID_INPUT');

    // 6. Save & reopen .fw v6 preserves both project & per-layer launch depths
    const outPath = path.join(tmpDir, 'depth-v6.fw');
    await client.callTool({
      name: 'save_fw_show',
      arguments: { filePath: outPath },
    });
    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Reset Temp' },
    });
    const reopened = parseToolJson(
      await client.callTool({
        name: 'open_fw_show',
        arguments: { filePath: outPath },
      })
    );
    const reopenedShow = reopened.show as typeof createdShow;
    expect(reopenedShow.launchDepth).toMatchObject({
      mode: 'fixed',
      effectiveCm: 2000,
    });
    const reopenedL2 = reopenedShow.layers.find((l) => l.name === 'Alto-Mar Finale')!;
    const reopenedFan = reopenedShow.layers.find((l) => l.name === 'Leque Oceano')!;
    expect(reopenedL2.launchDepth).toMatchObject({
      mode: 'fixed',
      source: 'layer',
      effectiveCm: 50000,
    });
    expect(reopenedFan.launchDepth).toMatchObject({
      mode: 'fixed',
      source: 'layer',
      effectiveCm: 2600,
    });

    // 7. Reset project launchDepthCm to automatic scenario default via null
    const resetProj = parseToolJson(
      await client.callTool({
        name: 'update_show_settings',
        arguments: { launchDepthCm: null },
      })
    );
    expect(
      (resetProj.launchDepth as { mode: string; effectiveCm: number })
    ).toMatchObject({
      mode: 'auto',
      effectiveCm: 1500,
    });
  });

  it('Feature 012 (US5): duplicate_layer clones a full layer atomically (FR-022/Q3/R11) with suffix on collision and LAYER_NOT_FOUND for unknown ids', async () => {
    await client.callTool({
      name: 'create_show',
      arguments: {
        title: 'Duplicação MCP',
        durationSec: 40,
        initialLayers: ['Final'],
      },
    });
    const init = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const finalLayer = (init.layers as Array<{ id: string; tracks: Array<{ id: string }> }>)[0];
    // Second track inside "Final" + 2 cues with authorial state.
    await client.callTool({
      name: 'manage_track',
      arguments: { action: 'create', layerId: finalLayer.id },
    });
    const withTrack = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const tracksAfter = (
      withTrack.layers as Array<{ id: string; tracks: Array<{ id: string }> }>
    )[0].tracks;
    await client.callTool({
      name: 'add_cues',
      arguments: {
        layerId: finalLayer.id,
        cues: [
          {
            type: 'peony',
            colorPalette: 'custom',
            customColorHex: '#ff8800',
            seed: 42,
            startTime: 1.5,
            x: 0.3,
            y: 0.4,
            trackId: tracksAfter[0].id,
          },
          {
            type: 'willow',
            colorPalette: 'silver',
            seed: 7,
            startTime: 3,
            x: 0.6,
            y: 0.35,
            trackId: tracksAfter[1].id,
          },
        ],
      },
    });

    // Success: full clone right after the source with "<original> cópia" name.
    const dup = parseToolJson(
      await client.callTool({
        name: 'duplicate_layer',
        arguments: { layerId: finalLayer.id },
      })
    );
    expect(dup.name).toBe('Final cópia');
    expect(dup.trackCount).toBe(2);
    expect(dup.cueCount).toBe(2);
    expect(dup.position).toBe(1); // immediately after the source layer
    const dupLayer = dup.layer as { id: string; name: string; visible: boolean };
    expect(dupLayer.id).not.toBe(finalLayer.id);

    // Canonical order + authorial parity verified through inspect_show.
    const afterDup = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: { includeCues: true } })
    );
    const names = (afterDup.layers as Array<{ name: string }>).map((l) => l.name);
    expect(names).toEqual(['Final', 'Final cópia']);
    const copy = (
      afterDup.layers as Array<{ id: string; name: string; tracks: Array<{ id: string }> }>
    ).find((l) => l.name === 'Final cópia')!;
    expect(copy.tracks).toHaveLength(2);
    const copyCues = (afterDup.cues as Array<{ layerId: string; type: string; seed: number }>).filter(
      (c) => c.layerId === copy.id
    );
    expect(copyCues).toHaveLength(2);
    expect(copyCues.map((c) => c.seed).sort((a, b) => a - b)).toEqual([7, 42]);

    // Collision: duplicating again yields a unique numeric suffix.
    const dup2 = parseToolJson(
      await client.callTool({
        name: 'duplicate_layer',
        arguments: { layerId: finalLayer.id },
      })
    );
    expect(dup2.name).toMatch(/^Final cópia( 2)?$/);
    expect((dup2.name as string).length).toBeLessThanOrEqual(40);
    expect(dup2.position).toBe(1); // still immediately after the SOURCE

    // Unknown id → structured LAYER_NOT_FOUND, session untouched.
    const before = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const missing = await client.callTool({
      name: 'duplicate_layer',
      arguments: { layerId: 'layer-ghost' },
    });
    expect(missing.isError).toBe(true);
    expect(parseToolJson(missing).code).toBe('LAYER_NOT_FOUND');
    const after = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect((after.layers as unknown[]).length).toBe(
      (before.layers as unknown[]).length
    );
  });

  it('Feature 012 (FR-025): add_cues above the old 2000-cue ceiling is accepted without MAX_CUES_EXCEEDED and the catalog no longer announces maxCues', async () => {
    const catalog = parseToolJson(
      await client.callTool({ name: 'get_pyrolab_catalog', arguments: {} })
    );
    const limits = catalog.limits as Record<string, unknown>;
    expect(limits).not.toHaveProperty('maxCues');
    // Remaining limits stay announced.
    expect(limits.maxSeed).toBe(999999);
    expect(limits).toHaveProperty('minDurationSec');
    expect(limits).toHaveProperty('maxLayerNameLen');

    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Sem Teto', durationSec: 3600 },
    });
    // 11 batches × 200 cues = 2200 > the old MAX_CUES=2000 ceiling.
    let total = 0;
    for (let batch = 0; batch < 11; batch++) {
      const res = await client.callTool({
        name: 'add_cues',
        arguments: {
          responseMode: 'full',
          cues: Array.from({ length: 200 }, (_, i) => ({
            type: 'mine' as const,
            colorPalette: 'gold',
            startTime: (batch * 200 + i) * 0.9,
            x: 0.5,
            y: 0.75,
          })),
        },
      });
      if (res.isError) {
        throw new Error(`add_cues lote ${batch} falhou: ${JSON.stringify(parseToolJson(res))}`);
      }
      total += parseToolJson(res).createdCount as number;
    }
    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect(inspected.totalCues).toBe(total);
    expect(total).toBeGreaterThan(2000);
  });

  it('supports structural audio layers while refusing fireworks content and launch depth (feature 014 / T027)', async () => {
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(21);

    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Show com Camada de Áudio', durationSec: 30 },
    });

    const createdRes = await client.callTool({
      name: 'manage_layer',
      arguments: {
        action: 'create',
        name: 'Trilha Sonora',
        kind: 'audio',
      },
    });
    expect(createdRes.isError).toBeFalsy();
    const createdLayer = parseToolJson(createdRes).layer as { id: string; kind: string };
    expect(createdLayer.kind).toBe('audio');

    // Launch depth is fireworks-only (FR-013)
    const depthRes = await client.callTool({
      name: 'manage_layer',
      arguments: {
        action: 'set_launch_depth',
        layerId: createdLayer.id,
        launchDepthCm: 1500,
      },
    });
    expect(depthRes.isError).toBe(true);
    expect(JSON.stringify(parseToolJson(depthRes))).toContain('camadas de áudio');

    // Adding fireworks cues into an audio layer is refused (Q7)
    const addRes = await client.callTool({
      name: 'add_cues',
      arguments: {
        layerId: createdLayer.id,
        cues: [{ type: 'peony', colorPalette: 'gold', startTime: 1, x: 0.5, y: 0.3 }],
      },
    });
    expect(addRes.isError).toBe(true);
    expect(JSON.stringify(parseToolJson(addRes))).toContain('interface web');

    // duplicate_layer is symmetric for audio layers
    const dupRes = await client.callTool({
      name: 'duplicate_layer',
      arguments: { layerId: createdLayer.id },
    });
    expect(dupRes.isError).toBeFalsy();
    const dupLayer = parseToolJson(dupRes).layer as { id: string; kind: string };
    expect(dupLayer.kind).toBe('audio');

    // inspect_show reports kind per layer and audio counts
    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    ) as {
      audioAssetCount: number;
      audioCueCount: number;
      layers: Array<{ id: string; kind: string }>;
    };
    expect(inspected.audioAssetCount).toBe(0);
    expect(inspected.audioCueCount).toBe(0);
    expect(inspected.layers.find((l) => l.id === createdLayer.id)?.kind).toBe('audio');
    expect(inspected.layers.find((l) => l.id === dupLayer.id)?.kind).toBe('audio');
  });

  it('Feature 015: burst depth & explosion scale parity across catalog, settings, layers, cues, duplication and inspect (21 tools)', async () => {
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(21);

    // 1. Catalog exposes both new ranges alongside launchDepthCm
    const catalog = parseToolJson(
      await client.callTool({ name: 'get_pyrolab_catalog', arguments: {} })
    );
    const limits = catalog.limits as {
      burstDepthRange: { min: number; max: number; step: number; note: string };
      explosionScaleRange: { min: number; max: number; default: number };
    };
    expect(limits.burstDepthRange).toMatchObject({ min: 250, max: 100000, step: 10 });
    expect(typeof limits.burstDepthRange.note).toBe('string');
    expect(limits.explosionScaleRange).toMatchObject({ min: 25, max: 400, default: 100 });

    // 2. create_show with project burstDepthCm = 2000 resolves fixed at project level
    const created = parseToolJson(
      await client.callTool({
        name: 'create_show',
        arguments: {
          title: 'Show Explosão 015',
          durationSec: 30,
          settings: { burstDepthCm: 2000 },
          initialLayers: ['Base'],
        },
      })
    );
    const createdShow = created.show as {
      burstDepth: { mode: string; configuredCm: number | null; effectiveCm?: number };
      layers: Array<{ id: string; name: string; burstDepth: { mode: string; source: string; effectiveCm: number } }>;
    };
    expect(createdShow.burstDepth).toMatchObject({ mode: 'fixed', configuredCm: 2000, effectiveCm: 2000 });
    expect(createdShow.layers[0].burstDepth).toMatchObject({ mode: 'fixed', source: 'project', effectiveCm: 2000 });

    // 3. Layer with its own burst depth via create; set_burst_depth; null resets to inherit
    const createdLayerRes = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: { action: 'create', name: 'Alto-Fogo', burstDepthCm: 3200 },
      })
    );
    const l2Id = (createdLayerRes.layer as { id: string }).id;
    expect(createdLayerRes.burstDepth).toMatchObject({ mode: 'fixed', source: 'layer', effectiveCm: 3200 });

    const updLayerRes = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: { action: 'set_burst_depth', layerId: l2Id, burstDepthCm: 1400 },
      })
    );
    expect(updLayerRes.burstDepth).toMatchObject({ mode: 'fixed', source: 'layer', effectiveCm: 1400 });

    const resetLayerRes = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: { action: 'set_burst_depth', layerId: l2Id, burstDepthCm: null },
      })
    );
    expect(resetLayerRes.burstDepth).toMatchObject({ mode: 'fixed', source: 'project', effectiveCm: 2000 });

    // 4. Audio layers refuse burst depth (pt-BR guard mirroring launch-depth guard)
    const audioRes = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: { action: 'create', name: 'Trilha', kind: 'audio' },
      })
    );
    const audioId = (audioRes.layer as { id: string }).id;

    const badAudioDepth = await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_burst_depth', layerId: audioId, burstDepthCm: 1500 },
    });
    expect(badAudioDepth.isError).toBe(true);
    const badAudioJson = JSON.stringify(parseToolJson(badAudioDepth));
    expect(badAudioJson).toContain('explosão');
    expect(badAudioJson).toContain('camadas de áudio');

    const badAudioCreate = await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'create', name: 'Trilha2', kind: 'audio', burstDepthCm: 1500 },
    });
    expect(badAudioCreate.isError).toBe(true);

    // 5. Out-of-range burst depth is refused with an actionable error (no silent clamp at the MCP edge)
    const badProjDepth = await client.callTool({
      name: 'update_show_settings',
      arguments: { burstDepthCm: 100 },
    });
    expect(badProjDepth.isError).toBe(true);
    expect(parseToolJson(badProjDepth).code).toBe('INVALID_INPUT');

    const badLayerDepth = await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_burst_depth', layerId: l2Id, burstDepthCm: 150000 },
    });
    expect(badLayerDepth.isError).toBe(true);
    expect(parseToolJson(badLayerDepth).code).toBe('INVALID_INPUT');

    // 6. add_cues carries explosionScalePct; out-of-range is refused citing the range
    const added = parseToolJson(
      await client.callTool({
        name: 'add_cues',
        arguments: {
          layerId: l2Id,
          responseMode: 'full',
          cues: [
            { type: 'peony', colorPalette: 'gold', startTime: 1.0, x: 0.5, y: 0.3, explosionScalePct: 137 },
          ],
        },
      })
    );
    expect(added.createdCount).toBe(1);

    const badScale = await client.callTool({
      name: 'add_cues',
      arguments: {
        layerId: l2Id,
        cues: [{ type: 'peony', colorPalette: 'gold', startTime: 5.0, x: 0.5, y: 0.3, explosionScalePct: 500 }],
      },
    });
    expect(badScale.isError).toBe(true);
    const badScaleJson = JSON.stringify(parseToolJson(badScale));
    expect(badScaleJson).toContain('25');
    expect(badScaleJson).toContain('400');

    // 7. inspect_show reports per-cue effective scale (137) and resolved depths
    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: { includeCues: true } })
    ) as {
      burstDepth: { mode: string; effectiveCm?: number };
      layers: Array<{ id: string; burstDepth: { source: string; effectiveCm: number } }>;
      cues: Array<{ id: string; layerId: string; explosionScalePct: number }>;
    };
    expect(inspected.burstDepth).toMatchObject({ mode: 'fixed', effectiveCm: 2000 });
    const scaleCue = inspected.cues.find((c) => c.layerId === l2Id);
    expect(scaleCue?.explosionScalePct).toBe(137);

    // update_cues null restores automatic (=> 100% effective)
    parseToolJson(
      await client.callTool({
        name: 'update_cues',
        arguments: {
          filter: { layerId: l2Id },
          patch: { explosionScalePct: null },
        },
      })
    );
    const inspectedAfterReset = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: { includeCues: true } })
    ) as { cues: Array<{ layerId: string; explosionScalePct: number }> };
    expect(inspectedAfterReset.cues.find((c) => c.layerId === l2Id)?.explosionScalePct).toBe(100);

    // 8. duplicate_layer preserves burstDepthCm of the source layer
    await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_burst_depth', layerId: l2Id, burstDepthCm: 3200 },
    });
    const dupRes = parseToolJson(
      await client.callTool({ name: 'duplicate_layer', arguments: { layerId: l2Id } })
    );
    const dupLayerId = (dupRes.layer as { id: string }).id;
    const inspectedDup = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    ) as { layers: Array<{ id: string; burstDepth: { source: string; effectiveCm: number } }> };
    expect(inspectedDup.layers.find((l) => l.id === dupLayerId)?.burstDepth).toMatchObject({
      source: 'layer',
      effectiveCm: 3200,
    });

    // 9. Project reset via null returns to automatic (burst on the effective launch plane)
    const resetProj = parseToolJson(
      await client.callTool({ name: 'update_show_settings', arguments: { burstDepthCm: null } })
    );
    expect(resetProj.burstDepth).toMatchObject({ mode: 'auto', configuredCm: null });

    // 10. .fw v9 roundtrip through save/open preserves project & layer burst depths
    const outPath = path.join(tmpDir, 'burst-v9.fw');
    await client.callTool({ name: 'manage_layer', arguments: { action: 'set_burst_depth', layerId: l2Id, burstDepthCm: 3200 } });
    await client.callTool({
      name: 'update_show_settings',
      arguments: { burstDepthCm: 2000 },
    });
    await client.callTool({ name: 'save_fw_show', arguments: { filePath: outPath, overwrite: true } });
    const reopened = parseToolJson(
      await client.callTool({ name: 'open_fw_show', arguments: { filePath: outPath } })
    );
    const reopenedShow = reopened.show as {
      burstDepth: { mode: string; effectiveCm?: number };
      layers: Array<{ id: string; burstDepth: { source: string; effectiveCm: number } }>;
    };
    expect(reopenedShow.burstDepth).toMatchObject({ mode: 'fixed', effectiveCm: 2000 });
    expect(
      reopenedShow.layers.find((l) => l.id === l2Id)?.burstDepth
    ).toMatchObject({ source: 'layer', effectiveCm: 3200 });
  });

  // -------------------------------------------------------------------------
  // Feature 021 / T012 (US3 — RED): MCP parity for the persistent volume.
  // create_show/update_show_settings accept an optional strict integer
  // volumePct (0..100); inspect_show reports the effective value; out-of-range
  // and non-integer inputs are refused with an actionable error; tool count
  // stays at 20 (no new tool).
  // -------------------------------------------------------------------------

  describe('Feature 021 / T012 — volumePct MCP parity', () => {
    it('create_show accepts settings.volumePct and inspect_show reports it', async () => {
      parseToolJson(
        await client.callTool({
          name: 'create_show',
          arguments: { title: 'Vol', settings: { volumePct: 73 } },
        })
      );
      const inspected = parseToolJson(
        await client.callTool({ name: 'inspect_show', arguments: {} })
      ) as { settings?: { volumePct?: number } };
      expect(inspected.settings?.volumePct).toBe(73);
    });

    it('update_show_settings sets volumePct; inspect reflects the new effective value', async () => {
      parseToolJson(
        await client.callTool({
          name: 'create_show',
          arguments: { title: 'Vol2', settings: { volumePct: 30 } },
        })
      );
      const updated = parseToolJson(
        await client.callTool({
          name: 'update_show_settings',
          arguments: { volumePct: 90 },
        })
      ) as { settings?: { volumePct?: number } };
      expect(updated.settings?.volumePct).toBe(90);
      const inspected = parseToolJson(
        await client.callTool({ name: 'inspect_show', arguments: {} })
      ) as { settings?: { volumePct?: number } };
      expect(inspected.settings?.volumePct).toBe(90);
    });

    it('refuses out-of-range and non-integer volumePct at the edge', async () => {
      for (const bad of [120, -5, 42.5]) {
        const res = await client.callTool({
          name: 'update_show_settings',
          arguments: { volumePct: bad },
        });
        expect(res.isError).toBe(true);
        const text = JSON.stringify(parseToolJson(res));
        expect(text).toContain('volumePct');
      }
    });

    it('inspect_show reports the effective volumePct even when never set (undefined ⇒ 100)', async () => {
      parseToolJson(
        await client.callTool({ name: 'create_show', arguments: { title: 'Vol3' } })
      );
      const inspected = parseToolJson(
        await client.callTool({ name: 'inspect_show', arguments: {} })
      ) as { settings?: { volumePct?: number } };
      expect(inspected.settings?.volumePct).toBe(100);
    });

    it('keeps the tool count at 21 (feature 024 adicionou batch_execute)', async () => {
      const tools = await client.listTools();
      expect(tools.tools.length).toBe(21);
    });
  });

  // -------------------------------------------------------------------------
  // Feature 016 (US5 — T024 RED): tool `manage_audio` — full audio editing
  // parity via MCP. These tests MUST FAIL until T029a/T029b register the tool
  // and its handlers (contracts/mcp-audio-parity.md §4.1–§4.5, §7).
  // -------------------------------------------------------------------------

  /** PCM mono 16-bit WAV @ sampleRate; durationSec = dataBytes / (sampleRate * 2). */
  function t024Wav(dataBytes: number, sampleRate = 8000): Uint8Array {
    const byteRate = sampleRate * 2;
    const fmt = t024Cat(
      t024U16(1),
      t024U16(1),
      t024U32(sampleRate),
      t024U32(byteRate),
      t024U16(2),
      t024U16(16)
    );
    const body = t024Cat(
      t024Enc.encode('fmt '),
      t024U32(fmt.length),
      fmt,
      t024Enc.encode('data'),
      t024U32(dataBytes),
      new Uint8Array(dataBytes)
    );
    return t024Cat(
      t024Enc.encode('RIFF'),
      t024U32(4 + body.length),
      t024Enc.encode('WAVE'),
      body
    );
  }

  /** Ogg/Opus stream: BOS identification page (preSkip) + final granule page. */
  function t024OpusOgg(granule: number, preSkip = 312): Uint8Array {
    const opusHead = t024Cat(
      t024Enc.encode('OpusHead'),
      new Uint8Array([1, 2]),
      t024U16(preSkip),
      t024U32(48000),
      t024U16(0),
      new Uint8Array([0])
    );
    const page = (htype: number, gran: number, seq: number, packet: Uint8Array): Uint8Array => {
      const segs = packet.length <= 255 ? [packet.length] : [255, packet.length - 255];
      return t024Cat(
        t024Enc.encode('OggS'),
        new Uint8Array([0, htype]),
        t024U32(gran % 2 ** 32),
        t024U32(Math.floor(gran / 2 ** 32)),
        t024U32(1),
        t024U32(seq),
        t024U32(0),
        new Uint8Array([segs.length]),
        Uint8Array.from(segs),
        packet
      );
    };
    return t024Cat(
      page(0x02, 0, 0, opusHead),
      page(0x04, granule, 1, new Uint8Array(2))
    );
  }

  /** Raw ADTS AAC-LC @ 44100 Hz: `frames` × 1024 samples (durationSec = frames * 1024 / 44100). */
  function t024Adts(frames: number): Uint8Array {
    const payloadBytes = 32;
    const frameLength = 7 + payloadBytes; // protection_absent = 1 → no CRC bytes
    const bits: number[] = [
      1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, // syncword (12 bits)
      0, // ID: MPEG-4
      0, 0, // layer
      1, // protection_absent
      0, 1, // profile: AAC-LC
      0, 1, 0, 0, // freq index 4 (44100 Hz)
      0, // private
      0, 0, 1, // channel configuration: mono
      0, 0, 0, 0, // original/copying + home + copyright ids
      (frameLength >> 12) & 1, (frameLength >> 11) & 1, (frameLength >> 10) & 1,
      (frameLength >> 9) & 1, (frameLength >> 8) & 1, (frameLength >> 7) & 1,
      (frameLength >> 6) & 1, (frameLength >> 5) & 1, (frameLength >> 4) & 1,
      (frameLength >> 3) & 1, (frameLength >> 2) & 1, (frameLength >> 1) & 1,
      frameLength & 1, // aac_frame_length (13 bits)
      ...new Array(11).fill(0), // adts_buffer_fullness
      0, 0, // number_of_frames
    ];
    const padded = [...bits];
    while (padded.length % 8 !== 0) padded.push(0);
    const header = new Uint8Array(padded.length / 8);
    for (let i = 0; i < padded.length; i += 1) {
      header[i >> 3] |= padded[i] << (7 - (i & 7));
    }
    const frame = t024Cat(header, new Uint8Array(payloadBytes));
    return t024Cat(...Array.from({ length: frames }, () => frame));
  }

  async function t024WriteAudioFile(name: string, bytes: Uint8Array): Promise<string> {
    const filePath = path.join(tmpDir, name);
    await fs.writeFile(filePath, Buffer.from(bytes));
    return filePath;
  }

  async function t024Call(
    args: Record<string, unknown>
  ): Promise<Awaited<ReturnType<Client['callTool']>>> {
    return client.callTool({ name: 'manage_audio', arguments: args });
  }

  /** Creates an audio layer via manage_layer and returns its id + track ids. */
  async function t024CreateAudioLayer(): Promise<{ layerId: string; trackIds: string[] }> {
    const created = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: { action: 'create', name: 'Trilha T024', kind: 'audio' },
      })
    );
    const layer = created.layer as { id: string };
    const insp = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const found = (
      insp.layers as Array<{ id: string; tracks: Array<{ id: string }> }>
    ).find((l) => l.id === layer.id)!;
    return { layerId: layer.id, trackIds: found.tracks.map((t) => t.id) };
  }

  it('Feature 016 (T024): registers manage_audio without any duration parameter and exposes the catalog audio section', async () => {
    const tools = await client.listTools();
    const manageAudio = tools.tools.find((t) => t.name === 'manage_audio');
    expect(manageAudio).toBeDefined();
    // Duração só via parser offline — o schema NÃO aceita valor do agente.
    expect(JSON.stringify(manageAudio!.inputSchema)).not.toContain('durationSec');

    const catalog = parseToolJson(
      await client.callTool({ name: 'get_pyrolab_catalog', arguments: {} })
    );
    const audio = catalog.audio as {
      formats: string[];
      minBlockSec: number;
      conflictPolicies: string[];
    };
    expect(audio).toBeDefined();
    expect(audio.formats).toEqual(
      expect.arrayContaining(['mp3', 'wav', 'ogg', 'm4a', 'flac'])
    );
    // Seção cita as extensões extras mapeadas (.opus→ogg, .aac→m4a).
    expect(JSON.stringify(audio)).toContain('opus');
    expect(JSON.stringify(audio)).toContain('aac');
    expect(audio.minBlockSec).toBe(SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC);
    expect(audio.conflictPolicies).toEqual(
      expect.arrayContaining(['copy', 'replace', 'reject'])
    );
  });

  it('Feature 016 (T024): import_asset reads by path with OFFLINE-parsed duration and inspect exposes hasContent/audioCues', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });
    // WAV 8 kHz mono 16-bit, 32000 bytes ⇒ exatamente 2.0 s pelo parser offline.
    const wavPath = await t024WriteAudioFile('trilha.wav', t024Wav(32000));

    const imported = parseToolJson(await t024Call({ action: 'import_asset', filePath: wavPath }));
    expect(typeof imported.revision).toBe('number');
    const asset = imported.asset as {
      id: string;
      name: string;
      format: string;
      durationSec: number;
    };
    expect(asset.name).toBe('trilha.wav');
    expect(asset.format).toBe('wav');
    expect(asset.durationSec).toBeCloseTo(2, 6);

    // Camada de áudio + bloco com trims ⇒ inspect_show expõe tudo para o agente.
    const { layerId, trackIds } = await t024CreateAudioLayer();
    const added = parseToolJson(
      await t024Call({
        action: 'add_cue',
        trackId: trackIds[0],
        assetId: asset.id,
        startTime: 1.5,
        trimStartSec: 0.25,
        trimEndSec: 1.75,
      })
    );
    const cue = added.cue as {
      id: string;
      trackId: string;
      assetId: string;
      startTime: number;
    };
    expect(cue.trackId).toBe(trackIds[0]);
    expect(cue.assetId).toBe(asset.id);
    expect(layerId).toBeTruthy();

    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect(inspected.audioAssetCount).toBe(1);
    const audioAssets = inspected.audioAssets as Array<{
      id: string;
      name: string;
      hasContent: boolean;
    }>;
    expect(audioAssets[0]).toMatchObject({ id: asset.id, name: 'trilha.wav', hasContent: true });

    const audioCues = inspected.audioCues as Array<{
      id: string;
      trackId: string;
      assetId: string;
      startTime: number;
      trimStartSec: number;
      trimEndSec: number;
      durationSec: number;
    }>;
    expect(audioCues).toHaveLength(1);
    expect(audioCues[0]).toMatchObject({
      id: cue.id,
      trackId: trackIds[0],
      assetId: asset.id,
      startTime: 1.5,
      trimStartSec: 0.25,
      trimEndSec: 1.75,
    });
    expect(audioCues[0].durationSec).toBeCloseTo(1.5, 6); // trecho usado no eixo global
  });

  it('Feature 016 (T024): import_asset maps .opus→ogg and .aac→m4a via detectAudioFile', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });

    // .opus ⇒ OGG/Opus válido: granule 96312 − preSkip 312 @ 48 kHz = exatamente 2.0 s.
    const opusPath = await t024WriteAudioFile('intro.opus', t024OpusOgg(48000 * 2 + 312));
    const opusImported = parseToolJson(await t024Call({ action: 'import_asset', filePath: opusPath }));
    const opusAsset = opusImported.asset as { name: string; format: string; durationSec: number };
    expect(opusAsset.name).toBe('intro.opus');
    expect(opusAsset.format).toBe('ogg');
    expect(opusAsset.durationSec).toBeCloseTo(2, 3);

    // .aac ⇒ ADTS válido: 20 frames × 1024 / 44100 ≈ 0.4648 s.
    const aacPath = await t024WriteAudioFile('trecho.aac', t024Adts(20));
    const aacImported = parseToolJson(await t024Call({ action: 'import_asset', filePath: aacPath }));
    const aacAsset = aacImported.asset as { name: string; format: string; durationSec: number };
    expect(aacAsset.name).toBe('trecho.aac');
    expect(aacAsset.format).toBe('m4a');
    expect(aacAsset.durationSec).toBeCloseTo((20 * 1024) / 44100, 3);
  });

  it('Feature 016 (T024): onNameConflict copy/replace/reject mirrors the UI dialog (copy-on-write with clamped trims)', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });
    const wavPath = await t024WriteAudioFile('trilha.wav', t024Wav(32000)); // 2.0 s

    const first = parseToolJson(await t024Call({ action: 'import_asset', filePath: wavPath }));
    const assetId = (first.asset as { id: string }).id;

    // copy (default): segundo import do MESMO nome ⇒ "<base> cópia 2.<ext>".
    const copied = parseToolJson(await t024Call({ action: 'import_asset', filePath: wavPath }));
    expect((copied.asset as { name: string }).name).toBe('trilha cópia 2.wav');
    expect((copied.asset as { id: string }).id).not.toBe(assetId);

    // Bloco referenciando o original com trims [0.5, 1.5] antes do replace.
    const { trackIds } = await t024CreateAudioLayer();
    await t024Call({
      action: 'add_cue',
      trackId: trackIds[0],
      assetId,
      startTime: 0,
      trimStartSec: 0.5,
      trimEndSec: 1.5,
    });

    // replace: conteúdo trocado copy-on-write MESMO id; trims clampados à nova duração.
    await t024WriteAudioFile('trilha.wav', t024Wav(16000)); // agora 1.0 s
    const replaced = parseToolJson(
      await t024Call({ action: 'import_asset', filePath: wavPath, onNameConflict: 'replace' })
    );
    const replacedAsset = replaced.asset as { id: string; name: string; durationSec: number };
    expect(replacedAsset.id).toBe(assetId); // identidade preservada (copy-on-write)
    expect(replacedAsset.name).toBe('trilha.wav');
    expect(replacedAsset.durationSec).toBeCloseTo(1, 6);

    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const audioCues = inspected.audioCues as Array<{ trimEndSec: number }>;
    expect(audioCues[0].trimEndSec).toBeLessThanOrEqual(1 + 1e-9); // clamp FR-017

    // reject: erro acionável citando o nome em conflito.
    const rejected = await t024Call({
      action: 'import_asset',
      filePath: wavPath,
      onNameConflict: 'reject',
    });
    expect(rejected.isError).toBe(true);
    expect(JSON.stringify(parseToolJson(rejected))).toContain('trilha.wav');
  });

  it('Feature 016 (T024): refuses out-of-allowlist extensions and corrupted/empty audio files with structured pt-BR errors', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });

    // Fora da allowlist ⇒ recusa citando os formatos suportados.
    const txtPath = await t024WriteAudioFile('notas.txt', t024Enc.encode('apenas texto'));
    const badExt = await t024Call({ action: 'import_asset', filePath: txtPath });
    expect(badExt.isError).toBe(true);
    const badExtJson = JSON.stringify(parseToolJson(badExt));
    expect(badExtJson).toMatch(/suportado|MP3|WAV/i);

    // WAV corrompido (não-RIFF) ⇒ erro de decodificação/estrutura.
    const corruptPath = await t024WriteAudioFile('ruim.wav', t024Enc.encode('isso não é RIFF'));
    const corrupt = await t024Call({ action: 'import_asset', filePath: corruptPath });
    expect(corrupt.isError).toBe(true);
    expect(JSON.stringify(parseToolJson(corrupt))).toMatch(/corrompid|inválid|decodific|estrutura/i);

    // Arquivo vazio ⇒ recusa atômica.
    const emptyPath = await t024WriteAudioFile('vazio.wav', new Uint8Array(0));
    const empty = await t024Call({ action: 'import_asset', filePath: emptyPath });
    expect(empty.isError).toBe(true);

    // Nada foi importado (recusas são atômicas).
    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect(inspected.audioAssetCount).toBe(0);
  });

  it('Feature 016 (T024): delete_asset cascades blocks in one undo entry and reports ASSET_NOT_FOUND for unknown ids', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });
    const wavPath = await t024WriteAudioFile('trilha.wav', t024Wav(32000));
    const imported = parseToolJson(await t024Call({ action: 'import_asset', filePath: wavPath }));
    const assetId = (imported.asset as { id: string }).id;

    const { trackIds } = await t024CreateAudioLayer();
    // Blocos de 4 s (trim padrão) em 0 e 5 ⇒ sem sobreposição ([0,4] e [5,9]).
    for (const startTime of [0, 5]) {
      await t024Call({ action: 'add_cue', trackId: trackIds[0], assetId, startTime });
    }
    let inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect(inspected.audioCueCount).toBe(2);

    // Desconhecido ⇒ ASSET_NOT_FOUND com sugestão de inspect_show.
    const missing = await t024Call({ action: 'delete_asset', assetId: 'audio-ghost' });
    expect(missing.isError).toBe(true);
    const missingJson = JSON.stringify(parseToolJson(missing));
    expect(missingJson).toContain('ASSET_NOT_FOUND');
    expect(missingJson).toContain('inspect_show');

    // Cascata FR-014: asset + blocos referenciados somem juntos.
    await t024Call({ action: 'delete_asset', assetId });
    inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect(inspected.audioAssetCount).toBe(0);
    expect(inspected.audioCueCount).toBe(0);

    // remove_cue desconhecido ⇒ erro acionável.
    const ghostCue = await t024Call({ action: 'remove_cue', cueId: 'acue-ghost' });
    expect(ghostCue.isError).toBe(true);
  });

  it('Feature 016 (T024): add_cue enforces audio-layer tracks and exclusive occupancy (TRACK_OVERLAP); move_cue reports moved/snapped/blocked honestly', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });
    const wavPath = await t024WriteAudioFile('trilha-longa.wav', t024Wav(64000)); // 4.0 s
    const imported = parseToolJson(await t024Call({ action: 'import_asset', filePath: wavPath }));
    const assetId = (imported.asset as { id: string }).id;

    // Camada errada (faixa de fogos) ⇒ recusa citando camada/faixa de áudio.
    const fwInspect = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    const fwTrackId = (
      fwInspect.layers as Array<{ id: string; kind?: string; tracks: Array<{ id: string }> }>
    )[0].tracks[0].id;
    const wrongLayer = await t024Call({
      action: 'add_cue',
      trackId: fwTrackId,
      assetId,
      startTime: 1,
    });
    expect(wrongLayer.isError).toBe(true);
    expect(JSON.stringify(parseToolJson(wrongLayer))).toMatch(/áudio/i);

    const { trackIds } = await t024CreateAudioLayer();
    const trackId = trackIds[0];

    // Ocupação exclusiva: X[0,1], Y[1,2], Z[2,3] contíguos são aceitos; sobreposição não.
    for (const startTime of [0, 1, 2]) {
      const res = await t024Call({
        action: 'add_cue',
        trackId,
        assetId,
        startTime,
        trimStartSec: 0,
        trimEndSec: 1,
      });
      expect(res.isError).toBeFalsy();
    }
    const overlapping = await t024Call({
      action: 'add_cue',
      trackId,
      assetId,
      startTime: 0.5,
      trimStartSec: 0,
      trimEndSec: 1,
    });
    expect(overlapping.isError).toBe(true);
    expect(parseToolJson(overlapping).code).toBe('TRACK_OVERLAP');

    // A em 20 s com trecho usado de EXATAMENTE 1 s ([20,21]) para os testes
    // de movimento — o clamp-distance do snap é dur + 0.05 = 1.05 s.
    const aAdded = parseToolJson(
      await t024Call({
        action: 'add_cue',
        trackId,
        assetId,
        startTime: 20,
        trimStartSec: 0,
        trimEndSec: 1,
      })
    );
    const cueAId = (aAdded.cue as { id: string }).id;

    // MIN_AUDIO_BLOCK_SEC no resize_trim: trecho de 0.05 s é expandido para o mínimo.
    const tinyResize = parseToolJson(
      await t024Call({ action: 'resize_trim', cueId: cueAId, trimStartSec: 0.5, trimEndSec: 0.55 })
    );
    const tinyCue = tinyResize.cue as { trimStartSec: number; trimEndSec: number };
    expect(tinyCue.trimEndSec - tinyCue.trimStartSec).toBeGreaterThanOrEqual(
      SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC - 1e-9
    );
    // Restaura [0,1] (trecho de 1 s) para os cálculos de movimento abaixo.
    await t024Call({ action: 'resize_trim', cueId: cueAId, trimStartSec: 0, trimEndSec: 1 });

    // Bloqueado: desired 1.5 com A[*,1s] colide com Y[1,2]/Z[2,3]; os flush
    // candidates (leftFlush < 0 ou sobrepostos; rightFlush=3 a dist 1.5 > 1.05)
    // ficam todos inválidos ou fora da distância de snap ⇒ cue fica em 20.
    const blocked = parseToolJson(
      await t024Call({ action: 'move_cue', cueId: cueAId, targetTrackId: trackId, desiredStartTime: 1.5 })
    );
    expect(blocked.moved).toBe(false);
    expect(blocked.snapped).toBe(false);
    expect(blocked.blocked).toBe(true);
    expect((blocked.cue as { startTime: number }).startTime).toBe(20); // cue inalterado, com honestidade

    // Snapped: flush à direita de Z (3 s) a 0.3 s do alvo ⇒ movimento com snap.
    const snapped = parseToolJson(
      await t024Call({ action: 'move_cue', cueId: cueAId, targetTrackId: trackId, desiredStartTime: 2.7 })
    );
    expect(snapped.moved).toBe(true);
    expect(snapped.snapped).toBe(true);
    expect(snapped.blocked).toBe(false);
    expect((snapped.cue as { startTime: number }).startTime).toBeCloseTo(3, 6);

    // Movimento livre sem sobreposição ⇒ moved sem snap.
    const free = parseToolJson(
      await t024Call({ action: 'move_cue', cueId: cueAId, targetTrackId: trackId, desiredStartTime: 5 })
    );
    expect(free.moved).toBe(true);
    expect(free.snapped).toBe(false);
    expect((free.cue as { startTime: number }).startTime).toBeCloseTo(5, 6);

    // remove_cue conhecido ⇒ bloco removido.
    const removed = await t024Call({ action: 'remove_cue', cueId: cueAId });
    expect(removed.isError).toBeFalsy();
    const afterRemove = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect(afterRemove.audioCueCount).toBe(3); // X, Y e Z permanecem
  });

  it('Feature 016 (T024): audio-layer guard message now cites manage_audio while keeping the refusal behavior (contract §4.5)', async () => {
    await client.callTool({ name: 'create_show', arguments: {} });
    const { layerId } = await t024CreateAudioLayer();

    // add_cues de fogos em camada de áudio CONTINUA recusado — mas a mensagem
    // passa a citar manage_audio (comportamento de recusa intacto).
    const refused = await client.callTool({
      name: 'add_cues',
      arguments: {
        layerId,
        cues: [{ type: 'peony', colorPalette: 'gold', startTime: 1, x: 0.5, y: 0.3 }],
      },
    });
    expect(refused.isError).toBe(true);
    const refusalJson = JSON.stringify(parseToolJson(refused));
    expect(refusalJson).toContain('manage_audio');
    expect(refusalJson).toContain('interface web'); // comportamento antigo preservado na mensagem
  });
  // -------------------------------------------------------------------------
  // Feature 019 (T012 RED): paridade MCP das opções de apresentação de subida
  // (contracts/mcp-settings-parity.md). DEVE FALHAR até T013 mapear os dois
  // campos em ShowSession/createMcpServer/ShowDiagnostics.
  // -------------------------------------------------------------------------

  it('Feature 019 (T012): ascent presentation options in create_show, update_show_settings, inspect_show and legacy open', async () => {
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(21);

    // 1. create_show aceita as duas opções no bloco settings e reporta EFETIVAS.
    const created = parseToolJson(
      await client.callTool({
        name: 'create_show',
        arguments: {
          title: 'Show Invisível 019',
          durationSec: 30,
          settings: { hideAscentVisuals: true },
        },
      })
    );
    expect(created.isError).toBeFalsy();
    let inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    let settings = inspected.settings as Record<string, unknown>;
    expect(settings.hideAscentVisuals).toBe(true);
    // Ausência ⇒ efetivo false (nunca undefined no report).
    expect(settings.muteLaunchAudio).toBe(false);

    // 2. update_show_settings aplica cada campo independentemente (sem afetar o outro).
    parseToolJson(
      await client.callTool({
        name: 'update_show_settings',
        arguments: { muteLaunchAudio: true },
      })
    );
    inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    settings = inspected.settings as Record<string, unknown>;
    expect(settings.muteLaunchAudio).toBe(true);
    expect(settings.hideAscentVisuals).toBe(true); // invariância do 1º campo

    parseToolJson(
      await client.callTool({
        name: 'update_show_settings',
        arguments: { hideAscentVisuals: false },
      })
    );
    inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    settings = inspected.settings as Record<string, unknown>;
    expect(settings.hideAscentVisuals).toBe(false);
    expect(settings.muteLaunchAudio).toBe(true);

    // 3. Valor não-booleano é recusado com erro acionável (padrão da borda MCP).
    const bad = await client.callTool({
      name: 'update_show_settings',
      arguments: { hideAscentVisuals: 'sim' },
    });
    expect(bad.isError).toBe(true);

    // 4. Arquivo legado (.fw v1) abre com ambas efetivas false (matriz intacta).
    const v1Path = path.join(tmpDir, 'legado-019.fw');
    await fs.writeFile(v1Path, buildMinimalV1FwBuffer('Legado 019'));
    parseToolJson(
      await client.callTool({
        name: 'open_fw_show',
        arguments: { filePath: v1Path },
      })
    );
    inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    settings = inspected.settings as Record<string, unknown>;
    expect(settings.hideAscentVisuals).toBe(false);
    expect(settings.muteLaunchAudio).toBe(false);
  });

  it('Feature 019 (T015): live-bridge parity — ascent flags survive the LIGHT .fw codec round-trip (R6)', () => {
    // O caminho SSE da ponte usa encodeToFwBase64Light → decodeFromFwBase64;
    // como o codec é o .fw v10, a paridade é herdada sem endpoint novo.
    const session = new McpShowSession();
    session.createShow({ title: 'Ponte 019', settings: { hideAscentVisuals: true, muteLaunchAudio: true } });
    const lightB64 = session.encodeToFwBase64Light();
    const decoded = McpShowSession.decodeFromFwBase64(lightB64);
    expect(decoded.settings.hideAscentVisuals).toBe(true);
    expect(decoded.settings.muteLaunchAudio).toBe(true);
    // E o pacote completo (com stash) também preserva as flags.
    const fullB64 = session.encodeToFwBase64();
    const decodedFull = McpShowSession.decodeFromFwBase64(fullB64);
    expect(decodedFull.settings.hideAscentVisuals).toBe(true);
    expect(decodedFull.settings.muteLaunchAudio).toBe(true);
  });

  it('Feature 020 (T008): get_heatmap returns sparse grid parity with the pure module and refuses invalid inputs (21 tools)', async () => {
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(21);
    const names = tools.tools.map((tool) => tool.name);
    expect(names).toContain('get_heatmap');

    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Heatmap', durationSec: 30 },
    });
    await client.callTool({
      name: 'add_cues',
      arguments: {
        cues: [
          { type: 'peony', colorPalette: 'gold', startTime: 1, x: 0.2, y: 0.4 },
          { type: 'peony', colorPalette: 'gold', startTime: 2, x: 0.8, y: 0.2 },
          { type: 'mine', colorPalette: 'gold', startTime: 3 },
        ],
      },
    });

    const global = parseToolJson(
      await client.callTool({ name: 'get_heatmap', arguments: {} })
    );
    expect(global.view).toBe('front');
    expect(global.grid).toEqual({ width: 96, height: 54 });
    expect(global.cueCount).toBe(3);
    expect(global.maxHeat).toBeGreaterThan(0);
    // Q6 floor: normMax never below maxHeat.
    expect(global.normMax).toBeGreaterThanOrEqual(global.maxHeat);
    for (const cell of global.cells as Array<[number, number, number]>) {
      expect(cell[2]).toBeGreaterThan(0);
    }
    // Sorted by (y, x) and sparse.
    const cells = global.cells as Array<[number, number, number]>;
    const sorted = [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    expect(cells).toEqual(sorted);

    // Parity with the pure module for the same project+scope (SC-002).
    const { computeBurstHeatmap } = await import('../../src/show/BurstHeatmap');
    const sessionProject = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: {} })
    );
    expect(sessionProject.totalCues).toBe(3);
    // Rebuild an equivalent project through the store to compare bit-for-bit.
    const { ShowStore } = await import('../../src/show/ShowStore');
    const mirror = new ShowStore();
    mirror.resetNew();
    mirror.setTitle('Heatmap');
    for (const cue of [
      { type: 'peony' as const, colorPalette: 'gold' as const, startTime: 1, x: 0.2, y: 0.4 },
      { type: 'peony' as const, colorPalette: 'gold' as const, startTime: 2, x: 0.8, y: 0.2 },
      { type: 'mine' as const, colorPalette: 'gold' as const, startTime: 3 },
    ]) {
      mirror.addCue({ trackId: mirror.getProject().tracks[0].id, ...cue });
    }
    const pure = computeBurstHeatmap(mirror.getProject(), {});
    expect(global.cells).toEqual(pure.cells);
    expect(global.maxHeat).toBe(pure.maxHeat);
    expect(global.normMax).toBe(pure.normMax);

    // Views and scope parity.
    const top = parseToolJson(
      await client.callTool({ name: 'get_heatmap', arguments: { view: 'top' } })
    );
    expect(top.view).toBe('top');
    const withHidden = parseToolJson(
      await client.callTool({ name: 'get_heatmap', arguments: { includeHiddenLayers: true } })
    );
    expect(withHidden.cueCount).toBe(3);

    // Detonation-time window filter (R2/Q4): narrow window around the mine's
    // detonation (startTime, zero ascent) excludes both rockets.
    const { estimateAscentDuration } = await import('../../src/show/FireworkTiming');
    const rocketDet = 2 + estimateAscentDuration('peony', 0.2);
    expect(rocketDet).toBeGreaterThan(3.05); // sanity: rocket 2 detonates after the window below
    const windowed = parseToolJson(
      await client.callTool({
        name: 'get_heatmap',
        arguments: { timeRangeSec: { start: 2.95, end: 3.05 } },
      })
    );
    expect(windowed.cueCount).toBe(1);

    // Explicit cueIds ignore layer visibility and reject unknown/empty ids.
    const inspected = parseToolJson(
      await client.callTool({ name: 'inspect_show', arguments: { includeCues: true } })
    );
    const firstCueId = (inspected.cues as Array<{ id: string }>)[0].id;
    const restricted = parseToolJson(
      await client.callTool({ name: 'get_heatmap', arguments: { cueIds: [firstCueId] } })
    );
    expect(restricted.cueCount).toBe(1);

    const emptyIds = await client.callTool({ name: 'get_heatmap', arguments: { cueIds: [] } });
    expect(emptyIds.isError).toBe(true);
    expect(parseToolJson(emptyIds).code).toBe('INVALID_INPUT');

    const unknownIds = await client.callTool({
      name: 'get_heatmap',
      arguments: { cueIds: ['nao-existe'] },
    });
    expect(unknownIds.isError).toBe(true);
    const unknownErr = parseToolJson(unknownIds);
    expect(`${unknownErr.message ?? ''} ${unknownErr.hint ?? ''}`).toContain('nao-existe');

    const badWindow = await client.callTool({
      name: 'get_heatmap',
      arguments: { timeRangeSec: { start: 10, end: 5 } },
    });
    expect(badWindow.isError).toBe(true);

    const badView = await client.callTool({
      name: 'get_heatmap',
      arguments: { view: 'lateral' },
    });
    expect(badView.isError).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Feature 023 (T021 RED): paridade MCP das decisões de subida por camada/cue
  // (contracts/mcp-ascent-parity.md). DEVE FALHAR até T022/T023 mapearem
  // set_ascent + campos por cue + bloco ascent no inspect. Contagem 20 SEM bump.
  // -------------------------------------------------------------------------

  it('Feature 023 (T021): manage_layer set_ascent, create com campos, add/update_cues tri-state e inspect reporta efetivos', async () => {
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(21); // contagem atualizada pela feature 024 (batch_execute)

    await client.callTool({
      name: 'create_show',
      arguments: { title: 'Escopos 023', durationSec: 60 },
    });

    // 1. manage_layer create aceita os dois campos opcionais (camada de fogos).
    const createdLayer = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: {
          action: 'create',
          name: 'Camada Oculta',
          hideAscentVisuals: true,
          muteLaunchAudio: false,
        },
      })
    );
    expect(createdLayer.isError).toBeFalsy();
    const createdLayerId = (
      createdLayer.layer as { id?: string } | undefined
    )?.id ?? 'layer-2';

    // 2. set_ascent grava decisões e recusa camada de áudio com hint pt-BR.
    const setOk = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: {
          action: 'set_ascent',
          layerId: createdLayerId,
          hideAscentVisuals: false,
          muteLaunchAudio: null, // null = herdar
        },
      })
    );
    expect(setOk.isError).toBeFalsy();

    const audioLayer = parseToolJson(
      await client.callTool({
        name: 'manage_layer',
        arguments: { action: 'create', name: 'Trilha', kind: 'audio' },
      })
    );
    expect(audioLayer.isError).toBeFalsy();
    const audioLayerId = (audioLayer.layer as { id?: string } | undefined)?.id ?? 'layer-3';
    const refused = await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_ascent', layerId: audioLayerId, hideAscentVisuals: true },
    });
    expect(refused.isError).toBe(true);
    const refusedJson = JSON.stringify(parseToolJson(refused));
    expect(refusedJson).toContain('áudio');

    // Ação sem efeito (nenhum campo presente) é erro com hint.
    const noEffect = await client.callTool({
      name: 'manage_layer',
      arguments: { action: 'set_ascent', layerId: createdLayerId },
    });
    expect(noEffect.isError).toBe(true);

    // 3. add_cues com campos tri-state por cue (boolean | null; null = herdar).
    const added = parseToolJson(
      await client.callTool({
        name: 'add_cues',
        arguments: {
          layerId: createdLayerId,
          responseMode: 'full',
          cues: [
            { type: 'peony', colorPalette: 'gold', startTime: 1, hideAscentVisuals: true },
            { type: 'peony', colorPalette: 'gold', startTime: 5, muteLaunchAudio: false },
            { type: 'mine', colorPalette: 'gold', startTime: 9, hideAscentVisuals: true }, // warning não bloqueante
          ],
        },
      })
    );
    expect(added.isError).toBeFalsy();
    const addedWarnings = (added.warnings as string[] | undefined) ?? [];
    expect(addedWarnings.some((w) => w.includes('mine') || w.includes('subida'))).toBe(true);

    // Valor não-booleano é recusado com erro acionável.
    const badFlag = await client.callTool({
      name: 'add_cues',
      arguments: {
        layerId: createdLayerId,
        cues: [{ type: 'peony', colorPalette: 'gold', startTime: 20, hideAscentVisuals: 'sim' }],
      },
    });
    expect(badFlag.isError).toBe(true);

    // 4. update_cues com patch tri-state (null restaura herdar).
    const firstCue = ((added.cues as Array<{ id: string }>)[0]).id;
    const upd = parseToolJson(
      await client.callTool({
        name: 'update_cues',
        arguments: { cueIds: [firstCue], patch: { hideAscentVisuals: null }, responseMode: 'full' },
      })
    );
    expect(upd.isError).toBeFalsy();
    expect(upd.updatedCount).toBe(1);

    // 5. inspect_show reporta bloco ascent (cru + efetivo) por camada e por cue.
    const inspected = parseToolJson(
      await client.callTool({
        name: 'inspect_show',
        arguments: { includeCues: true },
      })
    );
    expect(inspected.isError).toBeFalsy();
    const layers = inspected.layers as Array<Record<string, unknown>>;
    const scoped = layers.find((l) => l.id === createdLayerId);
    expect(scoped).toBeDefined();
    const ascentLayer = scoped!.ascent as Record<string, unknown>;
    expect(ascentLayer).toBeDefined();
    expect(typeof ascentLayer.hideVisualsEffective).toBe('boolean');
    expect(typeof ascentLayer.muteAudioEffective).toBe('boolean');

    const cues = inspected.cues as Array<Record<string, unknown>>;
    const cueEntry = cues.find((c) => c.id === firstCue);
    expect(cueEntry).toBeDefined();
    const ascentCue = cueEntry!.ascent as Record<string, unknown>;
    expect(ascentCue).toBeDefined();
    expect(typeof ascentCue.hideVisualsEffective).toBe('boolean');
    expect(typeof ascentCue.muteAudioEffective).toBe('boolean');
  });

  it('Feature 023 (T024): decisões de subida por camada/cue sobrevivem o round-trip encode-light/decode da ponte', () => {
    // Precedente 019/T015: paridade herdada do codec .fw v12 sem endpoint novo.
    const session = new McpShowSession();
    session.createShow({ title: 'Ponte 023' });
    session.manageLayer({
      action: 'create',
      name: 'Camada Decidida',
      hideAscentVisuals: true,
      muteLaunchAudio: false,
    });
    const layerId = session
      .getProject()
      .layers.find((l) => l.name === 'Camada Decidida')!.id;
    session.addCues({
      layerId,
      cues: [
        { type: 'peony', colorPalette: 'gold', startTime: 1, hideAscentVisuals: false },
      ],
    });

    const lightB64 = session.encodeToFwBase64Light();
    const decoded = McpShowSession.decodeFromFwBase64(lightB64);
    const decodedLayer = decoded.layers.find(
      (l) => l.name === 'Camada Decidida'
    )!;
    expect(decodedLayer.hideAscentVisuals).toBe(true);
    expect(decodedLayer.muteLaunchAudio).toBe(false);
    const decodedCue = decoded.cues[0];
    expect(decodedCue.hideAscentVisuals).toBe(false);

    const fullB64 = session.encodeToFwBase64();
    const decodedFull = McpShowSession.decodeFromFwBase64(fullB64);
    expect(
      decodedFull.layers.find((l) => l.id === decodedLayer.id)!.hideAscentVisuals
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Feature 016 (T024) — byte helpers for synthetic audio fixtures.
// ---------------------------------------------------------------------------
const t024Enc = new TextEncoder();

function t024Cat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function t024U16(v: number): Uint8Array {
  const b = new ArrayBuffer(2);
  new DataView(b).setUint16(0, v, true);
  return new Uint8Array(b);
}

function t024U32(v: number): Uint8Array {
  const b = new ArrayBuffer(4);
  new DataView(b).setUint32(0, v, true);
  return new Uint8Array(b);
}

// ---------------------------------------------------------------------------
// Feature 024 — Otimização de Tokens e Lotes (US1..US5)
// ---------------------------------------------------------------------------
describe('Feature 024: responseMode summary/full nas escritas, limites e batch_execute', () => {
  let client: Client;
  let serverClose: () => Promise<void>;

  beforeEach(async () => {
    const session = new McpShowSession();
    const bridge = new LiveBridgeServer(session, { preferredPort: 0, ackTimeoutMs: 1500 });
    const ctx = createPyroLabMcpServer({ session, liveBridge: bridge });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'feature-024-test', version: '1.0.0' });
    await Promise.all([
      ctx.server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    serverClose = async () => {
      await bridge.close();
      await client.close();
      await ctx.server.close();
    };
  });

  afterEach(async () => {
    await serverClose();
  });

  async function call(name: string, args: Record<string, unknown>) {
    return client.callTool({ name, arguments: args });
  }

  async function mkShow(): Promise<void> {
    await call('create_show', { title: 'Feature 024', durationSec: 60, initialLayers: ['A'] });
  }

  it('US1: add_cues sem responseMode devolve envelope summary (campos WriteSummary)', async () => {
    await mkShow();
    const res = parseToolJson(
      await call('add_cues', {
        layerName: 'A',
        cues: [
          { type: 'peony', startTime: 1 },
          { type: 'willow', startTime: 2 },
        ],
      })
    );
    expect(res.ok).toBe(true);
    expect(res.tool).toBe('add_cues');
    expect(res.affectedCount).toBe(2);
    expect(typeof res.revision).toBe('number');
    expect((res.context as { layerId: string }).layerId).toBeTruthy();
    expect(res.warningsTotal).toBe(0);
    expect(res.warnings).toEqual([]);
    expect(res.firstId).toBeTruthy();
    expect(res.lastId).toBeTruthy();
    expect(res.firstId).not.toBe(res.lastId);
    // nunca contém array completo de cues
    expect(res.cues).toBeUndefined();
    expect(res.createdCount).toBeUndefined();
  });

  it('US1: add_cues com responseMode "full" devolve payload idêntico ao formato atual', async () => {
    await mkShow();
    const res = parseToolJson(
      await call('add_cues', {
        layerName: 'A',
        responseMode: 'full',
        cues: [{ type: 'peony', startTime: 1 }],
      })
    );
    expect(typeof res.revision).toBe('number');
    expect(res.layerId).toBeTruthy();
    expect(res.createdCount).toBe(1);
    const cues = res.cues as Array<Record<string, unknown>>;
    expect(cues).toHaveLength(1);
    expect(cues[0].id).toBeTruthy();
    expect(cues[0].type).toBe('peony');
    expect(res.ok).toBeUndefined();
    expect(res.tool).toBeUndefined();
  });

  it('US1: avisos repetidos deduplicados ≤10 com contagem total em warningsTotal', async () => {
    await mkShow();
    // 15 mines com launchX ⇒ 15 avisos (um por fogo), truncados em 10 únicos.
    const cues = Array.from({ length: 15 }, (_, i) => ({
      type: 'mine',
      startTime: i * 3,
      launchX: 0.5,
    }));
    const res = parseToolJson(await call('add_cues', { layerName: 'A', cues }));
    expect(res.warningsTotal).toBe(15);
    expect(res.warnings).toHaveLength(10);
    expect((res.warnings as string[]).every((w) => w.includes('mine'))).toBe(true);
  });

  it('US1: add_cues aceita 500 cues e recusa 501 citando o limite; summary ≥70% menor que full', async () => {
    await mkShow();
    const bigCues = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ type: 'peony', startTime: (i % 3500) * 0.9 + 1 }));

    const summaryRes = await call('add_cues', { layerName: 'A', cues: bigCues(500) });
    expect(summaryRes.isError).toBeFalsy();
    const summaryText = (summaryRes.content as Array<{ text?: string }>)[0].text!;
    const summaryObj = JSON.parse(summaryText);
    expect(summaryObj.affectedCount).toBe(500);

    await call('remove_cues', { filter: { layerName: undefined, layerId: (summaryObj.context as { layerId: string }).layerId } });

    const fullRes = await call('add_cues', {
      layerName: 'A',
      responseMode: 'full',
      cues: bigCues(500),
    });
    expect(fullRes.isError).toBeFalsy();
    const fullText = (fullRes.content as Array<{ text?: string }>)[0].text!;

    // SC-001: redução ≥70% em caracteres
    expect(summaryText.length).toBeLessThan(fullText.length * 0.3);

    await call('remove_cues', { filter: {} });

    const tooMany = await call('add_cues', { layerName: 'A', cues: bigCues(501) });
    expect(tooMany.isError).toBe(true);
    const errText = (tooMany.content as Array<{ text?: string }>)[0].text!;
    expect(errText).toContain('500');
  });

  it('US1: remove_cues e compose_choreography também usam summary por padrão e full sob demanda', async () => {
    await mkShow();
    const added = parseToolJson(
      await call('add_cues', { layerName: 'A', cues: [{ type: 'peony', startTime: 1 }, { type: 'ring', startTime: 5 }] })
    );
    const removed = parseToolJson(await call('remove_cues', { cueIds: [added.firstId as string] }));
    expect(removed.ok).toBe(true);
    expect(removed.tool).toBe('remove_cues');
    expect(removed.affectedCount).toBe(1);

    const composed = parseToolJson(
      await call('compose_choreography', {
        layerName: 'A',
        pattern: 'salvo',
        count: 3,
        timeSec: 20,
        types: ['peony'],
        colors: ['gold'],
      })
    );
    expect(composed.ok).toBe(true);
    expect(composed.tool).toBe('compose_choreography');
    expect(composed.affectedCount).toBe(3);
    expect((composed.context as { layerId: string }).layerId).toBeTruthy();

    const composedFull = parseToolJson(
      await call('compose_choreography', {
        layerName: 'A',
        pattern: 'fan',
        count: 3,
        startTime: 40,
        types: ['peony'],
        colors: ['gold'],
        responseMode: 'full',
      })
    );
    expect(composedFull.ok).toBeUndefined();
    expect((composedFull.result as { cueCount: number }).cueCount).toBe(3);
  });
});

describe('Feature 024 US2: batch_execute', () => {
  let client: Client;
  let serverClose: () => Promise<void>;

  beforeEach(async () => {
    const session = new McpShowSession();
    const bridge = new LiveBridgeServer(session, { preferredPort: 0, ackTimeoutMs: 1500 });
    const ctx = createPyroLabMcpServer({ session, liveBridge: bridge });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'feature-024-us2', version: '1.0.0' });
    await Promise.all([
      ctx.server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    serverClose = async () => {
      await bridge.close();
      await client.close();
      await ctx.server.close();
    };
  });

  afterEach(async () => {
    await serverClose();
  });

  function call(name: string, args: Record<string, unknown>) {
    return client.callTool({ name, arguments: args });
  }

  it('executa create_show + manage_layer + compose_choreography em uma requisição com status ok', async () => {
    const res = parseToolJson(
      await call('batch_execute', {
        operations: [
          { tool: 'create_show', args: { title: 'Batch US2', durationSec: 60 } },
          { tool: 'manage_layer', args: { action: 'create', name: 'Ato 1' } },
          {
            tool: 'compose_choreography',
            args: {
              layerName: 'Ato 1',
              pattern: 'salvo',
              count: 3,
              timeSec: 5,
              types: ['peony'],
              colors: ['gold'],
            },
          },
        ],
      })
    );
    expect(res.status).toBe('ok');
    expect(res.completedCount).toBe(3);
    expect(res.totalCount).toBe(3);
    const results = res.results as Array<Record<string, unknown>>;
    expect(results.map((r) => r.index)).toEqual([0, 1, 2]);
    expect(results.every((r) => r.ok === true)).toBe(true);
    // resultado do passo é o summary da tool (compose_choreography)
    expect((results[2].result as { tool: string }).tool).toBe('compose_choreography');

    // show idêntico ao passo a passo: inspeção reflete as 3 cues
    const inspected = parseToolJson(await call('inspect_show', {}));
    expect(inspected.totalCues).toBe(3);
  });

  it('stopOnError padrão true para no primeiro erro mantendo anteriores aplicadas e índice+mensagem exatos', async () => {
    await call('batch_execute', {
      operations: [{ tool: 'create_show', args: { title: 'Batch Parcial', durationSec: 30 } }],
    });
    const res = parseToolJson(
      await call('batch_execute', {
        operations: [
          { tool: 'manage_layer', args: { action: 'create', name: 'Ok' } },
          { tool: 'duplicate_layer', args: { layerId: 'layer-inexistente' } },
          { tool: 'manage_layer', args: { action: 'create', name: 'Nunca' } },
        ],
      })
    );
    expect(res.status).toBe('partial'); // 1 concluiu + 1 falhou
    expect(res.completedCount).toBe(1);
    expect(res.totalCount).toBe(3);
    const results = res.results as Array<Record<string, unknown>>;
    expect(results).toHaveLength(2); // para no índice falho (0 ok + 1 erro)
    expect(results[1].ok).toBe(false);
    const err = results[1].error as { code: string; message: string };
    expect(err.code).toBeTruthy();
    expect(err.message.length).toBeGreaterThan(0);
    // anteriores aplicadas; posteriores NÃO executam
    const inspected = parseToolJson(await call('inspect_show', {}));
    const names = (inspected.layers as Array<{ name: string }>).map((l) => l.name);
    expect(names).toContain('Ok');
    expect(names).not.toContain('Nunca');
  });

  it('stopOnError false executa todos e marca falhas (status error quando nenhuma conclui)', async () => {
    const res = parseToolJson(
      await call('batch_execute', {
        stopOnError: false,
        operations: [
          { tool: 'duplicate_layer', args: { layerId: 'layer-x' } },
          { tool: 'manage_track', args: { action: 'remove', trackId: 'track-y' } },
        ],
      })
    );
    expect(res.status).toBe('error');
    expect(res.completedCount).toBe(0);
    expect(res.totalCount).toBe(2);
    const results = res.results as Array<Record<string, unknown>>;
    expect(results.every((r) => r.ok === false)).toBe(true);
  });

  it('recusa lista vazia e >100 operações citando o limite', async () => {
    const empty = await call('batch_execute', { operations: [] });
    expect(empty.isError).toBe(true);
    const emptyText = (empty.content as Array<{ text?: string }>)[0].text!;
    expect(emptyText).toBeTruthy();

    const ops = Array.from({ length: 101 }, () => ({ tool: 'get_pyrolab_catalog', args: {} }));
    const tooMany = await call('batch_execute', { operations: ops });
    expect(tooMany.isError).toBe(true);
    const text = (tooMany.content as Array<{ text?: string }>)[0].text!;
    expect(text).toContain('100');
  });

  it('recusa batch_execute aninhado e ferramentas de ponte antes de qualquer mutação', async () => {
    const nested = await call('batch_execute', {
      operations: [{ tool: 'batch_execute', args: { operations: [] } }],
    });
    expect(nested.isError).toBe(true);
    const nestedText = (nested.content as Array<{ text?: string }>)[0].text!;
    expect(nestedText).toContain('batch_execute');

    for (const bridgeTool of ['sync_to_browser', 'pull_from_browser', 'control_browser_preview', 'get_live_bridge_status']) {
      const res = await call('batch_execute', {
        operations: [{ tool: bridgeTool, args: {} }],
      });
      expect(res.isError, bridgeTool).toBe(true);
    }

    // Nenhuma mutação ocorreu: show segue vazio
    const inspected = parseToolJson(await call('inspect_show', {}));
    expect(inspected.totalCues).toBe(0);
  });

  it('responseMode explícito do passo prevalece sobre o do lote', async () => {
    await call('batch_execute', {
      operations: [{ tool: 'create_show', args: { title: 'Batch Mode', durationSec: 30 } }],
    });
    const res = parseToolJson(
      await call('batch_execute', {
        responseMode: 'summary',
        operations: [
          {
            tool: 'add_cues',
            args: { cues: [{ type: 'peony', startTime: 1 }], responseMode: 'full' },
          },
          { tool: 'add_cues', args: { cues: [{ type: 'ring', startTime: 3 }] } },
        ],
      })
    );
    expect(res.status).toBe('ok');
    const results = res.results as Array<Record<string, unknown>>;
    // passo com responseMode explícito full => payload integral (createdCount)
    expect((results[0].result as { createdCount: number }).createdCount).toBe(1);
    expect((results[0].result as { ok?: boolean }).ok).toBeUndefined();
    // passo sem responseMode explícito => herda summary do lote
    expect((results[1].result as { tool: string }).tool).toBe('add_cues');
    expect((results[1].result as { affectedCount: number }).affectedCount).toBe(1);
  });

  it('inspect_show dentro de batch_execute usa format compact quando stepMode é summary e preserva format explícito', async () => {
    await call('batch_execute', {
      operations: [
        { tool: 'create_show', args: { title: 'Batch Inspect', durationSec: 30 } },
        { tool: 'add_cues', args: { cues: [{ type: 'peony', startTime: 1 }] } },
      ],
    });
    const res = parseToolJson(
      await call('batch_execute', {
        responseMode: 'summary',
        operations: [
          { tool: 'inspect_show', args: { includeCues: true, fields: ['id', 'type'] } },
          { tool: 'inspect_show', args: { includeCues: true, format: 'json', fields: ['id', 'type'] } },
        ],
      })
    );
    expect(res.status).toBe('ok');
    const results = res.results as Array<Record<string, unknown>>;
    const defaultCues = (results[0].result as { cues: { columns: string[]; rows: unknown[][] } }).cues;
    expect(defaultCues.columns).toEqual(['id', 'type']);
    expect(defaultCues.rows).toHaveLength(1);
    const explicitJsonCues = (results[1].result as { cues: Array<{ id: string; type: string }> }).cues;
    expect(Array.isArray(explicitJsonCues)).toBe(true);
    expect(explicitJsonCues[0].type).toBe('peony');
  });
});

describe('Feature 024 US3: update_cues modo updates heterogêneo e atômico', () => {
  let client: Client;
  let serverClose: () => Promise<void>;

  beforeEach(async () => {
    const session = new McpShowSession();
    const bridge = new LiveBridgeServer(session, { preferredPort: 0, ackTimeoutMs: 1500 });
    const ctx = createPyroLabMcpServer({ session, liveBridge: bridge });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'feature-024-us3', version: '1.0.0' });
    await Promise.all([ctx.server.connect(serverTransport), client.connect(clientTransport)]);
    serverClose = async () => {
      await bridge.close();
      await client.close();
      await ctx.server.close();
    };
  });

  afterEach(async () => {
    await serverClose();
  });

  function call(name: string, args: Record<string, unknown>) {
    return client.callTool({ name, arguments: args });
  }

  async function seedCues(n: number): Promise<string[]> {
    await call('create_show', { title: 'US3', durationSec: 3600 });
    const layerRes = parseToolJson(
      await call('add_cues', {
        responseMode: 'full',
        cues: Array.from({ length: n }, (_, i) => ({
          type: 'peony',
          colorPalette: 'gold',
          startTime: 1 + i * 5,
        })),
      })
    );
    return (layerRes.cues as Array<{ id: string }>).map((c) => c.id);
  }

  it('aplica 500 patches distintos em uma única chamada', async () => {
    const ids = await seedCues(500);
    const updates = ids.map((cueId, i) => ({
      cueId,
      patch: { colorPalette: i % 2 === 0 ? 'gold' : 'copper' },
    }));
    const res = parseToolJson(await call('update_cues', { updates }));
    expect(res.ok).toBe(true);
    expect(res.affectedCount).toBe(500);
  });

  it('cueId inexistente no índice 7 ⇒ zero mutação + erro com índice e cueId', async () => {
    const ids = await seedCues(10);
    const updates = ids.map((cueId) => ({ cueId, patch: { colorPalette: 'copper' } }));
    updates[7] = { cueId: 'cue-fantasma', patch: { colorPalette: 'silver' } };
    const res = await call('update_cues', { updates });
    expect(res.isError).toBe(true);
    const text = (res.content as Array<{ text?: string }>)[0].text!;
    expect(text).toContain('7');
    expect(text).toContain('cue-fantasma');
    // zero mutação: cues seguem gold
    const inspected = parseToolJson(await call('inspect_show', { includeCues: true }));
    const palettes = (inspected.cues as Array<{ colorPalette: string }>).map((c) => c.colorPalette);
    expect(palettes.every((c) => c === 'gold')).toBe(true);
  });

  it('cueId duplicado na lista é recusado atômico', async () => {
    const ids = await seedCues(3);
    const updates = [
      { cueId: ids[0], patch: { colorPalette: 'copper' } },
      { cueId: ids[1], patch: { colorPalette: 'silver' } },
      { cueId: ids[0], patch: { colorPalette: 'blue' } },
    ];
    const res = await call('update_cues', { updates });
    expect(res.isError).toBe(true);
    const text = (res.content as Array<{ text?: string }>)[0].text!;
    expect(text).toContain(ids[0]);
    const inspected = parseToolJson(await call('inspect_show', { includeCues: true }));
    expect((inspected.cues as Array<{ colorPalette: string }>).every((c) => c.colorPalette === 'gold')).toBe(true);
  });

  it('mistura updates com cueIds/filter/patch é recusada por ambiguidade antes de mutar', async () => {
    const ids = await seedCues(3);
    for (const extra of [
      { cueIds: [ids[0]] },
      { filter: { layerId: 'x' } },
      { patch: { colorPalette: 'copper' } },
    ]) {
      const res = await call('update_cues', {
        updates: [{ cueId: ids[0], patch: { colorPalette: 'silver' } }],
        ...extra,
      });
      expect(res.isError, JSON.stringify(extra)).toBe(true);
    }
    const inspected = parseToolJson(await call('inspect_show', { includeCues: true }));
    expect((inspected.cues as Array<{ colorPalette: string }>).every((c) => c.colorPalette === 'gold')).toBe(true);
  });

  it('updates com mais de 500 itens é recusado citando o limite', async () => {
    const ids = await seedCues(1);
    const updates = Array.from({ length: 501 }, (_, i) => ({
      cueId: ids[0],
      patch: { colorPalette: i % 2 ? 'gold' : 'copper' },
    }));
    const res = await call('update_cues', { updates });
    expect(res.isError).toBe(true);
    const text = (res.content as Array<{ text?: string }>)[0].text!;
    expect(text).toContain('500');
  });
});

describe('Feature 024 US4: inspect_show format compact + projeção fields', () => {
  let client: Client;
  let serverClose: () => Promise<void>;

  beforeEach(async () => {
    const session = new McpShowSession();
    const bridge = new LiveBridgeServer(session, { preferredPort: 0, ackTimeoutMs: 1500 });
    const ctx = createPyroLabMcpServer({ session, liveBridge: bridge });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'feature-024-us4', version: '1.0.0' });
    await Promise.all([ctx.server.connect(serverTransport), client.connect(clientTransport)]);
    serverClose = async () => {
      await bridge.close();
      await client.close();
      await ctx.server.close();
    };
  });

  afterEach(async () => {
    await serverClose();
  });

  function call(name: string, args: Record<string, unknown>) {
    return client.callTool({ name, arguments: args });
  }

  async function seedThousandCues(): Promise<void> {
    await call('create_show', { title: 'Compacto', durationSec: 3600 });
    // 2 lotes de 500 + 1 de 50 = 1050 cues
    for (let batch = 0; batch < 3; batch++) {
      const n = batch < 2 ? 500 : 50;
      await call('add_cues', {
        cues: Array.from({ length: n }, (_, i) => ({
          type: 'peony',
          colorPalette: 'gold',
          startTime: (batch * 500 + i) * 3 + 1,
        })),
      });
    }
  }

  it('show com 1000+ cues lido em 1 requisição via format compact + fields (SC-002 ≥60%)', async () => {
    await seedThousandCues();

    const compact = parseToolJson(
      await call('inspect_show', { includeCues: true, limit: 2500, format: 'compact', fields: ['id', 'type', 'burstTime'] })
    );
    const table = compact.cues as { columns: string[]; rows: unknown[][] };
    expect(table.columns).toEqual(['id', 'type', 'burstTime']);
    expect(table.rows).toHaveLength(1050);

    const jsonRes = await call('inspect_show', { includeCues: true, limit: 500 });
    // comparação de payload: compact completo vs json no mesmo escopo exigiria 2 chamadas;
    // SC-002 mede compact (1 req) vs o JSON integral equivalente — medimos por cue.
    const compactText = JSON.stringify(compact);
    const jsonOneCue = parseToolJson(
      await call('inspect_show', { includeCues: true, limit: 1 })
    );
    const perCueJson = JSON.stringify((jsonOneCue.cues as unknown[])[0]).length;
    const perCueCompact = compactText.length / table.rows.length;
    // colunas canônicas teriam payload maior; com projeção de 3 campos deve ser ≥60% menor
    expect(perCueCompact).toBeLessThan(perCueJson * 0.4);
  });

  it('limit > 2500 recusado só em compact; json mantém teto 500', async () => {
    await seedThousandCues();
    const tooBig = await call('inspect_show', { includeCues: true, limit: 2501, format: 'compact' });
    expect(tooBig.isError).toBe(true);
    const text = (tooBig.content as Array<{ text?: string }>)[0].text!;
    expect(text).toContain('2500');

    // json com limit 600 mantém o teto antigo (sem erro — clamp para 500)
    const jsonRes = await call('inspect_show', { includeCues: true, limit: 600 });
    expect(jsonRes.isError).toBeFalsy();
    const parsed = parseToolJson(jsonRes);
    expect((parsed.cues as unknown[]).length).toBe(500);
  });

  it('fields com campo desconhecido → erro citando o campo sem serializar nada', async () => {
    await seedThousandCues();
    const res = await call('inspect_show', { includeCues: true, fields: ['id', 'corFantasma'] });
    expect(res.isError).toBe(true);
    const text = (res.content as Array<{ text?: string }>)[0].text!;
    expect(text).toContain('corFantasma');
  });

  it('fields em format json filtra propriedades por cue', async () => {
    await seedThousandCues();
    const parsed = parseToolJson(
      await call('inspect_show', { includeCues: true, limit: 5, fields: ['id', 'type'] })
    );
    const cues = parsed.cues as Array<Record<string, unknown>>;
    expect(cues.length).toBe(5);
    for (const c of cues) {
      expect(Object.keys(c).sort()).toEqual(['id', 'type']);
    }
  });

  it('includeCues false omite columns/rows', async () => {
    await seedThousandCues();
    const parsed = parseToolJson(
      await call('inspect_show', { includeCues: false, format: 'compact', fields: ['id'] })
    );
    expect(parsed.cues).toBeUndefined();
  });

  it('chamada legada (sem format/fields) permanece idêntica à atual', async () => {
    await seedThousandCues();
    const legacy = parseToolJson(await call('inspect_show', { includeCues: true, limit: 3 }));
    expect(Array.isArray(legacy.cues)).toBe(true);
    const first = (legacy.cues as Array<Record<string, unknown>>)[0];
    // formato integral atual: chaves completas de InspectedCueDetail
    expect(first.id).toBeTruthy();
    expect(first.type).toBe('peony');
    expect(typeof first.seed).toBe('number');
    expect(first.ascent).toBeDefined();
    expect(legacy.columns).toBeUndefined();
  });
});
