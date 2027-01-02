import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('property-web cross-app URLs', () => {
  it('falls back to localhost POS URL outside production', async () => {
    vi.resetModules();
    const { getPosUrl } = await import('@/lib/cross-app');
    expect(getPosUrl('/pos')).toBe('http://localhost:3001/pos');
    expect(getPosUrl('pos/123')).toBe('http://localhost:3001/pos/123');
  });

  it('uses NEXT_PUBLIC_POS_URL and trims trailing slashes', async () => {
    vi.stubEnv('NEXT_PUBLIC_POS_URL', 'https://pos.example.com/');
    vi.resetModules();
    const { getPosUrl } = await import('@/lib/cross-app');
    expect(getPosUrl('/pos')).toBe('https://pos.example.com/pos');
  });

  it('returns null in production when NEXT_PUBLIC_POS_URL is unset', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_POS_URL', '');
    vi.resetModules();
    const { getPosUrl } = await import('@/lib/cross-app');
    expect(getPosUrl('/pos')).toBeNull();
  });

  it('falls back to localhost PMS URL outside production', async () => {
    vi.resetModules();
    const { getPmsUrl } = await import('@/lib/cross-app');
    expect(getPmsUrl('/stays')).toBe('http://localhost:3002/stays');
    expect(getPmsUrl('/lodge')).toBe('http://localhost:3002/lodge');
    expect(getPmsUrl('dormitory')).toBe('http://localhost:3002/dormitory');
  });

  it('uses NEXT_PUBLIC_PMS_URL and trims trailing slashes', async () => {
    vi.stubEnv('NEXT_PUBLIC_PMS_URL', 'https://pms.example.com/');
    vi.resetModules();
    const { getPmsUrl } = await import('@/lib/cross-app');
    expect(getPmsUrl('/stays')).toBe('https://pms.example.com/stays');
    expect(getPmsUrl('/lodge')).toBe('https://pms.example.com/lodge');
    expect(getPmsUrl('/dormitory')).toBe('https://pms.example.com/dormitory');
  });

  it('returns null PMS URL in production when NEXT_PUBLIC_PMS_URL is unset', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_PMS_URL', '');
    vi.resetModules();
    const { getPmsUrl } = await import('@/lib/cross-app');
    expect(getPmsUrl('/lodge')).toBeNull();
    expect(getPmsUrl('/dormitory')).toBeNull();
  });
});
