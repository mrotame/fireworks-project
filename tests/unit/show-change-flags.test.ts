import { describe, expect, it } from 'vitest';
import { ShowStore } from '../../src/show/ShowStore';
import {
  ALL_SHOW_CHANGES,
  NO_SHOW_CHANGES,
  ShowChangeFlags,
  mergeShowChangeFlags,
} from '../../src/show/ShowTypes';

type Emission = { project: ReturnType<ShowStore['getProject']>; isDirty: boolean; changes: ShowChangeFlags };

function capture(store: ShowStore): Emission[] {
  const emissions: Emission[] = [];
  store.subscribe((project, isDirty, changes) => {
    emissions.push({ project, isDirty, changes });
  });
  return emissions;
}

describe('ShowChangeFlags (feature 022)', () => {
  it('mergeShowChangeFlags performs a logical OR per field', () => {
    const a: ShowChangeFlags = { ...NO_SHOW_CHANGES, selection: true, playhead: true };
    const b: ShowChangeFlags = { ...NO_SHOW_CHANGES, playhead: false, authorial: true };
    const merged = mergeShowChangeFlags(a, b);
    expect(merged.selection).toBe(true);
    expect(merged.playhead).toBe(true);
    expect(merged.authorial).toBe(true);
    expect(merged.structure).toBe(false);
  });

  it('ALL_SHOW_CHANGES has every flag true; NO_SHOW_CHANGES has every flag false', () => {
    const keys = Object.keys(ALL_SHOW_CHANGES) as Array<keyof ShowChangeFlags>;
    expect(keys.length).toBe(10);
    for (const key of keys) {
      expect(ALL_SHOW_CHANGES[key]).toBe(true);
      expect(NO_SHOW_CHANGES[key]).toBe(false);
    }
  });

  it('updateView emits precise granular flags for selection-only changes', () => {
    const store = new ShowStore();
    const emissions = capture(store);
    const trackId = store.getProject().tracks[0].id;
    const cueA = store.addCue({
      trackId,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 1.0,
    });
    const cueB = store.addCue({
      trackId,
      type: 'peony',
      colorPalette: 'strontium',
      startTime: 5.0,
    });
    expect(cueA && cueB).toBeTruthy();
    emissions.length = 0; // discard addCue emissions (addCue selects the new cue)
    store.updateView({ selectedCueIds: [cueA!.id] });
    expect(emissions.length).toBe(1);
    const c = emissions[0].changes;
    expect(c.selection).toBe(true);
    expect(c.playhead).toBe(false);
    expect(c.authorial).toBe(false);
    expect(c.structure).toBe(false);
    expect(c.settings).toBe(false);
    expect(c.zoomOrSnap).toBe(false);
    expect(c.activeLayer).toBe(false);
    expect(c.timelineHeight).toBe(false);
  });

  it('updateView emits playhead-only and zoomOrSnap-only flags per field', () => {
    const store = new ShowStore();
    const emissions = capture(store);
    store.updateView({ playheadSec: 5 });
    expect(emissions[0].changes.playhead).toBe(true);
    expect(emissions[0].changes.selection).toBe(false);

    store.updateView({ zoomPxPerSec: 128 });
    expect(emissions[1].changes.zoomOrSnap).toBe(true);
    expect(emissions[1].changes.playhead).toBe(false);

    store.updateView({ snapEnabled: false });
    expect(emissions[2].changes.zoomOrSnap).toBe(true);
  });

  it('updateView with markDirty adds the authorial flag', () => {
    const store = new ShowStore();
    const emissions = capture(store);
    store.updateView({ playheadSec: 3 }, true);
    expect(emissions[0].isDirty).toBe(true);
    expect(emissions[0].changes.playhead).toBe(true);
    expect(emissions[0].changes.authorial).toBe(true);
  });

  it('updateView with no actual change emits nothing', () => {
    const store = new ShowStore();
    const emissions = capture(store);
    store.updateView({ playheadSec: store.getProject().view.playheadSec });
    expect(emissions.length).toBe(0);
  });

  it('non-view mutators (structural/settings) fall back to ALL_SHOW_CHANGES', () => {
    const store = new ShowStore();
    const emissions = capture(store);
    // Title rename is a structural/authorial mutation without explicit flags.
    store.renameLayer(store.getProject().layers[0].id, 'Nova');
    expect(emissions.length).toBe(1);
    expect(emissions[0].changes).toEqual(ALL_SHOW_CHANGES);
  });

  it('batch() combines inner flags with OR and emits a single time', () => {
    const store = new ShowStore();
    capture(store);
    const trackId = store.getProject().tracks[0].id;
    const cueA = store.addCue({
      trackId,
      type: 'peony',
      colorPalette: 'gold',
      startTime: 0.0,
      customAscentSec: 1.0,
      customAfterglowSec: 2.0,
    })!;
    const cueB = store.addCue({
      trackId,
      type: 'peony',
      colorPalette: 'strontium',
      startTime: 6.0,
      customAscentSec: 1.0,
      customAfterglowSec: 2.0,
    })!;
    // Single emission so far (one per addCue).
    const emissions = capture(store);
    store.moveCues([cueA.id, cueB.id], 2);
    expect(emissions.length).toBe(1);
    // Structural authorial mutation => ALL flags (safe fallback), single emit.
    expect(emissions[0].changes.authorial).toBe(true);
    expect(emissions[0].changes.structure).toBe(true);
  });

  it('undo/redo style loadProject emits ALL_SHOW_CHANGES', () => {
    const store = new ShowStore();
    const emissions = capture(store);
    store.loadProject(store.getProject());
    expect(emissions.length).toBe(1);
    expect(emissions[0].changes).toEqual(ALL_SHOW_CHANGES);
  });

  it('legacy two-parameter listeners keep working (retrocompat)', () => {
    const store = new ShowStore();
    let called = 0;
    // Intentionally fewer parameters than the declared listener type.
    store.subscribe((project, isDirty) => {
      called += 1;
      expect(project).toBeTruthy();
      expect(typeof isDirty).toBe('boolean');
    });
    store.updateView({ playheadSec: 1 });
    expect(called).toBe(1);
  });
});