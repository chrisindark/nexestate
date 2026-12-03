import { API_BASE, apiFetch, handleResponse } from './api';

export interface TwoFactorStatus {
  enabled: boolean;
  pending: boolean;
  skipped: boolean;
  verified: boolean;
  enabledAt: string | null;
}

export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

export interface TwoFactorConfirmResult {
  enabled: true;
  recoveryCodes: string[];
  token: string;
}

export interface TwoFactorChallengeResult {
  token: string;
}

const path = (suffix: string) => `${API_BASE}/api/v1/auth/totp/${suffix}`;

export async function getTwoFactorStatus(): Promise<TwoFactorStatus> {
  return handleResponse(
    await apiFetch(path('status'), { cache: 'no-store' }),
  );
}

export async function setupTwoFactor(): Promise<TwoFactorSetup> {
  return handleResponse(
    await apiFetch(path('setup'), { method: 'POST' }),
  );
}

export async function confirmTwoFactor(
  code: string,
): Promise<TwoFactorConfirmResult> {
  return handleResponse(
    await apiFetch(path('confirm'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }),
  );
}

export async function verifyTwoFactorChallenge(payload: {
  code?: string;
  recoveryCode?: string;
}): Promise<TwoFactorChallengeResult> {
  return handleResponse(
    await apiFetch(path('verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
}

export async function skipTwoFactor(): Promise<void> {
  await handleResponse(await apiFetch(path('skip'), { method: 'POST' }));
}

export async function disableTwoFactor(code: string): Promise<void> {
  await handleResponse(
    await apiFetch(path('disable'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }),
  );
}
