import { getAccessToken } from '../auth/tokenMemory';
import type {
  CreateAccessUserPayload,
  UpdateAccessUserPayload,
  UpdateOwnCredentialsPayload,
  UserProfile,
} from '../types/auth';

function authHeaders(includeContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeContentType) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseAuthResponse<T>(res: Response, fallbackMsg: string): Promise<T> {
  const payload = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(payload.error ?? fallbackMsg);
  }
  return payload;
}

export async function loginWithServer(
  identifier: string,
  password: string
): Promise<{ accessToken: string; user: UserProfile }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  return parseAuthResponse<{ accessToken: string; user: UserProfile }>(
    res,
    'মোবাইল নম্বর/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।'
  );
}

export async function loginWithGoogleTokenOnServer(
  idToken: string
): Promise<{ accessToken: string; user: UserProfile }> {
  const res = await fetch('/api/auth/google-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  return parseAuthResponse<{ accessToken: string; user: UserProfile }>(
    res,
    'গুগল অ্যাকাউন্ট দিয়ে প্রবেশ করা যায়নি।'
  );
}

export async function fetchCurrentUserOnServer(
  tokenOverride?: string
): Promise<{ user: UserProfile | null; status: number }> {
  const headers = authHeaders(false);
  if (tokenOverride) {
    headers.Authorization = `Bearer ${tokenOverride}`;
  }
  const res = await fetch('/api/auth/me', {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    return { user: null, status: res.status };
  }
  const data = (await res.json().catch(() => ({}))) as { user?: UserProfile };
  return { user: data.user ?? null, status: res.status };
}

export async function logoutFromServer(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: authHeaders(false),
  }).catch(() => undefined);
}

export async function updateOwnCredentialsOnServer(
  payload: UpdateOwnCredentialsPayload
): Promise<{ user: UserProfile; accessToken?: string }> {
  const res = await fetch('/api/auth/change-credentials', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseAuthResponse<{ user: UserProfile; accessToken?: string }>(
    res,
    'অ্যাকাউন্ট তথ্য হালনাগাদ করা যায়নি।'
  );
}

export async function listAccessUsersOnServer(): Promise<UserProfile[]> {
  const res = await fetch('/api/auth/users', {
    method: 'GET',
    headers: authHeaders(false),
  });
  const data = await parseAuthResponse<{ users: UserProfile[] }>(
    res,
    'ব্যবহারকারী তালিকা লোড করা যায়নি।'
  );
  return data.users;
}

export async function createAccessUserOnServer(
  payload: CreateAccessUserPayload
): Promise<UserProfile> {
  const res = await fetch('/api/auth/users', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  const data = await parseAuthResponse<{ user: UserProfile }>(
    res,
    'নতুন এক্সেস তৈরি করা যায়নি।'
  );
  return data.user;
}

export async function updateAccessUserOnServer(
  userId: string,
  payload: UpdateAccessUserPayload
): Promise<UserProfile> {
  const res = await fetch(`/api/auth/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  const data = await parseAuthResponse<{ user: UserProfile }>(
    res,
    'ব্যবহারকারীর তথ্য হালনাগাদ করা যায়নি।'
  );
  return data.user;
}
