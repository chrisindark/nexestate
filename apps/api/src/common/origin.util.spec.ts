import { describe, expect, it } from 'vitest';
import { isOriginAllowed, resolveTrustedAppUrl } from './origin.util.js';

describe('resolveTrustedAppUrl', () => {
  const configured = 'http://localhost:3000';

  it('uses the caller origin when it is an allowed CORS origin', () => {
    expect(
      resolveTrustedAppUrl(
        'https://nexestate.example.com',
        ['https://nexestate.example.com'],
        configured,
      ),
    ).toBe('https://nexestate.example.com');
  });

  it('accepts a configured Vercel preview pattern', () => {
    expect(
      resolveTrustedAppUrl(
        'https://nexestate-git-main.vercel.app',
        ['https://nexestate-*.vercel.app'],
        configured,
      ),
    ).toBe('https://nexestate-git-main.vercel.app');
  });

  it('falls back to the configured app URL for unknown or missing origins', () => {
    expect(
      resolveTrustedAppUrl('https://evil.example.com', [], configured),
    ).toBe(configured);
    expect(resolveTrustedAppUrl(undefined, [], configured)).toBe(configured);
    expect(
      resolveTrustedAppUrl(
        'https://nexestate.example.com',
        undefined,
        configured,
      ),
    ).toBe(configured);
  });

  it('uses the first value of an array header and strips trailing slashes', () => {
    expect(
      resolveTrustedAppUrl(
        ['https://nexestate.example.com/', 'https://other.example.com'],
        ['https://nexestate.example.com/'],
        configured,
      ),
    ).toBe('https://nexestate.example.com');
  });

  it('rejects lookalike Vercel hosts', () => {
    expect(
      isOriginAllowed('https://nexestate.vercel.app.attacker.com', [
        'https://nexestate-*.vercel.app',
      ]),
    ).toBe(false);
  });
});
