const GRANT_KEY = 'nexestate.2fa-grant';

/** The TOTP grant is session-scoped: closing the browser tab ends it. */
export function getTwoFactorGrant(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(GRANT_KEY);
  } catch {
    return null;
  }
}

export function setTwoFactorGrant(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(GRANT_KEY, token);
  } catch {
    // ignore storage failures; the user can re-verify on the next request
  }
}

export function clearTwoFactorGrant(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(GRANT_KEY);
  } catch {
    // ignore
  }
}
