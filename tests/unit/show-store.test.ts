import { describe, expect, it } from 'vitest';
import { resolveCueTiming } from '../../src/show/FireworkTiming';
import { serializeCuesToClipboard, serializeLayerToClipboard } from '../../src/show/ShowClipboard';
import {
  ShowStore,
  cloneShowProject,
  createDefaultShowProject,
  getSnapStepSec,
  snapTime,
} from '../../src/show/ShowStore';
import { SHOW_LIMITS } from '../../src/show/ShowTypes';
import type { ShowCue } from '../../src/show/ShowTypes';
import { UndoHistory, buildUndoRestorePatch } from '../../src/show/UndoHistory';

function makeCue(overrides: Partial<ShowCue> = {}): ShowCue {
  return {
    id: 'cue-1',
    trackId: 'track-1',
    type: 'peony',
    colorPalette: 'gold',
    seed: 42,
    startTime: 2.5,
    x: 0.5,
    y: 0.3,
    ...overrides,
  };
}

describe('ShowStore', () => {
  it('initializes with 1 layer (Camada 1), 1 track (Faixa 1), and canonical defaults', () => {
    const store = new ShowStore();
    const p = store.getProject();

    expect(p.title).toBe('Novo Show');
    expect(p.durationSec).toBe(30);
    expect(p.layers).toEqual([
      { id: 'layer-1', name: 'Camada 1', collapsed: false, visible: true },
    ]);
    expect(p.tracks).toEqual([
      { id: 'track-1', layerId: 'layer-1', name: 'Faixa 1' },
    ]);
    expect(p.cues.length).toBe(0);
    expect(p.settings).toEqual({
      waterEnabled: false,
      loopShow: false,
      muted: false,
      scenario: 'black',
    });
    expect(p.view).toEqual({
      playheadSec: 0,
      zoomPxPerSec: 64,
      snapEnabled: true,
      selectedCueIds: [],
      timelineHeightPx: SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX,
    });
    expect(store.isDirty()).toBe(false);
  });

  it('supports unlimited layers and unlimited tracks per layer with rename, collapse, and visibility toggles', () => {
    const store = new ShowStore();
    const layer1Id = store.getProject().layers[0].id;
    expect(store.renameLayer(layer1Id, 'minas-start-show')).toBe(true);
    expect(store.getLayerById(layer1Id)?.name).toBe('minas-start-show');

    // Drop 10 simultaneous Mines into minas-start-show -> 10 exclusive tracks inside that layer
    const t1 = store.getProject().tracks[0].id;
    for (let i = 0; i < 10; i++) {
      const targetTrack = store.findTrackInLayerForDrop(
        { trackId: t1 },
        2.0,
        2.5
      );
      store.addCue({
        trackId: targetTrack,
        type: 'mine',
        colorPalette: 'gold',
        startTime: 2.0,
      });
    }
    expect(store.getTracksInLayer(layer1Id).length).toBe(10);
    expect(store.getLayerCueCount(layer1Id)).toBe(10);

    // Create a second layer "peony-start-show" with 4 tracks
    const createdLayer = store.addLayer('peony-start-show');
    expect(createdLayer).not.toBeNull();
    const layer2Id = createdLayer!.layer.id;
    for (let i = 0; i < 3; i++) {
      store.addTrack(layer2Id);
    }
    expect(store.getTracksInLayer(layer2Id).length).toBe(4);
    expect(store.renameTrack(createdLayer!.track.id, 'Peony Centro')).toBe(true);
    expect(store.getTrackById(createdLayer!.track.id)?.name).toBe('Peony Centro');

    // Verify no artificial 32-track cap exists
    for (let i = 0; i < 25; i++) {
      expect(store.addTrack(layer2Id)).not.toBeNull();
    }
    expect(store.getProject().tracks.length).toBe(39);

    // Collapse & visibility toggles
    expect(store.toggleLayerCollapsed(layer1Id)).toBe(true);
    expect(store.getLayerById(layer1Id)?.collapsed).toBe(true);
    expect(store.toggleLayerVisible(layer1Id)).toBe(false);
    expect(store.getLayerById(layer1Id)?.visible).toBe(false);
  });

  it('enforces exclusive track occupancy on move, right-edge stretch, drop, and duplicate', () => {
    const store = new ShowStore();
    const layer1Id = store.getProject().layers[0].id;
    const t1 = store.getProject().tracks[0].id;

    // Place cue A at 0.0s (duration ~3.0s) and cue B at 6.0s (duration ~3.0s) on t1
    const cueA = store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'strontium',
      startTime: 0.0,
      customAscentSec: 1.0,
      customAfterglowSec: 2.0, // total = 3.0s -> [0, 3]
    })!;
    const cueB = store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 6.0,
      customAscentSec: 1.0,
      customAfterglowSec: 2.0, // total = 3.0s -> [6, 9]
    })!;

    // Trying to move cueA into cueB (start = 4.5 -> [4.5, 7.5]) clamps flush against cueB (start = 3.0) without creating tracks
    const trackCountBefore = store.getProject().tracks.length;
    store.moveCueNonOverlapping(cueA.id, t1, 4.5);
    expect(store.getProject().tracks.length).toBe(trackCountBefore);
    expect(cueA.startTime).toBeCloseTo(3.0, 2);

    // Move cueA back to 0.0s, then stretch right edge past cueB (requesting 10.0s) -> capped at 6.0s
    store.moveCueNonOverlapping(cueA.id, t1, 0.0);
    store.resizeCueDuration(cueA.id, 10.0);
    expect(resolveCueTiming(cueA).totalDurationSec).toBeCloseTo(6.0, 2);

    // Duplicating cueA stays inside layer1 and allocates a new track since t1 is occupied at [0.5, 6.5]
    const dup = store.duplicateCue(cueA.id);
    expect(dup).not.toBeNull();
    expect(dup!.trackId).not.toBe(t1);
    expect(store.getTrackById(dup!.trackId)?.layerId).toBe(layer1Id);
    expect(dup!.customAscentSec).toBe(cueA.customAscentSec);
    expect(dup!.customAfterglowSec).toBe(cueA.customAfterglowSec);

    // Ensure cueB is untouched
    expect(cueB.startTime).toBe(6.0);
  });

  it('updates burst peak and stretches total duration proportionally while respecting Mine & duration auto-expansion', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;

    const rocketCue = store.addCue({
      trackId: t1,
      type: 'chrysanthemum',
      colorPalette: 'copper',
      startTime: 25.0,
      customAscentSec: 1.0,
      customAfterglowSec: 3.0, // total = 4.0s
    })!;

    // Drag burst peak right to 2.5s -> total stays 4.0s, afterglow becomes 1.5s
    store.updateCuePeak(rocketCue.id, 2.5);
    expect(rocketCue.customAscentSec).toBeCloseTo(2.5, 2);
    expect(rocketCue.customAfterglowSec).toBeCloseTo(1.5, 2);
    expect(resolveCueTiming(rocketCue).totalDurationSec).toBeCloseTo(4.0, 2);

    // Stretch right edge from 4.0s to 12.0s (3x) -> ascent = 7.5s, afterglow = 4.5s, timeline auto-expands
    store.resizeCueDuration(rocketCue.id, 12.0);
    expect(rocketCue.customAscentSec).toBeCloseTo(7.5, 2);
    expect(rocketCue.customAfterglowSec).toBeCloseTo(4.5, 2);
    expect(store.getProject().durationSec).toBeGreaterThanOrEqual(39);

    // Mine peak drag is a no-op, but stretching total duration scales afterglow with ascent = 0
    const t2 = store.addTrack(store.getProject().layers[0].id)!.id;
    const mineCue = store.addCue({
      trackId: t2,
      type: 'mine',
      colorPalette: 'gold',
      startTime: 0.0,
    })!;
    store.updateCuePeak(mineCue.id, 2.0);
    expect(resolveCueTiming(mineCue).ascentSec).toBe(0);

    store.resizeCueDuration(mineCue.id, 10.0);
    expect(mineCue.customAscentSec).toBe(0);
    expect(mineCue.customAfterglowSec).toBeCloseTo(10.0, 2);
  });

  it('restores ascent/afterglow proportion when stretching back using initial peakRatio', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({
      trackId: t1,
      type: 'chrysanthemum',
      colorPalette: 'gold',
      startTime: 0,
      customAscentSec: 2.0,
      customAfterglowSec: 4.0,
    })!;
    const ratio = 2.0 / 6.0;

    store.resizeCueDuration(cue.id, 0.6, ratio);
    store.resizeCueDuration(cue.id, 6.0, ratio);
    expect(cue.customAscentSec).toBeCloseTo(2.0, 1);
    expect(cue.customAfterglowSec).toBeCloseTo(4.0, 1);

    // Without peakRatio the legacy behavior is unchanged
    store.resizeCueDuration(cue.id, 12.0);
    expect(cue.customAscentSec).toBeCloseTo(4.0, 1);
    expect(cue.customAfterglowSec).toBeCloseTo(8.0, 1);
  });

  it('guards last layer / last track deletion and clears selection on force delete', () => {
    const store = new ShowStore();
    const layer1Id = store.getProject().layers[0].id;
    const t1 = store.getProject().tracks[0].id;

    // Cannot delete sole layer or sole track in layer
    expect(store.removeLayer(layer1Id, true)).toBe(false);
    expect(store.removeTrack(t1, true)).toBe(false);

    // Add a second track in layer1 and populate it
    const t2 = store.addTrack(layer1Id)!.id;
    const c = store.addCue({
      trackId: t2,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.0,
    })!;
    expect(store.getProject().view.selectedCueIds).toEqual([c.id]);

    // Non-force delete fails on populated track
    expect(store.removeTrack(t2, false)).toBe(false);
    // Force delete succeeds and clears selection
    expect(store.removeTrack(t2, true)).toBe(true);
    expect(store.getProject().view.selectedCueIds).toEqual([]);
    expect(store.getProject().cues.length).toBe(0);

    // Add a second layer with a cue
    const added = store.addLayer('Camada 2')!;
    const c2 = store.addCue({
      trackId: added.track.id,
      type: 'heart',
      colorPalette: 'strontium',
      startTime: 2.0,
    })!;
    expect(store.getProject().view.selectedCueIds).toEqual([c2.id]);

    // Non-force delete fails on populated layer; force delete cleans up layer, tracks, cues & selection
    expect(store.removeLayer(added.layer.id, false)).toBe(false);
    expect(store.removeLayer(added.layer.id, true)).toBe(true);
    expect(store.getProject().layers.length).toBe(1);
    expect(store.getProject().cues.length).toBe(0);
    expect(store.getProject().view.selectedCueIds).toEqual([]);
  });

  it('clamps timelineHeightPx, playheadSec, and snaps timestamps cleanly', () => {
    const store = new ShowStore();
    store.updateView({ timelineHeightPx: 42 });
    expect(store.getProject().view.timelineHeightPx).toBe(
      SHOW_LIMITS.MIN_TIMELINE_HEIGHT_PX
    );
    store.updateView({ timelineHeightPx: 2000 });
    expect(store.getProject().view.timelineHeightPx).toBe(
      SHOW_LIMITS.MAX_TIMELINE_HEIGHT_PX
    );

    store.updateView({ playheadSec: 25 });
    store.setDuration(15);
    expect(store.getProject().view.playheadSec).toBe(15);

    expect(getSnapStepSec(64)).toBe(0.5);
    expect(getSnapStepSec(96)).toBe(0.25);
    expect(snapTime(2.34, true, 64, false)).toBe(2.5);
    expect(snapTime(2.34, true, 64, true)).toBe(2.34);
    expect(snapTime(2.34, false, 64, false)).toBe(2.34);
  });

  it('marks clean after markSaved and loadProject', () => {
    const store = new ShowStore();
    store.setTitle('Show de Ano Novo');
    expect(store.isDirty()).toBe(true);
    store.markSaved();
    expect(store.isDirty()).toBe(false);

    const other = createDefaultShowProject();
    other.title = 'Outro Show';
    store.loadProject(other);
    expect(store.isDirty()).toBe(false);
    expect(store.getProject().title).toBe('Outro Show');
  });
});

describe('ShowStore seeds, custom colors and type switching (US3/US4)', () => {
  it('auto-generates valid seeds, sanitizes patches and manages customColorHex', () => {
    const store = new ShowStore();
    const cue = store.addCue({ trackId: 'track-1', type: 'peony', colorPalette: 'authentic', startTime: 0 })!;
    expect(cue.seed).toBeGreaterThanOrEqual(1);
    expect(cue.seed).toBeLessThanOrEqual(999999);
    expect(cue.customColorHex).toBeUndefined();

    store.updateCue(cue.id, { seed: 5_000_000 });
    expect(cue.seed).toBe(999999);
    store.updateCue(cue.id, { seed: 42019 });
    expect(cue.seed).toBe(42019);

    store.updateCue(cue.id, { colorPalette: 'custom', customColorHex: '#FF1493' });
    expect(cue.customColorHex).toBe('#ff1493');
    store.updateCue(cue.id, { customColorHex: '#0FA' });
    expect(cue.customColorHex).toBe('#00ffaa');
    store.updateCue(cue.id, { colorPalette: 'random' });
    expect(cue.customColorHex).toBeUndefined();
  });

  it('assigns a fresh distinct seed on duplicateCue', () => {
    const store = new ShowStore();
    const cue = store.addCue({
      trackId: 'track-1', type: 'heart', colorPalette: 'custom', customColorHex: '#00f5d4', seed: 777, startTime: 0,
    })!;
    const dup = store.duplicateCue(cue.id)!;
    expect(dup.seed).not.toBe(777);
    expect(dup.customColorHex).toBe('#00f5d4');
    expect(dup.colorPalette).toBe('custom');
  });

  it('switches type with Mine ascent rules and rejects when the track gap is too small', () => {
    const store = new ShowStore();
    const a = store.addCue({
      trackId: 'track-1', type: 'peony', colorPalette: 'authentic', startTime: 0, customAscentSec: 1.5,
    })!;
    store.updateCue(a.id, { type: 'mine' });
    expect(a.type).toBe('mine');
    expect(a.customAscentSec).toBeUndefined();
    store.updateCue(a.id, { type: 'willow' });
    expect(a.type).toBe('willow');
    expect(a.customAscentSec).toBeUndefined();

    // Neighbor very close -> willow gets clamped; neighbor closer than min -> rejected
    const b = store.addCue({ trackId: 'track-1', type: 'mine', colorPalette: 'gold', startTime: 3.0 })!;
    store.updateCue(a.id, { type: 'kamuro' });
    expect(resolveCueTiming(a).totalDurationSec).toBeLessThanOrEqual(3.0 + 1e-6);
    store.moveCueNonOverlapping(b.id, 'track-1', 0.3 + 0);
    expect(b.startTime).toBeGreaterThanOrEqual(0);
    const tight = new ShowStore();
    const t1 = tight.addCue({ trackId: 'track-1', type: 'mine', colorPalette: 'gold', startTime: 0, customAfterglowSec: 0.35 })!;
    tight.addCue({ trackId: 'track-1', type: 'mine', colorPalette: 'gold', startTime: 0.4 });
    expect(tight.updateCue(t1.id, { type: 'peony' })).toBeNull();
    expect(t1.type).toBe('mine');
  });
});

describe('ShowStore sky-drop track allocation & trajectory overrides (US3/US4/US5)', () => {
  it('allocates first free track top-to-bottom within first visible layer and creates new track when full without jumping to Layer 2', () => {
    const store = new ShowStore();
    const layer1Id = store.getProject().layers[0].id;
    const layer2 = store.addLayer('Camada 2')!;

    const a1 = store.findTrackForSkyDrop(2.0, 4.0);
    expect(a1.layerId).toBe(layer1Id);
    expect(a1.trackId).toBe(store.getTracksInLayer(layer1Id)[0].id);
    expect(a1.createdNewTrack).toBe(false);
    expect(a1.fellBackToHiddenLayer).toBe(false);
    store.addCue({ trackId: a1.trackId, type: 'peony', colorPalette: 'gold', startTime: 2.0, cueDurationSec: 4.0 });

    const a2 = store.findTrackForSkyDrop(2.0, 4.0);
    expect(a2.layerId).toBe(layer1Id);
    expect(a2.layerId).not.toBe(layer2.layer.id);
    expect(a2.createdNewTrack).toBe(true);
    expect(a2.trackId).not.toBe(a1.trackId);
    store.addCue({ trackId: a2.trackId, type: 'willow', colorPalette: 'silver', startTime: 2.0, cueDurationSec: 4.0 });

    const a3 = store.findTrackForSkyDrop(10.0, 4.0);
    expect(a3.layerId).toBe(layer1Id);
    expect(a3.trackId).toBe(a1.trackId);
    expect(a3.createdNewTrack).toBe(false);

    store.toggleLayerCollapsed(layer1Id);
    const a4 = store.findTrackForSkyDrop(2.0, 4.0);
    expect(a4.layerId).toBe(layer1Id);
    expect(a4.createdNewTrack).toBe(true);
  });

  it('targets second layer when first layer is hidden, and falls back with flag when all layers are hidden', () => {
    const store = new ShowStore();
    const layer1Id = store.getProject().layers[0].id;
    const layer2 = store.addLayer('Camada 2')!;

    store.toggleLayerVisible(layer1Id);
    const a1 = store.findTrackForSkyDrop(1.0, 3.0);
    expect(a1.layerId).toBe(layer2.layer.id);
    expect(a1.fellBackToHiddenLayer).toBe(false);

    store.toggleLayerVisible(layer2.layer.id);
    const a2 = store.findTrackForSkyDrop(1.0, 3.0);
    expect(a2.layerId).toBe(layer1Id);
    expect(a2.fellBackToHiddenLayer).toBe(true);
  });

  it('persists manual trajectory/sway overrides, resets individually via null, and strips ascent fields when switching to mine', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({
      trackId: t1,
      type: 'chrysanthemum',
      colorPalette: 'gold',
      startTime: 0,
      launchX: 0.2,
      launchAngleDeg: 35,
      swayIntensity: 0,
    })!;

    expect(cue.launchX).toBe(0.2);
    expect(cue.launchAngleDeg).toBe(35);
    expect(cue.swayIntensity).toBe(0);

    store.updateCue(cue.id, { launchAngleDeg: null });
    expect(cue.launchAngleDeg).toBeUndefined();
    expect(cue.launchX).toBe(0.2);
    expect(cue.swayIntensity).toBe(0);

    const dup = store.duplicateCue(cue.id)!;
    expect(dup.launchX).toBe(0.2);
    expect(dup.launchAngleDeg).toBeUndefined();
    expect(dup.swayIntensity).toBe(0);

    store.updateCue(cue.id, { type: 'mine' });
    expect(cue.launchX).toBeUndefined();
    expect(cue.launchAngleDeg).toBeUndefined();
    expect(cue.swayIntensity).toBeUndefined();
  });
});

describe('ShowStore launch depth cascade (Feature 010)', () => {
  it('manages project launchDepthCm, per-layer overrides, inheritance reset, and cross-layer cue moves', () => {
    const store = new ShowStore();
    const l1 = store.getProject().layers[0].id;
    const t1 = store.getProject().tracks[0].id;

    // Default black auto -> 660 cm classic
    expect(store.getEffectiveProjectLaunchDepth().effectiveCm).toBe(660);
    expect(store.getEffectiveProjectLaunchDepth().usesClassicScreenBase).toBe(true);

    // Switch scenario to night-beach -> auto becomes 1500 cm surface-anchored
    store.updateSettings({ scenario: 'night-beach' });
    expect(store.getEffectiveProjectLaunchDepth().mode).toBe('auto');
    expect(store.getEffectiveProjectLaunchDepth().effectiveCm).toBe(1500);
    expect(store.getEffectiveProjectLaunchDepth().usesClassicScreenBase).toBe(false);

    // Set fixed project depth (clamped to [250, 5000])
    store.updateSettings({ launchDepthCm: 2100.4 });
    expect(store.getProject().settings.launchDepthCm).toBe(2100.4);
    expect(store.getEffectiveLayerLaunchDepth(l1)).toMatchObject({
      mode: 'inherit',
      source: 'project',
      effectiveCm: 2100.4,
    });

    // Create a second layer with an explicit fixed launchDepthCm
    const l2Res = store.addLayer('Camada Fundo', { launchDepthCm: 3600 })!;
    expect(l2Res.layer.launchDepthCm).toBe(3600);
    expect(store.getEffectiveLayerLaunchDepth(l2Res.layer.id)).toMatchObject({
      mode: 'fixed',
      source: 'layer',
      effectiveCm: 3600,
    });

    // Cue inherits its layer's effective depth and updates automatically when moved across layers
    const cue = store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.0,
    })!;
    expect(store.getEffectiveCueLaunchDepth(cue.id)?.effectiveCm).toBe(2100.4);

    store.moveCueNonOverlapping(cue.id, l2Res.track.id, 1.0);
    expect(store.getEffectiveCueLaunchDepth(cue.id)?.effectiveCm).toBe(3600);
    expect(store.getEffectiveCueLaunchDepth(cue.id)?.source).toBe('layer');

    // Update & reset layer depth to inherit
    expect(store.setLayerLaunchDepth(l2Res.layer.id, 250000)).toBe(true);
    expect(store.getLayerById(l2Res.layer.id)?.launchDepthCm).toBe(100000);
    expect(store.setLayerLaunchDepth(l2Res.layer.id, null)).toBe(true);
    expect(store.getLayerById(l2Res.layer.id)?.launchDepthCm).toBeUndefined();
    expect(store.getEffectiveCueLaunchDepth(cue.id)).toMatchObject({
      mode: 'inherit',
      source: 'project',
      effectiveCm: 2100.4,
    });

    // Reset project depth back to scenario automatic default
    store.updateSettings({ launchDepthCm: null });
    expect(store.getProject().settings.launchDepthCm).toBeUndefined();
    expect(store.getEffectiveCueLaunchDepth(cue.id)).toMatchObject({
      mode: 'inherit',
      source: 'scenario-default',
      effectiveCm: 1500,
    });

    // loadProject sanitizes out-of-range depths cleanly
    const raw = createDefaultShowProject();
    raw.settings.launchDepthCm = 90;
    raw.layers[0].launchDepthCm = 250000;
    store.loadProject(raw);
    expect(store.getProject().settings.launchDepthCm).toBe(250);
    expect(store.getProject().layers[0].launchDepthCm).toBe(100000);
  });

  it('accepts cues far beyond the old 2000-cue ceiling (FR-025)', () => {
    const store = new ShowStore();
    const trackId = store.getProject().tracks[0].id;
    let accepted = 0;
    for (let i = 0; i < 2001; i++) {
      const cue = store.addCue({
        trackId,
        type: 'peony',
        colorPalette: 'gold',
        startTime: i,
      });
      if (cue) accepted++;
    }
    expect(accepted).toBe(2001);
    expect(store.getProject().cues).toHaveLength(2001);
  });
});

describe('ShowStore batch selection operations (T006 / FR-023)', () => {
  function seedStore(): { store: ShowStore; t1: string } {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    return { store, t1 };
  }

  function countEvents(store: ShowStore): { get: () => number; reset: () => void } {
    let n = 0;
    store.subscribe(() => {
      n += 1;
    });
    return { get: () => n, reset: () => (n = 0) };
  }

  it('removeCues removes the whole batch in one emit and prunes the selection', () => {
    const { store, t1 } = seedStore();
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 0, customAscentSec: 1.0, customAfterglowSec: 2.0 })!;
    store.addTrack(); // create track-2
    const b = store.addCue({ trackId: 'track-2', type: 'peony', colorPalette: 'gold', startTime: 0, customAscentSec: 1.0, customAfterglowSec: 2.0 })!;
    const c = store.addCue({ trackId: 'track-2', type: 'willow', colorPalette: 'silver', startTime: 4, customAscentSec: 1.0, customAfterglowSec: 2.0 })!;

    store.updateView({ selectedCueIds: [a.id, b.id, c.id] });
    const ev = countEvents(store);
    ev.reset();

    // Unknown id is ignored; only existing cues count toward the removal total.
    expect(store.removeCues([a.id, 'cue-ghost', b.id])).toBe(2);
    expect(store.getProject().cues.map((x) => x.id)).toEqual([c.id]);
    // Selection keeps only ids that still exist.
    expect(store.getProject().view.selectedCueIds).toEqual([c.id]);
    // ONE event for the whole batch.
    expect(ev.get()).toBe(1);
  });

  it('removeCues with nothing to remove does not touch the project nor emit', () => {
    const { store, t1 } = seedStore();
    store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 0 });
    const ev = countEvents(store);
    ev.reset();
    expect(store.removeCues([])).toBe(0);
    expect(store.removeCues(['cue-ghost'])).toBe(0);
    expect(ev.get()).toBe(0);
  });

  it('duplicateCues clones each cue once (dedup), selects the copies and emits once', () => {
    const { store, t1 } = seedStore();
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'strontium', startTime: 0, customAscentSec: 1.0, customAfterglowSec: 2.0, seed: 42 })!;

    const ev = countEvents(store);
    ev.reset();

    // Repeated id processed once, ghost ignored -> exactly 1 created cue.
    const created = store.duplicateCues([a.id, a.id, 'cue-ghost']);
    expect(created).toHaveLength(1);
    const dup = created[0];
    expect(dup.id).not.toBe(a.id);
    expect(dup.type).toBe(a.type);
    expect(dup.colorPalette).toBe(a.colorPalette);
    expect(resolveCueTiming(dup).totalDurationSec).toBeCloseTo(3.0, 2);
    // Selection ends up holding all created copies.
    expect(store.getProject().view.selectedCueIds).toEqual([dup.id]);
    expect(ev.get()).toBe(1);

    ev.reset();
    expect(store.duplicateCues([])).toEqual([]);
    expect(ev.get()).toBe(0);
  });

  it('moveCues applies the same delta rigidly, preserving relative spacing', () => {
    const { store, t1 } = seedStore();
    store.addTrack(); // track-2
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 0, customAscentSec: 1.0, customAfterglowSec: 2.0 })!;
    const b = store.addCue({ trackId: 'track-2', type: 'peony', colorPalette: 'gold', startTime: 5, customAscentSec: 1.0, customAfterglowSec: 2.0 })!;

    const ev = countEvents(store);
    ev.reset();

    expect(store.moveCues([a.id, b.id], 2.5)).toBe(true);
    expect(a.startTime).toBeCloseTo(2.5, 2);
    expect(b.startTime).toBeCloseTo(7.5, 2);
    // Rigid spacing preserved: original gap 5s -> still 5s.
    expect(b.startTime - a.startTime).toBeCloseTo(5.0, 2);
    // Same tracks (no destination conflicts) and ONE event for the batch.
    expect(a.trackId).toBe(t1);
    expect(b.trackId).toBe('track-2');
    expect(ev.get()).toBe(1);
  });

  it('moveCues accommodates a destination conflict in another track of the SAME layer keeping the exact delta time', () => {
    const { store, t1 } = seedStore();
    store.addTrack(); // track-2 (empty)
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 0, customAscentSec: 1.0, customAfterglowSec: 2.0 })!;
    // Non-selected obstacle at [6, 9] on track-1.
    store.addCue({ trackId: t1, type: 'willow', colorPalette: 'silver', startTime: 6, customAscentSec: 1.0, customAfterglowSec: 2.0 })!;

    // a wants [5, 8] -> overlaps the obstacle [6, 9]. Rigid move must keep
    // startTime exactly 5 (never flush in time) and relocate within layer-1.
    expect(store.moveCues([a.id], 5)).toBe(true);
    expect(a.startTime).toBeCloseTo(5, 2);
    expect(a.trackId).not.toBe(t1);
    expect(store.getTrackById(a.trackId)?.layerId).toBe('layer-1');
    // The obstacle did not move.
    const obstacle = store.getProject().cues.find((c) => c.id !== a.id)!;
    expect(obstacle.startTime).toBe(6);
  });

  it('moveCues treats already-moved siblings as obstacles (clamped cue breaks rigidity)', () => {
    const { store, t1 } = seedStore();
    store.addTrack(); // track-2
    // Durations of 4s: a [1,5], b [5,9] adjacent on track-1.
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 1, customAscentSec: 1.5, customAfterglowSec: 2.5 })!;
    const b = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'silver', startTime: 5, customAscentSec: 1.5, customAfterglowSec: 2.5 })!;

    // delta -2: a clamps to [0,4]; b then wants [3,7] which collides with the
    // already-moved a. b keeps startTime 3 and moves to another track.
    expect(store.moveCues([a.id, b.id], -2)).toBe(true);
    expect(a.startTime).toBeCloseTo(0, 2);
    expect(b.startTime).toBeCloseTo(3, 2);
    expect(b.trackId).not.toBe(t1);
    expect(store.getTrackById(b.trackId)?.layerId).toBe('layer-1');
  });

  it('moveCues with no effective change does not mutate nor emit', () => {
    const { store, t1 } = seedStore();
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 3 })!;
    const ev = countEvents(store);
    ev.reset();

    expect(store.moveCues([], 2)).toBe(false);
    expect(store.moveCues(['cue-ghost'], 2)).toBe(false);
    expect(store.moveCues([a.id], Number.NaN)).toBe(false);
    expect(store.moveCues([a.id], 0)).toBe(false);
    expect(a.startTime).toBe(3);
    expect(ev.get()).toBe(0);
  });
});

describe('ShowStore pasteCuesEnvelope (T007 / FR-004, FR-005, FR-006)', () => {
  function countEvents(store: ShowStore): { get: () => number; reset: () => void } {
    let n = 0;
    store.subscribe(() => {
      n += 1;
    });
    return { get: () => n, reset: () => (n = 0) };
  }

  function sampleEnvelope(): string {
    // 3 cues at relative spacing 0 / 2 / 5 with distinct types & palettes.
    return JSON.stringify({
      app: 'pyrolab',
      format: 'cues',
      version: 1,
      cues: [
        { type: 'peony', colorPalette: 'gold', seed: 11, startTime: 4, x: 0.3, y: 0.4 },
        { type: 'willow', colorPalette: 'silver', seed: 22, startTime: 6, x: 0.5, y: 0.5 },
        { type: 'ring', colorPalette: 'custom', customColorHex: '#ff8800', seed: 33, startTime: 9, x: 0.7, y: 0.6 },
      ],
    });
  }

  it('anchors the smallest payload time onto the playhead preserving relative spacing', () => {
    const store = new ShowStore();
    store.updateView({ playheadSec: 12 });
    const cuesBefore = store.getProject().cues.length;

    const result = store.pasteCuesEnvelope(sampleEnvelope());
    expect(result.ok).toBe(true);
    expect(result.pastedCount).toBe(3);
    expect(store.getProject().cues).toHaveLength(cuesBefore + 3);

    // Anchor remap: min payload time 4 -> playhead 12; spacing 0/2/5 preserved.
    const pasted = store.getProject().cues.slice(cuesBefore);
    expect(pasted.map((c) => c.startTime)).toEqual([12, 14, 17]);
    // Field fidelity: type/palette/seed/x/y survive the roundtrip.
    expect(pasted[0].type).toBe('peony');
    expect(pasted[1].type).toBe('willow');
    expect(pasted[2].colorPalette).toBe('custom');
    expect(pasted[2].customColorHex).toMatch(/^#[0-9a-f]{6}$/);
    expect(pasted.map((c) => c.seed)).toEqual([11, 22, 33]);
    // The pasted batch becomes the selection (single-undo granularity, FR-006).
    expect(store.getProject().view.selectedCueIds).toEqual(pasted.map((c) => c.id));
  });

  it('explicit anchorSec overrides the playhead', () => {
    const store = new ShowStore();
    store.updateView({ playheadSec: 30 });
    const result = store.pasteCuesEnvelope(sampleEnvelope(), 2.5);
    expect(result.ok).toBe(true);
    const pasted = store.getProject().cues;
    expect(pasted.map((c) => c.startTime)).toEqual([2.5, 4.5, 7.5]);
  });

  it('allocates overlapping pasted cues into distinct tracks of the SAME layer (FR-005)', () => {
    const store = new ShowStore();
    // Second layer with its own track that would be a "shortcut" target.
    const l2 = store.addLayer('Outra')!;
    store.updateView({ activeLayerId: l2.layer.id });

    // Envelope with 3 cues all at the same instant -> overlapping in time.
    const sameTime = JSON.stringify({
      app: 'pyrolab',
      format: 'cues',
      version: 1,
      cues: [0, 1, 2].map((i) => ({
        type: 'peony',
        colorPalette: 'gold',
        seed: 100 + i,
        startTime: 5,
        x: 0.4,
        y: 0.4,
      })),
    });

    const result = store.pasteCuesEnvelope(sameTime);
    expect(result.ok).toBe(true);
    expect(result.layerId).toBe(l2.layer.id);
    // All three land inside the active layer, never crossing into layer-1.
    const trackIds = new Set(store.getProject().cues.map((c) => c.trackId));
    expect(trackIds.size).toBe(3);
    for (const c of store.getProject().cues) {
      expect(store.getTrackById(c.trackId)?.layerId).toBe(l2.layer.id);
    }
    // trackCount in the result feeds the "em M faixas" toast.
    expect(result.trackCount).toBe(3);
  });

  it('is atomic on rejection: non-PyroLab text and future versions do not mutate nor emit', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 0 });
    const ev = countEvents(store);
    ev.reset();

    const notPyrolab = store.pasteCuesEnvelope('{"app":"other","format":"cues","version":1,"cues":[]}');
    expect(notPyrolab.ok).toBe(false);
    expect(notPyrolab.reason).toBe('NOT_PYROLAB');

    const future = store.pasteCuesEnvelope(
      JSON.stringify({ app: 'pyrolab', format: 'cues', version: 2, cues: [] })
    );
    expect(future.ok).toBe(false);
    expect(future.reason).toBe('FUTURE_VERSION');

    const garbage = store.pasteCuesEnvelope('texto qualquer');
    expect(garbage.ok).toBe(false);

    // Zero mutations, zero events, show intact.
    expect(store.getProject().cues).toHaveLength(1);
    expect(ev.get()).toBe(0);
  });

  it('emits exactly once per paste (single undo entry) and extends the show duration when needed', () => {
    const store = new ShowStore();
    store.updateView({ playheadSec: 0 });
    const ev = countEvents(store);

    // Anchor at 38s keeps the payload near the end of the default 30s show ->
    // ensureDurationFits auto-expansion must kick in.
    const late = JSON.stringify({
      app: 'pyrolab',
      format: 'cues',
      version: 1,
      cues: [{ type: 'peony', colorPalette: 'gold', seed: 7, startTime: 40, x: 0.5, y: 0.5 }],
    });
    const durationBefore = store.getProject().durationSec;
    const result = store.pasteCuesEnvelope(late, 38);
    expect(result.ok).toBe(true);
    expect(ev.get()).toBe(1);
    expect(store.isDirty()).toBe(true);
    expect(store.getProject().durationSec).toBeGreaterThan(durationBefore);
  });
});

describe('ShowStore applyStructuralPatch — undo restore (T011 / FR-009)', () => {
  function countEvents(store: ShowStore): { get: () => number; reset: () => void } {
    const counter = { n: 0 };
    store.subscribe(() => {
      counter.n += 1;
    });
    return {
      get: () => counter.n,
      reset: () => {
        counter.n = 0;
      },
    };
  }

  it('restores structure while preserving the LIVE view state', () => {
    const store = new ShowStore();
    // Capture a structural snapshot BEFORE mutating (undo flow).
    const history = new UndoHistory();
    history.capture(store.getProject(), 'criar camada');

    const layersBefore = store.getProject().layers.length;
    store.addLayer();
    expect(store.getProject().layers.length).toBe(layersBefore + 1);
    store.updateView({ playheadSec: 5, zoomPxPerSec: 90, snapEnabled: false });
    const viewBeforeUndo = { ...store.getProject().view };

    const entry = history.undo();
    expect(entry).not.toBeNull();
    store.applyStructuralPatch(buildUndoRestorePatch(entry!));

    const after = store.getProject();
    // View is NEVER rewound by undo (FR-009).
    expect(after.view.playheadSec).toBe(viewBeforeUndo.playheadSec);
    expect(after.view.zoomPxPerSec).toBe(viewBeforeUndo.zoomPxPerSec);
    expect(after.view.snapEnabled).toBe(viewBeforeUndo.snapEnabled);
    expect(after.view.activeLayerId).toBe(viewBeforeUndo.activeLayerId);
    // Structure restored: the added layer is gone.
    expect(after.layers.length).toBe(layersBefore);
    // Restore marks the project dirty (R2).
    expect(store.isDirty()).toBe(true);
  });

  it('drops selected ids that no longer exist after restore and clamps the playhead', () => {
    const store = new ShowStore();
    const trackId = store.getProject().tracks[0].id;
    const cueA = store.addCue({
      type: 'peony',
      colorPalette: 'gold',
      seed: 1,
      trackId,
      startTime: 1,
      cueDurationSec: 2,
    })!;
    expect(cueA).not.toBeNull();
    const history = new UndoHistory();
    // Recapture AFTER the cue exists so undo removes it.
    history.clear();
    history.capture(store.getProject(), 'snapshot antes do delete');
    store.removeCue(cueA.id);
    expect(store.getProject().cues).toHaveLength(0);

    // Selection kept a stale id + playhead beyond the restored duration.
    store.updateView({ selectedCueIds: [cueA.id], playheadSec: 25 });
    const entry = history.undo()!;
    store.applyStructuralPatch(buildUndoRestorePatch(entry));

    const after = store.getProject();
    expect(after.cues).toHaveLength(1); // restored
    expect(after.view.selectedCueIds).toHaveLength(0); // stale id dropped
    expect(after.view.playheadSec).toBeLessThanOrEqual(after.durationSec);
  });

  it('emits exactly once per restore', () => {
    const store = new ShowStore();
    const history = new UndoHistory();
    history.capture(store.getProject(), 'x');
    store.addLayer();
    store.setTitle('Novo Título');
    const ev = countEvents(store);

    store.applyStructuralPatch(buildUndoRestorePatch(history.undo()!));
    expect(ev.get()).toBe(1);
    expect(store.getProject().title).not.toBe('Novo Título');
  });
});

describe('ShowStore moveLayer — canonical reordering (T017 / FR-026, R8)', () => {
  function countEvents(store: ShowStore): { get: () => number; reset: () => void } {
    const counter = { n: 0 };
    store.subscribe(() => {
      counter.n += 1;
    });
    return {
      get: () => counter.n,
      reset: () => {
        counter.n = 0;
      },
    };
  }

  function seedThreeLayers(): ShowStore {
    const store = new ShowStore();
    store.addLayer('Camada 2');
    store.addLayer('Camada 3');
    return store;
  }

  it('reorders the canonical array with final-index semantics and emits once', () => {
    const store = seedThreeLayers();
    const ids = () => store.getProject().layers.map((l) => l.id);
    expect(ids()).toEqual(['layer-1', 'layer-2', 'layer-3']);

    const ev = countEvents(store);
    ev.reset();

    // Move the first layer to the END position: [l2, l3, l1].
    expect(store.moveLayer('layer-1', 2)).toBe(true);
    expect(ids()).toEqual(['layer-2', 'layer-3', 'layer-1']);
    // Exactly one emit → one undo entry per drop (UI captures pre-mutation).
    expect(ev.get()).toBe(1);
    expect(store.isDirty()).toBe(true);

    // Move the last back to the front: [l1, l2, l3].
    ev.reset();
    expect(store.moveLayer('layer-1', 0)).toBe(true);
    expect(ids()).toEqual(['layer-1', 'layer-2', 'layer-3']);
    expect(ev.get()).toBe(1);
  });

  it('keeps tracks/cues attached to their layer when reordering', () => {
    const store = seedThreeLayers();
    const l2Track = store.getProject().tracks.find((t) => t.layerId === 'layer-2')!;
    store.addCue({ trackId: l2Track.id, type: 'peony', colorPalette: 'gold', startTime: 1 });

    expect(store.moveLayer('layer-2', 2)).toBe(true);
    const order = store.getProject().layers.map((l) => l.id);
    expect(order).toEqual(['layer-1', 'layer-3', 'layer-2']);
    // The cue still points at the same track id (tracks never move with it,
    // they keep their layerId — only the LAYER order changed).
    const movedLayer = store.getLayerById('layer-2')!;
    expect(movedLayer.name).toBe('Camada 2');
    expect(store.getTrackById(l2Track.id)?.layerId).toBe('layer-2');
    expect(store.getProject().cues).toHaveLength(1);
  });

  it('rejects unknown ids, out-of-bounds/non-integer indexes and no-op moves without mutating or emitting', () => {
    const store = seedThreeLayers();
    const before = store.getProject().layers.map((l) => l.id);
    const ev = countEvents(store);
    ev.reset();

    expect(store.moveLayer('layer-ghost', 0)).toBe(false);
    expect(store.moveLayer('layer-1', -1)).toBe(false);
    expect(store.moveLayer('layer-1', 3)).toBe(false); // out of bounds (len=3)
    expect(store.moveLayer('layer-1', 1.5)).toBe(false); // non-integer
    expect(store.moveLayer(Number.NaN as unknown as string, 0)).toBe(false);
    // Same position → silent cancel (spec edge case: "soltar na mesma posição").
    expect(store.moveLayer('layer-2', 1)).toBe(false);

    expect(store.getProject().layers.map((l) => l.id)).toEqual(before);
    expect(ev.get()).toBe(0);
  });

  it('addLayer keeps appending at the end after reordering (FR-026)', () => {
    const store = seedThreeLayers();
    store.moveLayer('layer-3', 0);
    expect(store.getProject().layers.map((l) => l.id)).toEqual([
      'layer-3',
      'layer-1',
      'layer-2',
    ]);

    const created = store.addLayer('Camada 4')!;
    const order = store.getProject().layers.map((l) => l.id);
    expect(order[order.length - 1]).toBe(created.layer.id);
    expect(order).toHaveLength(4);
  });

  it('active layer tab survives reordering (view state is never touched)', () => {
    const store = seedThreeLayers();
    store.updateView({ activeLayerId: 'layer-2' });
    store.moveLayer('layer-1', 2);
    // Reordering does not rewind or clear the view (FR-009/R8).
    expect(store.getActiveLayerId()).toBe('layer-2');
    expect(store.getProject().view.activeLayerId).toBe('layer-2');
  });
});

describe('ShowStore duplicateLayer — full layer clone (T027 / R11, FR-022)', () => {
  function seedRichLayer(): { store: ShowStore; layerId: string } {
    const store = new ShowStore();
    // addLayer já cria a primeira faixa da camada automaticamente (track-2);
    // mais um addTrack deixa "Final" com exatamente 2 faixas (track-2/3).
    store.addLayer('Final'); // layer-2 + track-2
    store.addTrack('layer-2'); // track-3
    const t1 = 'track-2';
    const t2 = 'track-3';
    store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'custom',
      customColorHex: '#ff8800',
      seed: 42,
      startTime: 1,
      x: 0.3,
      y: 0.4,
      customAscentSec: 1.5,
      customAfterglowSec: 2.5,
      launchX: 0.5,
      launchAngleDeg: 12,
      swayIntensity: 0.4,
    });
    store.addCue({ trackId: t2, type: 'willow', colorPalette: 'silver', seed: 7, startTime: 3 });
    return { store, layerId: 'layer-2' };
  }

  it('clones layer+tracks+cues verbatim with regenerated ids, right after the source', () => {
    const { store, layerId } = seedRichLayer();
    // getProject() devolve a referência VIVA do projeto: capture os totais
    // ANTES de duplicar (o splice muta os mesmos arrays).
    const cuesBefore = store.getProject().cues.length;
    const orderBefore = store.getProject().layers.map((l) => l.id);

    const created = store.duplicateLayer(layerId)!;
    expect(created).not.toBeNull();

    const after = store.getProject();
    // Position: immediately after the source layer in canonical order.
    const orderAfter = after.layers.map((l) => l.id);
    expect(orderAfter).toEqual([
      ...orderBefore.slice(0, orderBefore.indexOf(layerId) + 1),
      created.id,
      ...orderBefore.slice(orderBefore.indexOf(layerId) + 1),
    ]);
    // Name: "<original> cópia".
    expect(created.name).toBe('Final cópia');
    // Tracks cloned with new ids belonging to the new layer.
    const srcTracks = after.tracks.filter((t) => t.layerId === layerId);
    const dupTracks = after.tracks.filter((t) => t.layerId === created.id);
    expect(dupTracks).toHaveLength(srcTracks.length);
    for (const t of dupTracks) {
      expect(t.id).not.toBe(srcTracks.find((s) => s.name === t.name)?.id ?? t.id);
    }
    // Cues cloned verbatim (authorial fields), with new ids + remapped tracks.
    const srcCues = after.cues.filter((c) => srcTracks.some((t) => t.id === c.trackId));
    const dupCues = after.cues.filter((c) => dupTracks.some((t) => t.id === c.trackId));
    expect(dupCues).toHaveLength(2);
    const rich = dupCues.find((c) => c.type === 'peony')!;
    expect(rich.colorPalette).toBe('custom');
    expect(rich.customColorHex).toBe('#ff8800');
    expect(rich.seed).toBe(42);
    expect(rich.startTime).toBe(1);
    expect(rich.x).toBeCloseTo(0.3);
    expect(rich.y).toBeCloseTo(0.4);
    expect(rich.customAscentSec).toBe(1.5);
    expect(rich.customAfterglowSec).toBe(2.5);
    expect(rich.launchX).toBe(0.5);
    expect(rich.launchAngleDeg).toBe(12);
    expect(rich.swayIntensity).toBe(0.4);
    // Absolute times preserved (clone fiel — Q2): source cues untouched.
    const srcRich = srcCues.find((c) => c.type === 'peony')!;
    expect(srcRich.seed).toBe(42);
    expect(after.cues).toHaveLength(cuesBefore + 2);
  });

  it('is fully independent: editing the copy never changes the source (cenário 2)', () => {
    const { store, layerId } = seedRichLayer();
    const created = store.duplicateLayer(layerId)!;
    const dupTrack = store.getProject().tracks.find((t) => t.layerId === created.id)!;

    store.renameLayer(created.id, 'Editada');
    store.addCue({ trackId: dupTrack.id, type: 'ring', colorPalette: 'gold', startTime: 9 });
    store.removeCue(store.getProject().cues.find((c) => c.trackId === dupTrack.id && c.type === 'peony')!.id);

    const src = store.getLayerById(layerId)!;
    expect(src.name).toBe('Final');
    const srcCues = store
      .getProject()
      .cues.filter((c) => store.getTrackById(c.trackId)?.layerId === layerId);
    expect(srcCues).toHaveLength(2);
    expect(srcCues.find((c) => c.type === 'peony')!.seed).toBe(42);
  });

  it('inherits hidden visibility and own launch depth (cenário 4 + edge case)', () => {
    const store = new ShowStore();
    store.addLayer('Oculta', { launchDepthCm: 1200 });
    const l2 = store.getProject().layers[1];
    store.updateView({}); // no-op
    store.toggleLayerVisible(l2.id); // hide it

    const created = store.duplicateLayer(l2.id)!;
    expect(created.visible).toBe(false);
    expect(created.launchDepthCm).toBe(1200);

    // Empty layer (0 cues) is allowed — edge case da spec.
    const empty = store.duplicateLayer('layer-1')!;
    expect(empty.name).toBe('Camada 1 cópia');
    const emptyCues = store
      .getProject()
      .cues.filter((c) => store.getTrackById(c.trackId)?.layerId === empty.id);
    expect(emptyCues).toHaveLength(0);
  });

  it('preserva decisões de subida da camada e de cada cue clonado (T019/T028, FR-010)', () => {
    const store = new ShowStore();
    store.addLayer('Com Decisões'); // layer-2 + track-2
    store.setLayerAscent('layer-2', { hideAscentVisuals: true, muteLaunchAudio: false });
    store.addCue({
      trackId: 'track-2',
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1,
      hideAscentVisuals: false,
      muteLaunchAudio: true,
    });
    store.addCue({ trackId: 'track-2', type: 'willow', colorPalette: 'silver', startTime: 5 });

    // Captura escalares ANTES do mutador (a store muta in-place).
    const srcLayer = store.getLayerById('layer-2')!;
    const srcHideVisuals = srcLayer.hideAscentVisuals;
    const srcMuteAudio = srcLayer.muteLaunchAudio;

    const created = store.duplicateLayer('layer-2')!;
    expect(created.hideAscentVisuals).toBe(true);
    expect(created.muteLaunchAudio).toBe(false);
    // Fonte intocada.
    expect(srcLayer.hideAscentVisuals).toBe(srcHideVisuals);
    expect(srcLayer.muteLaunchAudio).toBe(srcMuteAudio);

    const dupCues = store
      .getProject()
      .cues.filter((c) => store.getTrackById(c.trackId)?.layerId === created.id);
    expect(dupCues).toHaveLength(2);
    const rich = dupCues.find((c) => c.type === 'peony')!;
    expect(rich.hideAscentVisuals).toBe(false);
    expect(rich.muteLaunchAudio).toBe(true);
    // Cue sem override continua herdando (ausência preservada).
    const plain = dupCues.find((c) => c.type === 'willow')!;
    expect(plain.hideAscentVisuals).toBeUndefined();
    expect(plain.muteLaunchAudio).toBeUndefined();
  });

  it('name collision gets a unique numeric suffix, truncated to MAX_LAYER_NAME_LEN', () => {
    const store = new ShowStore();
    store.addLayer('Final'); // layer-2 = "Final"
    // Source "Camada 1" → first clone takes "Camada 1 cópia".
    const first = store.duplicateLayer('layer-1')!;
    expect(first.name).toBe('Camada 1 cópia');
    // Second clone of the SAME source collides → numeric suffix.
    const second = store.duplicateLayer('layer-1')!;
    expect(second.name).toMatch(/^Camada 1 cópia( 2)?$/);
    expect(second.name.length).toBeLessThanOrEqual(SHOW_LIMITS.MAX_LAYER_NAME_LEN);
    // Third clone → next suffix.
    const third = store.duplicateLayer('layer-1')!;
    expect(third.name).not.toBe(first.name);
    expect(third.name).not.toBe(second.name);
  });

  it('returns null for unknown ids and emits exactly once on success', () => {
    const { store } = seedRichLayer();
    expect(store.duplicateLayer('layer-ghost')).toBeNull();
    const ev = { n: 0 };
    store.subscribe(() => {
      ev.n += 1;
    });
    store.duplicateLayer('layer-2');
    expect(ev.n).toBe(1);
    expect(store.isDirty()).toBe(true);
  });

  it('duplicate tracks of one layer never collide ids (regression)', () => {
    const { store, layerId } = seedRichLayer(); // Final has track-2 + track-3
    const created = store.duplicateLayer(layerId)!;
    const dupTracks = store.getProject().tracks.filter((t) => t.layerId === created.id);
    expect(dupTracks).toHaveLength(2);
    const ids = new Set(dupTracks.map((t) => t.id));
    expect(ids.size).toBe(2);
    // All track ids in the project remain unique.
    const allIds = store.getProject().tracks.map((t) => t.id);
    expect(new Set(allIds).size).toBe(allIds.length);
  });
});

describe('ShowStore pasteLayerEnvelope — full-layer paste (T028 / FR-019, Q2)', () => {
  function countEvents(store: ShowStore): { get: () => number; reset: () => void } {
    let n = 0;
    store.subscribe(() => {
      n += 1;
    });
    return { get: () => n, reset: () => (n = 0) };
  }

  /** Serializes the "Final" layer of a rich source store into envelope text. */
  function sourceLayerText(): string {
    const src = new ShowStore();
    src.addLayer('Final'); // layer-2 + track-2
    src.addTrack('layer-2'); // track-3
    src.addCue({
      trackId: 'track-2',
      type: 'peony',
      colorPalette: 'custom',
      customColorHex: '#ff8800',
      seed: 42,
      startTime: 1.5,
      x: 0.3,
      y: 0.4,
      customAscentSec: 1.5,
      customAfterglowSec: 2.5,
      launchX: 0.5,
      launchAngleDeg: 12,
      swayIntensity: 0.4,
    });
    src.addCue({ trackId: 'track-3', type: 'willow', colorPalette: 'silver', seed: 7, startTime: 3 });
    const layer = src.getLayerById('layer-2')!;
    return serializeLayerToClipboard(
      layer,
      src.getTracksInLayer(layer.id),
      src.getProject().cues.filter((c) =>
        src.getTracksInLayer(layer.id).some((t) => t.id === c.trackId)
      )
    );
  }

  it('Feature 023 (T018/T030): paste preserva decisões de subida da camada e dos cues', () => {
    const src = new ShowStore();
    src.addLayer('Decidida'); // layer-2 + track-2
    src.setLayerAscent('layer-2', { hideAscentVisuals: true, muteLaunchAudio: false });
    src.addCue({
      trackId: 'track-2',
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.5,
      hideAscentVisuals: false,
      muteLaunchAudio: true,
    });
    const layer = src.getLayerById('layer-2')!;
    const text = serializeLayerToClipboard(
      layer,
      src.getTracksInLayer(layer.id),
      src.getProject().cues.filter((c) => c.trackId === 'track-2')
    );

    const store = new ShowStore();
    const result = store.pasteLayerEnvelope(text);
    expect(result.ok).toBe(true);

    const p = store.getProject();
    const newLayer = p.layers.find((l) => l.id === result.layerId)!;
    expect(newLayer.hideAscentVisuals).toBe(true);
    expect(newLayer.muteLaunchAudio).toBe(false);
    const newTrackIds = new Set(
      p.tracks.filter((t) => t.layerId === newLayer.id).map((t) => t.id)
    );
    const pastedCue = p.cues.find((c) => newTrackIds.has(c.trackId))!;
    expect(pastedCue.hideAscentVisuals).toBe(false);
    expect(pastedCue.muteLaunchAudio).toBe(true);

    // Cue sem override continua herdando (ausência preservada).
    const src2 = new ShowStore();
    src2.addLayer('Simples');
    src2.addCue({ trackId: 'track-2', type: 'peony', colorPalette: 'gold', startTime: 1 });
    const layer2 = src2.getLayerById('layer-2')!;
    const text2 = serializeLayerToClipboard(
      layer2,
      src2.getTracksInLayer(layer2.id),
      src2.getProject().cues.filter((c) => c.trackId === 'track-2')
    );
    const store2 = new ShowStore();
    const result2 = store2.pasteLayerEnvelope(text2);
    expect(result2.ok).toBe(true);
    const l2 = store2.getProject().layers.find((l) => l.id === result2.layerId)!;
    expect(l2.hideAscentVisuals).toBeUndefined();
    const t2Ids = new Set(
      store2.getProject().tracks.filter((t) => t.layerId === l2.id).map((t) => t.id)
    );
    const cue2 = store2.getProject().cues.find((c) => t2Ids.has(c.trackId))!;
    expect(cue2.hideAscentVisuals).toBeUndefined();
  });

  it('creates a NEW layer after the ACTIVE tab with regenerated ids and verbatim authorial state', () => {
    const store = new ShowStore();
    store.addLayer('Camada 2');
    store.addLayer('Camada 3');
    // Active tab = Camada 2 → the paste must land between layer-2 and layer-3.
    store.updateView({ activeLayerId: 'layer-2' });
    const text = sourceLayerText();

    const result = store.pasteLayerEnvelope(text);
    expect(result.ok).toBe(true);
    expect(result.layerName).toBe('Final');
    expect(result.trackCount).toBe(2);
    expect(result.pastedCount).toBe(2);

    const p = store.getProject();
    // Position: immediately after the ACTIVE layer in canonical order.
    expect(p.layers.map((l) => l.name)).toEqual([
      'Camada 1',
      'Camada 2',
      'Final',
      'Camada 3',
    ]);
    // Paste → the new layer becomes the active tab (data-model §7).
    expect(store.getActiveLayerId()).toBe(result.layerId!);
    // Regenerated ids: no source id ever crosses the wire.
    const newLayer = p.layers.find((l) => l.id === result.layerId!)!;
    expect(newLayer.id).not.toBe('layer-2');
    const newTracks = p.tracks.filter((t) => t.layerId === newLayer.id);
    expect(newTracks).toHaveLength(2);
    for (const t of newTracks) expect(t.id).not.toMatch(/^track-[23]$/);
    // Internal track structure preserved: peony on one track, willow on the other.
    const pastedCues = p.cues.filter((c) =>
      newTracks.some((t) => t.id === c.trackId)
    );
    expect(pastedCues).toHaveLength(2);
    const byType = new Map(pastedCues.map((c) => [c.type, c]));
    expect(byType.get('peony')!.trackId).not.toBe(byType.get('willow')!.trackId);
    // All project ids remain unique.
    const trackIds = p.tracks.map((t) => t.id);
    expect(new Set(trackIds).size).toBe(trackIds.length);
    const cueIds = p.cues.map((c) => c.id);
    expect(new Set(cueIds).size).toBe(cueIds.length);
  });

  it('preserves ABSOLUTE times (Q2 faithful clone — playhead never shifts anything)', () => {
    const store = new ShowStore();
    // Park the playhead far from the payload times: paste must NOT re-anchor.
    store.updateView({ playheadSec: 25 });
    store.pasteLayerEnvelope(sourceLayerText());
    const pasted = store.getProject().cues;
    expect(pasted.map((c) => c.startTime)).toEqual([1.5, 3]);
    // Field fidelity through the roundtrip.
    const peony = pasted.find((c) => c.type === 'peony')!;
    expect(peony.colorPalette).toBe('custom');
    expect(peony.customColorHex).toBe('#ff8800');
    expect(peony.seed).toBe(42);
    expect(peony.x).toBeCloseTo(0.3);
    expect(peony.y).toBeCloseTo(0.4);
    expect(peony.customAscentSec).toBe(1.5);
    expect(peony.customAfterglowSec).toBe(2.5);
    expect(peony.launchX).toBe(0.5);
    expect(peony.launchAngleDeg).toBe(12);
    expect(peony.swayIntensity).toBe(0.4);
  });

  it('carries visibility and own launch depth; source name gets a unique suffix on collision', () => {
    const store = new ShowStore();
    // Hidden layer with its own launch depth.
    store.addLayer('Oculta', { launchDepthCm: 1200 });
    store.toggleLayerVisible('layer-2');
    const text = serializeLayerToClipboard(
      store.getLayerById('layer-2')!,
      store.getTracksInLayer('layer-2'),
      []
    );
    // A layer already named "Oculta" exists → collision path.
    const result = store.pasteLayerEnvelope(text);
    expect(result.ok).toBe(true);
    const created = store.getLayerById(result.layerId!)!;
    expect(created.visible).toBe(false); // hidden visibility inherited
    expect(created.launchDepthCm).toBe(1200); // own depth inherited
    expect(created.collapsed).toBe(false); // collapsed never crosses the wire
    expect(created.name).toMatch(/^Oculta( 2)?$/);
    expect(result.pastedCount).toBe(0); // empty layer is allowed
    // Second paste collides again → next suffix, distinct name.
    const second = store.pasteLayerEnvelope(text);
    expect(second.ok).toBe(true);
    expect(store.getLayerById(second.layerId!)!.name).not.toBe(created.name);
  });

  it('emits exactly once (single undo entry), extends duration when needed and selects the pasted cues', () => {
    const store = new ShowStore();
    const ev = countEvents(store);
    // Layer with a late cue beyond the default 30s show.
    const lateText = JSON.stringify({
      app: 'pyrolab',
      format: 'layer',
      version: 1,
      layer: {
        name: 'Finale',
        visible: true,
        tracks: [{ ref: 't0', name: 'Faixa 1' }],
        cues: [
          { trackRef: 't0', type: 'peony', colorPalette: 'gold', seed: 9, startTime: 45, x: 0.5, y: 0.4 },
        ],
      },
    });
    const durationBefore = store.getProject().durationSec;
    const result = store.pasteLayerEnvelope(lateText);
    expect(result.ok).toBe(true);
    expect(ev.get()).toBe(1); // one mutation session → one undo entry
    expect(store.isDirty()).toBe(true);
    expect(store.getProject().durationSec).toBeGreaterThan(durationBefore);
    // The pasted cue becomes the selection.
    expect(store.getProject().view.selectedCueIds).toHaveLength(1);
  });

  it('is atomic on rejection: wrong format, garbage text and orphan trackRef never mutate nor emit', () => {
    const store = new ShowStore();
    store.addCue({ trackId: 'track-1', type: 'peony', colorPalette: 'gold', startTime: 0 });
    const ev = countEvents(store);
    ev.reset();

    // Cues envelope → rejected (not a layer paste).
    const cues = store.pasteLayerEnvelope(
      JSON.stringify({
        app: 'pyrolab',
        format: 'cues',
        version: 1,
        cues: [{ type: 'peony', colorPalette: 'gold', seed: 1, startTime: 1, x: 0.5, y: 0.4 }],
      })
    );
    expect(cues.ok).toBe(false);

    // Garbage / foreign payload → atomic rejection with message.
    const garbage = store.pasteLayerEnvelope('texto qualquer');
    expect(garbage.ok).toBe(false);
    expect(garbage.message).toBeTruthy();
    const future = store.pasteLayerEnvelope(
      JSON.stringify({ app: 'pyrolab', format: 'layer', version: 2, layer: {} })
    );
    expect(future.ok).toBe(false);
    expect(future.reason).toBe('FUTURE_VERSION');

    // Zero mutations, zero events.
    expect(store.getProject().layers).toHaveLength(1);
    expect(store.getProject().cues).toHaveLength(1);
    expect(ev.get()).toBe(0);
  });
});

describe('ShowStore camadas de áudio e stash (feature 014 — T005)', () => {
  function countEvents(store: ShowStore): { get: () => number; reset: () => void } {
    let n = 0;
    store.subscribe(() => {
      n += 1;
    });
    return { get: () => n, reset: () => (n = 0) };
  }

  const bytesOf = (tag: number): Uint8Array =>
    new Uint8Array([tag, tag ^ 0xff, tag + 1, tag + 2]);

  it('addLayer default é fogos (kind ausente); kind "audio" é setado na criação', () => {
    const store = new ShowStore();
    const fw = store.addLayer('Fogos')!;
    expect(fw.layer.kind).toBeUndefined(); // ausente ⇒ 'fireworks' efetivo

    const audio = store.addLayer('Música', { kind: 'audio' })!;
    expect(audio.layer.kind).toBe('audio');

    // Coexistência no mesmo projeto.
    const p = store.getProject();
    expect(p.layers.map((l) => l.kind ?? 'fireworks')).toEqual([
      'fireworks',
      'fireworks',
      'audio',
    ]);
  });

  it('kind é imutável após criação (FR-002): nenhum mutator o altera', () => {
    const store = new ShowStore();
    const audio = store.addLayer('Música', { kind: 'audio' })!;
    store.renameLayer(audio.layer.id, 'Trilha');
    store.toggleLayerVisible(audio.layer.id);
    store.toggleLayerCollapsed(audio.layer.id);
    store.addLayer('Outra');
    store.moveLayer(audio.layer.id, 2);
    expect(store.getLayerById(audio.layer.id)?.kind).toBe('audio');
  });

  it('importa asset com blob não-undo, valida metadata e recusa duplicado/inválido', () => {
    const store = new ShowStore();
    const ev = countEvents(store);

    const first = store.importAudioAsset({
      name: 'cancao.mp3',
      format: 'mp3',
      durationSec: 10,
      bytes: bytesOf(1),
    });
    expect(first.ok).toBe(true);
    expect(first.asset?.id).toMatch(/^audio-/);
    expect(first.asset?.blobId).toBeTruthy();
    expect(store.getProject().audioAssets).toHaveLength(1);
    expect(store.getAudioBlob(first.asset!.blobId)).toEqual(bytesOf(1));
    expect(ev.get()).toBe(1);

    // Nome duplicado ⇒ recusa atômica (UI decide Substituir/cópia antes).
    ev.reset();
    const dup = store.importAudioAsset({
      name: 'cancao.mp3',
      format: 'mp3',
      durationSec: 8,
      bytes: bytesOf(2),
    });
    expect(dup.ok).toBe(false);
    expect(dup.message).toBeTruthy();
    expect(store.getProject().audioAssets).toHaveLength(1);
    expect(ev.get()).toBe(0);

    // Duração inválida (≤ 0 / não fina) ⇒ recusa.
    expect(
      store.importAudioAsset({ name: 'a.wav', format: 'wav', durationSec: 0, bytes: bytesOf(3) }).ok
    ).toBe(false);
    expect(
      store.importAudioAsset({ name: 'b.wav', format: 'wav', durationSec: Number.NaN, bytes: bytesOf(3) }).ok
    ).toBe(false);

    // Nome vazio / fora do limite ⇒ recusa.
    expect(
      store.importAudioAsset({ name: '   ', format: 'wav', durationSec: 5, bytes: bytesOf(4) }).ok
    ).toBe(false);
    expect(
      store
        .importAudioAsset({
          name: 'x'.repeat(SHOW_LIMITS.MAX_AUDIO_NAME_LEN + 10) + '.wav',
          format: 'wav',
          durationSec: 5,
          bytes: bytesOf(4),
        })
        .ok
    ).toBe(false);

    expect(store.getProject().audioAssets).toHaveLength(1);
  });

  it('Substituir conteúdo: novo blobId (copy-on-write), duração atualizada e trims clampados', () => {
    const store = new ShowStore();
    const asset = store.importAudioAsset({
      name: 'trilha.wav',
      format: 'wav',
      durationSec: 10,
      bytes: bytesOf(7),
    }).asset!;
    // Bloco referenciando com trecho perto do fim (seed direta do estado).
    const p = store.getProject();
    p.audioCues = [
      { id: 'acue-seed', trackId: 'track-1', assetId: asset.id, startTime: 0, trimStartSec: 8, trimEndSec: 10 },
    ];

    const originalBlobId = asset.blobId; // captura ANTES: `asset` é referência viva
    const result = store.replaceAudioAssetContent(asset.id, bytesOf(9), 5);
    expect(result.ok).toBe(true);
    const after = store.getProject().audioAssets![0];
    expect(after.blobId).not.toBe(originalBlobId); // copy-on-write por blobId (R2)
    expect(after.durationSec).toBe(5);
    expect(store.getAudioBlob(after.blobId)).toEqual(bytesOf(9));
    // Bytes antigos permanecem acessíveis (snapshots de undo podem referenciá-los — R2).
    expect(store.getAudioBlob(originalBlobId)).toEqual(bytesOf(7));
    // Blocos permanecem com trecho clampado à nova duração.
    const cue = store.getProject().audioCues![0];
    expect(cue.trimEndSec).toBeLessThanOrEqual(5);
    expect(cue.trimEndSec - cue.trimStartSec).toBeGreaterThanOrEqual(
      SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC - 1e-9
    );
  });

  it('Adicionar cópia: item independente com sufixo "cópia N" e blob compartilhado', () => {
    const store = new ShowStore();
    const asset = store.importAudioAsset({
      name: 'loop.ogg',
      format: 'ogg',
      durationSec: 6,
      bytes: bytesOf(11),
    }).asset!;

    const copy = store.copyAudioAsset(asset.id);
    expect(copy?.ok).toBe(true);
    const names = store.getProject().audioAssets!.map((a) => a.name);
    expect(names).toEqual(['loop.ogg', 'loop cópia 2.ogg']);
    expect(copy!.asset!.id).not.toBe(asset.id);
    // Bytes imutáveis por blobId ⇒ compartilhamento é seguro (R2).
    expect(copy!.asset!.blobId).toBe(asset.blobId);

    // Terceira cópia → próximo sufixo, nome distinto.
    const copy2 = store.copyAudioAsset(asset.id);
    expect(copy2?.ok).toBe(true);
    expect(store.getProject().audioAssets!.map((a) => a.name)).toEqual([
      'loop.ogg',
      'loop cópia 2.ogg',
      'loop cópia 3.ogg',
    ]);

    // Cópia de id inexistente ⇒ null/recusa sem mutação.
    const ev = countEvents(store);
    ev.reset();
    expect(store.copyAudioAsset('audio-ghost')?.ok).toBe(false);
    expect(ev.get()).toBe(0);
  });

  it('deletar asset em uso: cascata dos blocos referenciantes numa ÚNICA operação reversível (FR-014)', () => {
    const store = new ShowStore();
    const a = store.importAudioAsset({ name: 'a.mp3', format: 'mp3', durationSec: 10, bytes: bytesOf(1) }).asset!;
    const b = store.importAudioAsset({ name: 'b.wav', format: 'wav', durationSec: 8, bytes: bytesOf(2) }).asset!;
    const p = store.getProject();
    p.audioCues = [
      { id: 'acue-1', trackId: 'track-1', assetId: a.id, startTime: 0, trimStartSec: 0, trimEndSec: 5 },
      { id: 'acue-2', trackId: 'track-1', assetId: b.id, startTime: 6, trimStartSec: 0, trimEndSec: 4 },
      { id: 'acue-3', trackId: 'track-1', assetId: a.id, startTime: 12, trimStartSec: 1, trimEndSec: 3 },
    ];

    // Undo flow: captura ANTES da deleção (uma entrada para a cascata inteira).
    const history = new UndoHistory();
    history.capture(store.getProject(), 'remover música');

    const ev = countEvents(store);
    expect(store.deleteAudioAsset(a.id)).toBe(true);
    expect(ev.get()).toBe(1); // UMA entrada de undo para asset + blocos
    expect(store.getProject().audioAssets!.map((x) => x.id)).toEqual([b.id]);
    expect(store.getProject().audioCues!.map((c) => c.id)).toEqual(['acue-2']);

    // Reversível: restore traz asset e blocos de volta; bytes permanecem vivos.
    store.applyStructuralPatch(buildUndoRestorePatch(history.undo()!));
    expect(store.getProject().audioAssets!.map((x) => x.id).sort()).toEqual([a.id, b.id]);
    expect(store.getProject().audioCues!).toHaveLength(3);
    expect(store.getAudioBlob(a.blobId)).toEqual(bytesOf(1));

    // Asset inexistente ⇒ false sem mutação/emit.
    const ev2 = countEvents(store);
    ev2.reset();
    expect(store.deleteAudioAsset('audio-ghost')).toBe(false);
    expect(ev2.get()).toBe(0);
  });

  it('snapshot de undo captura metadata de áudio e exclui bytes por construção (R2)', () => {
    const store = new ShowStore();
    store.importAudioAsset({ name: 'c.flac', format: 'flac', durationSec: 12, bytes: bytesOf(5) });
    const history = new UndoHistory();
    history.capture(store.getProject(), 'importar música');
    const entry = history.undo()!;
    expect(entry.snapshot.audioAssets).toHaveLength(1);
    // O snapshot carrega SOMENTE metadata (5 campos) — nenhum byte vaza (R2).
    expect(Object.keys(entry.snapshot.audioAssets[0]).sort()).toEqual([
      'blobId',
      'durationSec',
      'format',
      'id',
      'name',
    ]);
  });
});


describe('ShowStore audioCues mutators (feature 014 — T013 / FR-009..FR-012)', () => {
  const bytesOf = (tag: number): Uint8Array => new Uint8Array([tag, tag + 1, tag + 2]);

  /** Store padrão + camada de áudio (layer-2/track-2) + asset 'trilha.wav' (10s). */
  function makeAudioStore(): { store: ShowStore; assetId: string } {
    const store = new ShowStore();
    store.addLayer('Camada Áudio', { kind: 'audio' });
    const asset = store.importAudioAsset({
      name: 'trilha.wav',
      format: 'wav',
      durationSec: 10,
      bytes: bytesOf(1),
    }).asset!;
    return { store, assetId: asset.id };
  }

  it('addAudioCue cria bloco com trecho padrão [0, durationSec], id acue-* e estende a duração do show', () => {
    const { store, assetId } = makeAudioStore();
    const cue = store.addAudioCue({ trackId: 'track-2', assetId, startTime: 25 });
    expect(cue).not.toBeNull();
    expect(cue!.id).toMatch(/^acue-/);
    expect(cue!.trackId).toBe('track-2');
    expect(cue!.assetId).toBe(assetId);
    expect(cue!.startTime).toBe(25);
    // Trecho padrão = duração integral do asset.
    expect(cue!.trimStartSec).toBe(0);
    expect(cue!.trimEndSec).toBe(10);
    // R6: ensureDurationFits usa startTime + trechoUsado.
    expect(store.getProject().durationSec).toBeGreaterThanOrEqual(35);
    // startTime negativo é clampado para 0.
    const early = store.addAudioCue({ trackId: 'track-2', assetId, startTime: -5 });
    expect(early!.startTime).toBe(0);
  });

  it('addAudioCue recusa asset inexistente e faixa de camada não-áudio (FR-012) sem mutar', () => {
    const { store, assetId } = makeAudioStore();
    expect(store.addAudioCue({ trackId: 'track-2', assetId: 'audio-999', startTime: 0 })).toBeNull();
    // track-1 pertence à camada de FOGOS ⇒ recusa cross-type.
    expect(store.addAudioCue({ trackId: 'track-1', assetId, startTime: 0 })).toBeNull();
    expect(store.getProject().audioCues ?? []).toHaveLength(0);
    // E o inverso: fogos em faixa de camada de áudio também é recusado.
    expect(
      store.addCue({ trackId: 'track-2', type: 'peony', colorPalette: 'authentic', startTime: 0 })
    ).toBeNull();
  });

  it('moveAudioCue respeita ocupação exclusiva com encaixe flush e recusa faixa de outro tipo', () => {
    const { store, assetId } = makeAudioStore();
    store.addAudioCue({ trackId: 'track-2', assetId, startTime: 0 }); // [0..10]
    store.addAudioCue({ trackId: 'track-2', assetId, startTime: 20 }); // [20..30]

    // Move o bloco de 20s para 8s (colide com [0..10]) ⇒ encaixa à direita (flush 10).
    const moved = store.moveAudioCue('acue-2', 'track-2', 8);
    expect(moved).not.toBeNull();
    expect(moved!.startTime).toBe(10);

    // Movimento para faixa de camada de fogos ⇒ recusa cross-type, cue intacto.
    const before = { ...store.getProject().audioCues![1] };
    store.moveAudioCue('acue-2', 'track-1', 40);
    expect(store.getProject().audioCues![1].trackId).toBe(before.trackId);
  });

  it('findAudioTrackForDrop encaixa na primeira faixa livre da camada e cria faixa quando necessário (sem pular camadas)', () => {
    const { store, assetId } = makeAudioStore();
    // Camada de áudio = layer-2 com track-2 ocupada em [0..10].
    store.addAudioCue({ trackId: 'track-2', assetId, startTime: 0 });

    // Slot livre ⇒ reusa track-2.
    const free = store.findAudioTrackForDrop('layer-2', 30, 5);
    expect(free.trackId).toBe('track-2');
    expect(free.createdNewTrack).toBe(false);

    // Colisão em layer-2 ⇒ cria NOVA faixa dentro da MESMA camada (nunca layer-1).
    const collision = store.findAudioTrackForDrop('layer-2', 5, 5);
    expect(collision.layerId).toBe('layer-2');
    expect(collision.createdNewTrack).toBe(true);
    expect(collision.trackId).not.toBe('track-2');
    expect(store.getTracksInLayer('layer-2')).toHaveLength(2);
  });

  it('duplicateAudioCue preserva asset/trecho e removeAudioCue remove; ids desconhecidos são no-op', () => {
    const { store, assetId } = makeAudioStore();
    const cue = store.addAudioCue({ trackId: 'track-2', assetId, startTime: 4 });
    const dup = store.duplicateAudioCue(cue!.id);
    expect(dup).not.toBeNull();
    expect(dup!.id).not.toBe(cue!.id);
    expect(dup!.assetId).toBe(assetId);
    expect(dup!.trimStartSec).toBe(0);
    expect(dup!.trimEndSec).toBe(10);
    expect(dup!.startTime).toBeGreaterThan(cue!.startTime); // não sobrepõe o original

    expect(store.removeAudioCue(dup!.id)).toBe(true);
    expect(store.getProject().audioCues ?? []).toHaveLength(1);
    expect(store.removeAudioCue('acue-inexistente')).toBe(false);
    expect(store.duplicateAudioCue('acue-inexistente')).toBeNull();
  });

  it('resizeAudioCueTrim clampa em [0, durationSec] impedindo cruzamento, inversão e trecho nulo (FR-009)', () => {
    const { store, assetId } = makeAudioStore();
    const cue = store.addAudioCue({ trackId: 'track-2', assetId, startTime: 0 });

    // Inversão ⇒ segmento válido mínimo dentro da duração.
    const inverted = store.resizeAudioCueTrim(cue!.id, 8, 2);
    expect(inverted!.trimStartSec).toBeGreaterThanOrEqual(0);
    expect(inverted!.trimEndSec - inverted!.trimStartSec).toBeGreaterThanOrEqual(
      SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC - 1e-9
    );
    expect(inverted!.trimEndSec).toBeLessThanOrEqual(10);

    // Fora dos limites ⇒ clampado integralmente.
    const beyond = store.resizeAudioCueTrim(cue!.id, -5, 999);
    expect(beyond!.trimStartSec).toBe(0);
    expect(beyond!.trimEndSec).toBe(10);

    // Trecho menor que o mínimo ⇒ expandido sem cruzar limites.
    const tiny = store.resizeAudioCueTrim(cue!.id, 9.99, 10);
    expect(tiny!.trimEndSec - tiny!.trimStartSec).toBeGreaterThanOrEqual(
      SHOW_LIMITS.MIN_AUDIO_BLOCK_SEC - 1e-9
    );

    // Asset não existe ⇒ no-op.
    expect(store.resizeAudioCueTrim('acue-inexistente', 0, 1)).toBeNull();
  });

  it('probeAudioCuePlacement espelha a resolução de addAudioCue e reporta ocupação exclusiva sem mutar (FR-015)', () => {
    const { store, assetId } = makeAudioStore(); // asset 10 s; track-2 áudio, track-1 fogos

    // Camada errada ⇒ wrong_layer; asset desconhecido ⇒ unknown_asset.
    expect(
      store.probeAudioCuePlacement({ trackId: 'track-1', assetId, startTime: 0 })
    ).toEqual({ ok: false, reason: 'wrong_layer' });
    expect(
      store.probeAudioCuePlacement({ trackId: 'track-2', assetId: 'audio-999', startTime: 0 })
    ).toEqual({ ok: false, reason: 'unknown_asset' });

    // Resolução espelha addAudioCue: clamp de startTime + trecho usado.
    expect(
      store.probeAudioCuePlacement({
        trackId: 'track-2',
        assetId,
        startTime: -5,
        trimStartSec: 0.25,
        trimEndSec: 1.75,
      })
    ).toEqual({ ok: true, startTime: 0, usedSec: 1.5 });

    // Ocupação exclusiva (FR-015): contíguo à borda é aceito; sobreposição não.
    expect(store.addAudioCue({ trackId: 'track-2', assetId, startTime: 0 })).not.toBeNull(); // [0..10]
    expect(
      store.probeAudioCuePlacement({ trackId: 'track-2', assetId, startTime: 10 })
    ).toEqual({ ok: true, startTime: 10, usedSec: 10 });
    expect(
      store.probeAudioCuePlacement({ trackId: 'track-2', assetId, startTime: 5 })
    ).toEqual({ ok: false, reason: 'overlap' });

    // O probe nunca muta o estado.
    expect(store.getProject().audioCues ?? []).toHaveLength(1);
  });
});


describe('ShowStore burst depth cascade & explosion scale (feature 015 — T005/T006)', () => {
  it('updateSettings sanitizes burstDepthCm and null removes the field (auto cascade)', () => {
    const store = new ShowStore();

    store.updateSettings({ burstDepthCm: 90 });
    expect(store.getProject().settings.burstDepthCm).toBe(250); // clamp inferior

    store.updateSettings({ burstDepthCm: 250000 });
    expect(store.getProject().settings.burstDepthCm).toBe(100000); // clamp superior

    store.updateSettings({ burstDepthCm: 1500.26 });
    expect(store.getProject().settings.burstDepthCm).toBe(1500.3); // round 0.1 cm

    store.updateSettings({ burstDepthCm: null });
    expect(store.getProject().settings.burstDepthCm).toBeUndefined();

    // Resolvers de conveniência espelham os de launch depth
    expect(store.getEffectiveProjectBurstDepth().mode).toBe('auto');
    store.updateSettings({ burstDepthCm: 1200 });
    const eff = store.getEffectiveLayerBurstDepth(store.getProject().layers[0].id);
    expect(eff.mode).toBe('fixed');
    expect(eff.source).toBe('project');
    expect(eff.effectiveCm).toBe(1200);
  });

  it('setLayerBurstDepth mirrors setLayerLaunchDepth (reject missing layer, no-op when equal, null inherits)', () => {
    const store = new ShowStore();
    const l1 = store.getProject().layers[0].id;

    // Camada inexistente => recusa
    expect(store.setLayerBurstDepth('layer-inexistente', 900)).toBe(false);

    // Define override próprio
    expect(store.setLayerBurstDepth(l1, 2800)).toBe(true);
    expect(store.getLayerById(l1)?.burstDepthCm).toBe(2800);

    // Valor igual => no-op (sem entrada nova no undo)
    expect(store.setLayerBurstDepth(l1, 2800)).toBe(false);

    // Clamp segue sanitizeLaunchDepthCm
    expect(store.setLayerBurstDepth(l1, 250000)).toBe(true);
    expect(store.getLayerById(l1)?.burstDepthCm).toBe(100000);

    // null => delete/inherit
    expect(store.setLayerBurstDepth(l1, null)).toBe(true);
    expect(store.getLayerById(l1)?.burstDepthCm).toBeUndefined();
    expect(store.setLayerBurstDepth(l1, null)).toBe(false); // já estava herdados

    // Camada inexistente com null também recusa
    expect(store.setLayerBurstDepth('layer-inexistente', null)).toBe(false);

    const eff = store.getEffectiveLayerBurstDepth(l1);
    expect(eff.source).toBe('launch-plane');
  });

  it('setLayerBurstDepth refuses audio layers (FR-002 parity with launch depth guard)', () => {
    const store = new ShowStore();
    const audio = store.addLayer('Trilha', { kind: 'audio' })!;
    expect(store.setLayerBurstDepth(audio.layer.id, 1500)).toBe(false);
    expect(store.getLayerById(audio.layer.id)?.burstDepthCm).toBeUndefined();
    expect(store.setLayerBurstDepth(audio.layer.id, null)).toBe(false);
  });

  it('updateCue clamps explosionScalePct (25..400) without rejecting and null removes the field', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 1.0 })!;

    expect(cue.explosionScalePct).toBeUndefined(); // ausente => 100% por resolução

    store.updateCue(cue.id, { explosionScalePct: 200 });
    expect(store.getProject().cues.find((c) => c.id === cue.id)?.explosionScalePct).toBe(200);

    // Fora da faixa => clamp silencioso (comportamento de UI/arraste), nunca rejeita
    store.updateCue(cue.id, { explosionScalePct: 5 });
    expect(store.getProject().cues.find((c) => c.id === cue.id)?.explosionScalePct).toBe(25);
    store.updateCue(cue.id, { explosionScalePct: 999 });
    expect(store.getProject().cues.find((c) => c.id === cue.id)?.explosionScalePct).toBe(400);

    // Arredonda para inteiro
    store.updateCue(cue.id, { explosionScalePct: 137.6 });
    expect(store.getProject().cues.find((c) => c.id === cue.id)?.explosionScalePct).toBe(138);

    // null => remove campo (volta a 100%)
    store.updateCue(cue.id, { explosionScalePct: null });
    expect(store.getProject().cues.find((c) => c.id === cue.id)?.explosionScalePct).toBeUndefined();
  });

  it('addCue accepts optional explosionScalePct with sanitization', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 1.0, explosionScalePct: 150 })!;
    expect(cue.explosionScalePct).toBe(150);

    const cue2 = store.addCue({ trackId: t1, type: 'willow', colorPalette: 'gold', startTime: 5.0, explosionScalePct: -3 })!;
    expect(cue2.explosionScalePct).toBe(25);

    const cue3 = store.addCue({ trackId: t1, type: 'ring', colorPalette: 'gold', startTime: 9.0 })!;
    expect(cue3.explosionScalePct).toBeUndefined();
  });

  it('clone/sanitization preserves the new fields (settings + layer) and drops non-finite values', () => {
    const store = new ShowStore();
    const raw = createDefaultShowProject();
    raw.settings.burstDepthCm = 1500;
    raw.layers[0].burstDepthCm = 2800;

    store.loadProject(raw);
    expect(store.getProject().settings.burstDepthCm).toBe(1500);
    expect(store.getProject().layers[0].burstDepthCm).toBe(2800);

    // loadProject sanitiza fora de faixa e descarta não-finito (padrão launch depth)
    const raw2 = createDefaultShowProject();
    raw2.settings.burstDepthCm = 90;
    raw2.layers[0].burstDepthCm = Number.NaN;
    store.loadProject(raw2);
    expect(store.getProject().settings.burstDepthCm).toBe(250);
    expect(store.getProject().layers[0].burstDepthCm).toBeUndefined();

    // cloneShowProject preserva ambos
    const p = store.getProject();
    p.settings.burstDepthCm = 1200;
    p.layers[0].burstDepthCm = 3400;
    const cloned = cloneShowProject(p);
    expect(cloned.settings.burstDepthCm).toBe(1200);
    expect(cloned.layers[0].burstDepthCm).toBe(3400);
  });
});

describe('ShowStore — preservação de escala/burst em duplicação e movimento (feature 015 / T022)', () => {
  it('duplicateCue preserva explosionScalePct do original', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.0,
      explosionScalePct: 175,
    })!;
    const dup = store.duplicateCue(cue.id)!;
    expect(dup.explosionScalePct).toBe(175);
    // Seed continua renovada (comportamento existente inalterado)
    expect(dup.seed).not.toBe(cue.seed);
  });

  it('duplicateCues preserva a escala de cada original', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 1.0, explosionScalePct: 300 })!;
    const b = store.addCue({ trackId: t1, type: 'ring', colorPalette: 'gold', startTime: 6.0 })!;
    const created = store.duplicateCues([a.id, b.id]);
    expect(created).toHaveLength(2);
    expect(created[0].explosionScalePct).toBe(300);
    expect(created[1].explosionScalePct).toBeUndefined();
  });

  it('pasteCuesEnvelope carrega a escala do envelope para os cues colados', () => {
    const store = new ShowStore();
    const text = serializeCuesToClipboard([
      makeCue({ id: 'cue-x', trackId: 'track-1', startTime: 1.0, explosionScalePct: 220 }),
    ]);
    const result = store.pasteCuesEnvelope(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cues[0].explosionScalePct).toBe(220);
  });

  it('mover cue para outra camada NÃO toca a escala (FR-018/Q5 — herança por resolução)', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.0,
      explosionScalePct: 137,
    })!;
    const l2 = store.addLayer('Camada 2')!;
    const t2 = store
      .getProject()
      .tracks.find((t) => t.layerId === l2.layer.id)!.id;

    // Profundidade de explosão efetiva ANTES: auto (sem override em lugar nenhum)
    expect(store.getEffectiveCueBurstDepth(cue.id)?.source).toBe('launch-plane');

    store.setLayerBurstDepth(l2.layer.id, 4200);
    // Move para a faixa da camada 2 via patch de trackId (padrão moveCueNonOverlapping)
    const moved = store.moveCueNonOverlapping(cue.id, t2, cue.startTime);
    expect(moved).not.toBeNull();
    const after = store.getProject().cues.find((c) => c.id === cue.id)!;
    expect(after.trackId).toBe(t2);
    // Escala intocada — o campo permanece exatamente como estava
    expect(after.explosionScalePct).toBe(137);
    // E a profundidade efetiva passa a ser a da nova camada por resolução
    expect(store.getEffectiveCueBurstDepth(cue.id)?.source).toBe('layer');
    expect(store.getEffectiveCueBurstDepth(cue.id)?.effectiveCm).toBe(4200);
  });

  it('duplicateLayer preserva burstDepthCm da camada original', () => {
    const store = new ShowStore();
    const l1 = store.getProject().layers[0].id;
    store.setLayerBurstDepth(l1, 2800);
    const clone = store.duplicateLayer(l1)!;
    expect(clone.burstDepthCm).toBe(2800);
    // E o clone resolve a mesma profundidade de explosão efetiva
    expect(store.getEffectiveLayerBurstDepth(clone.id)).toMatchObject({
      mode: 'fixed',
      source: 'layer',
      effectiveCm: 2800,
    });
  });

  it('duplicateLayer nunca copia burstDepthCm para camadas de áudio (invariante de tipo)', () => {
    const store = new ShowStore();
    const audio = store.addLayer('Trilha', { kind: 'audio' })!;
    expect(audio.layer.burstDepthCm).toBeUndefined();
    const clone = store.duplicateLayer(audio.layer.id)!;
    expect(clone.kind).toBe('audio');
    expect(clone.burstDepthCm).toBeUndefined();
  });
});


// ---------------------------------------------------------------------------
// Feature 016 (T005) — RED: FR-017 preservação de blobs na abertura.
// Hoje `ShowStore.loadProject` executa `this.audioBlobs.clear()` incondicionalmente
// (~:658), apagando o registro vivo mesmo quando os blobs foram recebidos no
// parâmetro (e mesmo quando NENHUM foi recebido — o que quebra undo da ponte e
// apply remoto). Contract: fwc-save-formats.md §5; data-model.md §1.3/§7 (SC-009).
// ---------------------------------------------------------------------------

describe('ShowStore 016 — FR-017: loadProject preserva blobs do registro vivo (T005)', () => {
  const audioBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x42]);

  function projectWithAudioAsset(): {
    project: ReturnType<typeof createDefaultShowProject>;
    blobId: string;
  } {
    const store = new ShowStore();
    const asset = store.importAudioAsset({
      name: 'trilha.mp3',
      format: 'mp3',
      durationSec: 10,
      bytes: audioBytes,
    }).asset!;
    // Captura escalares ANTES de qualquer mutação (asset é referência viva).
    const blobId = asset.blobId;
    const projectId = asset.id;
    const project = cloneShowProject(store.getProject());
    return { project };
  }

  it('loadProject(loaded, audioBlobs) preserva os blobs recebidos no registro vivo', () => {
    const store = new ShowStore();
    const { project } = projectWithAudioAsset();
    // Pré-condição: registro já tem algo que seria apagado pelo clear atual.
    store.registerAudioBlob('blob-antigo', new Uint8Array([1, 2, 3]));

    store.loadProject(project, new Map([['blob-x', audioBytes]]));

    const registry = store.getAudioBlobs();
    expect(registry.get('blob-x')).toEqual(audioBytes);
    // Clear incondicional atual apaga TUDO — este assert deve FALHAR antes do fix.
    expect(registry.has('blob-antigo')).toBe(false); // substituição total quando há parâmetro
  });

  it('loadProject(loaded) SEM o parâmetro mantém o registro vivo intocado', () => {
    const store = new ShowStore();
    store.registerAudioBlob('blob-manter', audioBytes);
    const { project } = projectWithAudioAsset();

    store.loadProject(project); // sem blobs — caminho do undo da ponte/apply remoto (main.ts:2028,2213)

    expect(store.getAudioBlobs().get('blob-manter')).toEqual(audioBytes);
  });

  it('resetNew continua limpando o registro explicitamente', () => {
    const store = new ShowStore();
    store.registerAudioBlob('blob-lixo', audioBytes);
    store.resetNew();
    expect(store.getAudioBlobs().size).toBe(0);
  });

  it('SC-009 end-to-end: abrir .fwc com áudio e salvar preserva os bytes de entrada', async () => {
    const { encodeFwFile, decodeFwFileWithBlobs } = await import(
      '../../src/show/FwFormat'
    );
    // Simula o fluxo handleOpenFile → Salvar: decode do .fwc → loadProject(blobs) → encode.
    const origem = new ShowStore();
    origem.importAudioAsset({
      name: 'cancao.wav',
      format: 'wav',
      durationSec: 5,
      bytes: audioBytes,
    });
    const arquivo = encodeFwFile(origem.getProject(), origem.getAudioBlobs());

    const destino = new ShowStore();
    const { project: loaded, audioBlobs } = decodeFwFileWithBlobs(arquivo);
    destino.loadProject(loaded, audioBlobs); // handleOpenFile já repassa os blobs (:1962)

    const reencode = encodeFwFile(destino.getProject(), destino.getAudioBlobs());
    expect(new Uint8Array(reencode)).toEqual(new Uint8Array(arquivo));
  });
});


describe('ShowStore ascent presentation options (feature 019 — T003 / FR-010)', () => {
  it('applies each patch field in isolation and preserves the other (strict equality)', () => {
    const store = new ShowStore();

    // Defaults: ambos ausentes (clássico)
    expect(store.getProject().settings.hideAscentVisuals).toBeUndefined();
    expect(store.getProject().settings.muteLaunchAudio).toBeUndefined();

    store.updateSettings({ hideAscentVisuals: true });
    expect(store.getProject().settings.hideAscentVisuals).toBe(true);
    expect(store.getProject().settings.muteLaunchAudio).toBeUndefined();
    expect(store.isDirty()).toBe(true);

    store.updateSettings({ muteLaunchAudio: true });
    expect(store.getProject().settings.hideAscentVisuals).toBe(true); // invariância
    expect(store.getProject().settings.muteLaunchAudio).toBe(true);

    // Valor igual => no-op (sem novo emit/entrada de undo)
    let events = 0;
    store.subscribe(() => {
      events += 1;
    });
    store.updateSettings({ muteLaunchAudio: true });
    expect(events).toBe(0);

    // Desligar cada campo isoladamente
    store.updateSettings({ hideAscentVisuals: false });
    expect(store.getProject().settings.hideAscentVisuals).toBe(false);
    expect(store.getProject().settings.muteLaunchAudio).toBe(true);
  });

  it('restores both fields via structural undo snapshot (FR-010)', () => {
    const store = new ShowStore();
    // Captura estrutural ANTES da mutação (fluxo de undo do main.ts)
    const history = new UndoHistory();
    history.capture(store.getProject(), 'ativar opções de ascensão');

    store.updateSettings({ hideAscentVisuals: true, muteLaunchAudio: true });
    expect(store.getProject().settings.hideAscentVisuals).toBe(true);

    store.applyStructuralPatch(buildUndoRestorePatch(history.undo()!));
    const settings = store.getProject().settings;
    expect(settings.hideAscentVisuals).toBeUndefined(); // voltou ao clássico
    expect(settings.muteLaunchAudio).toBeUndefined();
  });

  it('cloneShowProject preserves the optional flags only when boolean', () => {
    const p = createDefaultShowProject();
    p.settings.hideAscentVisuals = true;
    p.settings.muteLaunchAudio = false;
    const cloned = cloneShowProject(p);
    expect(cloned.settings.hideAscentVisuals).toBe(true);
    expect(cloned.settings.muteLaunchAudio).toBe(false);

    const clean = createDefaultShowProject();
    const cleanClone = cloneShowProject(clean);
    expect(cleanClone.settings.hideAscentVisuals).toBeUndefined();
    expect(cleanClone.settings.muteLaunchAudio).toBeUndefined();
  });
});

describe('ShowStore volumePct (feature 021 — T001 / FR-007)', () => {
  it('defaults to undefined (runtime default 100) and applies via updateSettings', () => {
    const store = new ShowStore();
    expect(store.getProject().settings.volumePct).toBeUndefined();
    expect(store.isDirty()).toBe(false);

    store.updateSettings({ volumePct: 60 });
    expect(store.getProject().settings.volumePct).toBe(60);
    expect(store.isDirty()).toBe(true);
  });

  it('clamps to integer 0..100 at the store edge', () => {
    const store = new ShowStore();
    store.updateSettings({ volumePct: 140 });
    expect(store.getProject().settings.volumePct).toBe(100);
    store.updateSettings({ volumePct: -20 });
    expect(store.getProject().settings.volumePct).toBe(0);
    store.updateSettings({ volumePct: 62.7 });
    expect(store.getProject().settings.volumePct).toBe(63);
  });

  it('strict equality: same value is a no-op (no emit)', () => {
    const store = new ShowStore();
    store.updateSettings({ volumePct: 50 });
    let events = 0;
    store.subscribe(() => {
      events += 1;
    });
    store.updateSettings({ volumePct: 50 });
    expect(events).toBe(0);
    // undefined = "não alterar" (patch parcial)
    store.updateSettings({});
    expect(events).toBe(0);
    expect(store.getProject().settings.volumePct).toBe(50);
  });

  it('cloneShowProject propagates volumePct only when defined', () => {
    const p = createDefaultShowProject();
    p.settings.volumePct = 42;
    const cloned = cloneShowProject(p);
    expect(cloned.settings.volumePct).toBe(42);

    const clean = createDefaultShowProject();
    expect(cloneShowProject(clean).settings.volumePct).toBeUndefined();
  });

  it('restores volumePct via structural undo snapshot (FR-007)', () => {
    const store = new ShowStore();
    // Captura estrutural ANTES da mutação (snapshot de escalares, convenção do repo)
    const history = new UndoHistory();
    history.capture(store.getProject(), 'mudar volume');

    store.updateSettings({ volumePct: 30 });
    expect(store.getProject().settings.volumePct).toBe(30);

    store.applyStructuralPatch(buildUndoRestorePatch(history.undo()!));
    expect(store.getProject().settings.volumePct).toBeUndefined(); // voltou ao clássico
  });
});

describe('ShowStore — preservação dos overrides de subida em paste/duplicação de cue (feature 023 / T032-T033)', () => {
  it('pasteCuesEnvelope preserva os 3 estados (true/false/undefined) nos dois canais', () => {
    const store = new ShowStore();
    const text = serializeCuesToClipboard([
      makeCue({ id: 'cue-hide-visuals', startTime: 1.0, hideAscentVisuals: true }),
      makeCue({ id: 'cue-mute-audio', trackId: 'track-2', startTime: 5.0, muteLaunchAudio: false }),
      makeCue({ id: 'cue-clean', trackId: 'track-3', startTime: 9.0 }),
    ]);
    const result = store.pasteCuesEnvelope(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Ids são regenerados no paste: localizar por ordem (payload ordenado por startTime).
    const sorted = [...result.cues].sort((a, b) => a.startTime - b.startTime);
    expect(sorted[0].hideAscentVisuals).toBe(true);
    expect(sorted[0].muteLaunchAudio).toBeUndefined();
    expect(sorted[1].muteLaunchAudio).toBe(false); // false explícito sobrevive
    expect(sorted[1].hideAscentVisuals).toBeUndefined();
    expect(sorted[2].hideAscentVisuals).toBeUndefined();
    expect(sorted[2].muteLaunchAudio).toBeUndefined();
  });

  it('duplicateCue preserva hideAscentVisuals e muteLaunchAudio explícitos', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.0,
      hideAscentVisuals: true,
      muteLaunchAudio: false,
    })!;
    const dup = store.duplicateCue(cue.id)!;
    expect(dup.hideAscentVisuals).toBe(true);
    expect(dup.muteLaunchAudio).toBe(false);
  });

  it('duplicateCue mantém undefined (herdar) quando o original não tem override', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const cue = store.addCue({
      trackId: t1,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.0,
    })!;
    const dup = store.duplicateCue(cue.id)!;
    expect(dup.hideAscentVisuals).toBeUndefined();
    expect(dup.muteLaunchAudio).toBeUndefined();
  });

  it('duplicateCues (batch) preserva os overrides de cada original', () => {
    const store = new ShowStore();
    const t1 = store.getProject().tracks[0].id;
    const a = store.addCue({ trackId: t1, type: 'peony', colorPalette: 'gold', startTime: 1.0, muteLaunchAudio: true })!;
    const b = store.addCue({ trackId: t1, type: 'ring', colorPalette: 'gold', startTime: 6.0 })!;
    const created = store.duplicateCues([a.id, b.id]);
    expect(created[0].muteLaunchAudio).toBe(true);
    expect(created[0].hideAscentVisuals).toBeUndefined();
    expect(created[1].muteLaunchAudio).toBeUndefined();
  });
});
