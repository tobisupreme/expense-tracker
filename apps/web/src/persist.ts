import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';

/** How long a saved snapshot is trusted. Queries must live in memory at least as long (gcTime). */
export const CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/**
 * Bump when a cached response changes shape incompatibly: old snapshots are then dropped.
 * Not the build id, because a deploy would then wipe the cache a user relies on offline.
 */
export const CACHE_VERSION = '1';

let database: Promise<IDBDatabase> | undefined;

/** Opened on first use, so nothing touches IndexedDB at import time. */
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('expense-tracker', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
  });
  return database;
}

async function inStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opened = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = action(opened.transaction('kv', mode).objectStore('kv'));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

/** IndexedDB, not localStorage: it doesn't block the main thread and its quota is far larger. */
export const indexedDbStorage = {
  getItem: async (key: string) => (await inStore<string | undefined>('readonly', (store) => store.get(key))) ?? null,
  setItem: async (key: string, value: string) => {
    await inStore('readwrite', (store) => store.put(value, key));
  },
  removeItem: async (key: string) => {
    await inStore('readwrite', (store) => store.delete(key));
  },
};

export const persister = createAsyncStoragePersister({ storage: indexedDbStorage, key: 'query-cache' });
