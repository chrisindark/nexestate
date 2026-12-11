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

describe('Supabase Auth & Tenant Isolation (e2e)', () => {
  let app: NestFastifyApplication;
  let jwksServer: http.Server;
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let issuer = '';
  const prevAuthEnabled = process.env.SUPABASE_AUTH_ENABLED;
  const prevJwksUrl = process.env.SUPABASE_JWKS_URL;
  const prevAudience = process.env.SUPABASE_JWT_AUDIENCE;

  const userA = crypto.randomUUID();
  const userB = crypto.randomUUID();

  async function signUserJwt(sub: string, email: string, fullName: string) {
    return new SignJWT({
      email,
      role: 'authenticated',
      user_metadata: { full_name: fullName },
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'e2e-key-1' })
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
    publicJwk.kid = 'e2e-key-1';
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

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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
  });

  afterAll(async () => {
    try {
      const db = app.get(DatabaseService);
      await db.tenantQuery(userA, 'DELETE FROM organizations WHERE id = $1', [
        userA,
      ]);
      await db.tenantQuery(userB, 'DELETE FROM organizations WHERE id = $1', [
        userB,
      ]);
    } catch {
      // ignore cleanup error
    }

    await app.close();
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));

    if (prevAuthEnabled === undefined) delete process.env.SUPABASE_AUTH_ENABLED;
    else process.env.SUPABASE_AUTH_ENABLED = prevAuthEnabled;

    if (prevJwksUrl === undefined) delete process.env.SUPABASE_JWKS_URL;
    else process.env.SUPABASE_JWKS_URL = prevJwksUrl;

    if (prevAudience === undefined) delete process.env.SUPABASE_JWT_AUDIENCE;
    else process.env.SUPABASE_JWT_AUDIENCE = prevAudience;
  });

  it('rejects unauthenticated protected requests with 401 and allows /health', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    await request(app.getHttpServer()).get('/api/v1/user/me').expect(401);
    await request(app.getHttpServer()).get('/api/v1/properties').expect(401);
  });

  it('provisions owner membership and isolates organizations across JWT users', async () => {
    const tokenA = await signUserJwt(userA, 'owner-a@nexestate.in', 'Owner A');
    const tokenB = await signUserJwt(userB, 'owner-b@nexestate.in', 'Owner B');

    const profileA = await request(app.getHttpServer())
      .get('/api/v1/user/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    expect(profileA.body.userId).toBe(userA);
    expect(profileA.body.organizationId).toBe(userA);
    expect(profileA.body.role).toBe('owner');
    expect(profileA.body.isPrimaryOwner).toBe(true);
    expect(Array.isArray(profileA.body.enabledModules)).toBe(true);
    expect(profileA.body.workspaces).toHaveLength(1);
    expect(profileA.body.organizationName).toContain("Owner A's Portfolio");

    // Spoofing another org via x-organization-id must fail with 403 Forbidden
    await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-organization-id', userB)
      .expect(403);

    const createdProp = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Owner A Plaza',
        addressLine1: '10 Residency Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560025',
      })
      .expect(201);

    const listA = await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(
      listA.body.some((p: { id: string }) => p.id === createdProp.body.id),
    ).toBe(true);

    // User B must not see User A's property
    const listB = await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    expect(listB.body).toEqual([]);
  });

  it('resolves invited scoped staff member to employer organization without creating a personal org', async () => {
    const staffUser = crypto.randomUUID();
    const db = app.get(DatabaseService);
    const memberId = crypto.randomUUID();

    await db.tenantTransaction(userA, async (client) => {
      await client.query(
        `INSERT INTO organization_members (
           id, organization_id, user_id, email, full_name, role, is_primary_owner, status
         )
         VALUES ($1, $2, $3, 'cashier@nexestate.in', 'Cafe Cashier', 'staff', FALSE, 'active');`,
        [memberId, userA, staffUser],
      );
      await client.query(
        `INSERT INTO member_scopes (
           id, organization_id, member_id, module, scope_type, scope_id, access_level
         )
         VALUES ($1, $2, $3, 'pos', 'business', 'biz-cafe-1', 'operate');`,
        [crypto.randomUUID(), userA, memberId],
      );
    });

    const staffToken = await signUserJwt(
      staffUser,
      'cashier@nexestate.in',
      'Cafe Cashier',
    );
    const staffProfile = await request(app.getHttpServer())
      .get('/api/v1/user/me')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);

    expect(staffProfile.body.organizationId).toBe(userA);
    expect(staffProfile.body.role).toBe('staff');
    expect(staffProfile.body.isPrimaryOwner).toBe(false);
    expect(staffProfile.body.scopes).toHaveLength(1);
    expect(staffProfile.body.scopes[0]).toMatchObject({
      module: 'pos',
      scopeType: 'business',
      scopeId: 'biz-cafe-1',
      accessLevel: 'operate',
    });
    expect(staffProfile.body.workspaces).toHaveLength(1);
  });
});
