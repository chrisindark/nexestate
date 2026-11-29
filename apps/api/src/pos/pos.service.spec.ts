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

  it('should checkout order, decrement stock, and calculate change', async () => {
    const product = await inventoryService.getProductByBarcode(
      'org-default',
      'biz-snack',
      '8901491101837',
    );
    const startStock = product.currentStock;

    const order = await posService.checkout('org-default', 'biz-snack', {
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
    const updatedProduct = await inventoryService.getProductById('org-default', product.id);
    expect(updatedProduct.currentStock).toBe(startStock - 2);
  });

  it('should generate printable receipt with Indian Rupee formatting', async () => {
    const product = await inventoryService.getProductByBarcode(
      'org-default',
      'biz-snack',
      '8901491101837',
    );

    const order = await posService.checkout('org-default', 'biz-snack', {
      paymentMethod: 'UPI',
      items: [{ productId: product.id, quantity: 1 }],
    });

    const receipt = await posService.getPrintableReceipt('org-default', order.id);
    expect(receipt.shopName).toBe('Sri Krishna Snacks & FMCG');
    expect(receipt.orderNumber).toBe(order.orderNumber);
    expect(receipt.totalRupees).toBe('20.00');
    expect(receipt.items.length).toBe(1);
    expect(receipt.createdAtFormatted).toBeDefined();
  });

  it('should support mixed barcoded inventory and custom over-the-counter items', async () => {
    const product = await inventoryService.getProductByBarcode(
      'org-default',
      'biz-snack',
      '8901491101837',
    );
    const startStock = product.currentStock;

    const order = await posService.checkout('org-default', 'biz-snack', {
      paymentMethod: 'UPI',
      discountPaise: 500, // ₹5 discount
      items: [
        { productId: product.id, quantity: 1 }, // ₹20.00
        {
          itemType: 'custom_otc',
          customName: 'Hot Filter Coffee',
          unitPricePaise: 4500, // ₹45.00
          quantity: 2, // ₹90.00
        },
      ],
    });

    // Subtotal ₹110 - ₹5 discount = ₹105.00 (10500 paise)
    expect(order.subtotalPaise).toBe(11000);
    expect(order.discountPaise).toBe(500);
    expect(order.totalPaise).toBe(10500);
    expect(order.items).toHaveLength(2);
    expect(order.items[1].itemType).toBe('custom_otc');
    expect(order.items[1].productId).toBeNull();

    const updatedProduct = await inventoryService.getProductById('org-default', product.id);
    expect(updatedProduct.currentStock).toBe(startStock - 1);

    const receipt = await posService.getPrintableReceipt('org-default', order.id);
    expect(receipt.discountRupees).toBe('5.00');
    expect(receipt.totalRupees).toBe('105.00');
    expect(receipt.items[1].itemType).toBe('custom_otc');
  });

  it('should create, update, list, and delete saved OTC quick items', async () => {
    const created = await posService.createOtcItem('org-default', 'biz-snack', {
      name: 'Special Bun Maskaa',
      category: 'Bakery',
      defaultPricePaise: 3000,
    });
    expect(created.name).toBe('Special Bun Maskaa');
    expect(created.defaultPricePaise).toBe(3000);

    const list1 = await posService.listOtcItems('org-default', 'biz-snack');
    expect(list1.some((i) => i.id === created.id)).toBe(true);

    const updated = await posService.updateOtcItem('org-default', 'biz-snack', created.id, {
      defaultPricePaise: 3500,
    });
    expect(updated.defaultPricePaise).toBe(3500);

    await posService.deleteOtcItem('org-default', 'biz-snack', created.id);
    const list2 = await posService.listOtcItems('org-default', 'biz-snack');
    expect(list2.some((i) => i.id === created.id)).toBe(false);
  });
});
