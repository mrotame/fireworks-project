import { CacheRecord } from '../show/SessionAutosavePolicy';

/**
 * IndexedDB adapter for the session autosave cache (feature 017).
 * Single point of the app that touches storage; policy lives in
 * `src/show/SessionAutosavePolicy.ts` (pure, Gate 1 of plan.md).
 * Last-write-wins across tabs — no BroadcastChannel/lock (research D7).
 */

const DB_NAME = 'pyrolab-session';
const STORE_NAME = 'session';
const RECORD_KEY = 'current';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null; // allow retry after a transient infra error
      reject(request.error ?? new Error('indexedDB.open falhou'));
    };
  });
  return dbPromise;
}

/** Resolves `null` when the record is absent; never rejects for "ausente". */
export async function readSessionCache(): Promise<CacheRecord | null> {
  const db = await openDb();
  return new Promise<CacheRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(RECORD_KEY);
    request.onsuccess = () => resolve((request.result as CacheRecord) ?? null);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB get falhou'));
  });
}

/**
 * Atomic single-key put of the complete record. `QuotaExceededError` and any
 * infra error propagate to the caller (FR-008 toast lives there); a failed
 * write never destroys the previous record.
 */
export async function writeSessionCache(record: CacheRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record, RECORD_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB put falhou'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB abort'));
  });
}

/** Removes the record ("Começar do zero", invalid cache, confirmed "Novo"). */
export async function clearSessionCache(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(RECORD_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete falhou'));
  });
}