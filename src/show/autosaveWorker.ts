/**
 * Feature 022 / US4 (T017): dedicated Web Worker for session autosave.
 * Runs `encodeFwFile` (.fw v11 with real audio bytes) + the IndexedDB write
 * OFF the main UI thread, keeping the leading-edge 2s-idle trigger intact.
 *
 * Protocol (data-model.md §3): main sends `write` requests carrying only the
 * NEW/changed audio blobs (incremental cache keyed by blobId) plus ids to
 * delete; the worker replies with `write-result`. `reset-audio-cache` frees
 * the previous project's blobs on load/reset.
 *
 * Never part of the MCP bundle (excluded in tsconfig.mcp.json) and never
 * imported by pure domain code — this is the only file under src/show that
 * touches Worker/IndexedDB APIs.
 */
import { encodeFwFile } from './FwFormat';
import { writeSessionCache } from '../ui/SessionCacheStore';

export type AutosaveWorkerRequest =
  | {
      type: 'write';
      requestId: number;
      revisionAtStart: number;
      schemaVersion: number;
      savedAt: string;
      project: unknown; // ShowProject shape — structured-cloned from the main thread.
      /** Only blobs new or changed since the last confirmed write. */
      upsertAudioBlobs: Array<[string, Uint8Array]>;
      /** Blob ids removed from the project. */
      deleteAudioIds: string[];
    }
  | {
      type: 'reset-audio-cache';
    };

export type AutosaveWorkerResponse = {
  type: 'write-result';
  requestId: number;
  revisionAtStart: number;
  ok: boolean;
  isQuotaError: boolean;
  errorMessage?: string;
};

// Minimal worker-scope typing (no dependency on lib.dom worker globals).
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<AutosaveWorkerRequest>) => void) | null;
  postMessage(message: AutosaveWorkerResponse): void;
};

/** Incremental blob cache: asset blobId -> bytes (survives across writes). */
const audioBlobCache = new Map<string, Uint8Array>();

function applyAudioDelta(req: Extract<AutosaveWorkerRequest, { type: 'write' }>): void {
  for (const [blobId, bytes] of req.upsertAudioBlobs) {
    audioBlobCache.set(blobId, bytes);
  }
  for (const blobId of req.deleteAudioIds) {
    audioBlobCache.delete(blobId);
  }
}

ctx.onmessage = (event: MessageEvent<AutosaveWorkerRequest>): void => {
  const msg = event.data;
  if (msg.type === 'reset-audio-cache') {
    audioBlobCache.clear();
    return;
  }
  if (msg.type !== 'write') return;
  applyAudioDelta(msg);
  const respond = (
    ok: boolean,
    isQuotaError: boolean,
    errorMessage?: string
  ): void => {
    const response: AutosaveWorkerResponse = {
      type: 'write-result',
      requestId: msg.requestId,
      revisionAtStart: msg.revisionAtStart,
      ok,
      isQuotaError,
      errorMessage,
    };
    ctx.postMessage(response);
  };
  try {
    const fw = encodeFwFile(
      msg.project as Parameters<typeof encodeFwFile>[0],
      audioBlobCache.size > 0 ? audioBlobCache : undefined
    );
    void writeSessionCache({
      schemaVersion: msg.schemaVersion,
      savedAt: msg.savedAt,
      fw,
    })
      .then(() => respond(true, false))
      .catch((err: unknown) => {
        const isQuota =
          err instanceof DOMException &&
          (err.name === 'QuotaExceededError' || err.code === 22);
        respond(false, isQuota, err instanceof Error ? err.message : String(err));
      });
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.code === 22);
    respond(false, isQuota, err instanceof Error ? err.message : String(err));
  }
};