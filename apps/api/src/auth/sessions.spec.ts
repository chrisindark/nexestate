import 'reflect-metadata';
import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REQUIRE_AUTH_KEY, SKIP_TWO_FACTOR_KEY } from './auth.decorators.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { requestContextStorage } from '../common/request-context.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import { SessionsController } from './sessions.controller.js';
import {
  SessionsService,
  hashSessionId,
  parseDeviceLabel,
} from './sessions.service.js';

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
  db?: DatabaseService,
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
    db,
  );
}

function createFakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  const db = {
    userContextQuery: vi
      .fn()
      .mockImplementation(
        async (_ctx: unknown, sql: string, params: unknown[] = []) => {
          if (sql.includes('INSERT INTO public.user_sessions')) {
            const [
              id,
              userId,
              sessionIdHash,
              sessionIdPrefix,
              sessionLabel,
              userAgent,
              ipAddress,
              issuedAt,
              expiresAt,
            ] = params as [
              string,
              string,
              string,
              string,
              string,
              string | null,
              string | null,
              string | null,
              string | null,
            ];
            const key = `${userId}:${sessionIdHash}`;
            let existing = rows.get(key);
            if (!existing) {
              existing = {
                id,
                userId,
                sessionIdHash,
                sessionIdPrefix,
                sessionLabel,
                userAgent,
                ipAddress,
                issuedAt,
                expiresAt,
                lastSeenAt: new Date('2026-12-13T10:05:00.000Z'),
                revokedAt: null,
              };
              rows.set(key, existing);
            }
            return {
              rows: [{ isRevoked: existing.revokedAt !== null }],
              rowCount: 1,
            };
          }
          if (
            sql.includes('FROM public.user_sessions') &&
            sql.includes('WHERE id = $1')
          ) {
            const [id, userId] = params as [string, string];
            const found = [...rows.values()].find(
              (r) => r.id === id && r.userId === userId && r.revokedAt === null,
            );
            return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
          }
          if (sql.includes('FROM public.user_sessions')) {
            const [userId] = params as [string];
            const list = [...rows.values()].filter(
              (r) => r.userId === userId && r.revokedAt === null,
            );
            return { rows: list, rowCount: list.length };
          }
          if (
            sql.includes('SET revoked_at = CURRENT_TIMESTAMP') &&
            sql.includes('WHERE id = $1')
          ) {
            const [id, userId] = params as [string, string];
            const found = [...rows.values()].find(
              (r) => r.id === id && r.userId === userId,
            );
            if (found) found.revokedAt = new Date();
            return { rows: [], rowCount: found ? 1 : 0 };
          }
          if (
            sql.includes('SET revoked_at = CURRENT_TIMESTAMP') &&
            sql.includes('session_id_hash != $2')
          ) {
            const [userId, keepHash] = params as [string, string];
            const revoked: Array<{ id: string }> = [];
            for (const r of rows.values()) {
              if (
                r.userId === userId &&
                r.revokedAt === null &&
                r.sessionIdHash !== keepHash
              ) {
                r.revokedAt = new Date();
                revoked.push({ id: String(r.id) });
              }
            }
            return { rows: revoked, rowCount: revoked.length };
          }
          return { rows: [], rowCount: 0 };
        },
      ),
  };
  return { db: db as unknown as DatabaseService, rows };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SessionsService & SessionsController', () => {
  it('parses friendly device labels from user-agent strings', () => {
    expect(
      parseDeviceLabel(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      ),
    ).toBe('Chrome on macOS');
    expect(
      parseDeviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari on iPhone');
    expect(parseDeviceLabel(null)).toBe('Browser / API client');
  });

  it('requires auth at controller level and rejects missing user', () => {
    expect(Reflect.getMetadata(REQUIRE_AUTH_KEY, SessionsController)).toBe(
      true,
    );

    const listHandler = Object.getOwnPropertyDescriptor(
      SessionsController.prototype,
      'list',
    )?.value as object;
    const revokeOthersHandler = Object.getOwnPropertyDescriptor(
      SessionsController.prototype,
      'revokeOthers',
    )?.value as object;
    const revokeOneHandler = Object.getOwnPropertyDescriptor(
      SessionsController.prototype,
      'revokeOne',
    )?.value as object;

    expect(Reflect.getMetadata(SKIP_TWO_FACTOR_KEY, listHandler)).toBe(true);
    expect(
      Reflect.getMetadata(SKIP_TWO_FACTOR_KEY, revokeOthersHandler),
    ).toBeUndefined();
    expect(
      Reflect.getMetadata(SKIP_TWO_FACTOR_KEY, revokeOneHandler),
    ).toBeUndefined();

    const controller = new SessionsController(createService());
    expect(() => controller.list(undefined)).toThrow(UnauthorizedException);
    expect(() => controller.revokeOthers(undefined, 'Bearer tok')).toThrow(
      UnauthorizedException,
    );
    expect(() => controller.revokeOne(undefined, { id: 's-1' })).toThrow(
      UnauthorizedException,
    );
  });

  it('lists multiple app-tracked device sessions and supports single-device revocation', async () => {
    const { db, rows } = createFakeDb();
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = createService({}, audit, db);

    const otherHash = hashSessionId('sess-other');
    rows.set(`user-1:${otherHash}`, {
      id: 'rec-other',
      userId: 'user-1',
      sessionIdHash: otherHash,
      sessionIdPrefix: 'sess-oth',
      sessionLabel: 'Safari on iPhone',
      userAgent: 'Safari iPhone',
      ipAddress: '10.0.0.2',
      issuedAt: '2026-12-13T09:00:00.000Z',
      expiresAt: '2026-12-13T12:00:00.000Z',
      lastSeenAt: new Date('2026-12-13T09:50:00.000Z'),
      revokedAt: null,
    });

    const list = await requestContextStorage.run(
      {
        correlationId: 'cid-1',
        method: 'GET',
        path: '/api/v1/auth/sessions',
        ip: '127.0.0.1',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0',
        startedAt: Date.now(),
      },
      () => service.getSessions(user),
    );

    expect(list.otherSessionsListable).toBe(true);
    expect(list.sessions).toHaveLength(2);
    expect(list.currentSession.current).toBe(true);

    // Cannot revoke current session via single-session endpoint
    await expect(
      service.revokeSession(user, list.currentSession.id!),
    ).rejects.toThrow(BadRequestException);

    // Unknown session fails with 404
    await expect(service.revokeSession(user, 'missing')).rejects.toThrow(
      NotFoundException,
    );

    // Revoking another device succeeds and blocks subsequent trackAndAssertActive calls
    const revoked = await service.revokeSession(user, 'rec-other');
    expect(revoked).toEqual({ revoked: true, sessionId: 'rec-other' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'auth',
        action: 'auth.session.revoked',
        resourceId: 'rec-other',
      }),
    );

    await expect(
      service.trackAndAssertActive({ ...user, sessionId: 'sess-other' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('tolerates missing user_sessions table during rolling deploy (42P01)', async () => {
    const missingTableDb = {
      userContextQuery: vi.fn().mockRejectedValue({ code: '42P01' }),
    } as unknown as DatabaseService;
    const service = createService({}, undefined, missingTableDb);

    await expect(service.trackAndAssertActive(user)).resolves.toBeUndefined();
    const res = await service.getSessions(user);
    expect(res.otherSessionsListable).toBe(false);
  });

  it('revokes other sessions in both Supabase Auth and app session registry', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      text: async () => '',
    });
    vi.stubGlobal('fetch', fetchMock);

    const { db, rows } = createFakeDb();
    const curHash = hashSessionId('sess-abc');
    const othHash = hashSessionId('sess-2');
    rows.set(`user-1:${curHash}`, {
      id: 'rec-cur',
      userId: 'user-1',
      sessionIdHash: curHash,
      sessionIdPrefix: 'sess-abc',
      sessionLabel: 'Chrome',
      userAgent: 'Chrome',
      ipAddress: '127.0.0.1',
      issuedAt: null,
      expiresAt: null,
      lastSeenAt: new Date(),
      revokedAt: null,
    });
    rows.set(`user-1:${othHash}`, {
      id: 'rec-2',
      userId: 'user-1',
      sessionIdHash: othHash,
      sessionIdPrefix: 'sess-2',
      sessionLabel: 'Edge',
      userAgent: 'Edge',
      ipAddress: '10.0.0.5',
      issuedAt: null,
      expiresAt: null,
      lastSeenAt: new Date(),
      revokedAt: null,
    });

    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = createService({}, audit, db);
    const res = await service.revokeOtherSessions(user, 'user-jwt-123');

    expect(res).toEqual({ revoked: true, scope: 'others', revokedCount: 1 });
    expect(rows.get(`user-1:${othHash}`)?.revokedAt).not.toBeNull();
    expect(rows.get(`user-1:${curHash}`)?.revokedAt).toBeNull();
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
