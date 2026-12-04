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

describe('Phase 3 - Finance, Cash Flow, Audit Trail & Reconciliation (e2e)', () => {
  let app: NestFastifyApplication;
  const orgA = `org-p3-a-${Date.now()}`;
  const orgB = `org-p3-b-${Date.now()}`;

  let propertyId: string;
  let businessId: string;
  let leaseId: string;
  let rentPaymentId: string;

  let bankAccountId: string;
  let cashAccountId: string;
  let incomeCategoryId: string;
  let expenseCategoryId: string;

  let incomeTxId: string;
  let expenseTxId: string;

  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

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
      .ensureOrganization(orgA, 'Phase 3 Org A');
    await app
      .get(OrganizationsService)
      .ensureOrganization(orgB, 'Phase 3 Org B');

    // Seed property -> building -> floor -> space, business, tenant, lease, rent payment
    const prop = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('x-organization-id', orgA)
      .send({
        name: 'Emerald Plaza',
        addressLine1: '18 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
      })
      .expect(201);
    propertyId = prop.body.id;

    const bld = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/buildings`)
      .set('x-organization-id', orgA)
      .send({ name: 'North Wing' })
      .expect(201);

    const flr = await request(app.getHttpServer())
      .post(`/api/v1/buildings/${bld.body.id}/floors`)
      .set('x-organization-id', orgA)
      .send({ floorNumber: 1, name: 'First Floor', sortOrder: 1 })
      .expect(201);

    const sp = await request(app.getHttpServer())
      .post(`/api/v1/floors/${flr.body.id}/spaces`)
      .set('x-organization-id', orgA)
      .send({
        identifier: 'Unit 101',
        displayName: '1BHK Suite',
        spaceType: 'residential',
      })
      .expect(201);

    const biz = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('x-organization-id', orgA)
      .send({
        name: 'Emerald Cafe',
        businessType: 'food_beverage',
      })
      .expect(201);
    businessId = biz.body.id;

    const ten = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('x-organization-id', orgA)
      .send({
        tenantType: 'individual',
        name: 'Kavya Rao',
        phone: '+91 99000 11223',
      })
      .expect(201);

    const lease = await request(app.getHttpServer())
      .post('/api/v1/leases')
      .set('x-organization-id', orgA)
      .send({
        tenantId: ten.body.id,
        spaceIds: [sp.body.id],
        startDate: todayIst,
        monthlyRentPaise: 2_000_000, // ₹20,000
        securityDepositPaise: 5_000_000,
        depositPaidPaise: 5_000_000, // ₹50,000 refundable deposit (must stay excluded from operating income)
      })
      .expect(201);
    leaseId = lease.body.id;

    const pay = await request(app.getHttpServer())
      .post('/api/v1/rent/payments')
      .set('x-organization-id', orgA)
      .send({
        tenantId: ten.body.id,
        leaseId,
        paymentDate: todayIst,
        amountPaise: 2_000_000,
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-P3-RENT-1',
      })
      .expect(201);
    rentPaymentId = pay.body.id;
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

  it('1. provisions default accounts & categories and allows creating custom ones', async () => {
    const accRes = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .expect(200);

    expect(accRes.body.length).toBeGreaterThanOrEqual(3);
    bankAccountId = accRes.body.find(
      (a: { accountType: string }) => a.accountType === 'bank',
    ).id;
    cashAccountId = accRes.body.find(
      (a: { accountType: string }) => a.accountType === 'cash',
    ).id;

    const customAcc = await request(app.getHttpServer())
      .post('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .send({
        name: 'Reserve Maintenance Fund',
        accountType: 'bank',
        openingBalancePaise: 100_000,
      })
      .expect(201);
    expect(customAcc.body.currentBalancePaise).toBe(100_000);

    const catRes = await request(app.getHttpServer())
      .get('/api/v1/finance/categories')
      .set('x-organization-id', orgA)
      .expect(200);

    incomeCategoryId = catRes.body.find(
      (c: { kind: string; name: string }) =>
        c.kind === 'income' && c.name === 'Other Income',
    ).id;
    expenseCategoryId = catRes.body.find(
      (c: { kind: string; name: string }) =>
        c.kind === 'expense' && c.name === 'Property Maintenance',
    ).id;

    const customCat = await request(app.getHttpServer())
      .post('/api/v1/finance/categories')
      .set('x-organization-id', orgA)
      .send({ name: 'Solar Upkeep', kind: 'expense' })
      .expect(201);
    expect(customCat.body.name).toBe('Solar Upkeep');
  });

  it('2. records income, expense, and transfers with allocations & tenant isolation', async () => {
    const inc = await request(app.getHttpServer())
      .post('/api/v1/finance/transactions')
      .set('x-organization-id', orgA)
      .send({
        transactionDate: todayIst,
        transactionType: 'income',
        accountId: bankAccountId,
        categoryId: incomeCategoryId,
        amountPaise: 500_000, // ₹5,000
        paymentMethod: 'BANK_TRANSFER',
        counterparty: 'Billboard Ad Partner',
        propertyId,
        attachmentName: 'ad-invoice.pdf',
        attachmentUrl: 'https://files.example.in/ad-invoice.pdf',
      })
      .expect(201);
    incomeTxId = inc.body.id;

    // Org B cannot read Org A's transaction
    await request(app.getHttpServer())
      .get(`/api/v1/finance/transactions/${incomeTxId}`)
      .set('x-organization-id', orgB)
      .expect(404);

    const exp = await request(app.getHttpServer())
      .post('/api/v1/finance/transactions')
      .set('x-organization-id', orgA)
      .send({
        transactionDate: todayIst,
        transactionType: 'expense',
        accountId: cashAccountId,
        categoryId: expenseCategoryId,
        amountPaise: 150_000, // ₹1,500
        paymentMethod: 'CASH',
        counterparty: 'Kaveri Plumbing',
        propertyId,
        businessId,
      })
      .expect(201);
    expenseTxId = exp.body.id;

    // Internal transfer (excluded from P&L)
    await request(app.getHttpServer())
      .post('/api/v1/finance/transactions')
      .set('x-organization-id', orgA)
      .send({
        transactionDate: todayIst,
        transactionType: 'transfer',
        accountId: bankAccountId,
        transferAccountId: cashAccountId,
        amountPaise: 200_000, // ₹2,000
        paymentMethod: 'BANK_TRANSFER',
        notes: 'Petty cash withdrawal',
      })
      .expect(201);

    const sumRes = await request(app.getHttpServer())
      .get(`/api/v1/finance/summary?fromDate=${todayIst}&toDate=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);

    // Rent (2,000,000) + direct income (500,000) = 2,500,000; deposit (5,000,000) excluded!
    expect(sumRes.body.rentIncomePaise).toBe(2_000_000);
    expect(sumRes.body.directIncomePaise).toBe(500_000);
    expect(sumRes.body.totalIncomePaise).toBe(2_500_000);
    expect(sumRes.body.totalExpensePaise).toBe(150_000);
    expect(sumRes.body.netCashFlowPaise).toBe(2_350_000);
    expect(sumRes.body.transfersPaise).toBe(200_000);
    expect(sumRes.body.netDepositsPaise).toBe(5_000_000);
  });

  it('3. reconciles rent payment to an account without double-counting and blocks duplicate linking', async () => {
    const recBefore = await request(app.getHttpServer())
      .get(
        `/api/v1/finance/reconciliation?fromDate=${todayIst}&toDate=${todayIst}`,
      )
      .set('x-organization-id', orgA)
      .expect(200);
    expect(recBefore.body.rentPayments.unlinkedCount).toBe(1);
    expect(recBefore.body.deposits.netHeldPaise).toBe(5_000_000);

    await request(app.getHttpServer())
      .post(`/api/v1/finance/reconcile/rent-payment/${rentPaymentId}`)
      .set('x-organization-id', orgA)
      .send({ accountId: bankAccountId })
      .expect(201);

    // Duplicate reconciliation of same receipt is rejected
    await request(app.getHttpServer())
      .post(`/api/v1/finance/reconcile/rent-payment/${rentPaymentId}`)
      .set('x-organization-id', orgA)
      .send({ accountId: bankAccountId })
      .expect(409);

    // Summary totalIncomePaise MUST remain 2,500,000 (not 4,500,000!)
    const sumAfter = await request(app.getHttpServer())
      .get(`/api/v1/finance/summary?fromDate=${todayIst}&toDate=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(sumAfter.body.rentIncomePaise).toBe(2_000_000);
    expect(sumAfter.body.directIncomePaise).toBe(500_000);
    expect(sumAfter.body.totalIncomePaise).toBe(2_500_000);

    // Bank account balance reflects 500,000 - 200,000 transfer + 2,000,000 rent = 2,300,000
    const accAfter = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .expect(200);
    const bankAcc = accAfter.body.find(
      (a: { id: string }) => a.id === bankAccountId,
    );
    expect(bankAcc.currentBalancePaise).toBe(2_300_000);
  });

  it('4. supports auditable correction, partial refund, reversal, and CSV export', async () => {
    // Correct expense from 150,000 -> 175,000
    const corrected = await request(app.getHttpServer())
      .post(`/api/v1/finance/transactions/${expenseTxId}/correct`)
      .set('x-organization-id', orgA)
      .send({
        reason: 'Bill included ₹250 pipe fittings',
        amountPaise: 175_000,
      })
      .expect(201);
    expect(corrected.body.sourceType).toBe('correction');
    expect(corrected.body.relatedTransactionId).toBe(expenseTxId);

    const oldExp = await request(app.getHttpServer())
      .get(`/api/v1/finance/transactions/${expenseTxId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(oldExp.body.status).toBe('reversed');

    // Partial refund ₹1,000 (100,000 paise) on incomeTxId (500,000 paise)
    const refund = await request(app.getHttpServer())
      .post(`/api/v1/finance/transactions/${incomeTxId}/refund`)
      .set('x-organization-id', orgA)
      .send({
        amountPaise: 100_000,
        reason: 'Pro-rata ad slot cancellation',
      })
      .expect(201);
    expect(refund.body.transactionType).toBe('refund');

    // Over-refunding (> remaining 400,000) fails with 400
    await request(app.getHttpServer())
      .post(`/api/v1/finance/transactions/${incomeTxId}/refund`)
      .set('x-organization-id', orgA)
      .send({
        amountPaise: 450_000,
        reason: 'Exceeds original income',
      })
      .expect(400);

    // Reverse the corrected expense and verify duplicate reversal fails with 409
    const rev = await request(app.getHttpServer())
      .post(`/api/v1/finance/transactions/${corrected.body.id}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Paid personally, not from business cash' })
      .expect(201);
    expect(rev.body.status).toBe('reversed');

    await request(app.getHttpServer())
      .post(`/api/v1/finance/transactions/${corrected.body.id}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Duplicate reversal' })
      .expect(409);

    // Final summary: 2,000,000 rent + (500,000 - 100,000 refund) = 2,400,000 income; 0 expenses
    const sumFinal = await request(app.getHttpServer())
      .get(`/api/v1/finance/summary?fromDate=${todayIst}&toDate=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(sumFinal.body.totalIncomePaise).toBe(2_400_000);
    expect(sumFinal.body.totalExpensePaise).toBe(0);
    expect(sumFinal.body.netCashFlowPaise).toBe(2_400_000);

    // CSV export returns header + rows
    const csvRes = await request(app.getHttpServer())
      .get(`/api/v1/finance/export.csv?fromDate=${todayIst}&toDate=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Transaction No,Date (IST),Type,Status');
    expect(csvRes.text).toContain('Billboard Ad Partner');
  });

  it('5. automatically reverses linked Finance ledger entry when a reconciled rent payment is reversed', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/rent/payments/${rentPaymentId}/reverse`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Cheque / UPI bounced after reconciliation' })
      .expect(201);

    const txRes = await request(app.getHttpServer())
      .get('/api/v1/finance/transactions')
      .set('x-organization-id', orgA)
      .expect(200);

    const linkedRentTx = txRes.body.find(
      (t: { sourceType: string; sourceId?: string | null }) =>
        t.sourceType === 'rent_payment' && t.sourceId === rentPaymentId,
    );
    expect(linkedRentTx).toBeDefined();
    expect(linkedRentTx.status).toBe('reversed');
    expect(linkedRentTx.reversalReason).toContain(
      'Cheque / UPI bounced after reconciliation',
    );

    // Bank account balance drops by 2,000,000 (500,000 income - 200,000 transfer - 100,000 refund = 200,000)
    const accRes = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .expect(200);
    const bankAcc = accRes.body.find(
      (a: { id: string }) => a.id === bankAccountId,
    );
    expect(bankAcc.currentBalancePaise).toBe(200_000);

    // Summary excludes reversed rent payment
    const sumRes = await request(app.getHttpServer())
      .get(`/api/v1/finance/summary?fromDate=${todayIst}&toDate=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(sumRes.body.rentIncomePaise).toBe(0);
    expect(sumRes.body.totalIncomePaise).toBe(400_000);
  });
});
