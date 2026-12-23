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

describe('Workspaces, Standalone Modules & Scoped Access (e2e)', () => {
  let app: NestFastifyApplication;
  let jwksServer: http.Server;
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let issuer = '';
  const prevAuthEnabled = process.env.SUPABASE_AUTH_ENABLED;
  const prevJwksUrl = process.env.SUPABASE_JWKS_URL;
  const prevAudience = process.env.SUPABASE_JWT_AUDIENCE;

  const posOwnerId = crypto.randomUUID();
  const hospOwnerId = crypto.randomUUID();
  const estateOwnerId = crypto.randomUUID();
  const coOwnerId = crypto.randomUUID();
  const cashierId = crypto.randomUUID();
  const partnerId = crypto.randomUUID();
  const scopedOwnerId = crypto.randomUUID();
  const freshInviteeId = crypto.randomUUID();
  const lodgeDeskId = crypto.randomUUID();
  const dormDeskId = crypto.randomUUID();
  const rentalManagerId = crypto.randomUUID();

  async function signUserJwt(sub: string, email: string, fullName: string) {
    return new SignJWT({
      email,
      role: 'authenticated',
      user_metadata: { full_name: fullName },
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'e2e-ws-key-1' })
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
    publicJwk.kid = 'e2e-ws-key-1';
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
      for (const id of [
        posOwnerId,
        hospOwnerId,
        estateOwnerId,
        coOwnerId,
        cashierId,
        partnerId,
        scopedOwnerId,
        freshInviteeId,
        lodgeDeskId,
        dormDeskId,
        rentalManagerId,
      ]) {
        await db.tenantQuery(id, 'DELETE FROM organizations WHERE id = $1', [
          id,
        ]);
      }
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

  it('supports pos_only onboarding and blocks disabled modules with 403', async () => {
    const token = await signUserJwt(
      posOwnerId,
      'pos-owner@example.com',
      'POS Owner',
    );

    const onboardRes = await request(app.getHttpServer())
      .post('/api/v1/organizations/current/onboarding')
      .set('Authorization', `Bearer ${token}`)
      .send({
        preset: 'pos_only',
        organizationName: 'Corner POS Org',
        businessName: 'Corner Mart',
      })
      .expect(201);

    expect(onboardRes.body.enabledModules).toEqual(['pos']);
    expect(onboardRes.body.onboardingCompleted).toBe(true);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/user/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(meRes.body.enabledModules).toEqual(['pos']);

    // Properties & Lodge must be blocked
    await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/lodge/rooms')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    // Businesses list works for POS user and includes the auto-provisioned shop
    const bizRes = await request(app.getHttpServer())
      .get('/api/v1/businesses')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(Array.isArray(bizRes.body)).toBe(true);
    expect(
      bizRes.body.some((b: { name: string }) => b.name === 'Corner Mart'),
    ).toBe(true);
  });

  it('supports standalone lodge and dormitory operations without properties or spaces', async () => {
    const token = await signUserJwt(
      hospOwnerId,
      'hosp-owner@example.com',
      'Hospitality Owner',
    );

    // Enabling tenancy auto-includes properties dependency; invalid module fails 400
    await request(app.getHttpServer())
      .put('/api/v1/organizations/current/modules')
      .set('Authorization', `Bearer ${token}`)
      .send({ enabledModules: ['invalid_module'] })
      .expect(400);

    const tenancyRes = await request(app.getHttpServer())
      .put('/api/v1/organizations/current/modules')
      .set('Authorization', `Bearer ${token}`)
      .send({ enabledModules: ['tenancy'] })
      .expect(200);
    expect(tenancyRes.body.enabledModules).toEqual(
      expect.arrayContaining(['tenancy', 'properties']),
    );

    // Enable standalone lodge + dormitory + finance
    const modRes = await request(app.getHttpServer())
      .put('/api/v1/organizations/current/modules')
      .set('Authorization', `Bearer ${token}`)
      .send({ enabledModules: ['lodge', 'dormitory', 'finance'] })
      .expect(200);
    expect(modRes.body.enabledModules).toEqual([
      'lodge',
      'dormitory',
      'finance',
    ]);

    // Create standalone lodge room (no spaceId)
    const roomRes = await request(app.getHttpServer())
      .post('/api/v1/lodge/rooms')
      .set('Authorization', `Bearer ${token}`)
      .send({
        roomNumber: '101',
        roomName: 'Standalone Deluxe 101',
        roomCategory: 'deluxe',
        bedCount: 1,
        maxOccupancy: 2,
        baseNightlyRatePaise: 200000,
      })
      .expect(201);
    expect(roomRes.body.spaceId).toBeNull();
    expect(roomRes.body.roomNumber).toBe('101');

    const guestRes = await request(app.getHttpServer())
      .post('/api/v1/lodge/guests')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Solo Guest', phone: '9999900001' })
      .expect(201);

    const stayRes = await request(app.getHttpServer())
      .post('/api/v1/lodge/reservations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        roomId: roomRes.body.id,
        guestId: guestRes.body.id,
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
      })
      .expect(201);
    expect(stayRes.body.status).toBe('confirmed');

    // Create standalone dorm room (no spaceId) then a bed inside it
    const dormRoomRes = await request(app.getHttpServer())
      .post('/api/v1/dormitory/rooms')
      .set('Authorization', `Bearer ${token}`)
      .send({
        roomNumber: 'North Wing',
        roomName: 'North Wing',
      })
      .expect(201);
    expect(dormRoomRes.body.spaceId).toBeNull();

    const bedRes = await request(app.getHttpServer())
      .post('/api/v1/dormitory/beds')
      .set('Authorization', `Bearer ${token}`)
      .send({
        dormRoomId: dormRoomRes.body.id,
        bedIdentifier: 'B-01',
        bedName: 'Window Bunk',
        monthlyFeePaise: 600000,
        dailyFeePaise: 30000,
      })
      .expect(201);
    expect(bedRes.body.spaceId).toBeNull();
    expect(bedRes.body.dormRoomId).toBe(dormRoomRes.body.id);
    expect(bedRes.body.bedIdentifier).toBe('B-01');

    const residentRes = await request(app.getHttpServer())
      .post('/api/v1/dormitory/residents')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Dorm Resident', phone: '9999900002' })
      .expect(201);

    const allocRes = await request(app.getHttpServer())
      .post('/api/v1/dormitory/allocations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        bedId: bedRes.body.id,
        residentId: residentRes.body.id,
        startDate: '2026-12-01',
        billingCycle: 'monthly',
      })
      .expect(201);
    expect(allocRes.body.bedId).toBe(bedRes.body.id);
  });

  it('enforces co-owner, cashier, and entity-partner invitations, scopes, and primary-owner protection', async () => {
    const ownerToken = await signUserJwt(
      estateOwnerId,
      'owner-main@example.com',
      'Primary Owner',
    );
    const coOwnerToken = await signUserJwt(
      coOwnerId,
      'coowner@example.com',
      'Co Owner',
    );
    const cashierToken = await signUserJwt(
      cashierId,
      'cashier@example.com',
      'Store Cashier',
    );
    const partnerToken = await signUserJwt(
      partnerId,
      'partner@example.com',
      'Business Partner',
    );

    // Ensure primary owner org is initialized and has businesses, properties, pos, finance enabled
    await request(app.getHttpServer())
      .post('/api/v1/organizations/current/onboarding')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preset: 'full',
        organizationName: 'Main Estate Group',
      })
      .expect(201);

    // Workspace/access behaviour is under test here; exempt from plan quotas
    // so multi-business/seat scenarios are not blocked on the free tier.
    await app
      .get(DatabaseService)
      .tenantQuery(
        estateOwnerId,
        'UPDATE organizations SET billing_exempt = TRUE WHERE id = $1',
        [estateOwnerId],
      );

    // Create 2 businesses and 1 property as primary owner
    const bizARes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Alpha Mart', businessType: 'retail_fmcg' })
      .expect(201);
    const bizAId = bizARes.body.id as string;

    const bizBRes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Beta Cafe', businessType: 'food_beverage' })
      .expect(201);
    const bizBId = bizBRes.body.id as string;

    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Central Plaza',
        addressLine1: '100 Main Rd',
        city: 'Bengaluru',
        state: 'KA',
        pincode: '560001',
      })
      .expect(201);

    // Create OTC items + initial orders on both businesses so finance summary differentiates them
    const otcARes = await request(app.getHttpServer())
      .post(`/api/v1/pos/${bizAId}/otc-items`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Alpha Coffee',
        category: 'Beverages',
        defaultPricePaise: 5000,
      })
      .expect(201);

    const otcBRes = await request(app.getHttpServer())
      .post(`/api/v1/pos/${bizBId}/otc-items`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Beta Sandwich',
        category: 'Food',
        defaultPricePaise: 12000,
      })
      .expect(201);

    const orderARes = await request(app.getHttpServer())
      .post(`/api/v1/pos/${bizAId}/checkout`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        paymentMethod: 'CASH',
        cashTenderedPaise: 5000,
        items: [
          {
            itemType: 'custom_otc',
            otcItemId: otcARes.body.id,
            quantity: 1,
            unitPricePaise: 5000,
          },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/pos/${bizBId}/checkout`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        paymentMethod: 'UPI',
        items: [
          {
            itemType: 'custom_otc',
            otcItemId: otcBRes.body.id,
            quantity: 1,
            unitPricePaise: 12000,
          },
        ],
      })
      .expect(201);

    // 1. Invite co-owner
    const coInviteRes = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'coowner@example.com',
        invitedRole: 'owner',
        roleTemplate: 'co_owner',
      })
      .expect(201);

    const coInviteToken = new URL(
      coInviteRes.body.inviteUrl as string,
    ).searchParams.get('token');
    expect(coInviteToken).toBeTruthy();
    expect(coInviteRes.body.whatsappShareUrl).toContain('https://wa.me/');

    // Public preview succeeds without JWT
    const previewRes = await request(app.getHttpServer())
      .get('/api/v1/invitations/preview')
      .query({ token: coInviteToken })
      .expect(200);
    expect(previewRes.body.organizationName).toBe('Main Estate Group');
    expect(previewRes.body.invitedRole).toBe('owner');

    // Co-owner sees pending-for-me & accepts
    const pendingRes = await request(app.getHttpServer())
      .get('/api/v1/invitations/pending-for-me')
      .set('Authorization', `Bearer ${coOwnerToken}`)
      .expect(200);
    expect(pendingRes.body.length).toBeGreaterThanOrEqual(1);

    const acceptCoRes = await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${coOwnerToken}`)
      .send({ token: coInviteToken })
      .expect(201);
    expect(acceptCoRes.body.organizationId).toBe(estateOwnerId);
    expect(acceptCoRes.body.role).toBe('owner');

    // Co-owner can list members, and cannot remove primary owner
    const membersRes = await request(app.getHttpServer())
      .get('/api/v1/members')
      .set('Authorization', `Bearer ${coOwnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(200);
    const primaryMember = membersRes.body.find(
      (m: { isPrimaryOwner: boolean }) => m.isPrimaryOwner === true,
    );
    expect(primaryMember).toBeTruthy();

    await request(app.getHttpServer())
      .delete(`/api/v1/members/${primaryMember.id}`)
      .set('Authorization', `Bearer ${coOwnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(403);

    // 2. Co-owner invites POS cashier scoped ONLY to bizA
    const cashierInviteRes = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${coOwnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .send({
        email: 'cashier@example.com',
        invitedRole: 'staff',
        roleTemplate: 'pos_cashier',
        businessIds: [bizAId],
      })
      .expect(201);

    const cashierTokenStr = new URL(
      cashierInviteRes.body.inviteUrl as string,
    ).searchParams.get('token');
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ token: cashierTokenStr })
      .expect(201);

    // Cashier switches into invited org via x-organization-id
    const cashierBizList = await request(app.getHttpServer())
      .get('/api/v1/businesses')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(200);
    expect(cashierBizList.body.map((b: { id: string }) => b.id)).toEqual([
      bizAId,
    ]);

    // Cashier can checkout in bizA
    await request(app.getHttpServer())
      .post(`/api/v1/pos/${bizAId}/checkout`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-organization-id', estateOwnerId)
      .send({
        paymentMethod: 'CASH',
        cashTenderedPaise: 5000,
        items: [
          {
            itemType: 'custom_otc',
            otcItemId: otcARes.body.id,
            quantity: 1,
            unitPricePaise: 5000,
          },
        ],
      })
      .expect(201);

    // Cashier CANNOT void order (requires 'manage') or checkout in bizB or inspect properties/finance
    await request(app.getHttpServer())
      .post(`/api/v1/pos/order/${orderARes.body.id}/void`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-organization-id', estateOwnerId)
      .send({ reason: 'Unauthorized void attempt' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/pos/${bizBId}/checkout`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-organization-id', estateOwnerId)
      .send({
        paymentMethod: 'UPI',
        items: [
          {
            itemType: 'custom_otc',
            otcItemId: otcBRes.body.id,
            quantity: 1,
            unitPricePaise: 12000,
          },
        ],
      })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/finance/summary')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(403);

    const cashierDash = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(200);
    expect(cashierDash.body.totalProperties).toBe(0);
    expect(cashierDash.body.totalBusinesses).toBe(1);

    // 3. Owner invites Business Partner for bizA (manage pos + manage finance for bizA)
    const partnerInviteRes = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'partner@example.com',
        invitedRole: 'partner',
        roleTemplate: 'business_partner',
        businessIds: [bizAId],
      })
      .expect(201);

    const partnerTokenStr = new URL(
      partnerInviteRes.body.inviteUrl as string,
    ).searchParams.get('token');
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ token: partnerTokenStr })
      .expect(201);

    // Partner's Finance summary ONLY includes bizA sales (10000 paise = two 5000 sales), NOT bizB (12000)!
    const partnerFinance = await request(app.getHttpServer())
      .get('/api/v1/finance/summary')
      .set('Authorization', `Bearer ${partnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(200);
    expect(partnerFinance.body.posSalesIncomePaise).toBe(10000);
    expect(partnerFinance.body.totalAccountBalancePaise).toBe(0);
    expect(
      partnerFinance.body.byBusiness.map(
        (b: { entityId: string }) => b.entityId,
      ),
    ).toEqual([bizAId]);

    // Partner CANNOT see org-wide reconciliation
    await request(app.getHttpServer())
      .get('/api/v1/finance/reconciliation')
      .set('Authorization', `Bearer ${partnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(403);

    // Partner CAN invite a cashier within bizA, CANNOT invite a co-owner or for bizB
    await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${partnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .send({
        email: 'partner-staff@example.com',
        invitedRole: 'staff',
        roleTemplate: 'pos_cashier',
        businessIds: [bizAId],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${partnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .send({
        email: 'escalate@example.com',
        invitedRole: 'owner',
        roleTemplate: 'co_owner',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${partnerToken}`)
      .set('x-organization-id', estateOwnerId)
      .send({
        email: 'wrongbiz@example.com',
        invitedRole: 'staff',
        roleTemplate: 'pos_cashier',
        businessIds: [bizBId],
      })
      .expect(403);
  }, 120_000);

  it('does not auto-provision a personal workspace for a user waiting on an invitation', async () => {
    const ownerToken = await signUserJwt(
      estateOwnerId,
      'owner-main@example.com',
      'Primary Owner',
    );
    const inviteeEmail = 'fresh-invitee@example.com';
    const inviteeToken = await signUserJwt(
      freshInviteeId,
      inviteeEmail,
      'Fresh Invitee',
    );
    const db = app.get(DatabaseService);

    const bizRes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Invitee Shop', businessType: 'retail_fmcg' })
      .expect(201);

    const inviteRes = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: inviteeEmail,
        roleTemplate: 'pos_cashier',
        businessIds: [bizRes.body.id],
      })
      .expect(201);
    const inviteToken = new URL(
      inviteRes.body.inviteUrl as string,
    ).searchParams.get('token');

    const beforeAccept = await request(app.getHttpServer())
      .get('/api/v1/user/me')
      .set('Authorization', `Bearer ${inviteeToken}`)
      .expect(200);
    expect(beforeAccept.body.workspaces).toHaveLength(0);
    const personalOrg = await db.tenantQuery(
      freshInviteeId,
      'SELECT id FROM organizations WHERE id = $1',
      [freshInviteeId],
    );
    expect(personalOrg.rows).toHaveLength(0);

    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${inviteeToken}`)
      .send({ token: inviteToken })
      .expect(201);

    const afterAccept = await request(app.getHttpServer())
      .get('/api/v1/user/me')
      .set('Authorization', `Bearer ${inviteeToken}`)
      .set('x-organization-id', estateOwnerId)
      .expect(200);
    expect(afterAccept.body.organizationId).toBe(estateOwnerId);
    expect(afterAccept.body.workspaces).toHaveLength(1);
    expect(afterAccept.body.role).toBe('staff');
    const stillNoPersonalOrg = await db.tenantQuery(
      freshInviteeId,
      'SELECT id FROM organizations WHERE id = $1',
      [freshInviteeId],
    );
    expect(stillNoPersonalOrg.rows).toHaveLength(0);
  }, 120_000);

  it('scopes tenants, guests and residents to their property/business and keeps standalone org resources org-only', async () => {
    const ownerToken = await signUserJwt(
      scopedOwnerId,
      'scoped-owner@example.com',
      'Scoped Owner',
    );
    await request(app.getHttpServer())
      .post('/api/v1/organizations/current/onboarding')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ preset: 'full', organizationName: 'Scoped Portfolio' })
      .expect(201);

    await app
      .get(DatabaseService)
      .tenantQuery(
        scopedOwnerId,
        'UPDATE organizations SET billing_exempt = TRUE WHERE id = $1',
        [scopedOwnerId],
      );

    const http = (
      method: 'get' | 'post' | 'put' | 'patch' | 'delete',
      path: string,
    ) =>
      request(app.getHttpServer())
        [method](path)
        .set('Authorization', `Bearer ${ownerToken}`);

    const bizARes = await http('post', '/api/v1/businesses')
      .send({ name: 'Lodge A', businessType: 'lodge' })
      .expect(201);
    const bizBRes = await http('post', '/api/v1/businesses')
      .send({ name: 'Lodge B', businessType: 'lodge' })
      .expect(201);
    const bizAId = bizARes.body.id as string;
    const bizBId = bizBRes.body.id as string;

    const createPropertyWithSpace = async (
      name: string,
    ): Promise<{ id: string; spaceId: string }> => {
      const propRes = await http('post', '/api/v1/properties')
        .send({
          name,
          addressLine1: '1 Main Rd',
          city: 'Bengaluru',
          state: 'KA',
          pincode: '560001',
        })
        .expect(201);
      const propId = propRes.body.id as string;
      const buildingRes = await http(
        'post',
        `/api/v1/properties/${propId}/buildings`,
      )
        .send({ name: `${name} Building` })
        .expect(201);
      const floorRes = await http(
        'post',
        `/api/v1/buildings/${buildingRes.body.id}/floors`,
      )
        .send({ floorNumber: 0, name: 'Ground' })
        .expect(201);
      const spaceRes = await http(
        'post',
        `/api/v1/floors/${floorRes.body.id}/spaces`,
      )
        .send({
          identifier: `${name}-01`,
          displayName: `${name} Unit`,
          spaceType: 'residential',
        })
        .expect(201);
      return { id: propId, spaceId: spaceRes.body.id as string };
    };

    const propA = await createPropertyWithSpace('Property A');
    const propB = await createPropertyWithSpace('Property B');

    const tenantA = await http('post', '/api/v1/tenants')
      .send({
        tenantType: 'individual',
        name: 'Tenant Alpha',
        phone: '9000000001',
      })
      .expect(201);
    const tenantB = await http('post', '/api/v1/tenants')
      .send({
        tenantType: 'individual',
        name: 'Tenant Beta',
        phone: '9000000002',
      })
      .expect(201);
    for (const [tenantId, spaceId] of [
      [tenantA.body.id, propA.spaceId],
      [tenantB.body.id, propB.spaceId],
    ]) {
      await http('post', '/api/v1/leases')
        .send({
          tenantId,
          spaceIds: [spaceId],
          startDate: '2026-12-01',
          monthlyRentPaise: 100000,
        })
        .expect(201);
    }

    const roomA = await http('post', '/api/v1/lodge/rooms')
      .send({
        businessId: bizAId,
        roomNumber: 'A-1',
        roomName: 'Room A',
        roomCategory: 'standard',
        bedCount: 1,
        maxOccupancy: 2,
        baseNightlyRatePaise: 100000,
      })
      .expect(201);
    const roomB = await http('post', '/api/v1/lodge/rooms')
      .send({
        businessId: bizBId,
        roomNumber: 'B-1',
        roomName: 'Room B',
        roomCategory: 'standard',
        bedCount: 1,
        maxOccupancy: 2,
        baseNightlyRatePaise: 100000,
      })
      .expect(201);
    const orgRoom = await http('post', '/api/v1/lodge/rooms')
      .send({
        roomNumber: 'ORG-1',
        roomName: 'Org Room',
        roomCategory: 'standard',
        bedCount: 1,
        maxOccupancy: 2,
        baseNightlyRatePaise: 100000,
      })
      .expect(201);

    const guestA = await http('post', '/api/v1/lodge/guests')
      .send({ name: 'Guest Alpha', phone: '9000000011' })
      .expect(201);
    const guestB = await http('post', '/api/v1/lodge/guests')
      .send({ name: 'Guest Beta', phone: '9000000012' })
      .expect(201);
    const orgGuest = await http('post', '/api/v1/lodge/guests')
      .send({ name: 'Guest Org', phone: '9000000013' })
      .expect(201);
    const orgReservation = await http('post', '/api/v1/lodge/reservations')
      .send({
        roomId: orgRoom.body.id,
        guestId: orgGuest.body.id,
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
      })
      .expect(201);
    await http('post', '/api/v1/lodge/reservations')
      .send({
        roomId: roomA.body.id,
        guestId: guestA.body.id,
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
      })
      .expect(201);
    await http('post', '/api/v1/lodge/reservations')
      .send({
        roomId: roomB.body.id,
        guestId: guestB.body.id,
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
      })
      .expect(201);

    const dormRoomA = await http('post', '/api/v1/dormitory/rooms')
      .send({
        businessId: bizAId,
        roomNumber: 'Wing A',
        roomName: 'Wing A',
      })
      .expect(201);
    const dormRoomB = await http('post', '/api/v1/dormitory/rooms')
      .send({
        businessId: bizBId,
        roomNumber: 'Wing B',
        roomName: 'Wing B',
      })
      .expect(201);
    const bedA = await http('post', '/api/v1/dormitory/beds')
      .send({
        dormRoomId: dormRoomA.body.id,
        bedIdentifier: 'A-01',
        monthlyFeePaise: 600000,
        dailyFeePaise: 30000,
      })
      .expect(201);
    const bedB = await http('post', '/api/v1/dormitory/beds')
      .send({
        dormRoomId: dormRoomB.body.id,
        bedIdentifier: 'B-01',
        monthlyFeePaise: 600000,
        dailyFeePaise: 30000,
      })
      .expect(201);
    const residentA = await http('post', '/api/v1/dormitory/residents')
      .send({ name: 'Resident Alpha', phone: '9000000021' })
      .expect(201);
    const residentB = await http('post', '/api/v1/dormitory/residents')
      .send({ name: 'Resident Beta', phone: '9000000022' })
      .expect(201);
    await http('post', '/api/v1/dormitory/allocations')
      .send({
        bedId: bedA.body.id,
        residentId: residentA.body.id,
        startDate: '2026-12-01',
        billingCycle: 'monthly',
      })
      .expect(201);
    await http('post', '/api/v1/dormitory/allocations')
      .send({
        bedId: bedB.body.id,
        residentId: residentB.body.id,
        startDate: '2026-12-01',
        billingCycle: 'monthly',
      })
      .expect(201);

    const acceptScopedInvite = async (
      email: string,
      userId: string,
      body: Record<string, unknown>,
    ): Promise<string> => {
      const inviteRes = await http('post', '/api/v1/invitations')
        .send({ email, ...body })
        .expect(201);
      const token = new URL(
        inviteRes.body.inviteUrl as string,
      ).searchParams.get('token');
      const userJwt = await signUserJwt(userId, email, email.split('@')[0]);
      await request(app.getHttpServer())
        .post('/api/v1/invitations/accept')
        .set('Authorization', `Bearer ${userJwt}`)
        .send({ token })
        .expect(201);
      return userJwt;
    };

    const lodgeJwt = await acceptScopedInvite(
      'lodge-desk@example.com',
      lodgeDeskId,
      {
        roleTemplate: 'lodge_desk',
        businessIds: [bizAId],
      },
    );
    const dormJwt = await acceptScopedInvite(
      'dorm-desk@example.com',
      dormDeskId,
      {
        roleTemplate: 'dorm_desk',
        businessIds: [bizAId],
      },
    );
    const managerJwt = await acceptScopedInvite(
      'rental-manager@example.com',
      rentalManagerId,
      {
        roleTemplate: 'rental_manager',
        propertyIds: [propA.id],
      },
    );

    const scopedGet = (path: string, token: string) =>
      request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', scopedOwnerId);
    const scopedPatch = (
      path: string,
      token: string,
      body: Record<string, unknown>,
    ) =>
      request(app.getHttpServer())
        .patch(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', scopedOwnerId)
        .send(body);
    const scopedPost = (
      path: string,
      token: string,
      body: Record<string, unknown>,
    ) =>
      request(app.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', scopedOwnerId)
        .send(body);
    const scopedPut = (
      path: string,
      token: string,
      body: Record<string, unknown>,
    ) =>
      request(app.getHttpServer())
        .put(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', scopedOwnerId)
        .send(body);
    const scopedDelete = (path: string, token: string) =>
      request(app.getHttpServer())
        .delete(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', scopedOwnerId);

    const lodgeGuests = await scopedGet(
      '/api/v1/lodge/guests',
      lodgeJwt,
    ).expect(200);
    expect(lodgeGuests.body.map((g: { name: string }) => g.name)).toEqual([
      'Guest Alpha',
    ]);
    await scopedPatch(`/api/v1/lodge/guests/${guestB.body.id}`, lodgeJwt, {
      phone: '9999999999',
    }).expect(403);

    const lodgeRooms = await scopedGet('/api/v1/lodge/rooms', lodgeJwt).expect(
      200,
    );
    const visibleRoomIds = lodgeRooms.body.map((r: { id: string }) => r.id);
    expect(visibleRoomIds).toContain(roomA.body.id);
    expect(visibleRoomIds).not.toContain(roomB.body.id);
    expect(visibleRoomIds).not.toContain(orgRoom.body.id);
    await scopedPost(
      `/api/v1/lodge/reservations/${orgReservation.body.id}/check-in`,
      lodgeJwt,
      {},
    ).expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/lodge/rooms')
      .set('Authorization', `Bearer ${lodgeJwt}`)
      .set('x-organization-id', scopedOwnerId)
      .send({ roomNumber: 'DESK-1', baseNightlyRatePaise: 100000 })
      .expect(403);

    const residentList = await scopedGet(
      '/api/v1/dormitory/residents',
      dormJwt,
    ).expect(200);
    expect(residentList.body.map((r: { name: string }) => r.name)).toEqual([
      'Resident Alpha',
    ]);
    await scopedPatch(
      `/api/v1/dormitory/residents/${residentB.body.id}`,
      dormJwt,
      { phone: '9999999999' },
    ).expect(403);

    const tenantList = await scopedGet('/api/v1/tenants', managerJwt).expect(
      200,
    );
    expect(tenantList.body.map((t: { name: string }) => t.name)).toEqual([
      'Tenant Alpha',
    ]);
    await scopedGet(`/api/v1/tenants/${tenantB.body.id}`, managerJwt).expect(
      403,
    );
    await scopedPut(`/api/v1/tenants/${tenantB.body.id}`, managerJwt, {
      name: 'Hijacked',
    }).expect(403);
    await scopedDelete(`/api/v1/tenants/${tenantB.body.id}`, managerJwt).expect(
      403,
    );
    await scopedGet(`/api/v1/tenants/${tenantA.body.id}`, managerJwt).expect(
      200,
    );
  }, 180_000);
});
