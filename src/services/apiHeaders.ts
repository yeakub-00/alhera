import { getAccessToken } from '../auth/tokenMemory';
import type { UserProfile } from '../types/auth';

export function buildApiAuthHeaders(profile: UserProfile | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-madrasa-role': profile?.role ?? '',
    'x-madrasa-actor': encodeURIComponent(profile?.fullNameBn ?? 'অ্যাডমিন'),
  };

  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}
