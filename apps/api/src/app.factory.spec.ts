import { describe, expect, it } from 'vitest';
import { isOriginAllowed, resolveCorsCredentials } from './app.factory.js';

describe('app.factory security helpers', () => {
  it('matches exact origins and scoped Vercel preview origins without matching unrelated apps', () => {
    const allowed = [
      'https://nexestate.example.com',
      'https://nexestate-*.vercel.app',
    ];

    expect(isOriginAllowed('https://nexestate.example.com', allowed)).toBe(
      true,
    );
    expect(
      isOriginAllowed(
        'https://nexestate-git-staging-chrisindark.vercel.app',
        allowed,
      ),
    ).toBe(true);
    expect(isOriginAllowed('https://evil-app.vercel.app', allowed)).toBe(false);
    expect(
      isOriginAllowed('https://nexestate.vercel.app.attacker.com', allowed),
    ).toBe(false);
  });

  it('disables credentials when wildcard * is in CORS_ORIGINS', () => {
    expect(resolveCorsCredentials(['*'], true)).toBe(false);
    expect(resolveCorsCredentials(['http://localhost:3000'], true)).toBe(true);
    expect(resolveCorsCredentials(['http://localhost:3000'], false)).toBe(
      false,
    );
  });
});
