import { getAccessToken } from '../auth/tokenMemory';
import type { UserProfile } from '../types/auth';

export function buildApiAuthHeaders(_profile: UserProfile | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}
