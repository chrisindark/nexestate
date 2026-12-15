import { Test } from '@nestjs/testing';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { AppConfigModule } from '../config/config.module.js';
import { AppConfigService } from '../config/configuration.js';
import { ImpersonationService } from '../impersonation/impersonation.service.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { PlatformAccessService } from '../platform-access/platform-access.service.js';
import { SupabaseAuthService } from './supabase-auth.service.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';

describe('SupabaseAuthService & SupabaseAuthGuard', () => {
  let jwksServer: http.Server;
  let jwksUrl = '';
  let issuer = '';
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

  beforeAll(async () => {
    const pair = await generateKeyPair('ES256');
    privateKey = pair.privateKey;
    const publicJwk = await exportJWK(pair.publicKey);
    publicJwk.kid = 'test-key-1';
    publicJwk.alg = 'ES256';
    publicJwk.use = 'sig';

    jwksServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [publicJwk] }));
    });

    await new Promise<void>((resolve) => {
      jwksServer.listen(0, '127.0.0.1', () => {
        const addr = jwksServer.address();
        if (addr && typeof addr === 'object') {
          jwksUrl = `http://127.0.0.1:${addr.port}/.well-known/jwks.json`;
          issuer = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
  });

  async function configureAuth() {
    const moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule],
      providers: [SupabaseAuthService],
    }).compile();
    const config = moduleRef.get(ConfigService) as AppConfigService;
    config.set('auth', {
      enabled: true,
      explicitlyDisabled: false,
      supabaseUrl: '',
      secretKey: undefined,
      jwksUrl,
      audience: 'authenticated',
      algorithms: ['ES256'],
      issuer,
    });
    return { moduleRef, config };
  }

  it('verifies a valid Supabase JWT and ignores user-controlled org metadata', async () => {
    const { moduleRef } = await configureAuth();
    const service = moduleRef.get(SupabaseAuthService);
    const sub = '11111111-2222-3333-4444-555555555555';
    const token = await new SignJWT({
      email: 'owner@nexestate.in',
      role: 'authenticated',
      user_metadata: {
        full_name: 'Owner User',
        organization_id: 'attacker-org',
      },
      app_metadata: { organization_id: 'real-org' },
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject(sub)
      .setAudience('authenticated')
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    const claims = await service.verifyToken(token);
    expect(claims.userId).toBe(sub);
    expect(claims.organizationId).toBe('real-org');
    expect(claims.email).toBe('owner@nexestate.in');
    expect(claims.fullName).toBe('Owner User');
    expect(claims.role).toBe('authenticated');
  });

  it('rejects a correctly signed token from a different issuer', async () => {
    const { moduleRef } = await configureAuth();
    const service = moduleRef.get(SupabaseAuthService);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject('11111111-2222-3333-4444-555555555555')
      .setAudience('authenticated')
      .setIssuer('https://other-project.supabase.co/auth/v1')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    await expect(service.verifyToken(token)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a signed token that omits the issuer claim', async () => {
    const { moduleRef } = await configureAuth();
    const service = moduleRef.get(SupabaseAuthService);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject('11111111-2222-3333-4444-555555555555')
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    await expect(service.verifyToken(token)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('fails closed when no issuer is configured', async () => {
    const { moduleRef, config } = await configureAuth();
    const auth = config.get('auth', { infer: true });
    config.set('auth', { ...auth, issuer: undefined });

    const service = moduleRef.get(SupabaseAuthService);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject('11111111-2222-3333-4444-555555555555')
      .setAudience('authenticated')
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    await expect(service.verifyToken(token)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('enforces Bearer token via SupabaseAuthGuard when enabled and allows @Public routes', async () => {
    const { config } = await configureAuth();

    const mockOrganizations = {
      ensureOwnerMember: vi.fn().mockResolvedValue(undefined),
    } as unknown as OrganizationsService;
    const mockPlatformAccess = {
      enforce: vi.fn().mockResolvedValue(undefined),
      isPlatformAdmin: vi.fn().mockResolvedValue(false),
    } as unknown as PlatformAccessService;

    const guardModule = await Test.createTestingModule({
      imports: [AppConfigModule],
      providers: [
        Reflector,
        SupabaseAuthService,
        { provide: OrganizationsService, useValue: mockOrganizations },
        { provide: PlatformAccessService, useValue: mockPlatformAccess },
        {
          provide: ImpersonationService,
          useValue: { resolveActive: vi.fn().mockResolvedValue(null) },
        },
        SupabaseAuthGuard,
      ],
    })
      .overrideProvider(AppConfigService)
      .useValue(config)
      .compile();

    const guard = guardModule.get(SupabaseAuthGuard);
    const reflector = guardModule.get(Reflector);

    const makeContext = (headers: Record<string, string>, isPublic = false) => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === 'isPublic') return isPublic;
        return false;
      });
      const req: Record<string, unknown> = { headers };
      return {
        req,
        ctx: {
          getHandler: () => ({}),
          getClass: () => ({}),
          switchToHttp: () => ({ getRequest: () => req }),
        } as never,
      };
    };

    const pub = makeContext({}, true);
    await expect(guard.canActivate(pub.ctx)).resolves.toBe(true);

    const unauth = makeContext({}, false);
    await expect(guard.canActivate(unauth.ctx)).rejects.toThrow(
      UnauthorizedException,
    );

    const sub = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const token = await new SignJWT({ email: 'tenant@nexestate.in' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject(sub)
      .setAudience('authenticated')
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    const authed = makeContext({ authorization: `Bearer ${token}` }, false);
    await expect(guard.canActivate(authed.ctx)).resolves.toBe(true);
    expect((authed.req.user as { organizationId: string }).organizationId).toBe(
      sub,
    );
  });

  it('scopes ticket-linked impersonation sessions to the ticket workspace', async () => {
    const { config } = await configureAuth();
    const resolveUserWorkspace = vi.fn().mockResolvedValue({
      organizationId: 'org-ticket',
      role: 'owner',
      isPrimaryOwner: true,
      enabledModules: ['rentals'],
      scopes: [],
    });
    const mockOrganizations = {
      resolveUserWorkspace,
    } as unknown as OrganizationsService;
    const mockPlatformAccess = {
      enforce: vi.fn().mockResolvedValue(undefined),
      isPlatformAdmin: vi.fn().mockResolvedValue(true),
    } as unknown as PlatformAccessService;
    const mockImpersonation = {
      resolveActive: vi.fn().mockResolvedValue({
        id: 'imp-ticket-1',
        actor_user_id: 'admin-1',
        subject_user_id: 'cust-1',
        subject_email: 'cust@nexestate.in',
        subject_full_name: 'Customer',
        subject_organization_id: 'org-ticket',
        support_ticket_id: 'ticket-1',
      }),
    } as unknown as ImpersonationService;

    const guardModule = await Test.createTestingModule({
      imports: [AppConfigModule],
      providers: [
        Reflector,
        SupabaseAuthService,
        { provide: OrganizationsService, useValue: mockOrganizations },
        { provide: PlatformAccessService, useValue: mockPlatformAccess },
        { provide: ImpersonationService, useValue: mockImpersonation },
        SupabaseAuthGuard,
      ],
    })
      .overrideProvider(AppConfigService)
      .useValue(config)
      .compile();

    const guard = guardModule.get(SupabaseAuthGuard);
    const reflector = guardModule.get(Reflector);
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);

    const token = await new SignJWT({ email: 'admin@nexestate.in' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject('admin-1')
      .setAudience('authenticated')
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    const makeReq = (headers: Record<string, string>) => {
      const req: Record<string, unknown> = { headers };
      return {
        req,
        ctx: {
          getHandler: () => ({}),
          getClass: () => ({}),
          switchToHttp: () => ({ getRequest: () => req }),
        } as never,
      };
    };

    // A stale/foreign x-organization-id header (e.g. the admin's stored org
    // on the profile refresh right after start) must not redirect or break
    // the session: the ticket workspace is forced server-side.
    const crossOrg = makeReq({
      authorization: `Bearer ${token}`,
      'x-impersonation-id': 'imp-ticket-1',
      'x-organization-id': 'org-other',
    });
    await expect(guard.canActivate(crossOrg.ctx)).resolves.toBe(true);
    expect(resolveUserWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({ requestedOrgId: 'org-ticket' }),
    );
    expect(crossOrg.req.user).toMatchObject({ organizationId: 'org-ticket' });

    const valid = makeReq({
      authorization: `Bearer ${token}`,
      'x-impersonation-id': 'imp-ticket-1',
    });
    await expect(guard.canActivate(valid.ctx)).resolves.toBe(true);
    expect(valid.req.user).toMatchObject({
      userId: 'cust-1',
      organizationId: 'org-ticket',
      impersonation: {
        id: 'imp-ticket-1',
        actorUserId: 'admin-1',
        subjectUserId: 'cust-1',
        supportTicketId: 'ticket-1',
      },
    });

    // If workspace resolution ever lands outside the ticket workspace
    // (e.g. fallback to another of the subject's workspaces), fail closed.
    resolveUserWorkspace.mockResolvedValueOnce({
      organizationId: 'org-other',
      role: 'owner',
      isPrimaryOwner: true,
      enabledModules: ['rentals'],
      scopes: [],
    });
    const leaked = makeReq({
      authorization: `Bearer ${token}`,
      'x-impersonation-id': 'imp-ticket-1',
    });
    const leakError = await guard
      .canActivate(leaked.ctx)
      .catch((err: unknown) => err);
    expect(leakError).toBeInstanceOf(ForbiddenException);
    expect((leakError as Error).message).toContain(
      'scoped to the support ticket workspace',
    );
  });
});
