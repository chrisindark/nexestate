export const TWO_FACTOR_CHALLENGE_PATH = '/two-factor';

interface TwoFactorStatusLike {
  enabled: boolean;
  verified: boolean;
}

export function shouldRedirectToTwoFactor({
  pathname,
  twoFactor,
  hasSession,
  isSigningOut,
}: {
  pathname: string;
  twoFactor: TwoFactorStatusLike | null;
  hasSession: boolean;
  isSigningOut: boolean;
}): boolean {
  if (isSigningOut || !hasSession) return false;
  if (!twoFactor?.enabled || twoFactor.verified) return false;
  return pathname !== TWO_FACTOR_CHALLENGE_PATH;
}

export function shouldRedirectOnTwoFactorRequired({
  pathname,
  hasSession,
  isSigningOut,
}: {
  pathname: string;
  hasSession: boolean;
  isSigningOut: boolean;
}): boolean {
  if (isSigningOut || !hasSession) return false;
  return pathname !== TWO_FACTOR_CHALLENGE_PATH;
}
