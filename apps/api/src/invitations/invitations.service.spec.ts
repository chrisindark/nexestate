import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import configuration, {
  type AppConfigService,
} from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { PlatformAccessService } from '../platform-access/platform-access.service.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import {
  InvitationsService,
  buildSupabaseAdminHeaders,
  isOpaqueSupabaseApiKey,
} from './invitations.service.js';

describe('Supabase secret key handling & InvitationsService', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('recognizes modern opaque sb_secret_ and sb_publishable_ keys vs legacy JWTs', () => {
    expect(isOpaqueSupabaseApiKey('sb_secret_abc123')).toBe(true);
    expect(isOpaqueSupabaseApiKey('sb_publishable_xyz789')).toBe(true);
    expect(
      isOpaqueSupabaseApiKey('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.legacy.sig'),
    ).toBe(false);
  });

  it('sends sb_secret_ keys only in apikey (omitting Authorization Bearer)', () => {
    const headers = buildSupabaseAdminHeaders('sb_secret_test_key');
    expect(headers).toEqual({
      apikey: 'sb_secret_test_key',
      'Content-Type': 'application/json',
    });
    expect(headers['Authorization']).toBeUndefined();
  });

  it('keeps Authorization Bearer alongside apikey for legacy service_role JWTs', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.legacy.sig';
    const headers = buildSupabaseAdminHeaders(jwt);
    expect(headers).toEqual({
      apikey: jwt,
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    });
  });

  it('prefers SUPABASE_SECRET_KEY over legacy SUPABASE_SERVICE_ROLE_KEY in configuration()', () => {
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_primary';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'eyJ_legacy_fallback';
    expect(configuration().auth.secretKey).toBe('sb_secret_primary');

    delete process.env.SUPABASE_SECRET_KEY;
    expect(configuration().auth.secretKey).toBe('eyJ_legacy_fallback');
  });

  function createServiceWithSecretKey(secretKey: string | undefined) {
    let insertedId = '';
    const mockDb = {
      tenantTransaction: vi.fn(
        async (
          _orgId: string,
          fn: (client: { query: ReturnType<typeof vi.fn> }) => Promise<void>,
        ) => {
          const client = {
            query: vi.fn(async (sql: string, params?: unknown[]) => {
              if (sql.includes('SELECT name FROM organizations')) {
                return { rows: [{ name: 'Acme Hospitality' }] };
              }
              if (
                sql.includes('INSERT INTO organization_invitations') &&
                Array.isArray(params)
              ) {
                insertedId = String(params[0]);
              }
              return { rows: [] };
            }),
          };
          await fn(client);
        },
      ),
      tenantQuery: vi.fn(async () => ({
        rows: [
          {
            id: insertedId,
            organizationId: 'org-1',
            organizationName: 'Acme Hospitality',
            email: 'cashier@example.com',
            invitedRole: 'staff',
            roleTemplate: 'pos_cashier',
            scopesJson: [
              {
                module: 'pos',
                scopeType: 'business',
                scopeId: 'biz-1',
                accessLevel: 'operate',
              },
            ],
            status: 'pending',
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            invitedBy: 'user-owner',
            acceptedBy: null,
            acceptedAt: null,
            createdAt: new Date().toISOString(),
          },
        ],
      })),
    } as unknown as DatabaseService;

    const mockConfig = {
      get: vi.fn((path: string) => {
        if (path === 'auth') {
          return {
            enabled: true,
            explicitlyDisabled: false,
            supabaseUrl: 'https://demo-project.supabase.co',
            secretKey,
            jwksUrl:
              'https://demo-project.supabase.co/auth/v1/.well-known/jwks.json',
            audience: 'authenticated',
            algorithms: ['ES256', 'RS256'],
            issuer: 'https://demo-project.supabase.co/auth/v1',
          };
        }
        if (path === 'app.appUrl') {
          return 'https://app.example.com';
        }
        return undefined;
      }),
    } as unknown as AppConfigService;

    const mockPlatformAccess = {
      approveInvitedUser: vi.fn().mockResolvedValue(undefined),
    } as unknown as PlatformAccessService;
    const mockQuotas = {
      lockQuotaSlot: vi.fn().mockResolvedValue(undefined),
      assertCanCreate: vi.fn().mockResolvedValue(undefined),
    } as unknown as QuotasService;
    const mockAudit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;
    return new InvitationsService(
      mockDb,
      mockConfig,
      mockPlatformAccess,
      mockQuotas,
      mockAudit,
    );
  }

  const ownerUser: AuthenticatedUser = {
    userId: 'user-owner',
    organizationId: 'org-1',
    email: 'owner@example.com',
    fullName: 'Owner',
    role: 'authenticated',
    memberRole: 'owner',
    scopes: [],
  };

  it('dispatches Supabase invite email using apikey only when secretKey is sb_secret_...', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'supabase-user-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const service = createServiceWithSecretKey('sb_secret_live_example');
    const result = await service.createInvitation('org-1', ownerUser, {
      email: 'cashier@example.com',
      roleTemplate: 'pos_cashier',
      businessIds: ['biz-1'],
      sendEmail: true,
    });

    expect(result.emailSent).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsedUrl = new URL(url);
    expect(parsedUrl.origin + parsedUrl.pathname).toBe(
      'https://demo-project.supabase.co/auth/v1/invite',
    );
    const redirectTo = parsedUrl.searchParams.get('redirect_to');
    expect(redirectTo).toContain(
      'https://app.example.com/auth/callback?next=%2Finvite%3Ftoken%3D',
    );

    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe('sb_secret_live_example');
    expect(headers.Authorization).toBeUndefined();
  });

  it('supports legacy service_role JWT with Authorization Bearer fallback', async () => {
    const legacyJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'supabase-user-2' }), {
        status: 200,
      }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const service = createServiceWithSecretKey(legacyJwt);
    const result = await service.createInvitation('org-1', ownerUser, {
      email: 'cashier@example.com',
      roleTemplate: 'pos_cashier',
      businessIds: ['biz-1'],
      sendEmail: true,
    });

    expect(result.emailSent).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe(legacyJwt);
    expect(headers.Authorization).toBe(`Bearer ${legacyJwt}`);
  });

  it('skips email cleanly with updated guidance when SUPABASE_SECRET_KEY is unset', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;

    const service = createServiceWithSecretKey(undefined);
    const result = await service.createInvitation('org-1', ownerUser, {
      email: 'cashier@example.com',
      roleTemplate: 'pos_cashier',
      businessIds: ['biz-1'],
      sendEmail: true,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.emailSent).toBe(false);
    expect(result.emailNote).toContain('SUPABASE_SECRET_KEY');
  });

  function createScopeCapturingService() {
    let capturedScopes: unknown[] = [];
    const mockDb = {
      tenantTransaction: vi.fn(
        async (
          _orgId: string,
          fn: (client: { query: ReturnType<typeof vi.fn> }) => Promise<void>,
        ) => {
          const client = {
            query: vi.fn(async (sql: string, params?: unknown[]) => {
              if (sql.includes('SELECT name FROM organizations')) {
                return { rows: [{ name: 'Acme Hospitality' }] };
              }
              if (
                sql.includes('INSERT INTO organization_invitations') &&
                Array.isArray(params)
              ) {
                capturedScopes = JSON.parse(String(params[5])) as unknown[];
              }
              return { rows: [] };
            }),
          };
          await fn(client);
        },
      ),
      tenantQuery: vi.fn(async () => ({ rows: [] })),
    } as unknown as DatabaseService;

    const mockConfig = {
      get: vi.fn((path: string) => {
        if (path === 'auth') {
          return { supabaseUrl: '', secretKey: '' };
        }
        if (path === 'app.appUrl') {
          return 'https://app.example.com';
        }
        return undefined;
      }),
    } as unknown as AppConfigService;

    const mockPlatformAccess = {
      approveInvitedUser: vi.fn().mockResolvedValue(undefined),
    } as unknown as PlatformAccessService;
    const mockQuotas = {
      lockQuotaSlot: vi.fn().mockResolvedValue(undefined),
      assertCanCreate: vi.fn().mockResolvedValue(undefined),
    } as unknown as QuotasService;
    const mockAudit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    const service = new InvitationsService(
      mockDb,
      mockConfig,
      mockPlatformAccess,
      mockQuotas,
      mockAudit,
    );
    return { service, getScopes: () => capturedScopes };
  }

  it('resolves hotel operate scopes for hotel_front_desk on business ids', async () => {
    const { service, getScopes } = createScopeCapturingService();
    await service.createInvitation('org-1', ownerUser, {
      email: 'frontdesk@example.com',
      roleTemplate: 'hotel_front_desk',
      businessIds: ['biz-1'],
      sendEmail: false,
    });

    expect(getScopes()).toEqual([
      {
        module: 'hotel',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'operate',
      },
    ]);
  });

  it('resolves hotel operate scopes for hotel_housekeeping on property ids', async () => {
    const { service, getScopes } = createScopeCapturingService();
    await service.createInvitation('org-1', ownerUser, {
      email: 'housekeeping@example.com',
      roleTemplate: 'hotel_housekeeping',
      propertyIds: ['prop-1'],
      sendEmail: false,
    });

    expect(getScopes()).toEqual([
      {
        module: 'hotel',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'operate',
      },
    ]);
  });

  it('resolves hotel operate and finance read scopes for hotel_night_auditor', async () => {
    const { service, getScopes } = createScopeCapturingService();
    await service.createInvitation('org-1', ownerUser, {
      email: 'nightaudit@example.com',
      roleTemplate: 'hotel_night_auditor',
      businessIds: ['biz-1'],
      sendEmail: false,
    });

    expect(getScopes()).toEqual([
      {
        module: 'hotel',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'operate',
      },
      {
        module: 'finance',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'read',
      },
    ]);
  });

  it('includes a hotel manage scope for business_partner on a business id', async () => {
    const { service, getScopes } = createScopeCapturingService();
    await service.createInvitation('org-1', ownerUser, {
      email: 'partner@example.com',
      roleTemplate: 'business_partner',
      businessIds: ['biz-1'],
      sendEmail: false,
    });

    expect(getScopes()).toContainEqual({
      module: 'hotel',
      scopeType: 'business',
      scopeId: 'biz-1',
      accessLevel: 'manage',
    });
  });
});
