import { describe, expect, it } from 'vitest';
import { ShowStore, createDefaultShowProject } from '../../src/show/ShowStore';
import {
  UNDO_MEMORY_BUDGET_BYTES,
  UNDO_MIN_ENTRIES,
  UndoHistory,
  buildUndoRestorePatch,
  undoSnapshotsDiffer,
} from '../../src/show/UndoHistory';

function makeProjectWithCue(): ReturnType<ShowStore['getProject']> {
  const store = new ShowStore();
  const trackId = store.getProject().tracks[0].id;
  store.addCue({ trackId, type: 'peony', colorPalette: 'gold', startTime: 1 });
  return store.getProject();
}

describe('UndoHistory (feature 012 — T002)', () => {
  it('captures structural state and undoes in LIFO order with labels', () => {
    const history = new UndoHistory();
    const project = createDefaultShowProject();
    const originalTitle = project.title;

    history.capture(project, 'ação um');
    project.title = 'Novo título';
    history.capture(project, 'ação dois');

    expect(history.size).toBe(2);
    expect(history.canUndo).toBe(true);

    const second = history.undo();
    expect(second?.label).toBe('ação dois');
    expect(second?.snapshot.title).toBe('Novo título');

    const first = history.undo();
    expect(first?.label).toBe('ação um');
    // structuredClone froze the title as it was at capture time:
    expect(first?.snapshot.title).toBe(originalTitle);

    expect(history.undo()).toBeNull();
    expect(history.canUndo).toBe(false);
  });

  it('snapshots are deep clones: later mutations do not alias entries', () => {
    const history = new UndoHistory();
    const store = new ShowStore();
    const before = store.getProject();
    const trackId = before.tracks[0].id;

    history.capture(before, 'antes de adicionar');
    store.addCue({ trackId, type: 'ring', colorPalette: 'violet', startTime: 2 });

    const entry = history.undo();
    expect(entry).not.toBeNull();
    // Snapshot must NOT see the cue added after capture.
    expect(entry!.snapshot.cues).toHaveLength(0);
    expect(store.getProject().cues).toHaveLength(1);
  });

  it('never snapshots view state (FR-009): playhead/zoom/selection stay out', () => {
    const history = new UndoHistory();
    const store = new ShowStore();
    store.updateView({ playheadSec: 7, zoomPxPerSec: 100 });

    history.capture(store.getProject(), 'captura');
    const entry = history.undo();
    expect(entry).not.toBeNull();
    const snapshotKeys = Object.keys(entry!.snapshot).sort();
    expect(snapshotKeys).toEqual([
      'audioAssets',
      'audioCues',
      'cues',
      'durationSec',
      'layers',
      'settings',
      'title',
      'tracks',
    ]);
    // View fields are absent from the snapshot type entirely.
    expect('view' in entry!.snapshot).toBe(false);
  });

  it('estimates bytes as JSON length × 2 and tracks the footprint', () => {
    const history = new UndoHistory();
    const project = makeProjectWithCue();

    history.capture(project, 'com um fogo');
    const entry = history.peek();
    expect(entry).not.toBeNull();
    expect(entry!.bytes).toBe(JSON.stringify(entry!.snapshot).length * 2);
    expect(history.trackedBytes).toBe(entry!.bytes);

    history.undo();
    expect(history.trackedBytes).toBe(0);
  });

  it('keeps at least the floor of entries even past the memory budget (FR-008)', () => {
    // Tiny budget + tiny floor so eviction logic is observable deterministically.
    const history = new UndoHistory({
      minEntries: 3,
      memoryBudgetBytes: 10, // absurdly small: every capture exceeds it
    });
    const project = makeProjectWithCue();

    for (let i = 0; i < 6; i++) {
      history.capture(project, `ação ${i}`);
    }

    // Floor wins over budget: exactly minEntries survive, newest kept.
    expect(history.size).toBe(3);
    expect(history.labels()).toEqual(['ação 3', 'ação 4', 'ação 5']);
  });

  it('evicts oldest entries only above the floor when over budget', () => {
    const history = new UndoHistory({
      minEntries: UNDO_MIN_ENTRIES,
      memoryBudgetBytes: 100, // force eviction on every capture past the floor
    });
    const project = makeProjectWithCue();

    for (let i = 0; i < UNDO_MIN_ENTRIES + 5; i++) {
      history.capture(project, `ação ${i}`);
    }

    expect(history.size).toBe(UNDO_MIN_ENTRIES);
    expect(history.labels()[0]).toBe(`ação 5`);
    expect(history.labels()[history.size - 1]).toBe(
      `ação ${UNDO_MIN_ENTRIES + 4}`
    );
  });

  it('does not evict while at or below the floor even if over budget', () => {
    const history = new UndoHistory({ minEntries: 50, memoryBudgetBytes: 1 });
    const project = makeProjectWithCue();

    for (let i = 0; i < 50; i++) {
      history.capture(project, `ação ${i}`);
    }
    expect(history.size).toBe(50);
    expect(history.trackedBytes).toBeGreaterThan(1);
  });

  it('exports the spec defaults: floor 50 and ~256 MB budget', () => {
    expect(UNDO_MIN_ENTRIES).toBe(50);
    expect(UNDO_MEMORY_BUDGET_BYTES).toBe(256 * 1024 * 1024);
    const history = new UndoHistory();
    expect(history.size).toBe(0);
    expect(history.canUndo).toBe(false);
  });

  it('clear() empties the stack (wired to loadProject/resetNew — T016)', () => {
    const history = new UndoHistory();
    const project = makeProjectWithCue();
    history.capture(project, 'a');
    history.capture(project, 'b');

    history.clear();
    expect(history.size).toBe(0);
    expect(history.canUndo).toBe(false);
    expect(history.trackedBytes).toBe(0);
    expect(history.undo()).toBeNull();
  });

  it('buildUndoRestorePatch returns structural fields only', () => {
    const history = new UndoHistory();
    const project = makeProjectWithCue();
    history.capture(project, 'captura');
    const entry = history.undo();
    expect(entry).not.toBeNull();

    const patch = buildUndoRestorePatch(entry!);
    expect(Object.keys(patch).sort()).toEqual([
      'audioAssets',
      'audioCues',
      'cues',
      'durationSec',
      'layers',
      'settings',
      'title',
      'tracks',
    ]);
    expect(patch.cues).toHaveLength(1);
    expect(patch.title).toBe(project.title);
  });

  it('undoSnapshotsDiffer detects structural drift for the dirty flag', () => {
    const history = new UndoHistory();
    const store = new ShowStore();
    history.capture(store.getProject(), 'original');
    const entry = history.undo();
    expect(entry).not.toBeNull();

    const same = structuredClone(entry!.snapshot);
    expect(undoSnapshotsDiffer(entry!.snapshot, same)).toBe(false);

    store.setTitle('Show alterado');
    const current = {
      title: store.getProject().title,
      durationSec: store.getProject().durationSec,
      settings: store.getProject().settings,
      layers: store.getProject().layers,
      tracks: store.getProject().tracks,
      cues: store.getProject().cues,
    };
    expect(undoSnapshotsDiffer(entry!.snapshot, current)).toBe(true);
  });

  it('supports undoAndPushRedo and redoAndPushUndo across multiple steps', () => {
    const history = new UndoHistory();
    const store = new ShowStore();
    const trackId = store.getProject().tracks[0].id;

    expect(history.canRedo).toBe(false);
    expect(history.redoAndPushUndo(store.getProject())).toBeNull();

    history.capture(store.getProject(), 'adicionar fogo 1');
    store.addCue({ trackId, type: 'peony', colorPalette: 'gold', startTime: 1 });
    expect(store.getProject().cues).toHaveLength(1);

    history.capture(store.getProject(), 'adicionar fogo 2');
    store.addCue({ trackId, type: 'ring', colorPalette: 'violet', startTime: 2 });
    expect(store.getProject().cues).toHaveLength(2);

    // Undo step 2
    const u2 = history.undoAndPushRedo(store.getProject());
    expect(u2?.label).toBe('adicionar fogo 2');
    store.applyStructuralPatch(buildUndoRestorePatch(u2!));
    expect(store.getProject().cues).toHaveLength(1);
    expect(history.size).toBe(1);
    expect(history.redoSize).toBe(1);
    expect(history.canRedo).toBe(true);
    expect(history.redoLabels()).toEqual(['adicionar fogo 2']);

    // Undo step 1
    const u1 = history.undoAndPushRedo(store.getProject());
    expect(u1?.label).toBe('adicionar fogo 1');
    store.applyStructuralPatch(buildUndoRestorePatch(u1!));
    expect(store.getProject().cues).toHaveLength(0);
    expect(history.size).toBe(0);
    expect(history.redoSize).toBe(2);

    // Redo step 1
    const r1 = history.redoAndPushUndo(store.getProject());
    expect(r1?.label).toBe('adicionar fogo 1');
    store.applyStructuralPatch(buildUndoRestorePatch(r1!));
    expect(store.getProject().cues).toHaveLength(1);
    expect(history.size).toBe(1);
    expect(history.redoSize).toBe(1);

    // Redo step 2
    const r2 = history.redoAndPushUndo(store.getProject());
    expect(r2?.label).toBe('adicionar fogo 2');
    store.applyStructuralPatch(buildUndoRestorePatch(r2!));
    expect(store.getProject().cues).toHaveLength(2);
    expect(history.size).toBe(2);
    expect(history.redoSize).toBe(0);
    expect(history.canRedo).toBe(false);
    expect(history.trackedRedoBytes).toBe(0);
  });

  it('clears the redo stack on a new capture() and on clear()', () => {
    const history = new UndoHistory();
    const store = new ShowStore();
    const trackId = store.getProject().tracks[0].id;

    history.capture(store.getProject(), 'ação 1');
    store.addCue({ trackId, type: 'peony', colorPalette: 'gold', startTime: 1 });

    const undone = history.undoAndPushRedo(store.getProject());
    store.applyStructuralPatch(buildUndoRestorePatch(undone!));
    expect(history.canRedo).toBe(true);

    // New mutation branches history and clears redo
    history.capture(store.getProject(), 'ação 2');
    expect(history.canRedo).toBe(false);
    expect(history.redoSize).toBe(0);
    expect(history.trackedRedoBytes).toBe(0);

    // Undo again then clear() wipes both stacks
    history.undoAndPushRedo(store.getProject());
    expect(history.canRedo).toBe(true);
    history.clear();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(history.trackedRedoBytes).toBe(0);
  });

  it('undoAndPushRedo returns null without polluting redo when undo stack is empty', () => {
    const history = new UndoHistory();
    const project = makeProjectWithCue();

    expect(history.undoAndPushRedo(project)).toBeNull();
    expect(history.redoSize).toBe(0);
    expect(history.trackedRedoBytes).toBe(0);
  });
});