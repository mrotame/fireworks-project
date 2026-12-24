import { describe, expect, it } from 'vitest';
import {
  activeAudioPlanAt,
  computeEffectiveEndSec,
  getVisibleAudioCues,
  LOOP_CLEAR_DELAY_SEC,
  ShowPlayback,
} from '../../src/show/ShowPlayback';
import { createDefaultShowProject } from '../../src/show/ShowStore';
import { AudioCue, ShowProject } from '../../src/show/ShowTypes';

function buildAudioProject(opts?: { loopShow?: boolean; visible?: boolean }): ShowProject {
  const p = createDefaultShowProject();
  p.durationSec = 6;
  p.settings.loopShow = opts?.loopShow ?? false;
  p.layers.push({
    id: 'layer-audio',
    name: 'Trilha',
    kind: 'audio',
    collapsed: false,
    visible: opts?.visible ?? true,
  });
  p.tracks.push({ id: 'track-a1', layerId: 'layer-audio', name: 'Faixa 1' });
  p.tracks.push({ id: 'track-a2', layerId: 'layer-audio', name: 'Faixa 2' });
  p.audioAssets = [
    { id: 'audio-1', name: 'song1.mp3', format: 'mp3', durationSec: 10, blobId: 'b1' },
    { id: 'audio-2', name: 'song2.wav', format: 'wav', durationSec: 8, blobId: 'b2' },
  ];
  p.audioCues = [
    {
      id: 'acue-1',
      trackId: 'track-a1',
      assetId: 'audio-1',
      startTime: 1.0,
      trimStartSec: 2.0,
      trimEndSec: 5.0, // used = 3.0s -> [1.0, 4.0)
    },
    {
      id: 'acue-2',
      trackId: 'track-a2',
      assetId: 'audio-2',
      startTime: 2.5,
      trimStartSec: 0.0,
      trimEndSec: 6.0, // used = 6.0s -> [2.5, 8.5)
    },
  ];
  return p;
}

describe('ShowPlayback — audio plan (feature 014 / T020)', () => {
  it('filters visible audio cues by layer visibility and kind === audio (FR-015)', () => {
    const visible = buildAudioProject({ visible: true });
    expect(getVisibleAudioCues(visible).map((c) => c.id)).toEqual(['acue-1', 'acue-2']);

    const hidden = buildAudioProject({ visible: false });
    expect(getVisibleAudioCues(hidden)).toEqual([]);
  });

  it('computes activeAudioPlanAt with exact trim offsets and polyphony (Q6/Q8)', () => {
    const p = buildAudioProject();
    expect(activeAudioPlanAt(p, 0.5)).toEqual([]);

    const at15 = activeAudioPlanAt(p, 1.5);
    expect(at15).toHaveLength(1);
    expect(at15[0].cue.id).toBe('acue-1');
    expect(at15[0].offsetSec).toBeCloseTo(2.5, 5);
    expect(at15[0].remainingSec).toBeCloseTo(2.5, 5);

    const at30 = activeAudioPlanAt(p, 3.0);
    expect(at30.map((e) => e.cue.id)).toEqual(['acue-1', 'acue-2']);
    expect(at30[0].offsetSec).toBeCloseTo(4.0, 5);
    expect(at30[1].offsetSec).toBeCloseTo(0.5, 5);

    const at45 = activeAudioPlanAt(p, 4.5);
    expect(at45.map((e) => e.cue.id)).toEqual(['acue-2']);
  });

  it('computes effectiveEndSec across durationSec and visible audio blocks (Q4)', () => {
    const p = buildAudioProject();
    expect(computeEffectiveEndSec(p)).toBeCloseTo(8.5, 5); // acue-2 ends at 8.5 > 6

    const hidden = buildAudioProject({ visible: false });
    expect(computeEffectiveEndSec(hidden)).toBe(6);
  });

  it('starts an audio-only show and fires onAudioBlockStart/Stop in sync', () => {
    const p = buildAudioProject();
    const events: Array<{ kind: 'start' | 'stop'; id: string; offset?: number }> = [];
    const pb = new ShowPlayback({
      onFireCue: () => {},
      onAudioBlockStart: (cue: AudioCue, offsetSec: number) => {
        events.push({ kind: 'start', id: cue.id, offset: offsetSec });
      },
      onAudioBlockStop: (cueId: string) => {
        events.push({ kind: 'stop', id: cueId });
      },
    });

    expect(pb.startPreview(p, 0)).toBe(true);
    for (let i = 0; i < 180; i++) pb.step(0.05, () => true);

    const starts = events.filter((e) => e.kind === 'start');
    const stops = events.filter((e) => e.kind === 'stop');
    expect(starts.map((s) => s.id)).toEqual(['acue-1', 'acue-2']);
    expect(starts[0].offset).toBeCloseTo(2.0, 1);
    expect(starts[1].offset).toBeCloseTo(0.0, 1);
    expect(stops.map((s) => s.id)).toContain('acue-1');
  });

  it('pauses, seeks, and resumes audio blocks at the exact trim offset (Q6)', () => {
    const p = buildAudioProject();
    const starts: Array<{ id: string; offset: number }> = [];
    const stops: string[] = [];
    const pb = new ShowPlayback({
      onFireCue: () => {},
      onAudioBlockStart: (cue, offsetSec) => starts.push({ id: cue.id, offset: offsetSec }),
      onAudioBlockStop: (cueId) => stops.push(cueId),
    });

    pb.startPreview(p, 2.0);
    expect(starts).toHaveLength(1);
    expect(starts[0].id).toBe('acue-1');
    expect(starts[0].offset).toBeCloseTo(3.0, 4);

    pb.pause();
    expect(stops).toContain('acue-1');

    pb.seekPreview(3.0, p);
    starts.length = 0;
    pb.resume(p);
    expect(starts.map((s) => s.id)).toEqual(['acue-1', 'acue-2']);
    expect(starts[0].offset).toBeCloseTo(4.0, 4);
    expect(starts[1].offset).toBeCloseTo(0.5, 4);
  });

  it('waits for audio blocks to finish before looping in Play Show (Q4)', () => {
    const p = buildAudioProject({ loopShow: true });
    p.durationSec = 2; // Shorter than audio end (8.5s)
    p.cues = [];
    let loops = 0;
    const pb = new ShowPlayback({
      onFireCue: () => {},
      onLoopRestart: () => {
        loops += 1;
      },
    });

    expect(pb.startPlayShow(p)).toBe(true);
    // Advance to t=5.0s: fireworks are empty/idle, but acue-2 is still playing until 8.5s
    for (let i = 0; i < 100; i++) pb.step(0.05, () => true);
    expect(pb.getState()).toBe('playing');
    expect(loops).toBe(0);

    // Advance past 8.5s
    for (let i = 0; i < 80; i++) pb.step(0.05, () => true);
    expect(['waiting-clear', 'waiting-loop-delay']).toContain(pb.getState());

    // Advance past LOOP_CLEAR_DELAY_SEC
    const delaySteps = Math.ceil((LOOP_CLEAR_DELAY_SEC + 0.5) / 0.05);
    for (let i = 0; i < delaySteps; i++) pb.step(0.05, () => true);
    expect(loops).toBe(1);
    expect(pb.getState()).toBe('playing');
  });
});
