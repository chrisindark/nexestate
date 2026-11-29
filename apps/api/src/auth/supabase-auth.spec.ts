import { Test } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { SupabaseAuthService } from './supabase-auth.service.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { DatabaseService } from '../database/database.service.js';

describe('SupabaseAuthService & SupabaseAuthGuard', () => {
  let jwksServer: http.Server;
  let jwksUrl = '';
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

  beforeAll(async () => {
    const pair = await generateKeyPair('ES256');
    privateKey = pair.privateKey;
    const publicJwk = await exportJWK(pair.publicKey);
    publicJwk.kid = 'test-key-1';
    publicJwk.alg = 'ES256';
    publicJwk.use = 'sig';

    jwksServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [publicJwk] }));
    });

    await new Promise<void>((resolve) => {
      jwksServer.listen(0, '127.0.0.1', () => {
        const addr = jwksServer.address();
        if (addr && typeof addr === 'object') {
          jwksUrl = `http://127.0.0.1:${addr.port}/.well-known/jwks.json`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    delete process.env.SUPABASE_JWKS_URL;
    delete process.env.SUPABASE_AUTH_ENABLED;
    delete process.env.SUPABASE_JWT_AUDIENCE;
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
  });

  it('verifies a valid Supabase JWT and extracts normalized claims', async () => {
    process.env.SUPABASE_JWKS_URL = jwksUrl;
    process.env.SUPABASE_AUTH_ENABLED = 'true';
    process.env.SUPABASE_JWT_AUDIENCE = 'authenticated';

    const service = new SupabaseAuthService();
    const sub = '11111111-2222-3333-4444-555555555555';
    const token = await new SignJWT({
      email: 'owner@nexestate.in',
      role: 'authenticated',
      user_metadata: { full_name: 'Owner User' },
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject(sub)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    const claims = await service.verifyToken(token);
    expect(claims.userId).toBe(sub);
    expect(claims.organizationId).toBe(sub);
    expect(claims.email).toBe('owner@nexestate.in');
    expect(claims.fullName).toBe('Owner User');
    expect(claims.role).toBe('authenticated');
  });

  it('enforces Bearer token via SupabaseAuthGuard when enabled and allows @Public routes', async () => {
    process.env.SUPABASE_JWKS_URL = jwksUrl;
    process.env.SUPABASE_AUTH_ENABLED = 'true';
    process.env.SUPABASE_JWT_AUDIENCE = 'authenticated';

    const mockDb = {
      ensureOrganizationAndOwnerMember: vi.fn().mockResolvedValue(undefined),
    } as unknown as DatabaseService;

    const moduleRef = await Test.createTestingModule({
      providers: [
        Reflector,
        SupabaseAuthService,
        { provide: DatabaseService, useValue: mockDb },
        SupabaseAuthGuard,
      ],
    }).compile();

    const guard = moduleRef.get(SupabaseAuthGuard);
    const reflector = moduleRef.get(Reflector);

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
    await expect(guard.canActivate(unauth.ctx)).rejects.toThrow(UnauthorizedException);

    const sub = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const token = await new SignJWT({ email: 'tenant@nexestate.in' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setSubject(sub)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    const authed = makeContext({ authorization: `Bearer ${token}` }, false);
    await expect(guard.canActivate(authed.ctx)).resolves.toBe(true);
    expect((authed.req.user as { organizationId: string }).organizationId).toBe(sub);
  });
});
