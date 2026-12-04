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

describe('Retail & Cafe POS - Barcode, OTC Items, Ledger Sync & Voiding (e2e)', () => {
  let app: NestFastifyApplication;
  const orgA = `org-pos-a-${Date.now()}`;
  const orgB = `org-pos-b-${Date.now()}`;
  const testRefBarcode = `890999${Date.now().toString().slice(-7)}`;

  let businessId: string;
  let productId: string;
  let mixedOrderId: string;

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

    await app.get(OrganizationsService).ensureOrganization(orgA, 'POS Org A');
    await app.get(OrganizationsService).ensureOrganization(orgB, 'POS Org B');

    const biz = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('x-organization-id', orgA)
      .send({
        name: 'Corner Cafe & Mart',
        businessType: 'food_beverage',
        gstin: '19AABCU9603R1ZM',
        address: '12 Park Street, Kolkata 700016',
        stateName: 'West Bengal',
      })
      .expect(201);
    businessId = biz.body.id;

    const prod = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products`)
      .set('x-organization-id', orgA)
      .send({
        name: 'Cold Brew Bottle 250ml',
        sku: 'CB-250',
        barcode: '8901234567890',
        category: 'Beverages',
        costPricePaise: 5000,
        sellingPricePaise: 9000, // ₹90.00
        currentStock: 20,
        unit: 'bottle',
      })
      .expect(201);
    productId = prod.body.id;
  });

  afterAll(async () => {
    try {
      const db = app.get(DatabaseService);
      await db.tenantQuery(
        orgA,
        'DELETE FROM barcode_reference WHERE barcode = $1',
        [testRefBarcode],
      );
      await db.tenantQuery(orgA, 'DELETE FROM organizations WHERE id = $1', [
        orgA,
      ]);
      await db.tenantQuery(orgB, 'DELETE FROM organizations WHERE id = $1', [
        orgB,
      ]);
    } catch {
      // ignore cleanup errors
    }
    await app.close();
  });

  it('1. scans barcode to capture inventory item and charges mixed invoice with OTC item + ledger sync', async () => {
    const scanRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/barcode/8901234567890`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(scanRes.body.id).toBe(productId);
    expect(scanRes.body.sellingPricePaise).toBe(9000);

    // Checkout: 2 barcoded bottles (₹180) + 1 custom OTC masala chai (₹35) = ₹215 (21500 paise)
    const checkout = await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/checkout`)
      .set('x-organization-id', orgA)
      .send({
        paymentMethod: 'UPI',
        postToLedger: true,
        items: [
          { itemType: 'inventory', productId, quantity: 2 },
          {
            itemType: 'custom_otc',
            customName: 'Masala Chai (OTC)',
            unitPricePaise: 3500,
            quantity: 1,
          },
        ],
      })
      .expect(201);

    mixedOrderId = checkout.body.id;
    expect(checkout.body.totalPaise).toBe(21_500);
    expect(checkout.body.items).toHaveLength(2);
    expect(checkout.body.financeTransactionId).toBeTruthy();
    expect(checkout.body.invoiceNumber).toMatch(/^INV-\d{4}-\d{2}-\d{6}$/);

    // Verify stock decremented from 20 -> 18
    const prodAfter = await request(app.getHttpServer())
      .get(`/api/v1/inventory/product/${productId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(prodAfter.body.currentStock).toBe(18);

    // Org B cannot access Org A's order or receipt
    await request(app.getHttpServer())
      .get(`/api/v1/pos/order/${mixedOrderId}`)
      .set('x-organization-id', orgB)
      .expect(404);

    // Verify Finance summary counts POS revenue ONCE (no double counting) and UPI account updated
    const finSummary = await request(app.getHttpServer())
      .get(`/api/v1/finance/summary?fromDate=${todayIst}&toDate=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(finSummary.body.posSalesIncomePaise).toBe(21_500);
    expect(finSummary.body.totalIncomePaise).toBe(21_500);

    const accRes = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .expect(200);
    const upiAcc = accRes.body.find(
      (a: { accountType: string }) => a.accountType === 'upi',
    );
    expect(upiAcc.currentBalancePaise).toBe(21_500);

    // Optional on-demand receipt includes both inventory & custom OTC items
    const receipt = await request(app.getHttpServer())
      .get(`/api/v1/pos/order/${mixedOrderId}/receipt`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(receipt.body.totalRupees).toBe('215.00');
    expect(receipt.body.items).toHaveLength(2);
    const otcReceiptItem = receipt.body.items.find(
      (i: { itemType?: string }) => i.itemType === 'custom_otc',
    );
    expect(otcReceiptItem).toBeDefined();
    expect(otcReceiptItem.productName).toBe('Masala Chai (OTC)');

    // GST tax invoice fields are derived from the immutable order and supplier
    expect(receipt.body.isTaxInvoice).toBe(true);
    expect(receipt.body.invoiceNumber).toBe(checkout.body.invoiceNumber);
    expect(receipt.body.sellerGstin).toBe('19AABCU9603R1ZM');
    expect(receipt.body.sellerAddress).toBe('12 Park Street, Kolkata 700016');
    expect(receipt.body.placeOfSupply).toBe('West Bengal');
    expect(receipt.body.taxSummary).toBeInstanceOf(Array);
    expect(receipt.body.amountInWords).toContain('Rupees');
    expect(receipt.body.orderNumber).toBe(checkout.body.orderNumber);
  });

  it('2. voids a POS order, restores inventory stock, and reverses the Finance ledger transaction', async () => {
    const voidRes = await request(app.getHttpServer())
      .post(`/api/v1/pos/order/${mixedOrderId}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Customer cancelled order before pickup' })
      .expect(201);

    expect(voidRes.body.status).toBe('VOIDED');
    expect(voidRes.body.voidReason).toBe(
      'Customer cancelled order before pickup',
    );

    // Duplicate void rejected
    await request(app.getHttpServer())
      .post(`/api/v1/pos/order/${mixedOrderId}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Duplicate' })
      .expect(409);

    // Stock restored 18 -> 20
    const prodAfterVoid = await request(app.getHttpServer())
      .get(`/api/v1/inventory/product/${productId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(prodAfterVoid.body.currentStock).toBe(20);

    // Finance income & UPI account balance returned to 0
    const finSummaryAfter = await request(app.getHttpServer())
      .get(`/api/v1/finance/summary?fromDate=${todayIst}&toDate=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(finSummaryAfter.body.posSalesIncomePaise).toBe(0);
    expect(finSummaryAfter.body.totalIncomePaise).toBe(0);

    const accAfter = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('x-organization-id', orgA)
      .expect(200);
    const upiAccAfter = accAfter.body.find(
      (a: { accountType: string }) => a.accountType === 'upi',
    );
    expect(upiAccAfter.currentBalancePaise).toBe(0);
  });

  it('3. imports barcode_reference, auto-fills on scan, bulk-imports CSV with MRP/GST, and bills GST items', async () => {
    // 1. Seed barcode_reference via bulk-import endpoint
    const refImport = await request(app.getHttpServer())
      .post('/api/v1/inventory/barcode-reference/bulk-import')
      .set('x-organization-id', orgA)
      .send({
        csvText: [
          'code,product_name,brands,quantity,categories_en',
          `${testRefBarcode},Masala Oats Classic,Saffola,400g,"en:breakfasts,en:oats"`,
        ].join('\n'),
      })
      .expect(201);
    expect(refImport.body.importedCount).toBe(1);

    // 2. Scan unknown barcode -> found_in_reference
    const scanRefRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/scan/${testRefBarcode}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(scanRefRes.body.status).toBe('found_in_reference');
    expect(scanRefRes.body.reference.name).toBe('Masala Oats Classic');
    expect(scanRefRes.body.reference.brand).toBe('Saffola');

    // 3. Bulk import products CSV (one enriched from barcode_reference, one GST-exclusive)
    const bulkRes = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products/bulk-import`)
      .set('x-organization-id', orgA)
      .send({
        csvText: [
          'name,sku,barcode,cost_price_rupees,mrp_rupees,selling_price_rupees,gst_percent,tax_inclusive,hsn_sac_code,current_stock',
          `,OATS-400,${testRefBarcode},120.00,160.00,157.50,5,true,11041200,15`,
          'Cafe Sandwich,CAFE-SANDWICH,,40.00,,100.00,5,false,996331,10',
        ].join('\n'),
      })
      .expect(201);
    expect(bulkRes.body.createdCount).toBe(2);
    expect(bulkRes.body.failedCount).toBe(0);

    // 4. Scan again -> now found_in_inventory with MRP & GST
    const scanInvRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/scan/${testRefBarcode}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(scanInvRes.body.status).toBe('found_in_inventory');
    expect(scanInvRes.body.product.name).toBe('Masala Oats Classic');
    expect(scanInvRes.body.product.mrpPaise).toBe(16000);
    expect(scanInvRes.body.product.gstRateBps).toBe(500);

    // Find exclusive cafe sandwich product
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/products?search=CAFE-SANDWICH`)
      .set('x-organization-id', orgA)
      .expect(200);
    const sandwichId = listRes.body[0].id as string;

    // 5. Checkout 1 inclusive oats (₹157.50 incl 5% GST -> ₹7.50 included) + 1 exclusive sandwich (₹100 + 5% = ₹105)
    const gstCheckout = await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/checkout`)
      .set('x-organization-id', orgA)
      .send({
        paymentMethod: 'CASH',
        cashTenderedPaise: 30000,
        postToLedger: false,
        items: [
          {
            itemType: 'inventory',
            productId: scanInvRes.body.product.id,
            quantity: 1,
          },
          { itemType: 'inventory', productId: sandwichId, quantity: 1 },
        ],
      })
      .expect(201);

    // Subtotal = 15750 + 10000 = 25750; Exclusive tax = 500; Total = 26250
    expect(gstCheckout.body.subtotalPaise).toBe(25750);
    expect(gstCheckout.body.taxPaise).toBe(500);
    expect(gstCheckout.body.totalPaise).toBe(26250);

    const receiptRes = await request(app.getHttpServer())
      .get(`/api/v1/pos/order/${gstCheckout.body.id}/receipt`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(receiptRes.body.includedTaxRupees).toBe('7.50');
    expect(receiptRes.body.taxRupees).toBe('5.00');
    expect(receiptRes.body.totalRupees).toBe('262.50');
  });

  it('4. manages saved OTC quick items with tenant isolation and bills them without affecting inventory stock', async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/otc-items`)
      .set('x-organization-id', orgA)
      .send({
        name: 'Filter Coffee Small',
        category: 'Hot Beverages',
        defaultPricePaise: 2500,
      })
      .expect(201);
    expect(created.body.name).toBe('Filter Coffee Small');
    expect(created.body.defaultPricePaise).toBe(2500);

    // Duplicate name rejected with 409
    await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/otc-items`)
      .set('x-organization-id', orgA)
      .send({
        name: 'filter coffee small',
        defaultPricePaise: 2500,
      })
      .expect(409);

    // Tenant isolation: Org B cannot list or modify Org A's OTC items
    const orgBList = await request(app.getHttpServer())
      .get(`/api/v1/pos/${businessId}/otc-items`)
      .set('x-organization-id', orgB)
      .expect(200);
    expect(orgBList.body).toEqual([]);

    await request(app.getHttpServer())
      .patch(`/api/v1/pos/${businessId}/otc-items/${created.body.id}`)
      .set('x-organization-id', orgB)
      .send({ defaultPricePaise: 3000 })
      .expect(404);

    // Update price & delete cleanly
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/pos/${businessId}/otc-items/${created.body.id}`)
      .set('x-organization-id', orgA)
      .send({ defaultPricePaise: 3000 })
      .expect(200);
    expect(updated.body.defaultPricePaise).toBe(3000);

    const listed = await request(app.getHttpServer())
      .get(`/api/v1/pos/${businessId}/otc-items`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].defaultPricePaise).toBe(3000);

    await request(app.getHttpServer())
      .delete(`/api/v1/pos/${businessId}/otc-items/${created.body.id}`)
      .set('x-organization-id', orgA)
      .expect(200);

    const listedAfterDelete = await request(app.getHttpServer())
      .get(`/api/v1/pos/${businessId}/otc-items`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(listedAfterDelete.body).toEqual([]);
  });

  it('5. copies products to a second business with the same SKU/barcode and rectifies stock via negative/positive adjustment', async () => {
    // Create second business under orgA
    const biz2 = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('x-organization-id', orgA)
      .send({
        name: 'Branch 2 Express Mart',
        businessType: 'retail_fmcg',
      })
      .expect(201);
    const secondBusinessId = biz2.body.id as string;

    // Create product with lowercase/spaced SKU -> normalized
    const srcProd = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products`)
      .set('x-organization-id', orgA)
      .send({
        name: 'Amul Taaza 500ml',
        sku: '  amul taaza 500ml  ',
        barcode: '8901262150118',
        category: 'Dairy',
        costPricePaise: 2500,
        mrpPaise: 2800,
        sellingPricePaise: 2800,
        gstRateBps: 0,
        currentStock: 100,
        unit: 'packet',
      })
      .expect(201);
    expect(srcProd.body.sku).toBe('AMUL-TAAZA-500ML');

    // Rectify accidental stock typo (100 -> 10) via negative ADJUSTMENT
    const rectDown = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/adjust-stock`)
      .set('x-organization-id', orgA)
      .send({
        productId: srcProd.body.id,
        quantityDelta: -90,
        type: 'ADJUSTMENT',
        notes: 'Opening stock typo correction (100 -> 10)',
      })
      .expect(201);
    expect(rectDown.body.product.currentStock).toBe(10);
    expect(rectDown.body.transaction.quantity).toBe(-90);
    expect(rectDown.body.transaction.balanceAfter).toBe(10);

    // Copy product to second business (same SKU & barcode, 0 stock by default)
    const copyRes = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products/copy`)
      .set('x-organization-id', orgA)
      .send({
        targetBusinessId: secondBusinessId,
        productIds: [srcProd.body.id],
        onConflict: 'skip',
        copyStock: false,
      })
      .expect(201);
    expect(copyRes.body.copiedCount).toBe(1);
    expect(copyRes.body.targetBusinessId).toBe(secondBusinessId);

    const targetScan = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${secondBusinessId}/scan/8901262150118`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(targetScan.body.status).toBe('found_in_inventory');
    expect(targetScan.body.product.sku).toBe('AMUL-TAAZA-500ML');
    expect(targetScan.body.product.currentStock).toBe(0);

    // Update source price and re-copy with onConflict: 'update'
    await request(app.getHttpServer())
      .put(`/api/v1/inventory/product/${srcProd.body.id}`)
      .set('x-organization-id', orgA)
      .send({ sellingPricePaise: 2700 })
      .expect(200);

    const updateCopyRes = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products/copy`)
      .set('x-organization-id', orgA)
      .send({
        targetBusinessId: secondBusinessId,
        productIds: [srcProd.body.id],
        onConflict: 'update',
      })
      .expect(201);
    expect(updateCopyRes.body.updatedCount).toBe(1);

    const targetAfterUpdate = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${secondBusinessId}/scan/8901262150118`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(targetAfterUpdate.body.product.sellingPricePaise).toBe(2700);
  });

  it('6. auto-syncs created/updated inventory products to barcode_reference and supports catalog sync endpoint', async () => {
    const syncBarcode = `890888${Date.now().toString().slice(-7)}`;

    const created = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products`)
      .set('x-organization-id', orgA)
      .send({
        name: 'Kesar Badam Milk 200ml',
        sku: `BADAM-${Date.now().toString().slice(-5)}`,
        barcode: syncBarcode,
        category: 'Dairy Beverages',
        brand: 'Amul',
        packSize: '200ml',
        costPricePaise: 2200,
        mrpPaise: 3000,
        sellingPricePaise: 3000,
        currentStock: 12,
        unit: 'bottle',
      })
      .expect(201);

    const refAfterCreate = await request(app.getHttpServer())
      .get(`/api/v1/inventory/barcode-reference/${syncBarcode}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(refAfterCreate.body.name).toBe('Kesar Badam Milk 200ml');
    expect(refAfterCreate.body.brand).toBe('Amul');

    await request(app.getHttpServer())
      .put(`/api/v1/inventory/product/${created.body.id}`)
      .set('x-organization-id', orgA)
      .send({ name: 'Amul Kool Kesar 200ml' })
      .expect(200);

    const refAfterUpdate = await request(app.getHttpServer())
      .get(`/api/v1/inventory/barcode-reference/${syncBarcode}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(refAfterUpdate.body.name).toBe('Amul Kool Kesar 200ml');

    const syncRes = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/barcode-reference/sync`)
      .set('x-organization-id', orgA)
      .expect(201);
    expect(syncRes.body.syncedCount).toBeGreaterThanOrEqual(2);
    expect(syncRes.body.totalReferenceCount).toBeGreaterThanOrEqual(2);

    const db = app.get(DatabaseService);
    await db.tenantQuery(
      orgA,
      'DELETE FROM barcode_reference WHERE barcode = $1',
      [syncBarcode],
    );
  });

  it('7. configures cafe OTC item GST & recipe BOM, deducts ingredients on checkout, blocks insufficient stock, and restores on void', async () => {
    const milkRes = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products`)
      .set('x-organization-id', orgA)
      .send({
        name: 'Toned Milk',
        sku: `MILK-${Date.now().toString().slice(-5)}`,
        category: 'Raw Ingredients',
        costPricePaise: 6,
        sellingPricePaise: 0,
        currentStock: 250,
        lowStockThreshold: 50,
        unit: 'ml',
      })
      .expect(201);
    const milkId = milkRes.body.id;

    const beansRes = await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/products`)
      .set('x-organization-id', orgA)
      .send({
        name: 'Espresso Beans',
        sku: `BEANS-${Date.now().toString().slice(-5)}`,
        category: 'Raw Ingredients',
        costPricePaise: 250,
        sellingPricePaise: 0,
        currentStock: 40,
        lowStockThreshold: 10,
        unit: 'g',
      })
      .expect(201);
    const beansId = beansRes.body.id;

    const capRes = await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/otc-items`)
      .set('x-organization-id', orgA)
      .send({
        name: 'Cappuccino',
        category: 'Hot Beverages',
        defaultPricePaise: 15000,
        gstRateBps: 500,
        taxInclusive: false,
      })
      .expect(201);
    expect(capRes.body.gstRateBps).toBe(500);
    expect(capRes.body.taxInclusive).toBe(false);
    const capId = capRes.body.id;

    const recipeRes = await request(app.getHttpServer())
      .put(`/api/v1/pos/${businessId}/otc-items/${capId}/recipe`)
      .set('x-organization-id', orgA)
      .send({
        ingredients: [
          { ingredientProductId: milkId, quantityPerUnit: 150 },
          { ingredientProductId: beansId, quantityPerUnit: 18 },
        ],
      })
      .expect(200);
    expect(recipeRes.body.recipeIngredients).toHaveLength(2);

    // Org B cannot access or mutate Org A's recipe or summary
    await request(app.getHttpServer())
      .put(`/api/v1/pos/${businessId}/otc-items/${capId}/recipe`)
      .set('x-organization-id', orgB)
      .send({ ingredients: [] })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/pos/${businessId}/daily-summary`)
      .set('x-organization-id', orgB)
      .expect(404);

    // 2 units need 300ml milk (> 250ml in stock) -> must reject & keep stock unchanged
    await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/checkout`)
      .set('x-organization-id', orgA)
      .send({
        paymentMethod: 'UPI',
        items: [{ itemType: 'custom_otc', otcItemId: capId, quantity: 2 }],
      })
      .expect(400);

    // 1 unit succeeds -> exclusive 5% GST (₹7.50) + ingredients deducted
    const orderRes = await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/checkout`)
      .set('x-organization-id', orgA)
      .send({
        paymentMethod: 'UPI',
        items: [{ itemType: 'custom_otc', otcItemId: capId, quantity: 1 }],
      })
      .expect(201);
    expect(orderRes.body.subtotalPaise).toBe(15000);
    expect(orderRes.body.taxPaise).toBe(750);
    expect(orderRes.body.totalPaise).toBe(15750);

    const invAfterCheckout = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/products`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(
      invAfterCheckout.body.find((p: { id: string }) => p.id === milkId)
        .currentStock,
    ).toBe(100);
    expect(
      invAfterCheckout.body.find((p: { id: string }) => p.id === beansId)
        .currentStock,
    ).toBe(22);

    // Void restores recipe ingredients
    await request(app.getHttpServer())
      .post(`/api/v1/pos/order/${orderRes.body.id}/void`)
      .set('x-organization-id', orgA)
      .send({ reason: 'Customer cancelled cappuccino' })
      .expect(201);

    const invAfterVoid = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/products`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(
      invAfterVoid.body.find((p: { id: string }) => p.id === milkId)
        .currentStock,
    ).toBe(250);
    expect(
      invAfterVoid.body.find((p: { id: string }) => p.id === beansId)
        .currentStock,
    ).toBe(40);
  });

  it('8. tracks supplier purchases, wastage, inventory transactions log, and IST daily sales summary', async () => {
    const otcList = await request(app.getHttpServer())
      .get(`/api/v1/pos/${businessId}/otc-items`)
      .set('x-organization-id', orgA)
      .expect(200);
    const cap = otcList.body.find(
      (i: { name: string }) => i.name === 'Cappuccino',
    );
    const milkId = cap.recipeIngredients.find(
      (r: { ingredientName: string }) => r.ingredientName === 'Toned Milk',
    ).ingredientProductId;

    await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/adjust-stock`)
      .set('x-organization-id', orgA)
      .send({
        productId: milkId,
        quantityDelta: 500,
        type: 'STOCK_IN',
        supplierName: 'Nandini Dairy',
        unitCostPaise: 6,
        referenceId: 'INV-ND-101',
        notes: 'Morning crate delivery',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/inventory/${businessId}/adjust-stock`)
      .set('x-organization-id', orgA)
      .send({
        productId: milkId,
        quantityDelta: -25,
        type: 'WASTAGE',
        referenceId: 'SPILL-AM',
        notes: 'Steamer pitcher spill',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/pos/${businessId}/checkout`)
      .set('x-organization-id', orgA)
      .send({
        paymentMethod: 'CASH',
        cashTenderedPaise: 20000,
        items: [{ itemType: 'custom_otc', otcItemId: cap.id, quantity: 1 }],
      })
      .expect(201);

    const txRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/transactions?productId=${milkId}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(
      txRes.body.some(
        (t: { type: string; supplierName?: string; referenceId?: string }) =>
          t.type === 'STOCK_IN' &&
          t.supplierName === 'Nandini Dairy' &&
          t.referenceId === 'INV-ND-101',
      ),
    ).toBe(true);
    expect(
      txRes.body.some(
        (t: { type: string; quantity: number }) =>
          t.type === 'WASTAGE' && t.quantity === -25,
      ),
    ).toBe(true);

    const wastageOnly = await request(app.getHttpServer())
      .get(`/api/v1/inventory/${businessId}/transactions?type=WASTAGE`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(wastageOnly.body.length).toBeGreaterThanOrEqual(1);
    expect(
      wastageOnly.body.every((t: { type: string }) => t.type === 'WASTAGE'),
    ).toBe(true);

    const summaryRes = await request(app.getHttpServer())
      .get(`/api/v1/pos/${businessId}/daily-summary?date=${todayIst}`)
      .set('x-organization-id', orgA)
      .expect(200);
    expect(summaryRes.body.timezone).toBe('Asia/Kolkata');
    expect(summaryRes.body.completedOrdersCount).toBeGreaterThanOrEqual(1);
    expect(summaryRes.body.voidedOrdersCount).toBeGreaterThanOrEqual(1);
    expect(
      summaryRes.body.byPaymentMethod.CASH.totalPaise,
    ).toBeGreaterThanOrEqual(15750);
    expect(
      summaryRes.body.byItem.some(
        (i: { productName: string; quantitySold: number }) =>
          i.productName === 'Cappuccino' && i.quantitySold >= 1,
      ),
    ).toBe(true);
  });
});
