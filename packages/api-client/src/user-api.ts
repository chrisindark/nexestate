import type { AppModuleKey, MemberRole, MemberScope, OnboardingPreset, WorkspaceMembership } from '@nexestate/types';
import { API_BASE, ApiError, apiFetch, dispatchUnauthorized } from './api';

export interface UserProfile {
  userId: string;
  organizationId: string;
  organizationName: string;
  email: string | null;
  fullName: string | null;
  role: MemberRole | null;
  isPrimaryOwner: boolean;
  enabledModules: AppModuleKey[];
  onboardingPreset: OnboardingPreset | null;
  onboardingCompleted: boolean;
  hideCostProfit?: boolean;
  scopes: MemberScope[];
  workspaces: WorkspaceMembership[];
  isPlatformAdmin: boolean;
}

export async function getUserProfile(
  token: string,
  organizationId?: string | null,
): Promise<UserProfile> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (organizationId) {
    headers['x-organization-id'] = organizationId;
  }

  const res = await apiFetch(`${API_BASE}/api/v1/user/me`, {
    headers,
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
