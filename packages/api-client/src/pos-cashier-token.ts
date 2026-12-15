import type { PosCashierSession } from '@nexestate/types';

const STORAGE_PREFIX = 'nexestate:pos:cashier-session:';

function isTokenExpired(token: string, nowMs = Date.now()): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded) as { exp?: unknown };
    return typeof payload.exp === 'number' && payload.exp * 1000 <= nowMs;
  } catch {
    return false;
  }
}

export function getPosCashierSession(
  businessId: string,
): PosCashierSession | null {
  if (typeof window === 'undefined' || !businessId) return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${businessId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PosCashierSession;
    if (!parsed?.token || isTokenExpired(parsed.token)) {
      window.localStorage.removeItem(`${STORAGE_PREFIX}${businessId}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getPosCashierToken(businessId?: string | null): string | null {
  if (!businessId) return null;
  return getPosCashierSession(businessId)?.token ?? null;
}

export function setPosCashierSession(
  businessId: string,
  session: PosCashierSession,
): void {
  if (typeof window === 'undefined' || !businessId) return;
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${businessId}`,
      JSON.stringify(session),
    );
  } catch {
    // ignore storage failures
  }
}

export function clearPosCashierSession(businessId: string): void {
  if (typeof window === 'undefined' || !businessId) return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${businessId}`);
  } catch {
    // ignore
  }
}
