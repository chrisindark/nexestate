import http from 'node:http';
import crypto from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { TwoFactorService } from '../src/two-factor/two-factor.service.js';

describe('Admin organization workspace purge (e2e)', () => {
  let app: NestFastifyApplication;
  let db: DatabaseService;
  let twoFactorGrant = '';
  let jwksServer: http.Server;
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let issuer = '';
  const adminUserId = crypto.randomUUID();
  const targetOrgId = crypto.randomUUID();
  const ownOrgId = crypto.randomUUID();
  const prevAdminUserIds = process.env.PLATFORM_ADMIN_USER_IDS;

  async function signPlatformAdminJwt(sub: string, email: string) {
    return new SignJWT({
      email,
      role: 'authenticated',
      app_metadata: { platform_admin: true },
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'e2e-purge-key' })
      .setSubject(sub)
      .setAudience('authenticated')
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
  }

  beforeAll(async () => {
    const pair = await generateKeyPair('ES256');
    privateKey = pair.privateKey;
    const publicJwk = await exportJWK(pair.publicKey);
    publicJwk.kid = 'e2e-purge-key';
    publicJwk.alg = 'ES256';
    publicJwk.use = 'sig';

    jwksServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [publicJwk] }));
    });

    const jwksUrl = await new Promise<string>((resolve) => {
      jwksServer.listen(0, '127.0.0.1', () => {
        const addr = jwksServer.address();
        if (addr && typeof addr === 'object') {
          issuer = `http://127.0.0.1:${addr.port}`;
          resolve(`http://127.0.0.1:${addr.port}/.well-known/jwks.json`);
        }
      });
    });

    process.env.SUPABASE_AUTH_ENABLED = 'true';
    process.env.SUPABASE_JWKS_URL = jwksUrl;
    process.env.SUPABASE_JWT_AUDIENCE = 'authenticated';
    process.env.PLATFORM_ADMIN_USER_IDS = adminUserId;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    db = moduleFixture.get(DatabaseService);

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.setGlobalPrefix('api');
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    await db.tenantTransaction(targetOrgId, async (client) => {
      await client.query(
        `INSERT INTO public.organizations (id, name, plan, property_plan, pos_plan, billing_exempt, created_at, updated_at)
         VALUES ($1, 'Target Workspace', 'free', 'free', 'free', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO NOTHING;`,
        [targetOrgId],
      );
      await client.query(
        `INSERT INTO public.organization_members (id, organization_id, user_id, role, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, 'owner', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT DO NOTHING;`,
        [targetOrgId, adminUserId],
      );
    });

    await db.tenantTransaction(ownOrgId, async (client) => {
      await client.query(
        `INSERT INTO public.organizations (id, name, plan, property_plan, pos_plan, billing_exempt, created_at, updated_at)
         VALUES ($1, 'Own Workspace', 'free', 'free', 'free', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO NOTHING;`,
        [ownOrgId],
      );
      await client.query(
        `INSERT INTO public.organization_members (id, organization_id, user_id, role, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, 'owner', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT DO NOTHING;`,
        [ownOrgId, adminUserId],
      );
    });

    await db.userContextQuery(
      { userId: adminUserId },
      `INSERT INTO public.user_two_factors (user_id, secret_encrypted, status, recovery_codes, failed_attempts, locked_until, last_totp_step, skipped_at, enabled_at, created_at, updated_at)
       VALUES ($1, 'encrypted-secret', 'enabled', '[]'::jsonb, 0, NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE SET status = 'enabled';`,
      [adminUserId],
    );

    twoFactorGrant = await app.get(TwoFactorService).createGrant({
      userId: adminUserId,
      organizationId: ownOrgId,
      email: 'admin@nexestate.test',
      fullName: null,
      role: 'authenticated',
    });
  });

  afterAll(async () => {
    await db.tenantTransaction(targetOrgId, async (client) => {
      await client.query(`DELETE FROM public.organizations WHERE id = $1;`, [
        targetOrgId,
      ]);
    });
    await db.tenantTransaction(ownOrgId, async (client) => {
      await client.query(`DELETE FROM public.organizations WHERE id = $1;`, [
        ownOrgId,
      ]);
    });
    await db.userContextQuery(
      { userId: adminUserId },
      `DELETE FROM public.user_two_factors WHERE user_id = $1;`,
      [adminUserId],
    );
    await app.close();
    jwksServer.close();
    if (prevAdminUserIds === undefined)
      delete process.env.PLATFORM_ADMIN_USER_IDS;
    else process.env.PLATFORM_ADMIN_USER_IDS = prevAdminUserIds;
  });

  it('rejects unauthenticated purge requests', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${targetOrgId}/purge`)
      .set('Authorization', `Bearer invalid-token`)
      .send({
        confirmOrganizationId: targetOrgId,
        reason: 'Test purge',
        totpCode: '123456',
      });
    expect(res.status).toBe(401);
  });

  it('rejects purge of own workspace', async () => {
    const token = await signPlatformAdminJwt(
      adminUserId,
      'admin@nexestate.test',
    );
    const res = await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${ownOrgId}/purge`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ownOrgId)
      .set('x-2fa-token', twoFactorGrant)
      .send({
        confirmOrganizationId: ownOrgId,
        reason: 'Test purge',
        totpCode: '123456',
      });
    expect(res.status).toBe(409);
  });

  it('rejects purge with mismatched confirm ID', async () => {
    const token = await signPlatformAdminJwt(
      adminUserId,
      'admin@nexestate.test',
    );
    const res = await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${targetOrgId}/purge`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ownOrgId)
      .set('x-2fa-token', twoFactorGrant)
      .send({
        confirmOrganizationId: 'wrong-id',
        reason: 'Test purge',
        totpCode: '123456',
      });
    expect(res.status).toBe(400);
  });

  it('rejects purge without reason', async () => {
    const token = await signPlatformAdminJwt(
      adminUserId,
      'admin@nexestate.test',
    );
    const res = await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${targetOrgId}/purge`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ownOrgId)
      .set('x-2fa-token', twoFactorGrant)
      .send({
        confirmOrganizationId: targetOrgId,
        reason: '',
        totpCode: '123456',
      });
    expect(res.status).toBe(400);
  });

  it('rejects purge without 2FA code', async () => {
    const token = await signPlatformAdminJwt(
      adminUserId,
      'admin@nexestate.test',
    );
    const res = await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${targetOrgId}/purge`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ownOrgId)
      .set('x-2fa-token', twoFactorGrant)
      .send({
        confirmOrganizationId: targetOrgId,
        reason: 'Test purge',
      });
    expect(res.status).toBe(400);
  });

  it('rejects purge for non-existent organization', async () => {
    const token = await signPlatformAdminJwt(
      adminUserId,
      'admin@nexestate.test',
    );
    const res = await request(app.getHttpServer())
      .post(
        '/api/v1/admin/organizations/00000000-0000-0000-0000-000000000000/purge',
      )
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ownOrgId)
      .set('x-2fa-token', twoFactorGrant)
      .send({
        confirmOrganizationId: '00000000-0000-0000-0000-000000000000',
        reason: 'Test purge',
        totpCode: '123456',
      });
    expect(res.status).toBe(404);
  });
});
