import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  Organization,
  Property,
  Space,
  Business,
  Product,
  InventoryTransaction,
  SalesOrder,
  SalesOrderItem,
  ShopExpense,
} from '../common/types.js';

@Injectable()
export class DatabaseService implements OnModuleInit {
  private organizations: Map<string, Organization> = new Map();
  private properties: Map<string, Property> = new Map();
  private spaces: Map<string, Space> = new Map();
  private businesses: Map<string, Business> = new Map();
  private products: Map<string, Product> = new Map();
  private inventoryTransactions: InventoryTransaction[] = [];
  private salesOrders: Map<string, SalesOrder> = new Map();
  private shopExpenses: ShopExpense[] = [];

  constructor() {
    this.seedInitialData();
  }

  onModuleInit() {
    if (this.businesses.size === 0) {
      this.seedInitialData();
    }
  }

  // --- Seed Data ---
  private seedInitialData() {
    const orgId = 'org-default';
    const now = new Date().toISOString();

    // 1. Organization
    this.organizations.set(orgId, {
      id: orgId,
      name: 'Apex Properties & Commercial Complex',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      createdAt: now,
      updatedAt: now,
    });

    // 2. Property & Spaces
    const propId = 'prop-01';
    this.properties.set(propId, {
      id: propId,
      organizationId: orgId,
      name: 'Krishna Commercial Complex',
      addressLine1: '144 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    const space1Id = 'space-01';
    const space2Id = 'space-02';
    this.spaces.set(space1Id, {
      id: space1Id,
      organizationId: orgId,
      floorId: 'floor-g',
      identifier: 'Shop G-01',
      displayName: 'Ground Floor Front Shop',
      spaceType: 'commercial_retail',
      status: 'occupied',
      createdAt: now,
      updatedAt: now,
    });

    this.spaces.set(space2Id, {
      id: space2Id,
      organizationId: orgId,
      floorId: 'floor-g',
      identifier: 'Shop G-02',
      displayName: 'Ground Floor Corner Eatery',
      spaceType: 'commercial_food',
      status: 'occupied',
      createdAt: now,
      updatedAt: now,
    });

    // 3. Businesses (Shops on Rent)
    const snackBizId = 'biz-snack';
    const biryaniBizId = 'biz-biryani';

    this.businesses.set(snackBizId, {
      id: snackBizId,
      organizationId: orgId,
      name: 'Sri Krishna Snacks & FMCG',
      businessType: 'retail_fmcg',
      contactName: 'Ramesh Kumar',
      contactPhone: '+91 98450 11223',
      spaceId: space1Id,
      spaceName: 'Shop G-01',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    this.businesses.set(biryaniBizId, {
      id: biryaniBizId,
      organizationId: orgId,
      name: 'Royal Biryani Point',
      businessType: 'food_beverage',
      contactName: 'Syed Imran',
      contactPhone: '+91 97410 33445',
      spaceId: space2Id,
      spaceName: 'Shop G-02',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    // 4. Products for Snack Shop (Barcode-driven branded FMCG)
    const snackProducts: Array<Omit<Product, 'id' | 'businessId' | 'organizationId' | 'createdAt' | 'updatedAt'>> = [
      {
        name: "Lay's Magic Masala 50g",
        sku: 'LAYS-MM-50G',
        barcode: '8901491101837',
        category: 'Chips & Snacks',
        costPricePaise: 1600, // ₹16.00
        sellingPricePaise: 2000, // ₹20.00
        currentStock: 65,
        lowStockThreshold: 15,
        unit: 'packet',
        isActive: true,
      },
      {
        name: "Lay's Spanish Tomato Tango 50g",
        sku: 'LAYS-TT-50G',
        barcode: '8901491101844',
        category: 'Chips & Snacks',
        costPricePaise: 1600,
        sellingPricePaise: 2000,
        currentStock: 48,
        lowStockThreshold: 15,
        unit: 'packet',
        isActive: true,
      },
      {
        name: 'Uncle Chipps Spicy Treat 50g',
        sku: 'UNCLE-SPICY-50G',
        barcode: '8901491501019',
        category: 'Chips & Snacks',
        costPricePaise: 1600,
        sellingPricePaise: 2000,
        currentStock: 40,
        lowStockThreshold: 12,
        unit: 'packet',
        isActive: true,
      },
      {
        name: 'Britannia Good Day Butter 100g',
        sku: 'BRIT-GD-BUTTER',
        barcode: '8901063012480',
        category: 'Biscuits',
        costPricePaise: 2500,
        sellingPricePaise: 3000,
        currentStock: 50,
        lowStockThreshold: 10,
        unit: 'packet',
        isActive: true,
      },
      {
        name: 'Britannia Marie Gold 200g',
        sku: 'BRIT-MARIE-200G',
        barcode: '8901063013890',
        category: 'Biscuits',
        costPricePaise: 2800,
        sellingPricePaise: 3500,
        currentStock: 35,
        lowStockThreshold: 10,
        unit: 'packet',
        isActive: true,
      },
      {
        name: 'Parle Hide & Seek Chocolate 120g',
        sku: 'PARLE-HIDE-SEEK',
        barcode: '8901719101050',
        category: 'Biscuits',
        costPricePaise: 3200,
        sellingPricePaise: 4000,
        currentStock: 28,
        lowStockThreshold: 8,
        unit: 'packet',
        isActive: true,
      },
      {
        name: 'Kurkure Masala Munch 85g',
        sku: 'KURKURE-MM-85G',
        barcode: '8901491102902',
        category: 'Chips & Snacks',
        costPricePaise: 1600,
        sellingPricePaise: 2000,
        currentStock: 55,
        lowStockThreshold: 15,
        unit: 'packet',
        isActive: true,
      },
      {
        name: 'Thums Up Can 300ml',
        sku: 'BEV-THUMS-CAN',
        barcode: '8901764012217',
        category: 'Beverages',
        costPricePaise: 3200,
        sellingPricePaise: 4000,
        currentStock: 24,
        lowStockThreshold: 6,
        unit: 'can',
        isActive: true,
      },
    ];

    snackProducts.forEach((p, idx) => {
      const pId = `prod-snack-${idx + 1}`;
      this.products.set(pId, {
        ...p,
        id: pId,
        businessId: snackBizId,
        organizationId: orgId,
        createdAt: now,
        updatedAt: now,
      });
    });

    // 5. Products for Biryani Shop (Food / Kitchen Meals - Quick Select)
    const biryaniProducts: Array<Omit<Product, 'id' | 'businessId' | 'organizationId' | 'createdAt' | 'updatedAt'>> = [
      {
        name: 'Chicken Dum Biryani (Regular Pack)',
        sku: 'BIR-CHK-REG',
        category: 'Biryani Meals',
        costPricePaise: 11000, // ₹110.00
        sellingPricePaise: 18000, // ₹180.00
        currentStock: 50,
        lowStockThreshold: 10,
        unit: 'pack',
        isActive: true,
      },
      {
        name: 'Chicken Dum Biryani (Special Double Meat)',
        sku: 'BIR-CHK-SPL',
        category: 'Biryani Meals',
        costPricePaise: 15000,
        sellingPricePaise: 25000,
        currentStock: 30,
        lowStockThreshold: 5,
        unit: 'plate',
        isActive: true,
      },
      {
        name: 'Mutton Dum Biryani Special',
        sku: 'BIR-MUT-SPL',
        category: 'Biryani Meals',
        costPricePaise: 19000,
        sellingPricePaise: 30000,
        currentStock: 25,
        lowStockThreshold: 5,
        unit: 'pack',
        isActive: true,
      },
      {
        name: 'Egg Biryani (2 Boiled Eggs)',
        sku: 'BIR-EGG-REG',
        category: 'Biryani Meals',
        costPricePaise: 7500,
        sellingPricePaise: 13000,
        currentStock: 25,
        lowStockThreshold: 5,
        unit: 'pack',
        isActive: true,
      },
      {
        name: 'Chicken 65 Starter Portion',
        sku: 'STR-CHK-65',
        category: 'Starters',
        costPricePaise: 9000,
        sellingPricePaise: 16000,
        currentStock: 30,
        lowStockThreshold: 8,
        unit: 'portion',
        isActive: true,
      },
      {
        name: 'Extra Raita & Mirchi Ka Salan',
        sku: 'SIDE-RAITA-SALAN',
        category: 'Sides',
        costPricePaise: 1000,
        sellingPricePaise: 2000,
        currentStock: 100,
        lowStockThreshold: 20,
        unit: 'portion',
        isActive: true,
      },
      {
        name: 'Thums Up 500ml Bottle',
        sku: 'BEV-THUMS-500',
        barcode: '8901764012224',
        category: 'Beverages',
        costPricePaise: 3200,
        sellingPricePaise: 4000,
        currentStock: 48,
        lowStockThreshold: 10,
        unit: 'bottle',
        isActive: true,
      },
    ];

    biryaniProducts.forEach((p, idx) => {
      const pId = `prod-biryani-${idx + 1}`;
      this.products.set(pId, {
        ...p,
        id: pId,
        businessId: biryaniBizId,
        organizationId: orgId,
        createdAt: now,
        updatedAt: now,
      });
    });

    // 6. Sample Expenses (Previously Hand-Written Logs)
    const today = new Date().toISOString().split('T')[0];

    this.shopExpenses.push(
      {
        id: 'exp-snack-1',
        businessId: snackBizId,
        organizationId: orgId,
        expenseDate: today,
        category: 'PACKAGING',
        amountPaise: 35000, // ₹350.00
        paymentMode: 'CASH',
        payee: 'Sri Balaji Packaging',
        notes: 'Carry bags 5kg bundle',
        createdAt: now,
      },
      {
        id: 'exp-snack-2',
        businessId: snackBizId,
        organizationId: orgId,
        expenseDate: today,
        category: 'MAINTENANCE',
        amountPaise: 12000, // ₹120.00
        paymentMode: 'CASH',
        payee: 'Super Clean Store',
        notes: 'Floor cleaner & duster cloth',
        createdAt: now,
      },
      {
        id: 'exp-biryani-1',
        businessId: biryaniBizId,
        organizationId: orgId,
        expenseDate: today,
        category: 'RAW_INGREDIENTS',
        amountPaise: 25000, // ₹250.00
        paymentMode: 'CASH',
        payee: 'City Vegetable Market',
        notes: 'Fresh mint, coriander & green chillies',
        createdAt: now,
      },
      {
        id: 'exp-biryani-2',
        businessId: biryaniBizId,
        organizationId: orgId,
        expenseDate: today,
        category: 'PACKAGING',
        amountPaise: 48000, // ₹480.00
        paymentMode: 'CASH',
        payee: 'Apex Pack Supplies',
        notes: '100 aluminium meal containers with lids',
        createdAt: now,
      },
    );
  }

  // --- Organization / Business Queries ---
  getBusinesses(orgId = 'org-default'): Business[] {
    return Array.from(this.businesses.values()).filter((b) => b.organizationId === orgId);
  }

  getBusinessById(id: string): Business | undefined {
    return this.businesses.get(id);
  }

  getSpaces(orgId = 'org-default'): Space[] {
    return Array.from(this.spaces.values()).filter((s) => s.organizationId === orgId);
  }

  getProperties(orgId = 'org-default'): Property[] {
    return Array.from(this.properties.values()).filter((p) => p.organizationId === orgId);
  }

  // --- Product & Inventory Queries ---
  getProductsByBusiness(businessId: string): Product[] {
    return Array.from(this.products.values()).filter((p) => p.businessId === businessId && p.isActive);
  }

  getProductById(id: string): Product | undefined {
    return this.products.get(id);
  }

  getProductByBarcode(businessId: string, barcode: string): Product | undefined {
    return Array.from(this.products.values()).find(
      (p) => p.businessId === businessId && p.isActive && p.barcode === barcode,
    );
  }

  createProduct(data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>): Product {
    const id = `prod-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date().toISOString();
    const product: Product = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
    };
    this.products.set(id, product);

    // Initial stock transaction if stock > 0
    if (data.currentStock > 0) {
      this.inventoryTransactions.push({
        id: `tx-${Date.now()}`,
        businessId: data.businessId,
        productId: id,
        type: 'STOCK_IN',
        quantity: data.currentStock,
        balanceAfter: data.currentStock,
        notes: 'Initial inventory catalog entry',
        createdAt: now,
      });
    }

    return product;
  }

  updateProduct(id: string, data: Partial<Product>): Product | undefined {
    const existing = this.products.get(id);
    if (!existing) return undefined;

    const updated: Product = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    this.products.set(id, updated);
    return updated;
  }

  adjustStock(
    businessId: string,
    productId: string,
    quantityDelta: number,
    type: 'STOCK_IN' | 'STOCK_OUT' | 'DAMAGE' | 'ADJUSTMENT',
    notes?: string,
  ): { product: Product; transaction: InventoryTransaction } | undefined {
    const product = this.products.get(productId);
    if (!product || product.businessId !== businessId) return undefined;

    const newStock = Math.max(0, product.currentStock + quantityDelta);
    product.currentStock = newStock;
    product.updatedAt = new Date().toISOString();

    const tx: InventoryTransaction = {
      id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      businessId,
      productId,
      type,
      quantity: quantityDelta,
      balanceAfter: newStock,
      notes,
      createdAt: new Date().toISOString(),
    };
    this.inventoryTransactions.push(tx);

    return { product, transaction: tx };
  }

  getLowStockProducts(businessId: string): Product[] {
    return Array.from(this.products.values()).filter(
      (p) => p.businessId === businessId && p.isActive && p.currentStock <= p.lowStockThreshold,
    );
  }

  // --- POS & Sales Orders ---
  createSalesOrder(orderData: {
    businessId: string;
    organizationId?: string;
    paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
    cashTenderedPaise?: number;
    customerNotes?: string;
    items: Array<{ productId: string; quantity: number }>;
  }): SalesOrder {
    const business = this.businesses.get(orderData.businessId);
    if (!business) {
      throw new Error(`Business ${orderData.businessId} not found`);
    }

    const orderId = `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date();
    const nowIso = now.toISOString();

    // Order number format: INV-YYYYMMDD-XXXX
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const count = this.salesOrders.size + 1;
    const orderNumber = `INV-${dateStr}-${count.toString().padStart(4, '0')}`;

    let subtotalPaise = 0;
    const orderItems: SalesOrderItem[] = [];

    // Atomic stock deduction & item calculation
    for (const item of orderData.items) {
      const product = this.products.get(item.productId);
      if (!product || product.businessId !== orderData.businessId) {
        throw new Error(`Product ${item.productId} invalid for business ${orderData.businessId}`);
      }
      if (item.quantity <= 0) {
        throw new Error(`Invalid item quantity ${item.quantity}`);
      }

      const itemTotal = product.sellingPricePaise * item.quantity;
      subtotalPaise += itemTotal;

      // Deduct stock
      const newStock = Math.max(0, product.currentStock - item.quantity);
      product.currentStock = newStock;
      product.updatedAt = nowIso;

      this.inventoryTransactions.push({
        id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        businessId: orderData.businessId,
        productId: product.id,
        type: 'STOCK_OUT',
        quantity: -item.quantity,
        balanceAfter: newStock,
        referenceId: orderNumber,
        notes: `Sold via POS Order ${orderNumber}`,
        createdAt: nowIso,
      });

      orderItems.push({
        id: `item-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        salesOrderId: orderId,
        productId: product.id,
        productName: product.name,
        unitPricePaise: product.sellingPricePaise,
        quantity: item.quantity,
        totalPaise: itemTotal,
      });
    }

    const totalPaise = subtotalPaise; // Add tax or discounts if needed
    let changeReturnedPaise = 0;
    if (orderData.paymentMethod === 'CASH' && orderData.cashTenderedPaise) {
      changeReturnedPaise = Math.max(0, orderData.cashTenderedPaise - totalPaise);
    }

    const salesOrder: SalesOrder = {
      id: orderId,
      businessId: orderData.businessId,
      organizationId: business.organizationId,
      orderNumber,
      subtotalPaise,
      taxPaise: 0,
      discountPaise: 0,
      totalPaise,
      paymentMethod: orderData.paymentMethod,
      cashTenderedPaise: orderData.cashTenderedPaise,
      changeReturnedPaise,
      status: 'COMPLETED',
      customerNotes: orderData.customerNotes,
      createdAt: nowIso,
      items: orderItems,
    };

    this.salesOrders.set(orderId, salesOrder);
    return salesOrder;
  }

  getSalesOrders(businessId: string, limit = 50): SalesOrder[] {
    return Array.from(this.salesOrders.values())
      .filter((o) => o.businessId === businessId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
  }

  getSalesOrderById(id: string): SalesOrder | undefined {
    return this.salesOrders.get(id);
  }

  // --- Expenses & Day-End Balancing ---
  getShopExpenses(businessId: string, date?: string): ShopExpense[] {
    return this.shopExpenses.filter((e) => {
      if (e.businessId !== businessId) return false;
      if (date && e.expenseDate !== date) return false;
      return true;
    });
  }

  createShopExpense(data: Omit<ShopExpense, 'id' | 'createdAt'>): ShopExpense {
    const expense: ShopExpense = {
      ...data,
      id: `exp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString(),
    };
    this.shopExpenses.push(expense);
    return expense;
  }

  getDayEndReconciliation(businessId: string, targetDate?: string): {
    businessId: string;
    businessName: string;
    date: string;
    openingCashPaise: number;
    totalCashSalesPaise: number;
    totalUpiSalesPaise: number;
    totalSalesCount: number;
    totalCashExpensesPaise: number;
    totalUpiExpensesPaise: number;
    totalExpenseCount: number;
    expectedCashInDrawerPaise: number;
  } {
    const business = this.businesses.get(businessId);
    const date = targetDate ?? new Date().toISOString().split('T')[0];

    // Filter sales for this date
    const dayOrders = Array.from(this.salesOrders.values()).filter(
      (o) => o.businessId === businessId && o.status === 'COMPLETED' && o.createdAt.startsWith(date),
    );

    let totalCashSalesPaise = 0;
    let totalUpiSalesPaise = 0;

    for (const order of dayOrders) {
      if (order.paymentMethod === 'CASH') {
        totalCashSalesPaise += order.totalPaise;
      } else if (order.paymentMethod === 'UPI') {
        totalUpiSalesPaise += order.totalPaise;
      }
    }

    // Filter expenses for this date
    const dayExpenses = this.shopExpenses.filter(
      (e) => e.businessId === businessId && e.expenseDate === date,
    );

    let totalCashExpensesPaise = 0;
    let totalUpiExpensesPaise = 0;

    for (const exp of dayExpenses) {
      if (exp.paymentMode === 'CASH') {
        totalCashExpensesPaise += exp.amountPaise;
      } else {
        totalUpiExpensesPaise += exp.amountPaise;
      }
    }

    const openingCashPaise = 100000; // Default ₹1,000 opening float for the cash drawer
    const expectedCashInDrawerPaise = openingCashPaise + totalCashSalesPaise - totalCashExpensesPaise;

    return {
      businessId,
      businessName: business?.name ?? 'Shop',
      date,
      openingCashPaise,
      totalCashSalesPaise,
      totalUpiSalesPaise,
      totalSalesCount: dayOrders.length,
      totalCashExpensesPaise,
      totalUpiExpensesPaise,
      totalExpenseCount: dayExpenses.length,
      expectedCashInDrawerPaise,
    };
  }
}
