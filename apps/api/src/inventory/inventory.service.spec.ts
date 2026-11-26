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

  it('should retrieve seeded products for snack shop', () => {
    const products = service.getProducts('biz-snack');
    expect(products.length).toBeGreaterThan(0);
    expect(products.some((p) => p.name.includes("Lay's"))).toBe(true);
  });

  it('should find product by exact barcode for barcode scanner', () => {
    const product = service.getProductByBarcode('biz-snack', '8901491101837');
    expect(product).toBeDefined();
    expect(product.name).toBe("Lay's Magic Masala 50g");
    expect(product.sellingPricePaise).toBe(2000);
  });

  it('should adjust stock correctly and record balance', () => {
    const product = service.getProductByBarcode('biz-snack', '8901491101837');
    const initialStock = product.currentStock;

    const result = service.adjustStock('biz-snack', {
      productId: product.id,
      quantityDelta: 10,
      type: 'STOCK_IN',
      notes: 'New supplier batch received',
    });

    expect(result.product.currentStock).toBe(initialStock + 10);
    expect(result.transaction.balanceAfter).toBe(initialStock + 10);
  });
});
