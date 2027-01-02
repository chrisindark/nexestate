import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('pos-web cross-app URLs', () => {
  it('falls back to localhost property URL outside production', async () => {
    vi.resetModules();
    const { getPropertyUrl } = await import('@/lib/cross-app');
    expect(getPropertyUrl('/dashboard')).toBe('http://localhost:3000/dashboard');
    expect(getPropertyUrl('businesses')).toBe('http://localhost:3000/businesses');
  });

  it('uses NEXT_PUBLIC_PROPERTY_URL and trims trailing slashes', async () => {
    vi.stubEnv('NEXT_PUBLIC_PROPERTY_URL', 'https://property.example.com/');
    vi.resetModules();
    const { getPropertyUrl } = await import('@/lib/cross-app');
    expect(getPropertyUrl('/dashboard')).toBe('https://property.example.com/dashboard');
  });

  it('returns null in production when NEXT_PUBLIC_PROPERTY_URL is unset', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_PROPERTY_URL', '');
    vi.resetModules();
    const { getPropertyUrl } = await import('@/lib/cross-app');
    expect(getPropertyUrl('/dashboard')).toBeNull();
  });

  it('falls back to localhost PMS URL outside production', async () => {
    vi.resetModules();
    const { getPmsUrl } = await import('@/lib/cross-app');
    expect(getPmsUrl('/stays')).toBe('http://localhost:3002/stays');
  });

  it('uses NEXT_PUBLIC_PMS_URL and trims trailing slashes', async () => {
    vi.stubEnv('NEXT_PUBLIC_PMS_URL', 'https://pms.example.com/');
    vi.resetModules();
    const { getPmsUrl } = await import('@/lib/cross-app');
    expect(getPmsUrl('/stays')).toBe('https://pms.example.com/stays');
  });
});
