import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import http from 'node:http';
import crypto from 'node:crypto';
import request from 'supertest';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import {
  ACCOUNT_PENDING_APPROVAL,
  ACCOUNT_REVOKED,
} from '../src/platform-access/platform-access.constants.js';

describe('Account approval gate (e2e)', () => {
  let app: NestFastifyApplication;
  let jwksServer: http.Server;
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let issuer = '';

  const adminId = crypto.randomUUID();
  const newUserId = crypto.randomUUID();
  const prev = {
    auth: process.env.SUPABASE_AUTH_ENABLED,
    jwks: process.env.SUPABASE_JWKS_URL,
    audience: process.env.SUPABASE_JWT_AUDIENCE,
    mode: process.env.SIGNUP_GATE_MODE,
    admins: process.env.PLATFORM_ADMIN_USER_IDS,
  };

  async function signJwt(sub: string, email: string) {
    return new SignJWT({ email, role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'approval-key' })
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
    const jwk = await exportJWK(pair.publicKey);
    Object.assign(jwk, { kid: 'approval-key', alg: 'ES256', use: 'sig' });

    jwksServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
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
    process.env.SIGNUP_GATE_MODE = 'approval_required';
    process.env.PLATFORM_ADMIN_USER_IDS = adminId;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    try {
      const db = app.get(DatabaseService);
      await db.tenantQuery(
        newUserId,
        'DELETE FROM organizations WHERE id = $1',
        [newUserId],
      );
    } catch {
      // ignore cleanup error
    }
    await app.close();
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));

    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('keeps a new owner pending with no organization until a superadmin accepts', async () => {
    const token = await signJwt(newUserId, 'new-owner@example.com');

    const pending = await request(app.getHttpServer())
      .get('/api/v1/user/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(pending.body.message).toBe(ACCOUNT_PENDING_APPROVAL);

    const db = app.get(DatabaseService);
    const orgRes = await db.tenantQuery(
      newUserId,
      'SELECT id FROM organizations WHERE id = $1',
      [newUserId],
    );
    expect(orgRes.rows).toHaveLength(0);

    const approvalRes = await db.userContextQuery(
      { userId: newUserId },
      'SELECT status FROM public.account_approvals WHERE user_id = $1',
      [newUserId],
    );
    expect(approvalRes.rows[0]?.status).toBe('pending');
  });

  it('lets the admin list, accept, and then blocks the account on revoke', async () => {
    const adminToken = await signJwt(adminId, 'platform-admin@example.com');
    const userToken = await signJwt(newUserId, 'new-owner@example.com');

    const list = await request(app.getHttpServer())
      .get('/api/v1/admin/accounts')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      list.body.some((a: { userId: string }) => a.userId === newUserId),
    ).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/accounts/${newUserId}/accept`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ note: 'vouched' })
      .expect(201);

    const profile = await request(app.getHttpServer())
      .get('/api/v1/user/me')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(profile.body.organizationId).toBe(newUserId);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/accounts/${newUserId}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ note: ' abuse ' })
      .expect(201);

    const blocked = await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
    expect(blocked.body.message).toBe(ACCOUNT_REVOKED);
  });
});
