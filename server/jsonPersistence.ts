import fs from 'node:fs';
import path from 'node:path';
import {
  isSupabaseDurableStoreEnabled,
  loadAllStoresFromSupabase,
  upsertStoreToSupabase,
} from './supabaseDurableStore.ts';
import {
  getSyncDataDir,
  isSyncFolderStoreEnabled,
  readSyncFolderStore,
  startSyncFolderWatcher,
  writeSyncFolderStore,
} from './syncFolderStore.ts';

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'mfm-data')
  : path.resolve(process.cwd(), 'server', '.data');

export const isEphemeralServerlessStorage =
  Boolean(process.env.VERCEL) && !isSupabaseDurableStoreEnabled() && !isSyncFolderStoreEnabled();

const STORE_RELOAD_ORDER = [
  'auth-store.json',
  'fee-store.json',
  'students-store.json',
  'invoice-store.json',
  'payment-store.json',
  'receipt-store.json',
  'expenses-store.json',
  'waiver-store.json',
] as const;

const memoryStoreCache = new Map<string, unknown>();
const storeUpdatedAtCache = new Map<string, string>();
const dirtyStorePayloads = new Map<string, unknown>();
const reloaderRegistry = new Map<string, () => void>();

let hasHydratedOnce = false;
let needsForceReload = false;
let storageModeLogged = false;

export function logStorageModeOnce(): void {
  if (storageModeLogged) return;
  storageModeLogged = true;

  if (isSyncFolderStoreEnabled()) {
    console.info(`[mfm-storage] Offline Syncthing record-per-file store enabled: ${getSyncDataDir()}`);
  } else if (isSupabaseDurableStoreEnabled()) {
    console.info('[mfm-storage] Durable Supabase store enabled (mfm_state_store)');
  } else if (process.env.VERCEL) {
    console.warn(
      '[mfm-storage] Running on ephemeral /tmp storage in serverless mode because SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.'
    );
  }
}

export function reloadAllRegisteredStoresFromSyncFolder(): void {
  if (!isSyncFolderStoreEnabled()) return;
  for (const key of STORE_RELOAD_ORDER) {
    const fresh = readSyncFolderStore<unknown>(key);
    if (fresh !== null) {
      memoryStoreCache.set(key, fresh);
    } else {
      memoryStoreCache.delete(key);
    }
  }
  const allKeys = new Set<string>(reloaderRegistry.keys());
  runReloadersForKeys(allKeys);
}

export function initSyncFolderWatching(): void {
  if (!isSyncFolderStoreEnabled()) return;
  startSyncFolderWatcher(() => {
    try {
      reloadAllRegisteredStoresFromSyncFolder();
    } catch (err) {
      console.error('[mfm-sync] External folder reload failed:', err);
    }
  });
}

export function registerStoreReloader(storeKey: string, reloader: () => void): void {
  reloaderRegistry.set(storeKey, reloader);
}

export function hasDirtyJsonStores(): boolean {
  return dirtyStorePayloads.size > 0;
}

export function clearDirtyJsonStores(): void {
  dirtyStorePayloads.clear();
}

function runReloadersForKeys(keys: ReadonlySet<string>): void {
  if (keys.size === 0) return;

  const invoked = new Set<string>();
  for (const orderedKey of STORE_RELOAD_ORDER) {
    if (keys.has(orderedKey)) {
      const fn = reloaderRegistry.get(orderedKey);
      if (fn) {
        fn();
        invoked.add(orderedKey);
      }
    }
  }

  for (const key of keys) {
    if (invoked.has(key)) continue;
    const fn = reloaderRegistry.get(key);
    if (fn) fn();
  }
}

/**
 * Reads a store snapshot.
 * - Prefers the hydrated in-memory cache populated from Supabase `mfm_state_store`.
 * - When Supabase durable mode is enabled, skips ephemeral `/tmp` reads before hydration.
 * - When Supabase env vars are missing, falls back cleanly to local disk JSON files.
 */
export function readJsonStore<T>(filename: string): T | null {
  logStorageModeOnce();

  if (isSyncFolderStoreEnabled()) {
    if (memoryStoreCache.has(filename)) {
      const cached = memoryStoreCache.get(filename);
      return cached === undefined ? null : (cached as T);
    }
    const syncLoaded = readSyncFolderStore<T>(filename);
    if (syncLoaded !== null) {
      memoryStoreCache.set(filename, syncLoaded);
    }
    return syncLoaded;
  }

  if (memoryStoreCache.has(filename)) {
    const cached = memoryStoreCache.get(filename);
    return cached === undefined ? null : (cached as T);
  }

  if (isSupabaseDurableStoreEnabled()) {
    return null;
  }

  try {
    const filePath = path.join(DATA_DIR, filename);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw) as T;
    memoryStoreCache.set(filename, parsed);
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Writes a store snapshot into the in-memory cache and marks it dirty so the
 * enclosing mutating HTTP request awaits `flushDirtyJsonStores()` before replying.
 * Falls back to atomic local disk persistence when Supabase is not configured.
 */
export function writeJsonStore<T>(filename: string, payload: T): void {
  logStorageModeOnce();

  // Deep snapshot via JSON round-trip avoids aliasing mutations after persist()
  const snapshot = JSON.parse(JSON.stringify(payload)) as T;
  memoryStoreCache.set(filename, snapshot);
  dirtyStorePayloads.set(filename, snapshot);

  if (isSyncFolderStoreEnabled()) {
    writeSyncFolderStore(filename, snapshot);
    dirtyStorePayloads.delete(filename);
    return;
  }

  if (isSupabaseDurableStoreEnabled()) {
    return;
  }

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const filePath = path.join(DATA_DIR, filename);
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal in read-only local environments; memory remains active
  }
}

/**
 * Checks Supabase `mfm_state_store` and refreshes any singleton backend engines
 * whose remote `updated_at` timestamp changed (or on cold start / post-error recovery).
 */
export async function hydrateAllJsonStores(force = false): Promise<Set<string>> {
  logStorageModeOnce();

  if (isSyncFolderStoreEnabled() || !isSupabaseDurableStoreEnabled()) {
    return new Set();
  }

  const remoteRows = await loadAllStoresFromSupabase();
  const changedKeys = new Set<string>();
  const shouldForce = force || needsForceReload || !hasHydratedOnce;

  for (const [storeKey, row] of remoteRows.entries()) {
    if (dirtyStorePayloads.has(storeKey) && !shouldForce) {
      continue;
    }
    const prevUpdatedAt = storeUpdatedAtCache.get(storeKey);
    if (shouldForce || prevUpdatedAt !== row.updated_at) {
      memoryStoreCache.set(storeKey, row.payload);
      storeUpdatedAtCache.set(storeKey, row.updated_at);
      changedKeys.add(storeKey);
    }
  }

  // If a previously cached key was removed remotely, clear it during forced refresh
  if (shouldForce) {
    for (const cachedKey of Array.from(memoryStoreCache.keys())) {
      if (!remoteRows.has(cachedKey) && !dirtyStorePayloads.has(cachedKey)) {
        memoryStoreCache.delete(cachedKey);
        storeUpdatedAtCache.delete(cachedKey);
        changedKeys.add(cachedKey);
      }
    }
  }

  hasHydratedOnce = true;
  needsForceReload = false;

  if (shouldForce) {
    // Ensure every registered engine reloads cleanly on cold start / recovery even if table is empty
    const allKeys = new Set<string>(changedKeys);
    for (const registeredKey of reloaderRegistry.keys()) {
      allKeys.add(registeredKey);
    }
    runReloadersForKeys(allKeys);
    return allKeys;
  }

  runReloadersForKeys(changedKeys);
  return changedKeys;
}

/**
 * Awaits durable upsert of all dirty stores into Supabase `mfm_state_store`.
 * Throws on any failure and marks stores for forced reload on the next request so
 * phantom unsaved in-memory state can never persist after a failed write.
 */
export async function flushDirtyJsonStores(): Promise<void> {
  if (isSyncFolderStoreEnabled() || !isSupabaseDurableStoreEnabled()) {
    dirtyStorePayloads.clear();
    return;
  }

  if (dirtyStorePayloads.size === 0) {
    return;
  }

  const pendingEntries = Array.from(dirtyStorePayloads.entries());

  try {
    const results = await Promise.all(
      pendingEntries.map(async ([storeKey, payload]) => {
        const updatedAt = await upsertStoreToSupabase(storeKey, payload);
        return { storeKey, payload, updatedAt };
      })
    );

    for (const { storeKey, payload, updatedAt } of results) {
      storeUpdatedAtCache.set(storeKey, updatedAt);
      if (dirtyStorePayloads.get(storeKey) === payload) {
        dirtyStorePayloads.delete(storeKey);
      }
    }
  } catch (err) {
    // Do not leave unpersisted state looking committed on this container
    for (const [storeKey] of pendingEntries) {
      dirtyStorePayloads.delete(storeKey);
      storeUpdatedAtCache.delete(storeKey);
      memoryStoreCache.delete(storeKey);
    }
    needsForceReload = true;
    throw err;
  }
}

export { isSupabaseDurableStoreEnabled };
