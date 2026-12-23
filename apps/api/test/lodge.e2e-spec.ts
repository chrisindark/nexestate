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

describe('Phase 4 - Lodge / Guesthouse Operations & Finance Sync (e2e)', () => {
  let app: NestFastifyApplication;
  const orgA = `org-p4-a-${Date.now()}`;
  const orgB = `org-p4-b-${Date.now()}`;

  let room101SpaceId: string;
  let room102SpaceId: string;
  let shopSpaceId: string;
  let lodgeRoom101Id: string;
  let lodgeRoom102Id: string;
  let guest1Id: string;
  let guest2Id: string;
  let reservation1Id: string;
  let reservation2Id: string;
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
      .ensureOrganization(orgA, 'Phase 4 Org A');
    await app
      .get(OrganizationsService)
      .ensureOrganization(orgB, 'Phase 4 Org B');

    const prop = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('x-organization-id', orgA)
      .send({
        name: 'Hillview Lodge',
        addressLine1: '10 Residency Road',
        city: 'Mysuru',
        state: 'Karnataka',
        pincode: '570001',
      })
      .expect(201);

    const bld = await request(app.getHttpServer())
      .post(`/api/v1/properties/${prop.body.id}/buildings`)
      .set('x-organization-id', orgA)
      .send({ name: 'Main Lodge Block' })
      .expect(201);

    const flr = await request(app.getHttpServer())
      .post(`/api/v1/buildings/${bld.body.id}/floors`)
      .set('x-organization-id', orgA)
      .send({ floorNumber: 1, name: 'First Floor', sortOrder: 1 })
      .expect(201);

    const sp101 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Room 101',
        displayName: 'Deluxe AC Room 101',
        spaceType: 'accommodation',
      })
      .expect(201);
    room101SpaceId = sp101.body.id;

    const sp102 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Room 102',
        displayName: 'Standard Room 102',
        spaceType: 'accommodation',
      })
      .expect(201);
    room102SpaceId = sp102.body.id;

    const spShop = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Shop G-1',
        displayName: 'Lobby Shop',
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

  it('1. configures accommodation spaces, rejects non-accommodation spaces, and lists unconfigured rooms', async () => {
    const unconfBefore = await request(app.getHttpServer())
      .get('/api/v1/lodge/rooms/unconfigured')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(unconfBefore.body).toHaveLength(2);

    // Non-accommodation space rejected
    await request(app.getHttpServer())
      .post('/api/v1/lodge/rooms')
      .set('x-organization-id', orgA)
      .send({ spaceId: shopSpaceId, baseNightlyRatePaise: 150_000 })
      .expect(400);

    const rm101 = await request(app.getHttpServer())
      .post('/api/v1/lodge/rooms')
      .set('x-organization-id', orgA)
      .send({
        spaceId: room101SpaceId,
        roomCategory: 'deluxe',
        bedCount: 1,
        maxOccupancy: 3,
        baseNightlyRatePaise: 250_000, // ₹2,500/night
        amenities: 'AC, Wi-Fi, Balcony',
      })
      .expect(201);
    lodgeRoom101Id = rm101.body.id;

    const rm102 = await request(app.getHttpServer())
      .post('/api/v1/lodge/rooms')
      .set('x-organization-id', orgA)
      .send({
        spaceId: room102SpaceId,
        roomCategory: 'standard',
        bedCount: 2,
        maxOccupancy: 2,
        baseNightlyRatePaise: 150_000, // ₹1,500/night
        operationalStatus: 'maintenance',
      })
      .expect(201);
    lodgeRoom102Id = rm102.body.id;

    const avail = await request(app.getHttpServer())
      .get(
        '/api/v1/lodge/rooms/available?checkInDate=2026-12-10&checkOutDate=2026-12-12',
      )
      .set('x-organization-id', orgA)
      .expect(200);
    expect(avail.body.map((r: { id: string }) => r.id)).toEqual([
      lodgeRoom101Id,
    ]);
  });

  it('2. creates guests and prevents overlapping bookings while allowing same-day turnover', async () => {
    const g1 = await request(app.getHttpServer())
      .post('/api/v1/lodge/guests')
      .set('x-organization-id', orgA)
      .send({
        name: 'Aarav Mehta',
        phone: '+91 98450 12345',
        idProofType: 'Aadhaar',
        idProofNumber: 'XXXX-1122',
      })
      .expect(201);
    guest1Id = g1.body.id;

    const g2 = await request(app.getHttpServer())
      .post('/api/v1/lodge/guests')
      .set('x-organization-id', orgA)
      .send({
        name: 'Meera Nair',
        phone: '+91 98450 54321',
      })
      .expect(201);
    guest2Id = g2.body.id;

    // Booking 1: Dec 10 -> Dec 13 (3 nights @ ₹2,500 = ₹7,500)
    const res1 = await request(app.getHttpServer())
      .post('/api/v1/lodge/reservations')
      .set('x-organization-id', orgA)
      .send({
        roomId: lodgeRoom101Id,
        guestId: guest1Id,
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-13',
        adultsCount: 2,
      })
      .expect(201);
    reservation1Id = res1.body.id;
    expect(res1.body.nights).toBe(3);
    expect(res1.body.totalChargesPaise).toBe(750_000);
    expect(res1.body.balanceDuePaise).toBe(750_000);

    // Org B cannot read Org A's reservation
    await request(app.getHttpServer())
      .get(`/api/v1/lodge/reservations/${reservation1Id}`)
      .set('x-organization-id', orgB)
      .expect(404);

    // Overlapping booking (Dec 12 -> Dec 14) MUST be rejected with 409
    await request(app.getHttpServer())
      .post('/api/v1/lodge/reservations')
      .set('x-organization-id', orgA)
      .send({
        roomId: lodgeRoom101Id,
        guestId: guest2Id,
        checkInDate: '2026-12-12',
        checkOutDate: '2026-12-14',
      })
      .expect(409);

    // Maintenance block on Room 102 blocks booking with 409
    await request(app.getHttpServer())
      .post('/api/v1/lodge/reservations')
      .set('x-organization-id', orgA)
      .send({
        roomId: lodgeRoom102Id,
        guestId: guest2Id,
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
      })
      .expect(409);

    // Same-day turnover (Dec 13 -> Dec 15 on Room 101) MUST succeed
    const res2 = await request(app.getHttpServer())
      .post('/api/v1/lodge/reservations')
      .set('x-organization-id', orgA)
      .send({
        roomId: lodgeRoom101Id,
        guestId: guest2Id,
        checkInDate: '2026-12-13',
        checkOutDate: '2026-12-15',
      })
      .expect(201);
    reservation2Id = res2.body.id;
  });

  it('3. handles check-in, folio charges/payments, Finance reconciliation without double-counting, and check-out', async () => {
    // Check in reservation 1
    const checkedIn = await request(app.getHttpServer())
      .post(`/api/v1/lodge/reservations/${reservation1Id}/check-in`)
      .set('x-organization-id', orgA)
      .send({})
      .expect(201);
    expect(checkedIn.body.status).toBe('checked_in');

    // Room 101 operationalStatus & underlying space status become occupied
    const spAfterIn = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${room101SpaceId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(spAfterIn.body.status).toBe('occupied');

    // Add extra bed ₹500
    const withCharge = await request(app.getHttpServer())
      .post(`/api/v1/lodge/reservations/${reservation1Id}/charges`)
      .set('x-organization-id', orgA)
      .send({
        chargeDate: '2026-12-10',
        chargeType: 'extra_bed',
        description: 'Extra mattress (1 night)',
        quantity: 1,
        unitAmountPaise: 50_000,
      })
      .expect(201);
    expect(withCharge.body.totalChargesPaise).toBe(800_000);

    // Record payment ₹8,000 directly posted to bankAccountId
    const paid = await request(app.getHttpServer())
      .post(`/api/v1/lodge/reservations/${reservation1Id}/payments`)
      .set('x-organization-id', orgA)
      .send({
        paymentDate: '2026-12-10',
        amountPaise: 800_000,
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-LODGE-101',
        financeAccountId: bankAccountId,
      })
      .expect(201);
    expect(paid.body.balanceDuePaise).toBe(0);
    payment1Id = paid.body.payments[0].id;

    // Duplicate manual reconciliation to Finance rejected with 409
    await request(app.getHttpServer())
      .post(`/api/v1/finance/reconcile/lodge-payment/${payment1Id}`)
      .set('x-organization-id', orgA)
      .send({ accountId: bankAccountId })
      .expect(409);

    // Finance summary counts ₹8,000 ONCE (no double counting!)
    const finSum = await request(app.getHttpServer())
      .get('/api/v1/finance/summary?fromDate=2026-12-01&toDate=2026-12-31')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(finSum.body.lodgeIncomePaise).toBe(800_000);
    expect(finSum.body.totalIncomePaise).toBe(800_000);

    // Check out reservation 1 -> room becomes available & dirty; space becomes available
    const checkedOut = await request(app.getHttpServer())
      .post(`/api/v1/lodge/reservations/${reservation1Id}/check-out`)
      .set('x-organization-id', orgA)
      .send({})
      .expect(201);
    expect(checkedOut.body.status).toBe('checked_out');

    const roomsAfterOut = await request(app.getHttpServer())
      .get('/api/v1/lodge/rooms')
      .set('x-organization-id', orgA)
      .expect(200);
    const rm101 = roomsAfterOut.body.find(
      (r: { id: string }) => r.id === lodgeRoom101Id,
    );
    expect(rm101.operationalStatus).toBe('available');
    expect(rm101.housekeepingStatus).toBe('dirty');

    // Clean room & check lodge summary
    await request(app.getHttpServer())
      .patch(`/api/v1/lodge/rooms/${lodgeRoom101Id}`)
      .set('x-organization-id', orgA)
      .send({ housekeepingStatus: 'clean' })
      .expect(200);

    const lodgeSum = await request(app.getHttpServer())
      .get('/api/v1/lodge/summary')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(lodgeSum.body.totalRooms).toBe(2);
    expect(lodgeSum.body.availableRooms).toBe(1);
    expect(lodgeSum.body.maintenanceRooms).toBe(1);
    expect(lodgeSum.body.dirtyRooms).toBe(0);
  });

  it('4. reverses lodge payment and syncs Finance ledger reversal + cancels upcoming booking', async () => {
    const revRes = await request(app.getHttpServer())
      .post(`/api/v1/lodge/payments/${payment1Id}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'UPI settlement failed' })
      .expect(201);
    expect(revRes.body.balanceDuePaise).toBe(800_000);

    const finSumAfterRev = await request(app.getHttpServer())
      .get('/api/v1/finance/summary?fromDate=2026-12-01&toDate=2026-12-31')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(finSumAfterRev.body.lodgeIncomePaise).toBe(0);
    expect(finSumAfterRev.body.totalIncomePaise).toBe(0);

    const accAfterRev = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .expect(200);
    const bankAcc = accAfterRev.body.find(
      (a: { id: string }) => a.id === bankAccountId,
    );
    expect(bankAcc.currentBalancePaise).toBe(0);

    // Cancel reservation 2 and verify room becomes available for Dec 13..15
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/lodge/reservations/${reservation2Id}/cancel`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Guest rescheduled trip' })
      .expect(201);
    expect(cancelled.body.status).toBe('cancelled');
    expect(cancelled.body.totalChargesPaise).toBe(0);

    const availAgain = await request(app.getHttpServer())
      .get(
        '/api/v1/lodge/rooms/available?checkInDate=2026-12-13&checkOutDate=2026-12-15',
      )
      .set('x-organization-id', orgA)
      .expect(200);
    expect(availAgain.body.map((r: { id: string }) => r.id)).toContain(
      lodgeRoom101Id,
    );
  });
});
