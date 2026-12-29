import { describe, expect, it } from 'vitest';
import {
  shouldRedirectOnTwoFactorRequired,
  shouldRedirectToTwoFactor,
} from '@nexestate/auth';

describe('two-factor route guards', () => {
  const unverifiedEnabled = { enabled: true, verified: false };

  it('redirects an authenticated user who still needs a 2FA challenge', () => {
    expect(
      shouldRedirectToTwoFactor({
        pathname: '/dashboard',
        twoFactor: unverifiedEnabled,
        hasSession: true,
        isSigningOut: false,
      }),
    ).toBe(true);
  });

  it('never redirects during sign-out or without an authenticated session', () => {
    expect(
      shouldRedirectToTwoFactor({
        pathname: '/settings',
        twoFactor: unverifiedEnabled,
        hasSession: true,
        isSigningOut: true,
      }),
    ).toBe(false);
    expect(
      shouldRedirectToTwoFactor({
        pathname: '/',
        twoFactor: unverifiedEnabled,
        hasSession: false,
        isSigningOut: false,
      }),
    ).toBe(false);
  });

  it('ignores verified, disabled, and already-on-challenge states', () => {
    expect(
      shouldRedirectToTwoFactor({
        pathname: '/dashboard',
        twoFactor: { enabled: true, verified: true },
        hasSession: true,
        isSigningOut: false,
      }),
    ).toBe(false);
    expect(
      shouldRedirectToTwoFactor({
        pathname: '/dashboard',
        twoFactor: { enabled: false, verified: false },
        hasSession: true,
        isSigningOut: false,
      }),
    ).toBe(false);
    expect(
      shouldRedirectToTwoFactor({
        pathname: '/two-factor',
        twoFactor: unverifiedEnabled,
        hasSession: true,
        isSigningOut: false,
      }),
    ).toBe(false);
  });

  it('ignores two-factor:required events raised while signing out or signed out', () => {
    expect(
      shouldRedirectOnTwoFactorRequired({
        pathname: '/settings',
        hasSession: true,
        isSigningOut: true,
      }),
    ).toBe(false);
    expect(
      shouldRedirectOnTwoFactorRequired({
        pathname: '/',
        hasSession: false,
        isSigningOut: false,
      }),
    ).toBe(false);
    expect(
      shouldRedirectOnTwoFactorRequired({
        pathname: '/two-factor',
        hasSession: true,
        isSigningOut: false,
      }),
    ).toBe(false);
    expect(
      shouldRedirectOnTwoFactorRequired({
        pathname: '/dashboard',
        hasSession: true,
        isSigningOut: false,
      }),
    ).toBe(true);
  });
});
