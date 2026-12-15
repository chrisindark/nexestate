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
import { generateSync } from 'otplib';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { TWO_FACTOR_REQUIRED } from '../src/two-factor/two-factor.constants.js';

describe('TOTP two-factor authentication (e2e)', () => {
  let app: NestFastifyApplication;
  let jwksServer: http.Server;
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let issuer = '';
  const ownerId = crypto.randomUUID();
  const skipperId = crypto.randomUUID();
  const originalEnv = { ...process.env };

  async function signUserJwt(sub: string, email: string) {
    return new SignJWT({ email, role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'e2e-totp-key' })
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
    jwk.kid = 'e2e-totp-key';
    jwk.alg = 'ES256';
    jwk.use = 'sig';
    jwksServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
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
    process.env.SIGNUP_GATE_MODE = 'open_with_paywall';
    process.env.TWO_FACTOR_SECRET = 'e2e-totp-secret-not-for-production';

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
      for (const id of [ownerId, skipperId]) {
        await db.tenantQuery(id, 'DELETE FROM organizations WHERE id = $1', [
          id,
        ]);
      }
    } catch {
      // ignore cleanup errors
    }
    await app.close();
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
    process.env = { ...originalEnv };
  });

  it('enrolls with TOTP, gates data routes, and verifies with TOTP or a recovery code', async () => {
    const token = await signUserJwt(ownerId, 'totp-owner@example.com');
    const auth = (req: request.Test) =>
      req.set('Authorization', `Bearer ${token}`);

    const initial = await auth(
      request(app.getHttpServer()).get('/api/v1/auth/totp/status'),
    ).expect(200);
    expect(initial.body).toMatchObject({
      enabled: false,
      pending: false,
      skipped: false,
    });

    const setup = await auth(
      request(app.getHttpServer()).post('/api/v1/auth/totp/setup'),
    ).expect(201);
    const secret = setup.body.secret as string;
    expect(setup.body.otpauthUrl).toContain('otpauth://totp/');

    const confirmed = await auth(
      request(app.getHttpServer())
        .post('/api/v1/auth/totp/confirm')
        .send({ code: generateSync({ secret }) }),
    ).expect(201);
    expect(confirmed.body.enabled).toBe(true);
    expect(confirmed.body.recoveryCodes).toHaveLength(8);
    const grant = confirmed.body.token as string;

    // Profile and status stay reachable so the web app can render the challenge.
    await auth(request(app.getHttpServer()).get('/api/v1/user/me')).expect(200);
    const gated = await auth(
      request(app.getHttpServer()).get('/api/v1/properties'),
    ).expect(403);
    expect(gated.body.message).toBe(TWO_FACTOR_REQUIRED);

    await auth(
      request(app.getHttpServer())
        .get('/api/v1/properties')
        .set('x-2fa-token', grant),
    ).expect(200);

    const verified = await auth(
      request(app.getHttpServer())
        .get('/api/v1/auth/totp/status')
        .set('x-2fa-token', grant),
    ).expect(200);
    expect(verified.body).toMatchObject({ enabled: true, verified: true });

    const recoveryCode = confirmed.body.recoveryCodes[0] as string;
    const recovery = await auth(
      request(app.getHttpServer())
        .post('/api/v1/auth/totp/verify')
        .send({ recoveryCode }),
    ).expect(201);
    expect(recovery.body.token).toBeTruthy();
    await auth(
      request(app.getHttpServer())
        .post('/api/v1/auth/totp/verify')
        .send({ recoveryCode }),
    ).expect(401);

    const futureCode = generateSync({
      secret,
      epoch: Math.floor(Date.now() / 1000) + 31,
    });
    const totp = await auth(
      request(app.getHttpServer())
        .post('/api/v1/auth/totp/verify')
        .send({ code: futureCode }),
    ).expect(201);
    expect(totp.body.token).toBeTruthy();

    await auth(
      request(app.getHttpServer())
        .post('/api/v1/auth/totp/disable')
        .set('x-2fa-token', totp.body.token)
        .send({
          code: generateSync({
            secret,
            epoch: Math.floor(Date.now() / 1000) + 31,
          }),
        }),
    ).expect(201);
    const afterDisable = await auth(
      request(app.getHttpServer()).get('/api/v1/auth/totp/status'),
    ).expect(200);
    expect(afterDisable.body.enabled).toBe(false);
  }, 120_000);

  it('lets a user skip enrollment and keeps their data routes open', async () => {
    const token = await signUserJwt(skipperId, 'totp-skipper@example.com');
    const auth = (req: request.Test) =>
      req.set('Authorization', `Bearer ${token}`);

    await auth(
      request(app.getHttpServer()).post('/api/v1/auth/totp/skip'),
    ).expect(201);
    const status = await auth(
      request(app.getHttpServer()).get('/api/v1/auth/totp/status'),
    ).expect(200);
    expect(status.body).toMatchObject({ enabled: false, skipped: true });
    await auth(request(app.getHttpServer()).get('/api/v1/properties')).expect(
      200,
    );
  }, 120_000);
});
