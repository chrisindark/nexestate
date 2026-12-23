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

describe('Phase 2 - Tenants, Leases, Rent Schedules, Receipts & Arrears (e2e)', () => {
  let app: NestFastifyApplication;
  const orgA = `org-p2-a-${Date.now()}`;
  const orgB = `org-p2-b-${Date.now()}`;

  let space1Id: string;
  let space2Id: string;
  let tenantId: string;
  let leaseId: string;
  let renewedLeaseId: string;
  let charge1Id: string;
  let charge2Id: string;
  let payment1Id: string;
  let payment2Id: string;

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
      .ensureOrganization(orgA, 'Phase 2 Org A');
    await app
      .get(OrganizationsService)
      .ensureOrganization(orgB, 'Phase 2 Org B');

    // Create property -> building -> floor -> 2 spaces for Org A
    const prop = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('x-organization-id', orgA)
      .send({
        name: 'Residency Heights',
        addressLine1: '42 Indiranagar 100ft Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
      })
      .expect(201);

    const bld = await request(app.getHttpServer())
      .post(`/api/v1/properties/${prop.body.id}/buildings`)
      .set('x-organization-id', orgA)
      .send({ name: 'Main Block' })
      .expect(201);

    const flr = await request(app.getHttpServer())
      .post(`/api/v1/buildings/${bld.body.id}/floors`)
      .set('x-organization-id', orgA)
      .send({ floorNumber: 1, name: 'First Floor', sortOrder: 1 })
      .expect(201);

    const s1 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Flat 101',
        displayName: '2BHK East',
        spaceType: 'residential',
        areaSqFt: 1100,
      })
      .expect(201);
    space1Id = s1.body.id;

    const s2 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Parking P-101',
        displayName: 'Covered Car Bay',
        spaceType: 'common_area',
      })
      .expect(201);
    space2Id = s2.body.id;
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

  it('1. creates tenant and validates tenant isolation across organizations', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('x-organization-id', orgA)
      .send({
        tenantType: 'individual',
        name: 'Arjun Menon',
        phone: '+91 98450 55112',
        email: 'arjun.menon@example.in',
        idProofType: 'aadhaar',
        idProofNumber: 'XXXX-XXXX-4321',
      })
      .expect(201);

    expect(res.body.id).toBeDefined();
    expect(res.body.name).toBe('Arjun Menon');
    tenantId = res.body.id;

    // Org B cannot read Org A's tenant
    await request(app.getHttpServer())
      .get(`/api/v1/tenants/${tenantId}`)
      .set('x-organization-id', orgB)
      .expect(404);
  });

  it('2. creates a multi-space lease, marks spaces occupied, and blocks double-leasing & tenant deactivation', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseType: 'residential',
        spaceIds: [space1Id, space2Id],
        startDate: '2026-10-16', // mid-month -> triggers proration for Oct!
        endDate: '2027-09-30',
        monthlyRentPaise: 3_100_000, // ₹31,000.00/mo -> 16/31 days in Oct = ₹16,000.00
        securityDepositPaise: 10_000_000, // ₹1,00,000.00
        depositPaidPaise: 10_000_000,
        billingFrequency: 'monthly',
        dueDay: 5,
        gracePeriodDays: 3,
      })
      .expect(201);

    leaseId = res.body.id;
    expect(res.body.spaces).toHaveLength(2);
    expect(res.body.termHistory).toHaveLength(1);
    expect(res.body.depositTransactions).toHaveLength(1);

    // Space status should now be occupied
    const s1Check = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space1Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(s1Check.body.status).toBe('occupied');

    // Double-leasing an occupied space fails with 409
    await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        spaceIds: [space1Id],
        startDate: '2026-11-01',
        monthlyRentPaise: 2_000_000,
      })
      .expect(409);

    // Deactivating tenant with active lease fails with 409
    await request(app.getHttpServer())
      .delete(`/api/v1/tenants/${tenantId}`)
      .set('x-organization-id', orgA)
      .expect(409);
  });

  it('3. updates lease terms while preserving historical term history', async () => {
    const res = await request(app.getHttpServer())
      .put(`/api/v1/leases/${leaseId}`)
      .set('x-organization-id', orgA)
      .send({
        monthlyRentPaise: 3_200_000,
        effectiveFrom: '2026-11-01',
        changeReason: 'Parking surcharge included',
      })
      .expect(200);

    expect(res.body.monthlyRentPaise).toBe(3_200_000);
    expect(res.body.termHistory).toHaveLength(2);
    expect(res.body.termHistory[0].monthlyRentPaise).toBe(3_100_000);
    expect(res.body.termHistory[0].effectiveTo).toBe('2026-11-01');
    expect(res.body.termHistory[1].monthlyRentPaise).toBe(3_200_000);
  });

  it('4. generates prorated and full rent charges idempotently', async () => {
    const gen1 = await request(app.getHttpServer())
      .post('/api/v1/rent/charges/generate')
      .set('x-organization-id', orgA)
      .send({ leaseId, upToDate: '2026-11-30' })
      .expect(201);

    expect(gen1.body.createdCount).toBe(2);
    const charges = gen1.body.charges as Array<{
      id: string;
      chargeType: string;
      periodStart: string;
      periodEnd: string;
      baseAmountPaise: number;
      isOverdue: boolean;
    }>;
    const proratedCharge = charges.find((c) => c.periodStart === '2026-10-16');
    const fullCharge = charges.find((c) => c.periodStart === '2026-11-01');
    expect(proratedCharge).toBeDefined();
    expect(fullCharge).toBeDefined();
    expect(proratedCharge?.chargeType).toBe('prorated_rent');
    expect(proratedCharge?.periodStart).toBe('2026-10-16');
    expect(proratedCharge?.periodEnd).toBe('2026-10-31');
    expect(proratedCharge?.baseAmountPaise).toBe(1_600_000); // 16/31 of historical ₹31,000 term
    expect(proratedCharge?.isOverdue).toBe(true); // Oct 2026 is past due vs Nov 27, 2026

    expect(fullCharge?.chargeType).toBe('rent');
    expect(fullCharge?.periodStart).toBe('2026-11-01');
    expect(fullCharge?.periodEnd).toBe('2026-11-30');
    expect(fullCharge?.baseAmountPaise).toBe(3_200_000);

    charge1Id = proratedCharge!.id;
    charge2Id = fullCharge!.id;

    // Re-running generation for same range is idempotent
    const gen2 = await request(app.getHttpServer())
      .post('/api/v1/rent/charges/generate')
      .set('x-organization-id', orgA)
      .send({ leaseId, upToDate: '2026-11-30' })
      .expect(201);
    expect(gen2.body.createdCount).toBe(0);
  });

  it('5. applies auditable adjustment/waiver and handles partial payment + overpayment unallocated credit', async () => {
    // Apply a ₹500 (50,000 paise) discount on charge1
    const adjRes = await request(app.getHttpServer())
      .post(`/api/v1/rent/charges/${charge1Id}/adjustments`)
      .set('x-organization-id', orgA)
      .send({
        adjustmentType: 'discount',
        amountPaise: -50_000,
        reason: 'Move-in painting delay concession',
      })
      .expect(201);

    const expectedNet1 = adjRes.body.baseAmountPaise - 50_000;
    expect(adjRes.body.netAmountPaise).toBe(expectedNet1);

    // Partial payment of ₹5,000 (500,000 paise) allocated to charge1
    const pay1 = await request(app.getHttpServer())
      .post('/api/v1/rent/payments')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseId,
        paymentDate: '2026-11-02',
        amountPaise: 500_000,
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-11223344',
        allocations: [{ chargeId: charge1Id, amountPaise: 500_000 }],
      })
      .expect(201);

    payment1Id = pay1.body.id;
    expect(pay1.body.receiptNumber).toMatch(/^RCPT-202611-/);
    expect(pay1.body.allocatedPaise).toBe(500_000);
    expect(pay1.body.unallocatedPaise).toBe(0);

    const ch1AfterPartial = await request(app.getHttpServer())
      .get(`/api/v1/rent/charges/${charge1Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(ch1AfterPartial.body.status).toBe('partially_paid');
    expect(ch1AfterPartial.body.balancePaise).toBe(expectedNet1 - 500_000);

    // Overpayment using autoAllocate: settles remaining charge1 + charge2, keeps extra unallocated
    const charge2Res = await request(app.getHttpServer())
      .get(`/api/v1/rent/charges/${charge2Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    const totalRemaining =
      ch1AfterPartial.body.balancePaise + charge2Res.body.balancePaise;
    const extraAdvance = 250_000;

    const pay2 = await request(app.getHttpServer())
      .post('/api/v1/rent/payments')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseId,
        paymentDate: '2026-11-10',
        amountPaise: totalRemaining + extraAdvance,
        paymentMethod: 'BANK_TRANSFER',
        referenceNumber: 'NEFT-998877',
        autoAllocate: true,
      })
      .expect(201);

    payment2Id = pay2.body.id;
    expect(pay2.body.allocatedPaise).toBe(totalRemaining);
    expect(pay2.body.unallocatedPaise).toBe(extraAdvance);

    const summaryAfter = await request(app.getHttpServer())
      .get('/api/v1/rent/summary')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(summaryAfter.body.totalOutstandingPaise).toBe(0);
    expect(summaryAfter.body.unallocatedCreditPaise).toBe(extraAdvance);
  });

  it('6. reverses a payment receipt cleanly without deleting it and restores charge balances', async () => {
    const rev = await request(app.getHttpServer())
      .post(`/api/v1/rent/payments/${payment2Id}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'NEFT bounced due to bank cutoff' })
      .expect(201);

    expect(rev.body.status).toBe('reversed');
    expect(rev.body.reversalReason).toBe('NEFT bounced due to bank cutoff');

    // Reversing twice is rejected
    await request(app.getHttpServer())
      .post(`/api/v1/rent/payments/${payment2Id}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Duplicate reversal' })
      .expect(409);

    const ch2AfterRev = await request(app.getHttpServer())
      .get(`/api/v1/rent/charges/${charge2Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(ch2AfterRev.body.status).toBe('pending');
    expect(ch2AfterRev.body.paidAmountPaise).toBe(0);
    expect(payment1Id).toBeDefined();
  });

  it('7. renews and terminates leases while updating space occupancy', async () => {
    const renew = await request(app.getHttpServer())
      .post(`/api/v1/leases/${leaseId}/renew`)
      .set('x-organization-id', orgA)
      .send({
        startDate: '2027-10-01',
        endDate: '2028-09-30',
        monthlyRentPaise: 3_500_000,
      })
      .expect(201);

    renewedLeaseId = renew.body.id;
    expect(renew.body.previousLeaseId).toBe(leaseId);
    expect(renew.body.status).toBe('active');
    expect(renew.body.spaces).toHaveLength(2);

    const oldLease = await request(app.getHttpServer())
      .get(`/api/v1/leases/${leaseId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(oldLease.body.status).toBe('renewed');

    // Terminate renewed lease -> spaces become available again
    const term = await request(app.getHttpServer())
      .post(`/api/v1/leases/${renewedLeaseId}/terminate`)
      .set('x-organization-id', orgA)
      .send({
        terminationDate: '2027-11-15',
        terminationReason: 'Tenant relocating out of city',
      })
      .expect(201);
    expect(term.body.status).toBe('terminated');

    const s1AfterTerm = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space1Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(s1AfterTerm.body.status).toBe('available');
  });

  it('8. handles draft activation, expiry + renewal, manual charges, late fees, and unallocated credit allocation', async () => {
    // Create draft lease -> space stays available
    const draft = await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseType: 'residential',
        status: 'draft',
        spaceIds: [space1Id],
        startDate: '2026-11-01',
        endDate: '2026-11-30',
        monthlyRentPaise: 2_500_000,
      })
      .expect(201);

    expect(draft.body.status).toBe('draft');
    const spaceBefore = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space1Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(spaceBefore.body.status).toBe('available');

    // Activate draft -> space becomes occupied
    const activated = await request(app.getHttpServer())
      .post(`/api/v1/leases/${draft.body.id}/activate`)
      .set('x-organization-id', orgA)
      .expect(201);
    expect(activated.body.status).toBe('active');

    const spaceAfterActivate = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space1Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(spaceAfterActivate.body.status).toBe('occupied');

    // Create manual utility charge + add late fee adjustment
    const manualCharge = await request(app.getHttpServer())
      .post('/api/v1/rent/charges')
      .set('x-organization-id', orgA)
      .send({
        leaseId: draft.body.id,
        chargeType: 'utility',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        dueDate: '2026-11-15',
        baseAmountPaise: 150_000,
        notes: 'Electricity meter 412 units',
      })
      .expect(201);

    const adjustedCharge = await request(app.getHttpServer())
      .post(`/api/v1/rent/charges/${manualCharge.body.id}/adjustments`)
      .set('x-organization-id', orgA)
      .send({
        adjustmentType: 'late_fee',
        amountPaise: 25_000,
        reason: 'Late payment fee applied after grace period',
      })
      .expect(201);
    expect(adjustedCharge.body.netAmountPaise).toBe(175_000);

    // Record unallocated advance payment, then allocate it to the manual charge
    const unallocPay = await request(app.getHttpServer())
      .post('/api/v1/rent/payments')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseId: draft.body.id,
        paymentDate: '2026-11-20',
        amountPaise: 200_000,
        paymentMethod: 'CASH',
        autoAllocate: false,
      })
      .expect(201);
    expect(unallocPay.body.unallocatedPaise).toBe(200_000);

    const allocated = await request(app.getHttpServer())
      .post(`/api/v1/rent/payments/${unallocPay.body.id}/allocate`)
      .set('x-organization-id', orgA)
      .send({
        allocations: [{ chargeId: manualCharge.body.id, amountPaise: 175_000 }],
      })
      .expect(201);
    expect(allocated.body.allocatedPaise).toBe(175_000);
    expect(allocated.body.unallocatedPaise).toBe(25_000);

    // Expire active lease -> space returns to available, and expired lease can be renewed
    const expired = await request(app.getHttpServer())
      .post(`/api/v1/leases/${draft.body.id}/expire`)
      .set('x-organization-id', orgA)
      .expect(201);
    expect(expired.body.status).toBe('expired');

    const spaceAfterExpire = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space1Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(spaceAfterExpire.body.status).toBe('available');

    const renewedFromExpired = await request(app.getHttpServer())
      .post(`/api/v1/leases/${draft.body.id}/renew`)
      .set('x-organization-id', orgA)
      .send({
        startDate: '2026-12-01',
        endDate: '2027-11-30',
        monthlyRentPaise: 2_750_000,
      })
      .expect(201);
    expect(renewedFromExpired.body.status).toBe('active');
  });

  it('9. supports full edits on unbilled leases, soft-delete voiding, and append-only audit logs', async () => {
    // Create a second tenant to verify tenant reassignment before billing
    const tenant2Res = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('x-organization-id', orgA)
      .send({
        tenantType: 'individual',
        name: 'Meera Nair',
        phone: '+91 98450 99001',
      })
      .expect(201);
    const tenant2Id = tenant2Res.body.id;

    // Create a draft lease on space2Id (which is available after test 7)
    const draftRes = await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseType: 'residential',
        status: 'draft',
        spaceIds: [space2Id],
        startDate: '2026-12-01',
        endDate: '2027-11-30',
        monthlyRentPaise: 400_000,
        notes: 'Initial draft note',
      })
      .expect(201);
    const editLeaseId = draftRes.body.id;
    expect(draftRes.body.canEditIdentity).toBe(true);
    expect(draftRes.body.canVoid).toBe(true);
    expect(draftRes.body.auditLogs).toHaveLength(1);
    expect(draftRes.body.auditLogs[0].action).toBe('created');

    // Edit tenant, startDate, rent, and notes on the draft lease
    const updatedDraft = await request(app.getHttpServer())
      .put(`/api/v1/leases/${editLeaseId}`)
      .set('x-organization-id', orgA)
      .send({
        tenantId: tenant2Id,
        startDate: '2026-12-05',
        monthlyRentPaise: 450_000,
        notes: 'Corrected tenant and start date',
        changeReason: 'Typo fix before activation',
      })
      .expect(200);

    expect(updatedDraft.body.tenantId).toBe(tenant2Id);
    expect(updatedDraft.body.startDate).toBe('2026-12-05');
    expect(updatedDraft.body.monthlyRentPaise).toBe(450_000);
    expect(updatedDraft.body.termHistory).toHaveLength(1);
    expect(updatedDraft.body.auditLogs[0].action).toBe('updated');
    expect(updatedDraft.body.auditLogs[0].reason).toBe(
      'Typo fix before activation',
    );
    expect(updatedDraft.body.auditLogs[0].changes.tenantId).toEqual({
      from: tenantId,
      to: tenant2Id,
    });

    // Activate, then void (soft-delete) before any billing -> space returns to available
    await request(app.getHttpServer())
      .post(`/api/v1/leases/${editLeaseId}/activate`)
      .set('x-organization-id', orgA)
      .expect(201);

    const voided = await request(app.getHttpServer())
      .post(`/api/v1/leases/${editLeaseId}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Created in error during onboarding' })
      .expect(201);

    expect(voided.body.status).toBe('void');
    expect(voided.body.voidReason).toBe('Created in error during onboarding');
    expect(voided.body.canVoid).toBe(false);
    expect(voided.body.auditLogs[0].action).toBe('voided');

    const space2AfterVoid = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space2Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(space2AfterVoid.body.status).toBe('available');

    // Excluded from default list, visible when filtering status=void
    const defaultList = await request(app.getHttpServer())
      .get('/api/v1/leases')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(
      defaultList.body.some((l: { id: string }) => l.id === editLeaseId),
    ).toBe(false);

    const voidList = await request(app.getHttpServer())
      .get('/api/v1/leases?status=void')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(
      voidList.body.some((l: { id: string }) => l.id === editLeaseId),
    ).toBe(true);

    // Billed lease cannot be voided or have tenant/spaces rewritten
    await request(app.getHttpServer())
      .post(`/api/v1/leases/${leaseId}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Should fail because billed' })
      .expect(409);

    await request(app.getHttpServer())
      .put(`/api/v1/leases/${renewedLeaseId}`)
      .set('x-organization-id', orgA)
      .send({ notes: 'Should fail on terminated lease' })
      .expect(409);
  });

  it('10. allows 1 active business and 1 active lease to coexist on the same non-lodge space and keeps status occupied until both end', async () => {
    // Create a business and assign it to space2Id (currently available)
    const bizRes = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('x-organization-id', orgA)
      .send({
        name: 'Co-Owned Retail Mart',
        businessType: 'retail_fmcg',
        contactName: 'Co-owner Partner',
      })
      .expect(201);
    const bizId = bizRes.body.id;

    const assignRes = await request(app.getHttpServer())
      .post(`/api/v1/businesses/${bizId}/assignments`)
      .set('x-organization-id', orgA)
      .send({
        spaceId: space2Id,
        startDate: '2026-12-01',
        assignmentType: 'internal_operation',
      })
      .expect(201);
    const assignmentId = assignRes.body.assignedSpaces[0].assignmentId;

    // Now create an active commercial lease on the same space2Id for the co-owner
    const coLeaseRes = await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseType: 'commercial',
        spaceIds: [space2Id],
        startDate: '2026-12-01',
        monthlyRentPaise: 1_500_000,
      })
      .expect(201);
    const coLeaseId = coLeaseRes.body.id;
    expect(coLeaseRes.body.status).toBe('active');

    // Space GET returns both assignedBusiness and activeLease
    const spaceCheck = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space2Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(spaceCheck.body.status).toBe('occupied');
    expect(spaceCheck.body.assignedBusiness.id).toBe(bizId);
    expect(spaceCheck.body.activeLease.id).toBe(coLeaseId);

    // Assigning a second business or second lease still fails with 409
    await request(app.getHttpServer())
      .post(`/api/v1/businesses/${bizId}/assignments`)
      .set('x-organization-id', orgA)
      .send({ spaceId: space2Id, startDate: '2026-12-01' })
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseType: 'commercial',
        spaceIds: [space2Id],
        startDate: '2026-12-01',
        monthlyRentPaise: 1_000_000,
      })
      .expect(409);

    // Terminating business assignment while lease is still active keeps space occupied
    await request(app.getHttpServer())
      .post(`/api/v1/businesses/${bizId}/assignments/${assignmentId}/terminate`)
      .set('x-organization-id', orgA)
      .expect(201);

    const spaceAfterBizTerm = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space2Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(spaceAfterBizTerm.body.status).toBe('occupied');
    expect(spaceAfterBizTerm.body.assignedBusiness).toBeNull();
    expect(spaceAfterBizTerm.body.activeLease.id).toBe(coLeaseId);

    // Terminating the remaining lease returns space to available
    await request(app.getHttpServer())
      .post(`/api/v1/leases/${coLeaseId}/terminate`)
      .set('x-organization-id', orgA)
      .send({ terminationReason: 'Partnership ended' })
      .expect(201);

    const spaceAfterBoth = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space2Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(spaceAfterBoth.body.status).toBe('available');
    expect(spaceAfterBoth.body.activeLease).toBeNull();
  });

  it('11. voids unpaid charges and unblocks lease startDate edits & voiding after full reversal', async () => {
    const lseRes = await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseType: 'commercial',
        spaceIds: [space2Id],
        startDate: '2026-12-01',
        monthlyRentPaise: 1_200_000,
      })
      .expect(201);
    const testLeaseId = lseRes.body.id;

    // Generate 1 charge + record 1 receipt
    const genRes = await request(app.getHttpServer())
      .post('/api/v1/rent/charges/generate')
      .set('x-organization-id', orgA)
      .send({ leaseId: testLeaseId, upToDate: '2026-12-31' })
      .expect(201);
    expect(genRes.body.createdCount).toBe(1);
    const testChargeId = genRes.body.charges[0].id;

    const payRes = await request(app.getHttpServer())
      .post('/api/v1/rent/payments')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseId: testLeaseId,
        paymentDate: '2026-12-05',
        amountPaise: 1_200_000,
        paymentMethod: 'UPI',
        allocations: [{ chargeId: testChargeId, amountPaise: 1_200_000 }],
      })
      .expect(201);
    const testPayId = payRes.body.id;

    // Locked while active charge + posted receipt exist
    const lockedLease = await request(app.getHttpServer())
      .get(`/api/v1/leases/${testLeaseId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(lockedLease.body.canEditIdentity).toBe(false);
    expect(lockedLease.body.canVoid).toBe(false);

    // Voiding a paid charge is rejected until receipt is reversed
    await request(app.getHttpServer())
      .post(`/api/v1/rent/charges/${testChargeId}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Cannot void paid charge' })
      .expect(409);

    // Reverse receipt, then void the unpaid charge
    await request(app.getHttpServer())
      .post(`/api/v1/rent/payments/${testPayId}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Test receipt reversed' })
      .expect(201);

    const voidedCharge = await request(app.getHttpServer())
      .post(`/api/v1/rent/charges/${testChargeId}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Test charge voided' })
      .expect(201);
    expect(voidedCharge.body.status).toBe('void');

    // Lease is now unlocked for startDate correction and voiding
    const unlockedLease = await request(app.getHttpServer())
      .get(`/api/v1/leases/${testLeaseId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(unlockedLease.body.canEditIdentity).toBe(true);
    expect(unlockedLease.body.canVoid).toBe(true);

    const editedStart = await request(app.getHttpServer())
      .put(`/api/v1/leases/${testLeaseId}`)
      .set('x-organization-id', orgA)
      .send({
        startDate: '2026-12-10',
        changeReason:
          'Corrected start date after reversing test charge/receipt',
      })
      .expect(200);
    expect(editedStart.body.startDate).toBe('2026-12-10');
    expect(editedStart.body.termHistory[0].effectiveFrom).toBe('2026-12-10');

    // Voiding the lease returns space2Id to available
    const voidedLease = await request(app.getHttpServer())
      .post(`/api/v1/leases/${testLeaseId}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Clean reset after test entries' })
      .expect(201);
    expect(voidedLease.body.status).toBe('void');

    const space2Final = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space2Id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(space2Final.body.status).toBe('available');
  });

  it('12. paginates rent charges/payments and supports atomic bulk-void on unpaid charges', async () => {
    const bulkLeaseRes = await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseType: 'commercial',
        spaceIds: [space2Id],
        startDate: '2026-10-01',
        monthlyRentPaise: 1_000_000,
      })
      .expect(201);
    const bulkLeaseId = bulkLeaseRes.body.id;

    // Generate 3 monthly charges (Oct, Nov, Dec)
    const genRes = await request(app.getHttpServer())
      .post('/api/v1/rent/charges/generate')
      .set('x-organization-id', orgA)
      .send({ leaseId: bulkLeaseId, upToDate: '2026-12-31' })
      .expect(201);
    expect(genRes.body.createdCount).toBe(3);
    const [chgOct, chgNov, chgDec] = genRes.body.charges;

    // Paginated charges query returns page metadata and respects limit
    const page1 = await request(app.getHttpServer())
      .get(`/api/v1/rent/charges?leaseId=${bulkLeaseId}&page=1&limit=2`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(page1.body.total).toBe(3);
    expect(page1.body.totalPages).toBe(2);
    expect(page1.body.page).toBe(1);
    expect(page1.body.items).toHaveLength(2);

    const page2 = await request(app.getHttpServer())
      .get(`/api/v1/rent/charges?leaseId=${bulkLeaseId}&page=2&limit=2`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(page2.body.items).toHaveLength(1);

    // Paginated payments query works cleanly
    const payPage = await request(app.getHttpServer())
      .get('/api/v1/rent/payments?page=1&limit=2')
      .set('x-organization-id', orgA)
      .expect(200);
    expect(payPage.body.page).toBe(1);
    expect(payPage.body.limit).toBe(2);
    expect(Array.isArray(payPage.body.items)).toBe(true);

    // Record payment on chgOct so bulk-void including chgOct fails atomically
    await request(app.getHttpServer())
      .post('/api/v1/rent/payments')
      .set('x-organization-id', orgA)
      .send({
        tenantId,
        leaseId: bulkLeaseId,
        paymentDate: '2026-10-05',
        amountPaise: 1_000_000,
        paymentMethod: 'UPI',
        allocations: [{ chargeId: chgOct.id, amountPaise: 1_000_000 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/rent/charges/bulk-void')
      .set('x-organization-id', orgA)
      .send({
        chargeIds: [chgOct.id, chgNov.id],
        reason: 'Should reject because Oct is paid',
      })
      .expect(409);

    // Verify chgNov was NOT voided due to atomic rollback
    const novCheck = await request(app.getHttpServer())
      .get(`/api/v1/rent/charges/${chgNov.id}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(novCheck.body.status).toBe('pending');

    // Bulk-void the two unpaid charges (Nov + Dec)
    const bulkVoidRes = await request(app.getHttpServer())
      .post('/api/v1/rent/charges/bulk-void')
      .set('x-organization-id', orgA)
      .send({
        chargeIds: [chgNov.id, chgDec.id],
        reason: 'Clearing unused test months',
      })
      .expect(201);
    expect(bulkVoidRes.body.voidedCount).toBe(2);
    expect(
      bulkVoidRes.body.charges.every(
        (c: { status: string }) => c.status === 'void',
      ),
    ).toBe(true);

    // Default paginated charges excludes voided charges; status=void shows them
    const activeAfterBulk = await request(app.getHttpServer())
      .get(`/api/v1/rent/charges?leaseId=${bulkLeaseId}&page=1&limit=10`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(activeAfterBulk.body.total).toBe(1);

    const voidAfterBulk = await request(app.getHttpServer())
      .get(
        `/api/v1/rent/charges?leaseId=${bulkLeaseId}&status=void&page=1&limit=10`,
      )
      .set('x-organization-id', orgA)
      .expect(200);
    expect(voidAfterBulk.body.total).toBe(2);
  });
});
