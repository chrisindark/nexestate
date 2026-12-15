import 'reflect-metadata';
import {
  BadGatewayException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REQUIRE_AUTH_KEY, SKIP_TWO_FACTOR_KEY } from './auth.decorators.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { requestContextStorage } from '../common/request-context.js';
import type { AppConfigService } from '../config/configuration.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  sessionId: 'sess-abc',
  issuedAt: '2026-12-13T10:00:00.000Z',
  expiresAt: '2026-12-13T11:00:00.000Z',
};

function createService(
  authOverrides: Record<string, unknown> = {},
  audit = { record: vi.fn().mockResolvedValue(undefined) },
) {
  const config = {
    get: vi.fn((key: string) => {
      if (key === 'auth') {
        return {
          supabaseUrl: 'https://proj.supabase.co',
          secretKey: 'sb_secret_test_key',
          ...authOverrides,
        };
      }
      return undefined;
    }),
  };
  return new SessionsService(
    config as unknown as AppConfigService,
    audit as unknown as AuditService,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SessionsService & SessionsController', () => {
  it('requires auth at controller level and rejects missing user', () => {
    expect(Reflect.getMetadata(REQUIRE_AUTH_KEY, SessionsController)).toBe(
      true,
    );

    // Listing own-session metadata skips the 2FA grant (works pre-verification
    // on the two-factor page); revoking others does not.
    const listHandler = Object.getOwnPropertyDescriptor(
      SessionsController.prototype,
      'list',
    )?.value as object;
    const revokeHandler = Object.getOwnPropertyDescriptor(
      SessionsController.prototype,
      'revokeOthers',
    )?.value as object;
    expect(Reflect.getMetadata(SKIP_TWO_FACTOR_KEY, listHandler)).toBe(true);
    expect(
      Reflect.getMetadata(SKIP_TWO_FACTOR_KEY, revokeHandler),
    ).toBeUndefined();

    const controller = new SessionsController(createService());
    expect(() => controller.list(undefined)).toThrow(UnauthorizedException);
    expect(() => controller.revokeOthers(undefined, 'Bearer tok')).toThrow(
      UnauthorizedException,
    );
  });

  it('returns current session metadata and documents listing limitation', () => {
    const service = createService();
    const res = requestContextStorage.run(
      {
        correlationId: 'cid-1',
        method: 'GET',
        path: '/api/v1/auth/sessions',
        ip: '127.0.0.1',
        userAgent: 'Mozilla/5.0 TestBrowser',
        startedAt: Date.now(),
      },
      () => service.getSessions(user),
    );

    expect(res.otherSessionsListable).toBe(false);
    expect(res.currentSession).toEqual({
      sessionId: 'sess-abc',
      userId: 'user-1',
      email: 'owner@example.com',
      userAgent: 'Mozilla/5.0 TestBrowser',
      ip: '127.0.0.1',
      issuedAt: '2026-12-13T10:00:00.000Z',
      expiresAt: '2026-12-13T11:00:00.000Z',
      current: true,
    });
    expect(res.sessions).toEqual([res.currentSession]);
  });

  it('revokes other sessions via Supabase logout?scope=others with admin headers and user JWT', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      text: async () => '',
    });
    vi.stubGlobal('fetch', fetchMock);

    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = createService({}, audit);
    const res = await service.revokeOtherSessions(user, 'user-jwt-123');

    expect(res).toEqual({ revoked: true, scope: 'others' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'auth',
        action: 'auth.sessions.revoked_others',
        organizationId: 'org-1',
        resourceId: 'sess-abc',
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      RequestInit & { headers: Record<string, string> },
    ];
    expect(url).toBe('https://proj.supabase.co/auth/v1/logout?scope=others');
    expect(init.method).toBe('POST');
    expect(init.headers['apikey']).toBe('sb_secret_test_key');
    expect(init.headers['Authorization']).toBe('Bearer user-jwt-123');
  });

  it('blocks revoking sessions while impersonating and surfaces provider errors', async () => {
    const service = createService();
    await expect(
      service.revokeOtherSessions(
        {
          ...user,
          impersonation: {
            id: 'imp-1',
            actorUserId: 'admin-1',
            subjectUserId: 'user-1',
          },
        },
        'jwt',
      ),
    ).rejects.toThrow(ForbiddenException);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'upstream error',
      }),
    );
    await expect(service.revokeOtherSessions(user, 'user-jwt')).rejects.toThrow(
      BadGatewayException,
    );

    const unconfigured = createService({ secretKey: undefined });
    await expect(
      unconfigured.revokeOtherSessions(user, 'user-jwt'),
    ).rejects.toThrow(ServiceUnavailableException);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    );
    await expect(service.revokeOtherSessions(user, 'user-jwt')).rejects.toThrow(
      BadGatewayException,
    );
  });
});
