import { Test, TestingModule } from '@nestjs/testing';
import { InventoryService } from './inventory.service.js';
import { DatabaseModule } from '../database/database.module.js';

describe('InventoryService', () => {
  let service: InventoryService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      providers: [InventoryService],
    }).compile();

    service = module.get<InventoryService>(InventoryService);
  });

  it('should retrieve seeded products for snack shop', async () => {
    const products = await service.getProducts('org-default', 'biz-snack');
    expect(products.length).toBeGreaterThan(0);
    expect(products.some((p) => p.name.includes("Lay's"))).toBe(true);
  });

  it('should find product by exact barcode for barcode scanner', async () => {
    const product = await service.getProductByBarcode(
      'org-default',
      'biz-snack',
      '8901491101837',
    );
    expect(product).toBeDefined();
    expect(product.name).toBe("Lay's Magic Masala 50g");
    expect(product.sellingPricePaise).toBe(2000);
  });

  it('should adjust stock correctly and record balance', async () => {
    const product = await service.getProductByBarcode(
      'org-default',
      'biz-snack',
      '8901491101837',
    );
    const initialStock = product.currentStock;

    const result = await service.adjustStock('org-default', 'biz-snack', {
      productId: product.id,
      quantityDelta: 10,
      type: 'STOCK_IN',
      notes: 'New supplier batch received',
    });

    expect(result.product.currentStock).toBe(initialStock + 10);
    expect(result.transaction.balanceAfter).toBe(initialStock + 10);
  });

  it('should import barcode_reference CSV and return found_in_reference on scan', async () => {
    const refRes = await service.importBarcodeReference('org-default', {
      csvText: [
        'code,product_name,brands,quantity,categories_en',
        '8901063012999,Britannia Bourbon Biscuits,Britannia,150g,"en:snacks,en:biscuits"',
      ].join('\n'),
    });
    expect(refRes.importedCount).toBe(1);

    const scanRef = await service.scanBarcode('org-default', 'biz-snack', '8901063012999');
    expect(scanRef.status).toBe('found_in_reference');
    if (scanRef.status === 'found_in_reference') {
      expect(scanRef.reference.name).toBe('Britannia Bourbon Biscuits');
      expect(scanRef.reference.brand).toBe('Britannia');
      expect(scanRef.reference.packSize).toBe('150g');
      expect(scanRef.reference.category).toBe('biscuits');
    }

    const scanMissing = await service.scanBarcode('org-default', 'biz-snack', '9999999999999');
    expect(scanMissing.status).toBe('not_found');
  });

  it('should bulk import products CSV with MRP, GST, HSN, and reference enrichment', async () => {
    await service.importBarcodeReference('org-default', {
      rows: [
        {
          barcode: '8901719125430',
          name: 'Parle-G Original Gluco Biscuits',
          brand: 'Parle',
          packSize: '100g',
          category: 'Biscuits',
        },
      ],
    });

    const result = await service.bulkImportProducts('org-default', 'biz-snack', {
      csvText: [
        'sku,barcode,cost_price_rupees,mrp_rupees,selling_price_rupees,gst_percent,tax_inclusive,hsn_sac_code,current_stock',
        'PARLE-G-100,8901719125430,8.50,10.00,10.00,18,true,19053100,50',
        'INVALID-ROW,,10.00,,,18,true,,5',
      ].join('\n'),
    });

    expect(result.createdCount).toBe(1);
    expect(result.failedCount).toBe(1);

    const scanInv = await service.scanBarcode('org-default', 'biz-snack', '8901719125430');
    expect(scanInv.status).toBe('found_in_inventory');
    if (scanInv.status === 'found_in_inventory') {
      expect(scanInv.product.name).toBe('Parle-G Original Gluco Biscuits');
      expect(scanInv.product.brand).toBe('Parle');
      expect(scanInv.product.mrpPaise).toBe(1000);
      expect(scanInv.product.costPricePaise).toBe(850);
      expect(scanInv.product.gstRateBps).toBe(1800);
      expect(scanInv.product.hsnSacCode).toBe('19053100');
    }
  });

  it('should normalize SKU and copy products to another business keeping SKU/barcode with 0 stock by default', async () => {
    const created = await service.createProduct('org-default', 'biz-snack', {
      name: 'Masala Peanuts 40g',
      sku: '  haldiram peanuts 40g ',
      barcode: '8904063201111',
      category: 'Chips & Snacks',
      costPricePaise: 1500,
      mrpPaise: 2000,
      sellingPricePaise: 2000,
      gstRateBps: 1200,
      taxInclusive: true,
      currentStock: 30,
      unit: 'packet',
    });
    expect(created.sku).toBe('HALDIRAM-PEANUTS-40G');

    const copyRes = await service.copyProducts('org-default', 'biz-snack', {
      targetBusinessId: 'biz-biryani',
      productIds: [created.id],
      onConflict: 'skip',
      copyStock: false,
    });
    expect(copyRes.copiedCount).toBe(1);
    expect(copyRes.skippedCount).toBe(0);

    const targetScan = await service.scanBarcode('org-default', 'biz-biryani', '8904063201111');
    expect(targetScan.status).toBe('found_in_inventory');
    if (targetScan.status === 'found_in_inventory') {
      expect(targetScan.product.sku).toBe('HALDIRAM-PEANUTS-40G');
      expect(targetScan.product.currentStock).toBe(0);
      expect(targetScan.product.sellingPricePaise).toBe(2000);
    }

    // Second copy with skip should skip existing SKU
    const skipRes = await service.copyProducts('org-default', 'biz-snack', {
      targetBusinessId: 'biz-biryani',
      productIds: [created.id],
      onConflict: 'skip',
    });
    expect(skipRes.copiedCount).toBe(0);
    expect(skipRes.skippedCount).toBe(1);
  });

  it('should automatically sync barcoded inventory products to barcode_reference on create/update/sync', async () => {
    const customBarcode = '8909876543210';
    const created = await service.createProduct('org-default', 'biz-snack', {
      name: 'Desi Ghee Mysore Pak 200g',
      sku: 'GHEE-MYSORE-200',
      barcode: customBarcode,
      category: 'Sweets',
      brand: 'Nandini',
      packSize: '200g',
      costPricePaise: 9000,
      mrpPaise: 12000,
      sellingPricePaise: 12000,
      currentStock: 10,
      unit: 'packet',
    });

    const ref = await service.getBarcodeReference('org-default', customBarcode);
    expect(ref.name).toBe('Desi Ghee Mysore Pak 200g');
    expect(ref.brand).toBe('Nandini');
    expect(ref.packSize).toBe('200g');

    await service.updateProduct('org-default', created.id, {
      name: 'Desi Ghee Mysore Pak Special 200g',
    });
    const refUpdated = await service.getBarcodeReference('org-default', customBarcode);
    expect(refUpdated.name).toBe('Desi Ghee Mysore Pak Special 200g');

    const syncRes = await service.syncBusinessCatalogToBarcodeReference('org-default', 'biz-snack');
    expect(syncRes.syncedCount).toBeGreaterThanOrEqual(1);
    expect(syncRes.totalReferenceCount).toBeGreaterThanOrEqual(1);
  });
});
