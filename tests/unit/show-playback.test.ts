import { describe, expect, it } from 'vitest';
import {
  LOOP_CLEAR_DELAY_SEC,
  ShowPlayback,
  computeTotalShowDurationSec,
} from '../../src/show/ShowPlayback';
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

// ---------------------------------------------------------------------------
// Feature 021 (T004) — transporte do Play Show: pause/resume mode-aware com
// pausedFromState, seekShow com clamp na duração total e reinício de finished-dark.
// Contract: specs/021-playshow-playbar/contracts/playshow-playbar.md
// ---------------------------------------------------------------------------

describe('ShowPlayback play-show transport (feature 021 / T004)', () => {
  it('pause() works in play-show and freezes time, cues and wall clock', () => {
    const project = buildProjectWithCues(false);
    const fired: string[] = [];
    const pb = new ShowPlayback({ onFireCue: (c) => fired.push(c.id) });

    expect(pb.startPlayShow(project)).toBe(true);
    pb.syncToWallTime(1000);
    pb.syncToWallTime(1500); // t = 0.5s
    const frozenAt = pb.getCurrentTime();

    pb.pause();
    expect(pb.getState()).toBe('paused');
    // Wall keeps running; step and sync must both be ignored while paused.
    pb.syncToWallTime(9000);
    pb.step(0.1, () => true);
    expect(pb.getCurrentTime()).toBe(frozenAt);

    pb.resume();
    expect(pb.getState()).toBe('playing');
    // Wall clock was released by resume(): stepping advances from the frozen instant.
    const frozen = pb.getCurrentTime();
    pb.step(0.1, () => true);
    expect(pb.getCurrentTime()).toBeCloseTo(frozen + 0.1, 6);
    // Cues due after resume still fire exactly once.
    for (let i = 0; i < 200; i++) pb.step(0.05, () => true);
    expect(fired).toEqual(['c0', 'c1', 'c2', 'c3']);
  });

  it('pause during waiting-loop-delay freezes the countdown and resume restores the same phase (pausedFromState)', () => {
    const project = buildProjectWithCues(true);
    let loops = 0;
    const pb = new ShowPlayback({
      onFireCue: () => {},
      onLoopRestart: () => {
        loops++;
      },
    });

    pb.startPlayShow(project);
    // Advance to waiting-clear (engine busy), then idle => waiting-loop-delay.
    for (let i = 0; i < 60; i++) pb.step(0.05, () => false);
    expect(pb.getState()).toBe('waiting-clear');
    pb.step(0.05, () => true);
    expect(pb.getState()).toBe('waiting-loop-delay');

    pb.pause(); // congela a espera (pausedFromState = 'waiting-loop-delay')
    expect(pb.getState()).toBe('paused');
    pb.step(0.05, () => true);
    pb.step(0.05, () => true);

    pb.resume();
    expect(pb.getState()).toBe('waiting-loop-delay');
    // countdown congelado: só os últimos ~3s do delay disparam o loop
    for (let i = 0; i < 10; i++) pb.step(0.05, () => true);
    expect(loops).toBe(0);
    const remainingSteps = Math.ceil((LOOP_CLEAR_DELAY_SEC - 0.5) / 0.05);
    for (let i = 0; i < remainingSteps; i++) pb.step(0.05, () => true);
    expect(loops).toBe(1);
  });

  it('pause during waiting-clear preserves the phase and resumes waiting for engine idle', () => {
    const project = buildProjectWithCues(true);
    const pb = new ShowPlayback({ onFireCue: () => {} });
    pb.startPlayShow(project);
    for (let i = 0; i < 60; i++) pb.step(0.05, () => false);
    expect(pb.getState()).toBe('waiting-clear');

    pb.pause();
    expect(pb.getState()).toBe('paused');
    pb.resume();
    expect(pb.getState()).toBe('waiting-clear');
    // Ainda com engine ocupado não sai do waiting-clear.
    for (let i = 0; i < 10; i++) pb.step(0.05, () => false);
    expect(pb.getState()).toBe('waiting-clear');
  });

  it('seekShow clamps to [0, computeTotalShowDurationSec] and rebuilds nextCueIndex', () => {
    const project = buildProjectWithCues(false);
    const fired: string[] = [];
    const pb = new ShowPlayback({ onFireCue: (c) => fired.push(c.id) });
    pb.startPlayShow(project);
    const total = computeTotalShowDurationSec(project);

    pb.seekShow(-5);
    expect(pb.getCurrentTime()).toBe(0);
    pb.seekShow(total + 100);
    expect(pb.getCurrentTime()).toBe(total);

    // Seek para 2.0s: cues c0..c2 (<= 2.0s) são consumidos silenciosamente;
    // o próximo cue due é c3 (2.5s). c0 já disparou no start — limpa a lista.
    fired.splice(0, fired.length);
    pb.seekShow(2.0);
    expect(fired).toEqual([]);
    // step() limita dt a 0.1s por chamada — avança 1s em passos pequenos até c3 (2.5s).
    for (let i = 0; i < 12; i++) pb.step(0.05, () => true);
    expect(fired).toEqual(['c3']);
  });

  it('play from finished-dark restarts at 0.0s (restartFromStart)', () => {
    const project = buildProjectWithCues(false);
    const fired: string[] = [];
    const pb = new ShowPlayback({ onFireCue: (c) => fired.push(c.id) });
    pb.startPlayShow(project);
    for (let i = 0; i < 60; i++) pb.step(0.05, () => true);
    expect(pb.getState()).toBe('finished-dark');

    pb.restartFromStart();
    expect(pb.getState()).toBe('playing');
    expect(pb.getCurrentTime()).toBe(0);
    expect(fired.slice(-1)).toEqual(['c0']); // reinício re-dispara a timeline
  });

  it('computeTotalShowDurationSec: timeline, audio blocks e cauda visual (R2), nunca negativa', () => {
    // Só timeline
    const plain = createDefaultShowProject();
    plain.durationSec = 30;
    expect(computeTotalShowDurationSec(plain)).toBe(30);

    // Bloco de áudio estende a duração
    const withAudio: ShowProject = JSON.parse(JSON.stringify(plain));
    withAudio.layers.push({
      id: 'layer-audio',
      name: 'Áudio',
      kind: 'audio',
      collapsed: false,
      visible: true,
    });
    withAudio.tracks.push({ id: 'track-a1', layerId: 'layer-audio', name: 'Faixa 1' });
    withAudio.audioCues = [
      {
        id: 'acue-1',
        trackId: 'track-a1',
        assetId: 'audio-1',
        startTime: 20,
        trimStartSec: 0,
        trimEndSec: 25,
      },
    ];
    expect(computeTotalShowDurationSec(withAudio)).toBe(45);

    // Cauda visual de um fogo próximo do fim da timeline (fórmula canônica)
    const withCue: ShowProject = JSON.parse(JSON.stringify(plain));
    withCue.cues = [
      {
        id: 'late-cue',
        trackId: 'track-1',
        type: 'peony',
        colorPalette: 'gold',
        seed: 1,
        startTime: 28,
        x: 0.5,
        y: 0.3,
      },
    ];
    const resolvedTiming = computeTotalShowDurationSec(withCue);
    expect(resolvedTiming).toBeGreaterThan(28 + 2.0); // totalDurationSec + 2.0 mínimo
    expect(resolvedTiming).toBeGreaterThanOrEqual(28);

    // Show vazio sem cues visíveis e duração 0 => 0 (nunca negativo, sem NaN)
    const empty = createDefaultShowProject();
    empty.durationSec = 0;
    empty.cues = [];
    expect(computeTotalShowDurationSec(empty)).toBe(0);

    // Camada oculta não entra na cauda
    const hidden: ShowProject = JSON.parse(JSON.stringify(withCue));
    hidden.layers[0].visible = false;
    expect(computeTotalShowDurationSec(hidden)).toBe(30);
  });

  it('firework sync offset (-5000..+5000 ms) atrasa/adianta fogos sem mover a música', () => {
    const project = createDefaultShowProject();
    project.durationSec = 10;
    project.cues = [
      {
        id: 'c1',
        trackId: 'track-1',
        type: 'peony',
        colorPalette: 'gold',
        startTime: 2.0,
        x: 0.4,
        y: 0.3,
      },
      {
        id: 'c2',
        trackId: 'track-1',
        type: 'willow',
        colorPalette: 'gold',
        startTime: 5.0,
        x: 0.6,
        y: 0.3,
      },
    ];
    const fired: string[] = [];
    const pb = new ShowPlayback({
      onFireCue: (cue) => fired.push(cue.id),
    });

    expect(pb.startPlayShow(project)).toBe(true);
    // Clamp nos extremos -5000..+5000 ms
    pb.setFireworkOffsetMs(9000);
    expect(pb.getFireworkOffsetMs()).toBe(5000);
    pb.setFireworkOffsetMs(-9000);
    expect(pb.getFireworkOffsetMs()).toBe(-5000);

    // Atraso positivo (+1000 ms): cue em 2.0s só dispara quando música chega a 3.0s
    pb.setFireworkOffsetMs(1000);
    expect(pb.getFireworkOffsetMs()).toBe(1000);
    for (let i = 0; i < 25; i++) pb.step(0.1, () => true); // t = 2.5s -> cueTime = 1.5s
    expect(fired).toEqual([]);
    for (let i = 0; i < 6; i++) pb.step(0.1, () => true); // t = 3.1s -> cueTime = 2.1s
    expect(fired).toEqual(['c1']);

    // Adiantar ao vivo para -1500 ms em t = 3.1s -> cueTime = 4.6s (c2 em 5.0s ainda não disparou)
    const cueTime = pb.setFireworkOffsetMs(-1500);
    expect(cueTime).toBeCloseTo(4.6, 5);
    expect(fired).toEqual(['c1']); // sem disparo duplicado de c1
    for (let i = 0; i < 5; i++) pb.step(0.1, () => true); // t = 3.6s -> cueTime = 5.1s
    expect(fired).toEqual(['c1', 'c2']);
  });
});

describe('ShowPlayback showOffsetSec (project start offset)', () => {
  it('offset negativo (ex.: -20.5) atrasa o início do show em 20s 500ms', () => {
    const project = buildProjectWithCues(false);
    project.settings.showOffsetSec = -20.5;
    const fired: string[] = [];
    const pb = new ShowPlayback({
      onFireCue: (cue) => fired.push(cue.id),
    });

    expect(pb.startPlayShow(project)).toBe(true);
    expect(pb.getCurrentTime()).toBe(-20.5);
    expect(fired).toEqual([]);

    // 20s decorridos -> currentTime = -0.5s, ainda nenhum fogo
    for (let i = 0; i < 200; i++) pb.step(0.1, () => true);
    expect(pb.getCurrentTime()).toBeCloseTo(-0.5, 4);
    expect(fired).toEqual([]);

    // Wall clock também preserva tempo negativo durante a espera
    pb.syncToWallTime(1000);
    pb.syncToWallTime(1600); // +0.6s -> +0.1s
    pb.step(0.016, () => true);
    expect(pb.getCurrentTime()).toBeCloseTo(0.1, 4);
    expect(fired).toContain('c0');
  });

  it('offset positivo (ex.: 20) adianta o show para começar direto em 20s', () => {
    const project = buildProjectWithCues(false);
    project.durationSec = 40;
    project.settings.showOffsetSec = 20;
    const trackId = project.tracks[0].id;
    project.cues = [
      {
        id: 'c-early',
        trackId,
        type: 'peony',
        colorPalette: 'gold',
        seed: 1,
        startTime: 5,
        x: 0.3,
        y: 0.3,
      },
      {
        id: 'c-before',
        trackId,
        type: 'peony',
        colorPalette: 'gold',
        seed: 2,
        startTime: 19.9,
        x: 0.5,
        y: 0.3,
      },
      {
        id: 'c-after',
        trackId,
        type: 'peony',
        colorPalette: 'gold',
        seed: 3,
        startTime: 22,
        x: 0.7,
        y: 0.3,
      },
    ];

    const fired: number[] = [];
    const pb = new ShowPlayback({
      onFireCue: (cue) => fired.push(cue.startTime),
    });

    expect(pb.startPlayShow(project)).toBe(true);
    expect(pb.getCurrentTime()).toBe(20);
    expect(fired).toEqual([]); // cues em 5s e 19.9s foram pulados silenciosamente

    for (let i = 0; i < 25; i++) pb.step(0.1, () => true); // t = 22.5s
    expect(fired).toEqual([22]);
  });

  it('restartFromStart respeita showOffsetSec', () => {
    const project = buildProjectWithCues(false);
    project.settings.showOffsetSec = -3.25;
    const pb = new ShowPlayback({ onFireCue: () => {} });
    pb.startPlayShow(project);
    for (let i = 0; i < 200; i++) pb.step(0.1, () => true);
    expect(pb.getState()).toBe('finished-dark');

    pb.restartFromStart();
    expect(pb.getState()).toBe('playing');
    expect(pb.getCurrentTime()).toBe(-3.25);
  });
});
