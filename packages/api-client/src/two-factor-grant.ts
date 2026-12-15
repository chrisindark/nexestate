export const TWO_FACTOR_GRANT_STORAGE_KEY = 'nexestate.2fa-grant';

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

/**
 * The TOTP grant is persisted in localStorage across tabs until its JWT `exp`
 * elapses or the user signs out / disables 2FA.
 */
export function getTwoFactorGrant(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    let token = window.localStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY);
    if (!token) {
      const legacy = window.sessionStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY);
      if (legacy) {
        window.sessionStorage.removeItem(TWO_FACTOR_GRANT_STORAGE_KEY);
        if (!isTokenExpired(legacy)) {
          window.localStorage.setItem(TWO_FACTOR_GRANT_STORAGE_KEY, legacy);
          token = legacy;
        }
      }
    }
    if (!token) return null;
    if (isTokenExpired(token)) {
      window.localStorage.removeItem(TWO_FACTOR_GRANT_STORAGE_KEY);
      return null;
    }
    return token;
  } catch {
    return null;
  }
}

export function setTwoFactorGrant(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TWO_FACTOR_GRANT_STORAGE_KEY, token);
    window.sessionStorage.removeItem(TWO_FACTOR_GRANT_STORAGE_KEY);
  } catch {
    // ignore storage failures; the user can re-verify on the next request
  }
}

export function clearTwoFactorGrant(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TWO_FACTOR_GRANT_STORAGE_KEY);
    window.sessionStorage.removeItem(TWO_FACTOR_GRANT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
