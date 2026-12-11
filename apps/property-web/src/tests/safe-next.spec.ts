import { describe, expect, it } from 'vitest';
import { getSafeNextPath } from '@/lib/safe-next';

describe('getSafeNextPath', () => {
  it('falls back for missing or non-path values', () => {
    expect(getSafeNextPath(null)).toBe('/dashboard');
    expect(getSafeNextPath(undefined)).toBe('/dashboard');
    expect(getSafeNextPath('')).toBe('/dashboard');
    expect(getSafeNextPath('dashboard')).toBe('/dashboard');
    expect(getSafeNextPath('https://evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('javascript:alert(1)')).toBe('/dashboard');
  });

  it('keeps same-origin paths with query and hash', () => {
    expect(getSafeNextPath('/dashboard')).toBe('/dashboard');
    expect(getSafeNextPath('/settings?tab=security#codes')).toBe(
      '/settings?tab=security#codes',
    );
  });

  it('uses the supplied fallback', () => {
    expect(getSafeNextPath(null, '/settings')).toBe('/settings');
    expect(getSafeNextPath('//evil.example', '/settings')).toBe('/settings');
  });

  it('rejects protocol-relative redirects', () => {
    expect(getSafeNextPath('//evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('///evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('/..//evil.example')).toBe('/dashboard');
    // WHATWG URL turns encoded dot-segments into a protocol-relative path.
    expect(getSafeNextPath('/%2e%2e//evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('/a/%2e%2e//evil.example')).toBe('/dashboard');
  });

  it('rejects backslash and stripped-control-character bypasses', () => {
    expect(getSafeNextPath('/\\evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('/\\\\evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('/\t/evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('/\n/evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('/\r/evil.example')).toBe('/dashboard');
    expect(getSafeNextPath('/\u0000evil.example')).toBe('/dashboard');
  });

  it('keeps encoded slashes inside the path', () => {
    expect(getSafeNextPath('/%2F%2Fevil.example')).toBe('/%2F%2Fevil.example');
  });
});
