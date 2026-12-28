import { ShowProject } from './ShowTypes';
import { createDefaultShowProject } from './ShowStore';

/**
 * Pure decision policy for the session autosave feature (017).
 * NO DOM / IndexedDB here — storage lives in `src/ui/SessionCacheStore.ts`.
 * Gate 1 of plan.md: everything testable without a browser.
 */

/** Current cache record schema version; unknown versions invalidate the cache (FR-007). */
export const CACHE_SCHEMA_VERSION = 1;

/** Single persisted session record (IndexedDB `pyrolab-session`/`session`, key "current"). */
export interface CacheRecord {
  /** Must equal {@link CACHE_SCHEMA_VERSION}; anything else ⇒ invalid cache. */
  schemaVersion: number;
  /** ISO 8601 UTC timestamp of the last authorial change persisted. */
  savedAt: string;
  /** `.fw` v9 payload produced by `encodeFwFile(project, audioBlobs)`. */
  fw: ArrayBuffer;
}

/** In-memory autosave bookkeeping owned by the wiring in `src/main.ts`. */
export interface SessionAutosaveState {
  /** True once an authorial revision advanced and a write is still owed. */
  pendingSave: boolean;
  /** Last authorial revision observed by the scheduler; realigned on load/reset. */
  lastSeenAuthorialRevision: number;
  /** True between boot with a valid non-empty cache and the explicit user choice. */
  offerPending: boolean;
  /** Guarantees a single quota-exceeded toast per session (FR-008). */
  quotaWarned: boolean;
}

export function createSessionAutosaveState(
  initialRevision = 0
): SessionAutosaveState {
  return {
    pendingSave: false,
    lastSeenAuthorialRevision: initialRevision,
    offerPending: false,
    quotaWarned: false,
  };
}

/**
 * Authorial-change gate (research D3): a save is owed only when the store's
 * monotonic `authorialRevision` advanced past the last seen one. Purely visual
 * emits (`updateView()` with markDirty=false, `toggleLayerCollapsed()`) never
 * advance the revision, so they can never schedule a write — even while
 * `dirty === true`. `markSaved()` clearing `dirty` does NOT clear this state.
 */
export function hasAuthorialChange(
  nextRevision: number,
  lastSeenRevision: number
): boolean {
  return nextRevision > lastSeenRevision;
}

/**
 * Observes a fresh `ShowStore.getAuthorialRevision()` value. When it advanced,
 * marks `pendingSave` and realigns the baseline (caller resets its debounce).
 * Returns true only on an actual authorial change.
 */
export function observeRevision(
  state: SessionAutosaveState,
  nextRevision: number
): boolean {
  if (!hasAuthorialChange(nextRevision, state.lastSeenAuthorialRevision)) {
    return false;
  }
  state.lastSeenAuthorialRevision = nextRevision;
  state.pendingSave = true;
  return true;
}

/** Clears the owed-write flag after a SUCCESSFUL `write()` (or after reset/load). */
export function markWritten(state: SessionAutosaveState): void {
  state.pendingSave = false;
}

/**
 * `resetNew()` / `loadProject()` cancel any pending write and realign the
 * baseline with the store's current revision (research D3/D5).
 */
export function realignAfterProjectReplace(
  state: SessionAutosaveState,
  currentRevision: number
): void {
  state.pendingSave = false;
  state.lastSeenAuthorialRevision = currentRevision;
}

/** Single quota toast per session: returns true only on the first call. */
export function markQuotaWarned(state: SessionAutosaveState): boolean {
  if (state.quotaWarned) return false;
  state.quotaWarned = true;
  return true;
}

// ---------------------------------------------------------------------------
// Boot offer decision (contracts/restore-offer-ui.md, research D5/D6)
// ---------------------------------------------------------------------------

export function isValidCacheRecord(
  record: CacheRecord | null
): record is CacheRecord {
  return record !== null && record.schemaVersion === CACHE_SCHEMA_VERSION;
}

/**
 * Authorial-content check used by the boot offer (FR-003/FR-004): true when
 * ANY authorial field differs from the default project — layers, tracks, cues,
 * audio stash, audio blocks, title, duration and settings. Explicitly IGNORES
 * `createdAt`, `updatedAt`, `view` and `layer.collapsed` (transient UI state,
 * clarification Q2=A / data-model.md §Validações).
 */
export function isProjectNonEmpty(project: ShowProject): boolean {
  return (
    JSON.stringify(normalizeAuthorial(project)) !==
    JSON.stringify(normalizeAuthorial(createDefaultShowProject('1970-01-01T00:00:00.000Z')))
  );
}

/** Boot offer gate: valid record + decodable payload (caller decoded) + non-empty content. */
export function shouldOfferRestore(
  record: CacheRecord | null,
  decodedProject: ShowProject | null
): boolean {
  return (
    isValidCacheRecord(record) &&
    decodedProject !== null &&
    isProjectNonEmpty(decodedProject)
  );
}

/**
 * Canonical authorial fingerprint: strips `createdAt`, `updatedAt`, `view` and
 * each layer's `collapsed`. Key order is stable because every object literal
 * below is written in a fixed order.
 */
function normalizeAuthorial(project: ShowProject): unknown {
  return {
    title: project.title,
    durationSec: project.durationSec,
    settings: {
      waterEnabled: project.settings.waterEnabled,
      loopShow: project.settings.loopShow,
      muted: project.settings.muted,
      scenario: project.settings.scenario,
      ...(project.settings.camera !== undefined
        ? {
            camera: {
              x: project.settings.camera.x,
              y: project.settings.camera.y,
              z: project.settings.camera.z,
              yawDeg: project.settings.camera.yawDeg,
              pitchDeg: project.settings.camera.pitchDeg,
            },
          }
        : {}),
      ...(project.settings.launchDepthCm !== undefined
        ? { launchDepthCm: project.settings.launchDepthCm }
        : {}),
      ...(project.settings.burstDepthCm !== undefined
        ? { burstDepthCm: project.settings.burstDepthCm }
        : {}),
      ...(typeof project.settings.hideAscentVisuals === 'boolean'
        ? { hideAscentVisuals: project.settings.hideAscentVisuals }
        : {}),
      ...(typeof project.settings.muteLaunchAudio === 'boolean'
        ? { muteLaunchAudio: project.settings.muteLaunchAudio }
        : {}),
      ...(typeof project.settings.muteBurstAudio === 'boolean'
        ? { muteBurstAudio: project.settings.muteBurstAudio }
        : {}),
      // Feature 021: authorial master volume — differs from the default project.
      ...(project.settings.volumePct !== undefined
        ? { volumePct: project.settings.volumePct }
        : {}),
      ...(project.settings.showOffsetSec !== undefined &&
      project.settings.showOffsetSec !== 0
        ? { showOffsetSec: project.settings.showOffsetSec }
        : {}),
    },
    layers: project.layers.map((l) => ({
      id: l.id,
      name: l.name,
      kind: l.kind ?? 'fireworks',
      visible: l.visible,
      ...(l.launchDepthCm !== undefined ? { launchDepthCm: l.launchDepthCm } : {}),
      ...(l.burstDepthCm !== undefined ? { burstDepthCm: l.burstDepthCm } : {}),
    })),
    tracks: project.tracks.map((t) => ({
      id: t.id,
      layerId: t.layerId,
      name: t.name,
    })),
    cues: project.cues.map((c) => ({
      id: c.id,
      trackId: c.trackId,
      type: c.type,
      colorPalette: c.colorPalette,
      ...(c.customColorHex !== undefined ? { customColorHex: c.customColorHex } : {}),
      seed: c.seed,
      startTime: c.startTime,
      x: c.x,
      y: c.y,
      ...(c.customAscentSec !== undefined ? { customAscentSec: c.customAscentSec } : {}),
      ...(c.customAfterglowSec !== undefined
        ? { customAfterglowSec: c.customAfterglowSec }
        : {}),
      ...(c.launchX !== undefined ? { launchX: c.launchX } : {}),
      ...(c.launchAngleDeg !== undefined ? { launchAngleDeg: c.launchAngleDeg } : {}),
      ...(c.swayIntensity !== undefined ? { swayIntensity: c.swayIntensity } : {}),
      ...(c.explosionScalePct !== undefined
        ? { explosionScalePct: c.explosionScalePct }
        : {}),
    })),
    audioAssets: (project.audioAssets ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      format: a.format,
      durationSec: a.durationSec,
      blobId: a.blobId,
    })),
    audioCues: (project.audioCues ?? []).map((c) => ({
      id: c.id,
      trackId: c.trackId,
      assetId: c.assetId,
      startTime: c.startTime,
      trimStartSec: c.trimStartSec,
      trimEndSec: c.trimEndSec,
    })),
  };
}