import {
  AudioAsset,
  AudioCue,
  ShowLayer,
  ShowProject,
  ShowSettings,
  ShowTrack,
} from './ShowTypes';

/**
 * Structural snapshot of a show captured BEFORE a user mutation (R1/R2).
 *
 * View state (playhead, zoom, snap, selection, active layer tab) is
 * deliberately EXCLUDED — undo never rewinds the view (FR-009). Only the
 * structural fields below are cloned with `structuredClone`, so restoring a
 * snapshot can never alias live store arrays/objects.
 *
 * Audio: asset METADATA only (including `blobId`) plus audio cues are
 * captured; the parallel `blobId -> Uint8Array` byte registry lives outside
 * the project and is excluded by construction (R2), keeping snapshots cheap
 * for multi-MB music files.
 */
export interface UndoSnapshot {
  title: string;
  durationSec: number;
  settings: ShowSettings;
  layers: ShowLayer[];
  tracks: ShowTrack[];
  cues: ShowProject['cues'];
  audioAssets: AudioAsset[];
  audioCues: AudioCue[];
}

export interface UndoHistoryEntry {
  /** Short action label shown in the "Desfeito: <label>" toast (FR-007). */
  label: string;
  /** Cost estimate `JSON.stringify(snapshot).length * 2` for eviction (R2). */
  bytes: number;
  snapshot: UndoSnapshot;
}

/** Hard floor: the oldest entries are only evicted above this count (FR-008). */
export const UNDO_MIN_ENTRIES = 50;

/** Target memory budget in bytes (~256 MB); eviction only kicks in above the floor. */
export const UNDO_MEMORY_BUDGET_BYTES = 256 * 1024 * 1024;

export interface UndoHistoryOptions {
  minEntries?: number;
  memoryBudgetBytes?: number;
}

/**
 * Global undo stack for the Planner (US2): one entry per UI action, LIFO.
 *
 * Pure module — no DOM, no Three.js; safe to import from `src/mcp` tests and
 * the Vitest suite. Drags/resizes collapse into a SINGLE entry: the caller
 * captures once on the first movement after pointerdown and never again until
 * pointerup commits (T014); this class only stores what it is given.
 */
export class UndoHistory {
  private entries: UndoHistoryEntry[] = [];
  private totalBytes = 0;
  private readonly minEntries: number;
  private readonly memoryBudgetBytes: number;

  constructor(options: UndoHistoryOptions = {}) {
    this.minEntries = options.minEntries ?? UNDO_MIN_ENTRIES;
    this.memoryBudgetBytes =
      options.memoryBudgetBytes ?? UNDO_MEMORY_BUDGET_BYTES;
  }

  /** Captures the structural state of `project` under `label` (call BEFORE mutating). */
  public capture(project: ShowProject, label: string): void {
    const snapshot: UndoSnapshot = {
      title: project.title,
      durationSec: project.durationSec,
      settings: structuredClone(project.settings),
      layers: structuredClone(project.layers),
      tracks: structuredClone(project.tracks),
      cues: structuredClone(project.cues),
      // Metadata only — the blob byte registry is excluded by construction (R2).
      audioAssets: structuredClone(project.audioAssets ?? []),
      audioCues: structuredClone(project.audioCues ?? []),
    };
    const bytes = JSON.stringify(snapshot).length * 2;
    this.entries.push({ label, bytes, snapshot });
    this.totalBytes += bytes;
    this.evictOverBudget();
  }

  /** Pops and returns the most recent entry, or `null` when the stack is empty. */
  public undo(): UndoHistoryEntry | null {
    const entry = this.entries.pop() ?? null;
    if (entry) {
      this.totalBytes -= entry.bytes;
    }
    return entry;
  }

  /** Peeks the most recent entry without removing it. */
  public peek(): UndoHistoryEntry | null {
    return this.entries.length > 0 ? this.entries[this.entries.length - 1] : null;
  }

  /** Empties the stack — wired to `loadProject` (open file) and `resetNew` (T016). */
  public clear(): void {
    this.entries = [];
    this.totalBytes = 0;
  }

  public get size(): number {
    return this.entries.length;
  }

  public get canUndo(): boolean {
    return this.entries.length > 0;
  }

  /** Approximate tracked footprint in bytes (diagnostics/tests). */
  public get trackedBytes(): number {
    return this.totalBytes;
  }

  /** Labels of all entries, oldest first (diagnostics/tests). */
  public labels(): string[] {
    return this.entries.map((entry) => entry.label);
  }

  private evictOverBudget(): void {
    // Floor wins over the budget when they conflict (R2): never evict below
    // `minEntries`, even if the tracked footprint exceeds the budget.
    while (
      this.entries.length > this.minEntries &&
      this.totalBytes > this.memoryBudgetBytes
    ) {
      const oldest = this.entries.shift();
      if (!oldest) break;
      this.totalBytes -= oldest.bytes;
    }
  }
}

/**
 * Builds the structural patch to apply when undoing `entry`: the snapshot's
 * structural fields as-is. The caller (ShowStore/main.ts) merges it into the
 * CURRENT project preserving the live view state, restoring selection by id
 * only when those ids still exist in the restored cues, and marks the project
 * dirty when the restored state differs from the saved one (R2/data-model §3).
 */
export function buildUndoRestorePatch(
  entry: UndoHistoryEntry
): Pick<
  ShowProject,
  | 'title'
  | 'durationSec'
  | 'settings'
  | 'layers'
  | 'tracks'
  | 'cues'
  | 'audioAssets'
  | 'audioCues'
> {
  return {
    title: entry.snapshot.title,
    durationSec: entry.snapshot.durationSec,
    settings: entry.snapshot.settings,
    layers: entry.snapshot.layers,
    tracks: entry.snapshot.tracks,
    cues: entry.snapshot.cues,
    audioAssets: entry.snapshot.audioAssets,
    audioCues: entry.snapshot.audioCues,
  };
}

/** True when two structural snapshots differ (used for the dirty flag on undo). */
export function undoSnapshotsDiffer(a: UndoSnapshot, b: UndoSnapshot): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}