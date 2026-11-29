import { API_BASE, ApiError, apiFetch, dispatchUnauthorized } from './api';

export interface UserProfile {
  userId: string;
  organizationId: string;
  organizationName: string;
  email: string | null;
  fullName: string | null;
  role: string | null;
}

export async function getUserProfile(token: string): Promise<UserProfile> {
  const res = await apiFetch(`${API_BASE}/api/v1/user/me`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    const rawMessage = errorBody.message || `Request failed with status ${res.status}`;
    const message = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage;
    if (res.status === 401) {
      dispatchUnauthorized(res.status);
    }
    throw new ApiError(message, res.status);
  }

  return res.json() as Promise<UserProfile>;
}
