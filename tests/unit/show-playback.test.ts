import { describe, expect, it } from 'vitest';
import { LOOP_CLEAR_DELAY_SEC, ShowPlayback } from '../../src/show/ShowPlayback';
import { createDefaultShowProject } from '../../src/show/ShowStore';
import { ShowCue, ShowProject } from '../../src/show/ShowTypes';

function buildProjectWithCues(loopShow = false): ShowProject {
  const p = createDefaultShowProject();
  p.durationSec = 6;
  p.settings.loopShow = loopShow;
  p.tracks.push({ id: 'track-2', layerId: 'layer-1', name: 'Faixa 2' });
  p.cues = [
    {
      id: 'c0',
      trackId: 'track-1',
      type: 'mine',
      colorPalette: 'gold',
      startTime: 0.0,
      x: 0.5,
      y: 0.5,
    },
    {
      id: 'c1',
      trackId: 'track-1',
      type: 'peony',
      colorPalette: 'strontium',
      startTime: 1.0,
      x: 0.3,
      y: 0.3,
    },
    {
      id: 'c2',
      trackId: 'track-2',
      type: 'willow',
      colorPalette: 'gold',
      startTime: 1.0,
      x: 0.7,
      y: 0.3,
    },
    {
      id: 'c3',
      trackId: 'track-1',
      type: 'kamuro',
      colorPalette: 'authentic',
      startTime: 2.5,
      x: 0.5,
      y: 0.25,
    },
  ];
  return p;
}

describe('ShowPlayback', () => {
  it('refuses to start on an empty show', () => {
    const empty = createDefaultShowProject();
    const fired: string[] = [];
    const pb = new ShowPlayback({ onFireCue: (c) => fired.push(c.id) });

    expect(pb.startPreview(empty, 0)).toBe(false);
    expect(pb.startPlayShow(empty)).toBe(false);
    expect(pb.getState()).toBe('stopped');
    expect(fired).toEqual([]);
  });

  it('skips cues in hidden layers (visible: false) while keeping collapsed active layers firing', () => {
    const p = createDefaultShowProject();
    p.durationSec = 5;
    p.layers = [
      { id: 'layer-1', name: 'Camada Oculta', collapsed: false, visible: false },
      { id: 'layer-2', name: 'Camada Recolhida Ativa', collapsed: true, visible: true },
    ];
    p.tracks = [
      { id: 'track-1', layerId: 'layer-1', name: 'Faixa 1' },
      { id: 'track-2', layerId: 'layer-2', name: 'Faixa 1' },
    ];
    p.cues = [
      {
        id: 'hidden-cue',
        trackId: 'track-1',
        type: 'mine',
        colorPalette: 'gold',
        startTime: 0.0,
        x: 0.3,
        y: 0.5,
      },
      {
        id: 'active-collapsed-cue',
        trackId: 'track-2',
        type: 'peony',
        colorPalette: 'strontium',
        startTime: 0.5,
        x: 0.7,
        y: 0.3,
      },
    ];

    const firedPreview: string[] = [];
    const pbPreview = new ShowPlayback({ onFireCue: (c) => firedPreview.push(c.id) });
    expect(pbPreview.startPreview(p, 0)).toBe(true);
    for (let i = 0; i < 40; i++) pbPreview.step(0.05, () => true);
    expect(firedPreview).toEqual(['active-collapsed-cue']);

    const firedShow: string[] = [];
    const pbShow = new ShowPlayback({ onFireCue: (c) => firedShow.push(c.id) });
    expect(pbShow.startPlayShow(p)).toBe(true);
    for (let i = 0; i < 40; i++) pbShow.step(0.05, () => true);
    expect(firedShow).toEqual(['active-collapsed-cue']);

    // When all layers are hidden, both startPreview and startPlayShow return false
    p.layers[1].visible = false;
    expect(pbPreview.startPreview(p, 0)).toBe(false);
    expect(pbShow.startPlayShow(p)).toBe(false);
  });

  it('fires cues at exact timestamps (<= 50ms) including simultaneous cues and stops at preview end', () => {
    const project = buildProjectWithCues(false);
    const fired: Array<{ id: string; at: number }> = [];
    let endedOrigin: number | null = null;

    const pb = new ShowPlayback({
      onFireCue: (cue: ShowCue) => fired.push({ id: cue.id, at: pb.getCurrentTime() }),
      onPreviewEnded: (origin) => {
        endedOrigin = origin;
      },
    });

    expect(pb.startPreview(project, 0)).toBe(true);
    // t=0 cue fires immediately on start
    expect(fired.map((f) => f.id)).toEqual(['c0']);

    // Simulate 60Hz frames for 6.2s
    const dt = 1 / 60;
    for (let i = 0; i < 380; i++) {
      pb.step(dt, () => true);
    }

    expect(fired.map((f) => f.id)).toEqual(['c0', 'c1', 'c2', 'c3']);
    for (const f of fired) {
      const cue = project.cues.find((c) => c.id === f.id)!;
      expect(Math.abs(f.at - cue.startTime)).toBeLessThanOrEqual(0.05);
    }
    expect(pb.getState()).toBe('stopped');
    expect(endedOrigin).toBe(0);
  });

  it('starts from arbitrary playhead and supports pause/resume', () => {
    const project = buildProjectWithCues(false);
    const fired: string[] = [];
    const pb = new ShowPlayback({ onFireCue: (c) => fired.push(c.id) });

    pb.startPreview(project, 1.0);
    expect(fired).toEqual(['c1', 'c2']);

    pb.pause();
    expect(pb.getState()).toBe('paused');
    pb.step(0.1, () => true);
    pb.step(0.1, () => true);
    expect(pb.getCurrentTime()).toBe(1.0);

    pb.resume();
    for (let i = 0; i < 40; i++) pb.step(0.05, () => true);
    expect(fired).toEqual(['c1', 'c2', 'c3']);
  });

  it('stays in finished-dark in Play Show when loopShow is false', () => {
    const project = buildProjectWithCues(false);
    const fired: string[] = [];
    const pb = new ShowPlayback({ onFireCue: (c) => fired.push(c.id) });

    pb.startPlayShow(project);
    for (let i = 0; i < 60; i++) pb.step(0.05, () => true);

    expect(fired).toEqual(['c0', 'c1', 'c2', 'c3']);
    expect(pb.getState()).toBe('finished-dark');

    // Stepping further never restarts when loopShow is false
    for (let i = 0; i < 120; i++) pb.step(0.05, () => true);
    expect(fired).toEqual(['c0', 'c1', 'c2', 'c3']);
  });

  it('waits until engine is idle plus 3.0s dark pause before looping at 0.0s in Play Show', () => {
    const project = buildProjectWithCues(true);
    const fired: string[] = [];
    let loops = 0;
    const pb = new ShowPlayback({
      onFireCue: (c) => fired.push(c.id),
      onLoopRestart: () => {
        loops++;
      },
    });

    pb.startPlayShow(project);
    // Advance 3.0s while sparks are still alive (isEngineIdle = false)
    for (let i = 0; i < 60; i++) pb.step(0.05, () => false);
    expect(fired).toEqual(['c0', 'c1', 'c2', 'c3']);
    expect(pb.getState()).toBe('waiting-clear');

    // Even after 5 seconds with sparks still active, must NOT restart
    for (let i = 0; i < 100; i++) pb.step(0.05, () => false);
    expect(pb.getState()).toBe('waiting-clear');
    expect(loops).toBe(0);

    // Engine becomes completely clear -> transitions to waiting-loop-delay
    pb.step(0.05, () => true);
    expect(pb.getState()).toBe('waiting-loop-delay');

    // Advance 2.5s (< 3.0s) -> must still wait
    for (let i = 0; i < 50; i++) pb.step(0.05, () => true);
    expect(pb.getState()).toBe('waiting-loop-delay');
    expect(loops).toBe(0);

    // Finish remaining 0.5s -> reaches 3.0s and restarts at 0.0s!
    const remainingSteps = Math.ceil((LOOP_CLEAR_DELAY_SEC - 2.5) / 0.05);
    for (let i = 0; i < remainingSteps; i++) pb.step(0.05, () => true);

    expect(loops).toBe(1);
    expect(pb.getState()).toBe('playing');
    expect(fired).toEqual(['c0', 'c1', 'c2', 'c3', 'c0']);
  });

  describe('master wall clock (syncToWallTime)', () => {
    it('tracks the real clock exactly under heavy frame drops (no drift)', () => {
      const project = buildProjectWithCues(false);
      const fired: Array<{ id: string; at: number }> = [];
      const pb = new ShowPlayback({
        onFireCue: (cue) => fired.push({ id: cue.id, at: pb.getCurrentTime() }),
      });

      expect(pb.startPreview(project, 0)).toBe(true);
      // Anchor at t=0ms, then simulate 200ms frames (5 FPS — the Play Show FPS-drop case).
      let now = 1000;
      pb.syncToWallTime(now); // anchors: base = currentTimeSec (0)
      for (let i = 0; i < 24; i++) {
        now += 200;
        pb.syncToWallTime(now);
        pb.step(0.2, () => true); // large dt must NEVER be added on top
      }
      // 4.8s of wall time elapsed -> timeline must read 4.8s (old code: ~2.4s).
      expect(pb.getCurrentTime()).toBeCloseTo(4.8, 6);
      for (const f of fired) {
        const cue = project.cues.find((c) => c.id === f.id)!;
        expect(Math.abs(f.at - cue.startTime)).toBeLessThanOrEqual(0.25);
      }
    });

    it('step() alone does not advance time while the wall clock is active', () => {
      const project = buildProjectWithCues(false);
      const pb = new ShowPlayback({ onFireCue: () => {} });
      pb.startPreview(project, 0);
      pb.syncToWallTime(5000); // anchor
      pb.step(0.2, () => true);
      expect(pb.getCurrentTime()).toBe(0); // only the clock moves timeSec
    });

    it('pause/resume re-anchors without jumping the playhead', () => {
      const project = buildProjectWithCues(false);
      const pb = new ShowPlayback({ onFireCue: () => {} });
      pb.startPreview(project, 0);
      pb.syncToWallTime(1000);
      pb.syncToWallTime(3000); // t = 2.0s
      expect(pb.getCurrentTime()).toBeCloseTo(2.0, 6);

      pb.pause();
      // Wall keeps running while paused; syncToWallTime must ignore it.
      pb.syncToWallTime(9000);
      expect(pb.getCurrentTime()).toBeCloseTo(2.0, 6);

      pb.resume();
      pb.syncToWallTime(9500); // re-anchor at 2.0s
      pb.syncToWallTime(10500); // +1.0s
      expect(pb.getCurrentTime()).toBeCloseTo(3.0, 6);
    });

    it('seek while playing re-anchors from the seeked position', () => {
      const project = buildProjectWithCues(false);
      const pb = new ShowPlayback({ onFireCue: () => {} });
      pb.startPreview(project, 0);
      pb.syncToWallTime(1000);
      pb.seekPreview(4.0, project);
      pb.syncToWallTime(2000); // anchor at 4.0s
      pb.syncToWallTime(2500); // +0.5s
      expect(pb.getCurrentTime()).toBeCloseTo(4.5, 6);
    });

    it('loop restart re-anchors at 0.0s', () => {
      const project = buildProjectWithCues(true);
      const pb = new ShowPlayback({ onFireCue: () => {} });
      pb.startPlayShow(project);
      // All cues fire by ~2.55s; engine idle => waiting-loop-delay for 3.0s;
      // restart lands ~5.65s in. 130 steps (6.5s) stops just after restart.
      for (let i = 0; i < 130; i++) pb.step(0.05, () => true);
      expect(pb.getState()).toBe('playing'); // restarted at 0
      const anchoredAt = pb.getCurrentTime();
      expect(anchoredAt).toBeGreaterThan(0);
      // Wall clock must re-anchor FROM the restarted position (no legacy jump).
      pb.syncToWallTime(7000);
      pb.syncToWallTime(8000);
      expect(pb.getCurrentTime()).toBeCloseTo(anchoredAt + 1.0, 6);
    });
  });
});
