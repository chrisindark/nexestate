import { describe, expect, it } from 'vitest';
import { sanitizeLogPath } from './log-sanitizer.js';

describe('sanitizeLogPath', () => {
  it('returns a root path for missing input', () => {
    expect(sanitizeLogPath(undefined)).toBe('/');
    expect(sanitizeLogPath(null)).toBe('/');
    expect(sanitizeLogPath('')).toBe('/');
  });

  it('leaves paths without a query string untouched', () => {
    expect(sanitizeLogPath('/api/v1/properties')).toBe('/api/v1/properties');
  });

  it('redacts sensitive top-level query parameters', () => {
    expect(sanitizeLogPath('/api/v1/properties?token=secret123&page=1')).toBe(
      '/api/v1/properties?token=%5BREDACTED%5D&page=1',
    );
    expect(sanitizeLogPath('/api/v1/auth?code=abc&password=pw&key=k')).toBe(
      '/api/v1/auth?code=%5BREDACTED%5D&password=%5BREDACTED%5D&key=%5BREDACTED%5D',
    );
    expect(sanitizeLogPath('?token=secret123')).toBe('?token=%5BREDACTED%5D');
  });

  it('redacts tokens nested inside redirect parameters', () => {
    expect(sanitizeLogPath('/invite?next=%2Finvite%3Ftoken%3Dsecret123')).toBe(
      '/invite?next=%2Finvite%3Ftoken%3D%255BREDACTED%255D',
    );

    expect(
      sanitizeLogPath(
        'https://app.example.com/x?next=https%3A%2F%2Fapp.example.com%2Finvite%3Ftoken%3Dabc',
      ),
    ).toBe(
      'https://app.example.com/x?next=https%3A%2F%2Fapp.example.com%2Finvite%3Ftoken%3D%255BREDACTED%255D',
    );
  });

  it('keeps non-sensitive nested values readable', () => {
    expect(sanitizeLogPath('/login?next=%2Fdashboard%3Ftab%3Dsecurity')).toBe(
      '/login?next=%2Fdashboard%3Ftab%3Dsecurity',
    );
  });

  it('stops after a bounded nesting depth', () => {
    const deeplyNested =
      '/a?next=' +
      encodeURIComponent(
        '/b?next=' +
          encodeURIComponent('/c?next=' + encodeURIComponent('/d?token=deep')),
      );

    expect(sanitizeLogPath(deeplyNested)).not.toContain('deep');
  });
});
