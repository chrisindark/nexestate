import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/configuration.js';
import { PlatformAdminVerifier } from './platform-admin-verifier.service.js';

const USER_ID = '11111111-2222-3333-4444-555555555555';
const EMAIL = 'owner@nexestate.in';

function setup(
  overrides: {
    production?: boolean;
    supabaseUrl?: string;
    secretKey?: string;
  } = {},
) {
  const values: Record<string, unknown> = {
    'app.isProduction': overrides.production ?? true,
    auth: {
      supabaseUrl:
        overrides.supabaseUrl === undefined
          ? 'https://project.supabase.co'
          : overrides.supabaseUrl,
      secretKey:
        overrides.secretKey === undefined
          ? 'sb_secret_test_key'
          : overrides.secretKey,
    },
  };
  const config = {
    get: vi.fn((key: string) => values[key]),
  };
  return new PlatformAdminVerifier(config as unknown as AppConfigService);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PlatformAdminVerifier', () => {
  it('accepts a matching, confirmed account', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({
          email: EMAIL,
          email_confirmed_at: '2026-01-01T00:00:00Z',
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const verifier = setup();
    await expect(verifier.isConfirmedEmail(USER_ID, EMAIL)).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledWith(
      `https://project.supabase.co/auth/v1/admin/users/${USER_ID}`,
      expect.objectContaining({
        headers: expect.objectContaining({ apikey: 'sb_secret_test_key' }),
      }),
    );
  });

  it('rejects an unconfirmed account', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ email: EMAIL, email_confirmed_at: null }),
        ),
    );

    const verifier = setup();
    await expect(verifier.isConfirmedEmail(USER_ID, EMAIL)).resolves.toBe(
      false,
    );
  });

  it('rejects when the account email no longer matches', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          email: 'attacker@example.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
        }),
      ),
    );

    const verifier = setup();
    await expect(verifier.isConfirmedEmail(USER_ID, EMAIL)).resolves.toBe(
      false,
    );
  });

  it('fails closed on an Admin API error or network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 403)));
    const forbidden = setup();
    await expect(forbidden.isConfirmedEmail(USER_ID, EMAIL)).resolves.toBe(
      false,
    );

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('boom')));
    const unreachable = setup();
    await expect(unreachable.isConfirmedEmail(USER_ID, EMAIL)).resolves.toBe(
      false,
    );
  });

  it('caches the verification result', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({
          email: EMAIL,
          email_confirmed_at: '2026-01-01T00:00:00Z',
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const verifier = setup();
    await verifier.isConfirmedEmail(USER_ID, EMAIL);
    await verifier.isConfirmedEmail(USER_ID, EMAIL.toUpperCase());

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed in production without Admin API credentials', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const verifier = setup({ production: true, secretKey: '' });
    await expect(verifier.isConfirmedEmail(USER_ID, EMAIL)).resolves.toBe(
      false,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows the local development fallback without Admin API credentials', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const verifier = setup({ production: false, secretKey: '' });
    await expect(verifier.isConfirmedEmail(USER_ID, EMAIL)).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
