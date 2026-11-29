import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';

describe('Shop Inventory, POS & Expenses E2E Test', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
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
  });

  afterAll(async () => {
    await app.close();
  });

  it('1. GET /api/v1/businesses - lists shops on property', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/businesses')
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(2);
    expect(res.body.some((b: any) => b.id === 'biz-snack')).toBe(true);
    expect(res.body.some((b: any) => b.id === 'biz-biryani')).toBe(true);
  });

  it('2. GET /api/v1/inventory/biz-snack/barcode/8901491101837 - barcode scanner product lookup', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/inventory/biz-snack/barcode/8901491101837')
      .expect(200);

    expect(res.body.name).toBe("Lay's Magic Masala 50g");
    expect(res.body.barcode).toBe('8901491101837');
    expect(res.body.sellingPricePaise).toBe(2000); // ₹20.00
  });

  it('3. POST /api/v1/pos/biz-snack/checkout - processes sale with Cash & change', async () => {
    // Lookup product first
    const prodRes = await request(app.getHttpServer())
      .get('/api/v1/inventory/biz-snack/barcode/8901491101837')
      .expect(200);

    const initialStock = prodRes.body.currentStock;

    // Checkout 2 packets with ₹50 (5000 paise) cash tendered
    const checkoutRes = await request(app.getHttpServer())
      .post('/api/v1/pos/biz-snack/checkout')
      .send({
        paymentMethod: 'CASH',
        cashTenderedPaise: 5000,
        items: [
          {
            productId: prodRes.body.id,
            quantity: 2,
          },
        ],
      })
      .expect(201);

    expect(checkoutRes.body.orderNumber).toMatch(/^INV-/);
    expect(checkoutRes.body.totalPaise).toBe(4000); // ₹40.00
    expect(checkoutRes.body.cashTenderedPaise).toBe(5000);
    expect(checkoutRes.body.changeReturnedPaise).toBe(1000); // ₹10.00 change

    // Check stock was decremented by 2
    const checkStock = await request(app.getHttpServer())
      .get(`/api/v1/inventory/product/${prodRes.body.id}`)
      .expect(200);

    expect(checkStock.body.currentStock).toBe(initialStock - 2);

    // 4. Verify printable receipt generation
    const receiptRes = await request(app.getHttpServer())
      .get(`/api/v1/pos/order/${checkoutRes.body.id}/receipt`)
      .expect(200);

    expect(receiptRes.body.shopName).toBe('Sri Krishna Snacks & FMCG');
    expect(receiptRes.body.totalRupees).toBe('40.00');
    expect(receiptRes.body.cashTenderedRupees).toBe('50.00');
    expect(receiptRes.body.changeReturnedRupees).toBe('10.00');
    expect(receiptRes.body.items[0].productName).toBe("Lay's Magic Masala 50g");
  });

  it('5. POST /api/v1/expenses/biz-snack - logs daily expense to replace paper diary', async () => {
    const today = new Date().toISOString().split('T')[0];

    const res = await request(app.getHttpServer())
      .post('/api/v1/expenses/biz-snack')
      .send({
        expenseDate: today,
        category: 'PACKAGING',
        amountPaise: 20000, // ₹200.00
        paymentMode: 'CASH',
        payee: 'Local Paper Pouch Vendor',
        notes: 'Paper bags for customer takeaway',
      })
      .expect(201);

    expect(res.body.id).toBeDefined();
    expect(res.body.amountPaise).toBe(20000);
    expect(res.body.payee).toBe('Local Paper Pouch Vendor');
  });

  it('6. GET /api/v1/expenses/biz-snack/reconciliation - calculates day-end cash balance', async () => {
    const today = new Date().toISOString().split('T')[0];

    const res = await request(app.getHttpServer())
      .get(`/api/v1/expenses/biz-snack/reconciliation?date=${today}&openingCash=1000`)
      .expect(200);

    expect(res.body.businessId).toBe('biz-snack');
    expect(res.body.openingCashPaise).toBe(100000); // ₹1,000 float
    expect(res.body.netCashTodayPaise).toBeDefined();
    expect(res.body.totalCashSalesPaise).toBeGreaterThanOrEqual(4000);
    expect(res.body.summaryFormatted.expectedCashInDrawer).toBeDefined();
  });
});
