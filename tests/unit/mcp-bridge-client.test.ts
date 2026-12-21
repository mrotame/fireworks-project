import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeFwFile } from '../../src/show/FwFormat';
import { ShowStore } from '../../src/show/ShowStore';
import { AppMode, PlaybackState, ShowProject } from '../../src/show/ShowTypes';
import {
  EventSourceLike,
  McpBridgeClient,
  extractAndStripMcpParamsFromUrl,
} from '../../src/ui/McpBridgeClient';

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
});
