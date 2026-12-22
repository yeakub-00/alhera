const ACCESS_TOKEN_STORAGE_KEY = 'mfm_access_token_v1';

function readStoredToken(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
    return raw && raw.trim() !== '' ? raw.trim() : null;
  } catch {
    return null;
  }
}

let inMemoryAccessToken: string | null = readStoredToken();

export function getAccessToken(): string | null {
  if (!inMemoryAccessToken) {
    inMemoryAccessToken = readStoredToken();
  }
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  const cleaned = token && token.trim() !== '' ? token.trim() : null;
  inMemoryAccessToken = cleaned;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (cleaned) {
        window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, cleaned);
      } else {
        window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Non-fatal in restricted/private storage contexts
  }
}

export function clearAccessToken(): void {
  setAccessToken(null);
}
