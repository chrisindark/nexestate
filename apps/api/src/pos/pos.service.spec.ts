import { Test, TestingModule } from '@nestjs/testing';
import { PosService } from './pos.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { InventoryService } from '../inventory/inventory.service.js';

describe('PosService', () => {
  let posService: PosService;
  let inventoryService: InventoryService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      providers: [PosService, InventoryService],
    }).compile();

    posService = module.get<PosService>(PosService);
    inventoryService = module.get<InventoryService>(InventoryService);
  });

  it('should checkout order, decrement stock, and calculate change', () => {
    const product = inventoryService.getProductByBarcode('biz-snack', '8901491101837');
    const startStock = product.currentStock;

    const order = posService.checkout('biz-snack', {
      paymentMethod: 'CASH',
      cashTenderedPaise: 5000, // ₹50.00
      items: [
        {
          productId: product.id,
          quantity: 2, // 2 * ₹20.00 = ₹40.00 = 4000 paise
        },
      ],
    });

    expect(order.orderNumber).toMatch(/^INV-/);
    expect(order.totalPaise).toBe(4000);
    expect(order.changeReturnedPaise).toBe(1000); // ₹10.00 change

    // Check stock decremented
    const updatedProduct = inventoryService.getProductById(product.id);
    expect(updatedProduct.currentStock).toBe(startStock - 2);
  });

  it('should generate printable receipt with Indian Rupee formatting', () => {
    const product = inventoryService.getProductByBarcode('biz-snack', '8901491101837');

    const order = posService.checkout('biz-snack', {
      paymentMethod: 'UPI',
      items: [{ productId: product.id, quantity: 1 }],
    });

    const receipt = posService.getPrintableReceipt(order.id);
    expect(receipt.shopName).toBe('Sri Krishna Snacks & FMCG');
    expect(receipt.orderNumber).toBe(order.orderNumber);
    expect(receipt.totalRupees).toBe('20.00');
    expect(receipt.items.length).toBe(1);
    expect(receipt.createdAtFormatted).toBeDefined();
  });
});
