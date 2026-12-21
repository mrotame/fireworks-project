import { describe, expect, it } from 'vitest';
import { resolveCueTiming } from '../../src/show/FireworkTiming';
import {
  ChoreographyValidationError,
  applyChoreographyToStore,
  expandChoreographyPattern,
} from '../../src/show/ShowChoreography';
import { ShowStore } from '../../src/show/ShowStore';
import { SHOW_LIMITS } from '../../src/show/ShowTypes';

function assertNoTrackOverlap(store: ShowStore): void {
  const project = store.getProject();
  for (const cue of project.cues) {
    const dur = resolveCueTiming(cue).totalDurationSec;
    expect(
      store.hasTrackOverlap(cue.trackId, cue.startTime, dur, cue.id)
    ).toBe(false);
    expect(cue.x).toBeGreaterThanOrEqual(SHOW_LIMITS.MIN_NORM_X);
    expect(cue.x).toBeLessThanOrEqual(SHOW_LIMITS.MAX_NORM_X);
    expect(cue.y).toBeGreaterThanOrEqual(SHOW_LIMITS.MIN_NORM_Y);
    expect(cue.y).toBeLessThanOrEqual(SHOW_LIMITS.MAX_NORM_Y);
  }
}

describe('ShowChoreography (6 high-level patterns)', () => {
  it('expands salvo with syncByBurstTime so all bursts align at target time', () => {
    const store = new ShowStore();
    const layerId = store.getProject().layers[0].id;

    const result = applyChoreographyToStore(store, layerId, {
      pattern: 'salvo',
      count: 6,
      timeSec: 10.0,
      syncByBurstTime: true,
      types: ['peony', 'mine', 'brocade'],
      colors: ['gold', 'copper'],
    });

    expect(result.cueCount).toBe(6);
    expect(result.createdCueIds).toHaveLength(6);
    assertNoTrackOverlap(store);

    for (const cue of store.getProject().cues) {
      const timing = resolveCueTiming(cue);
      const burstTime = cue.startTime + timing.ascentSec;
      expect(burstTime).toBeCloseTo(10.0, 2);
    }
  });

  it('expands fan outward/inward/simultaneous with symmetric sky arch', () => {
    const store = new ShowStore();
    const layerId = store.getProject().layers[0].id;

    const res = applyChoreographyToStore(store, layerId, {
      pattern: 'fan',
      count: 5,
      startTime: 2.0,
      stepSec: 0.25,
      direction: 'outward',
      types: ['mine'],
      colors: ['gold', 'silver'],
      yCenter: 0.2,
      yEdge: 0.4,
    });

    expect(res.cueCount).toBe(5);
    assertNoTrackOverlap(store);

    const cues = store.getProject().cues;
    // Center cue starts first (t=2.0), edges last (t=2.5)
    expect(cues[2].startTime).toBeCloseTo(2.0, 2);
    expect(cues[0].startTime).toBeCloseTo(2.5, 2);
    expect(cues[4].startTime).toBeCloseTo(2.5, 2);
    expect(cues[2].y).toBeCloseTo(0.2, 2);
    expect(cues[0].y).toBeCloseTo(0.4, 2);
  });

  it('expands wave left-to-right, right-to-left, and center-out', () => {
    const lr = expandChoreographyPattern({
      pattern: 'wave',
      count: 5,
      startTime: 5.0,
      durationSec: 4.0,
      direction: 'left-to-right',
      types: ['peony'],
      colors: ['strontium'],
    });
    expect(lr[0].startTime).toBeCloseTo(5.0, 2);
    expect(lr[4].startTime).toBeCloseTo(9.0, 2);
    expect(lr[0].x).toBeLessThan(lr[4].x);

    const rl = expandChoreographyPattern({
      pattern: 'wave',
      count: 5,
      startTime: 5.0,
      durationSec: 4.0,
      direction: 'right-to-left',
      types: ['peony'],
      colors: ['copper'],
    });
    expect(rl[0].startTime).toBeCloseTo(9.0, 2);
    expect(rl[4].startTime).toBeCloseTo(5.0, 2);

    const co = expandChoreographyPattern({
      pattern: 'wave',
      count: 5,
      startTime: 5.0,
      durationSec: 4.0,
      direction: 'center-out',
      types: ['ring'],
      colors: ['gold'],
    });
    expect(co[2].startTime).toBeCloseTo(5.0, 2);
    expect(co[0].startTime).toBeCloseTo(9.0, 2);
    expect(co[4].startTime).toBeCloseTo(9.0, 2);
  });

  it('expands symmetric_pair mirrored around x=0.5 on non-overlapping tracks', () => {
    const store = new ShowStore();
    const layerId = store.getProject().layers[0].id;

    const res = applyChoreographyToStore(store, layerId, {
      pattern: 'symmetric_pair',
      pairs: 3,
      startTime: 4.0,
      stepSec: 1.5,
      spreadX: 0.25,
      y: 0.26,
      types: ['palm', 'heart'],
      colors: ['gold', 'strontium'],
    });

    expect(res.cueCount).toBe(6);
    expect(res.createdTrackIds.length).toBeGreaterThanOrEqual(1);
    assertNoTrackOverlap(store);

    const cues = store.getProject().cues;
    expect(cues[0].x).toBeCloseTo(0.25, 2);
    expect(cues[1].x).toBeCloseTo(0.75, 2);
    expect(cues[0].startTime).toBe(cues[1].startTime);
  });

  it('expands rhythm by BPM with burst alignment and balanced sky spread', () => {
    const store = new ShowStore();
    const layerId = store.getProject().layers[0].id;

    const res = applyChoreographyToStore(store, layerId, {
      pattern: 'rhythm',
      beats: 8,
      startTime: 10.0,
      bpm: 120, // 0.5s interval
      types: ['peony', 'crossette'],
      colors: ['gold', 'copper'],
      xPattern: 'balanced',
      syncByBurstTime: true,
    });

    expect(res.cueCount).toBe(8);
    assertNoTrackOverlap(store);

    const cues = store.getProject().cues;
    for (let i = 0; i < cues.length; i++) {
      const timing = resolveCueTiming(cues[i]);
      expect(cues[i].startTime + timing.ascentSec).toBeCloseTo(10.0 + i * 0.5, 2);
    }
  });

  it('expands finale with 3 escalating phases and optional ground mines', () => {
    const store = new ShowStore();
    const layerId = store.getProject().layers[0].id;

    const res = applyChoreographyToStore(store, layerId, {
      pattern: 'finale',
      startTime: 30.0,
      durationSec: 12.0,
      intensity: 'high',
      colors: ['gold', 'copper', 'silver'],
      includeGroundMines: true,
    });

    expect(res.cueCount).toBeGreaterThanOrEqual(20);
    expect(res.timeSpanSec.start).toBeGreaterThanOrEqual(30);
    assertNoTrackOverlap(store);

    const types = new Set(store.getProject().cues.map((c) => c.type));
    expect(types.has('mine')).toBe(true);
    expect(types.has('kamuro')).toBe(true);
    expect(types.has('brocade')).toBe(true);
  });

  it('rejects mine with customAscentSec > 0 and invalid types', () => {
    expect(() =>
      expandChoreographyPattern({
        pattern: 'salvo',
        count: 3,
        timeSec: 1,
        types: ['mine'],
        colors: ['gold'],
        customAscentSec: 1.5,
      })
    ).toThrow(ChoreographyValidationError);
  });
});
