import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseStoreRow {
  store_key: string;
  payload: unknown;
  updated_at: string;
}

const TABLE_NAME = 'mfm_state_store';
const DEFAULT_TIMEOUT_MS = 8000;

let cachedClient: SupabaseClient | null = null;
let cachedConfigSignature = '';

function getSupabaseUrl(): string {
  return process.env.SUPABASE_URL?.trim() ?? '';
}

function getSupabaseServiceRoleKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
}

/**
 * Returns true strictly when server-side SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
 * are both configured. Never uses VITE_-prefixed browser env vars.
 */
export function isSupabaseDurableStoreEnabled(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseServiceRoleKey());
}

function getSupabaseAdminClient(): SupabaseClient {
  const url = getSupabaseUrl();
  const serviceRoleKey = getSupabaseServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.');
  }
  const signature = `${url}::${serviceRoleKey.length}`;
  if (!cachedClient || cachedConfigSignature !== signature) {
    cachedClient = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedConfigSignature = signature;
  }
  return cachedClient;
}

function withAbortTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => PromiseLike<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Supabase request timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  return Promise.resolve(run(controller.signal)).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * Loads all persisted store rows from `public.mfm_state_store` over HTTPS.
 * Throws on network/timeout/DB error so callers never silently treat a failure as empty state.
 */
export async function loadAllStoresFromSupabase(
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Map<string, SupabaseStoreRow>> {
  const client = getSupabaseAdminClient();
  const { data, error } = await withAbortTimeout(timeoutMs, (signal) =>
    client
      .from(TABLE_NAME)
      .select('store_key, payload, updated_at')
      .abortSignal(signal)
  );

  if (error) {
    throw new Error(`Supabase load failed (${TABLE_NAME}): ${error.message}`);
  }

  const map = new Map<string, SupabaseStoreRow>();
  if (Array.isArray(data)) {
    for (const row of data) {
      if (row && typeof row.store_key === 'string' && row.store_key.trim() !== '') {
        map.set(row.store_key, {
          store_key: row.store_key,
          payload: row.payload,
          updated_at:
            typeof row.updated_at === 'string' ? row.updated_at : new Date(0).toISOString(),
        });
      }
    }
  }
  return map;
}

/**
 * Persists a single store snapshot into `public.mfm_state_store`.
 * Always throws on error so silent data loss can never occur.
 */
export async function upsertStoreToSupabase(
  storeKey: string,
  payload: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<string> {
  const cleanKey = storeKey.trim();
  if (!cleanKey) {
    throw new Error('Supabase upsert failed: store_key is required.');
  }

  const client = getSupabaseAdminClient();
  const updatedAt = new Date().toISOString();

  const { error } = await withAbortTimeout(timeoutMs, (signal) =>
    client
      .from(TABLE_NAME)
      .upsert(
        {
          store_key: cleanKey,
          payload,
          updated_at: updatedAt,
        },
        { onConflict: 'store_key' }
      )
      .abortSignal(signal)
  );

  if (error) {
    throw new Error(`Supabase upsert failed (${TABLE_NAME}/${cleanKey}): ${error.message}`);
  }

  return updatedAt;
}
