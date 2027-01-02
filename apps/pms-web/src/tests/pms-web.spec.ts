import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('pms-web cross-app URLs', () => {
  it('falls back to localhost URLs outside production', async () => {
    const { getPropertyUrl, getPosUrl, getPmsUrl } = await import('../lib/cross-app');
    expect(getPropertyUrl('/dashboard')).toBe('http://localhost:3000/dashboard');
    expect(getPosUrl('/pos')).toBe('http://localhost:3001/pos');
    expect(getPmsUrl('/stays')).toBe('http://localhost:3002/stays');
  });

  it('uses configured URLs, trims slashes, and returns null in production when unset', async () => {
    vi.stubEnv('NEXT_PUBLIC_PMS_URL', 'https://pms.example.com/');
    vi.resetModules();
    expect((await import('../lib/cross-app')).getPmsUrl('settings')).toBe('https://pms.example.com/settings');
    vi.unstubAllEnvs();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_PMS_URL', '');
    vi.resetModules();
    expect((await import('../lib/cross-app')).getPmsUrl('/stays')).toBeNull();
  });
});

describe('pms-web redirects and CSP', () => {
  it('sanitizes next paths', async () => {
    const { getSafeNextPath } = await import('../lib/pms');
    expect(getSafeNextPath('/settings')).toBe('/settings');
    expect(getSafeNextPath('//evil.example')).toBe('/stays');
    expect(getSafeNextPath('https://evil.example')).toBe('/stays');
    expect(getSafeNextPath(null)).toBe('/stays');
  });

  it('builds a locked-down CSP and resolves Sentry stub DSN', async () => {
    const { buildContentSecurityPolicy, resolveSentryDsn } = await import('../lib/pms');
    const csp = buildContentSecurityPolicy({
      apiUrl: 'http://localhost:4000',
      supabaseUrl: 'https://project.supabase.co',
      sentryDsn: 'https://key@sentry.example.com/1',
      proxyApi: true,
      isDevelopment: false,
    });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://project.supabase.co');
    expect(csp).not.toContain("'unsafe-eval'");
    expect(resolveSentryDsn('https://dsn.example.com/1', 'false')).toBeUndefined();
    expect(resolveSentryDsn('https://dsn.example.com/1', 'true')).toBe('https://dsn.example.com/1');
  });
});
