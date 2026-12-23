import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { OrganizationsService } from '../src/organizations/organizations.service.js';

describe('Phase 5 - Dormitory Bed Allocations, Transfers & Collections (e2e)', () => {
  let app: NestFastifyApplication;
  const orgA = `org-p5-a-${Date.now()}`;
  const orgB = `org-p5-b-${Date.now()}`;

  let bed1SpaceId: string;
  let bed2SpaceId: string;
  let shopSpaceId: string;
  let bed1Id: string;
  let bed2Id: string;
  let resident1Id: string;
  let resident2Id: string;
  let alloc1Id: string;
  let transferredAllocId: string;
  let payment1Id: string;
  let bankAccountId: string;

  beforeAll(async () => {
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

    await app
      .get(OrganizationsService)
      .ensureOrganization(orgA, 'Phase 5 Org A');
    await app
      .get(OrganizationsService)
      .ensureOrganization(orgB, 'Phase 5 Org B');

    const prop = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('x-organization-id', orgA)
      .send({
        name: 'Campus Hostel',
        addressLine1: '42 College Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560004',
      })
      .expect(201);

    const bld = await request(app.getHttpServer())
      .post(`/api/v1/properties/${prop.body.id}/buildings`)
      .set('x-organization-id', orgA)
      .send({ name: 'Mens Wing' })
      .expect(201);

    const flr = await request(app.getHttpServer())
      .post(`/api/v1/buildings/${bld.body.id}/floors`)
      .set('x-organization-id', orgA)
      .send({ floorNumber: 2, name: 'Second Floor', sortOrder: 2 })
      .expect(201);

    const sp1 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Bed B-01',
        displayName: 'Dorm Bed 1',
        spaceType: 'accommodation',
      })
      .expect(201);
    bed1SpaceId = sp1.body.id;

    const sp2 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Bed B-02',
        displayName: 'Dorm Bed 2',
        spaceType: 'accommodation',
      })
      .expect(201);
    bed2SpaceId = sp2.body.id;

    const spShop = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Shop G-1',
        displayName: 'Bookstall',
        spaceType: 'commercial_retail',
      })
      .expect(201);
    shopSpaceId = spShop.body.id;

    const accRes = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .expect(200);
    bankAccountId = accRes.body.find(
      (a: { accountType: string }) => a.accountType === 'bank',
    ).id;
  });

  afterAll(async () => {
    try {
      const db = app.get(DatabaseService);
      await db.tenantQuery(orgA, 'DELETE FROM organizations WHERE id = $1', [
        orgA,
      ]);
      await db.tenantQuery(orgB, 'DELETE FROM organizations WHERE id = $1', [
        orgB,
      ]);
    } catch {
      // ignore cleanup error
    }
    await app.close();
  });

  it('1. configures dormitory rooms and beds, and rejects non-accommodation spaces', async () => {
    const unconf = await request(app.getHttpServer())
      .get('/api/v1/dormitory/rooms/unconfigured')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(unconf.body).toHaveLength(2);

    await request(app.getHttpServer())
      .post('/api/v1/dormitory/rooms')
      .set('x-organization-id', orgA)
      .send({ spaceId: shopSpaceId, roomNumber: 'X' })
      .expect(400);

    const room1 = await request(app.getHttpServer())
      .post('/api/v1/dormitory/rooms')
      .set('x-organization-id', orgA)
      .send({
        spaceId: bed1SpaceId,
        roomName: 'Dorm Hall A',
        genderPolicy: 'male',
      })
      .expect(201);
    const room2 = await request(app.getHttpServer())
      .post('/api/v1/dormitory/rooms')
      .set('x-organization-id', orgA)
      .send({
        spaceId: bed2SpaceId,
        roomName: 'Dorm Hall A',
        genderPolicy: 'male',
      })
      .expect(201);

    const b1 = await request(app.getHttpServer())
      .post('/api/v1/dormitory/beds')
      .set('x-organization-id', orgA)
      .send({
        dormRoomId: room1.body.id,
        bedIdentifier: 'B-01',
        bedType: 'lower_bunk',
        genderPolicy: 'male',
        monthlyFeePaise: 600_000, // ₹6,000/month
        securityDepositPaise: 500_000, // ₹5,000 deposit
      })
      .expect(201);
    bed1Id = b1.body.id;

    const b2 = await request(app.getHttpServer())
      .post('/api/v1/dormitory/beds')
      .set('x-organization-id', orgA)
      .send({
        dormRoomId: room2.body.id,
        bedIdentifier: 'B-02',
        bedType: 'upper_bunk',
        genderPolicy: 'male',
        monthlyFeePaise: 550_000,
        securityDepositPaise: 500_000,
      })
      .expect(201);
    bed2Id = b2.body.id;
  });

  it('2. allocates resident to bed, prevents conflicting allocations, and isolates tenants', async () => {
    const r1 = await request(app.getHttpServer())
      .post('/api/v1/dormitory/residents')
      .set('x-organization-id', orgA)
      .send({
        name: 'Rohan Sharma',
        phone: '+91 98111 22334',
        guardianOrOrg: 'IIIT Student',
      })
      .expect(201);
    resident1Id = r1.body.id;

    const r2 = await request(app.getHttpServer())
      .post('/api/v1/dormitory/residents')
      .set('x-organization-id', orgA)
      .send({
        name: 'Vikram Das',
        phone: '+91 98222 33445',
      })
      .expect(201);
    resident2Id = r2.body.id;

    const alloc = await request(app.getHttpServer())
      .post('/api/v1/dormitory/allocations')
      .set('x-organization-id', orgA)
      .send({
        bedId: bed1Id,
        residentId: resident1Id,
        startDate: '2026-12-01',
        depositPaidPaise: 500_000, // ₹5,000 refundable deposit (must stay excluded from operating income)
      })
      .expect(201);
    alloc1Id = alloc.body.id;
    expect(alloc.body.status).toBe('active');
    expect(alloc.body.totalChargesPaise).toBe(600_000);
    expect(alloc.body.depositPaidPaise).toBe(500_000);

    // Org B cannot read Org A's allocation
    await request(app.getHttpServer())
      .get(`/api/v1/dormitory/allocations/${alloc1Id}`)
      .set('x-organization-id', orgB)
      .expect(404);

    // Conflicting active/reserved allocation on same bed MUST fail with 409
    await request(app.getHttpServer())
      .post('/api/v1/dormitory/allocations')
      .set('x-organization-id', orgA)
      .send({
        bedId: bed1Id,
        residentId: resident2Id,
        startDate: '2026-12-05',
      })
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/v1/dormitory/allocations')
      .set('x-organization-id', orgA)
      .send({
        bedId: bed1Id,
        residentId: resident2Id,
        startDate: '2026-12-10',
        status: 'reserved',
      })
      .expect(409);
  });

  it('3. records fee collections synced to Finance without double-counting and reverses cleanly', async () => {
    const pay = await request(app.getHttpServer())
      .post(`/api/v1/dormitory/allocations/${alloc1Id}/payments`)
      .set('x-organization-id', orgA)
      .send({
        paymentDate: '2026-12-02',
        amountPaise: 600_000,
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-DORM-01',
        financeAccountId: bankAccountId,
      })
      .expect(201);
    expect(pay.body.balanceDuePaise).toBe(0);
    payment1Id = pay.body.payments[0].id;

    // Duplicate manual reconciliation blocked with 409
    await request(app.getHttpServer())
      .post(`/api/v1/finance/reconcile/dorm-payment/${payment1Id}`)
      .set('x-organization-id', orgA)
      .send({ accountId: bankAccountId })
      .expect(409);

    // Finance summary counts ₹6,000 fee ONCE and excludes ₹5,000 security deposit from income
    const finSum = await request(app.getHttpServer())
      .get('/api/v1/finance/summary?fromDate=2026-12-01&toDate=2026-12-31')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(finSum.body.dormIncomePaise).toBe(600_000);
    expect(finSum.body.totalIncomePaise).toBe(600_000);
    expect(finSum.body.netDepositsPaise).toBe(500_000);

    // Reverse payment -> restores charge balance and reverses Finance ledger row
    const rev = await request(app.getHttpServer())
      .post(`/api/v1/dormitory/payments/${payment1Id}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Entered against wrong account' })
      .expect(201);
    expect(rev.body.balanceDuePaise).toBe(600_000);

    const finAfterRev = await request(app.getHttpServer())
      .get('/api/v1/finance/summary?fromDate=2026-12-01&toDate=2026-12-31')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(finAfterRev.body.dormIncomePaise).toBe(0);
  });

  it('4. transfers resident to another bed preserving history and updates vacancy/occupancy on move-out', async () => {
    const transferred = await request(app.getHttpServer())
      .post(`/api/v1/dormitory/allocations/${alloc1Id}/transfer`)
      .set('x-organization-id', orgA)
      .send({
        targetBedId: bed2Id,
        transferDate: '2026-12-05',
        reason: 'Requested upper bunk near window',
      })
      .expect(201);

    transferredAllocId = transferred.body.id;
    expect(transferred.body.previousAllocationId).toBe(alloc1Id);
    expect(transferred.body.bedId).toBe(bed2Id);
    expect(transferred.body.status).toBe('active');

    // Old allocation preserved with status 'transferred'
    const oldAlloc = await request(app.getHttpServer())
      .get(`/api/v1/dormitory/allocations/${alloc1Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(oldAlloc.body.status).toBe('transferred');

    // Bed 1 is now available (dirty), Bed 2 is occupied
    const sumBeforeOut = await request(app.getHttpServer())
      .get('/api/v1/dormitory/summary')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(sumBeforeOut.body.totalBeds).toBe(2);
    expect(sumBeforeOut.body.occupiedBeds).toBe(1);
    expect(sumBeforeOut.body.availableBeds).toBe(1);
    expect(sumBeforeOut.body.dirtyBeds).toBe(1);
    expect(sumBeforeOut.body.activeResidentsCount).toBe(1);

    // Move out from Bed 2
    const movedOut = await request(app.getHttpServer())
      .post(`/api/v1/dormitory/allocations/${transferredAllocId}/move-out`)
      .set('x-organization-id', orgA)
      .send({ moveOutDate: '2026-12-20' })
      .expect(201);
    expect(movedOut.body.status).toBe('checked_out');

    const sumAfterOut = await request(app.getHttpServer())
      .get('/api/v1/dormitory/summary')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(sumAfterOut.body.occupiedBeds).toBe(0);
    expect(sumAfterOut.body.availableBeds).toBe(2);
    expect(sumAfterOut.body.activeResidentsCount).toBe(0);
  });
});
