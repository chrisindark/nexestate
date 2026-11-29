import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  Organization,
  Property,
  Space,
  Business,
  Product,
  BarcodeReference,
  InventoryTransaction,
  SalesOrder,
  SalesOrderItem,
  ShopExpense,
} from '../common/types.js';

const { Pool, types } = pg;

// Keep PostgreSQL DATE columns (OID 1082) as exact 'YYYY-MM-DD' strings
// so date-only concepts never shift across local/UTC server timezones.
types.setTypeParser(types.builtins.DATE, (val: string) => val);

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool!: pg.Pool;

  // In-memory collections retained for legacy shop-pos unit tests
  private organizations: Map<string, Organization> = new Map();
  private properties: Map<string, Property> = new Map();
  private spaces: Map<string, Space> = new Map();
  private businesses: Map<string, Business> = new Map();
  private products: Map<string, Product> = new Map();
  private barcodeReferences: Map<string, BarcodeReference> = new Map();
  private inventoryTransactions: InventoryTransaction[] = [];
  private salesOrders: Map<string, SalesOrder> = new Map();
  private shopExpenses: ShopExpense[] = [];

  constructor() {
    this.seedInitialInMemoryData();
  }

  private shouldUseSsl(connectionString: string): boolean {
    const explicit = process.env.DATABASE_SSL?.trim().toLowerCase();
    if (explicit === 'true' || explicit === '1') return true;
    if (explicit === 'false' || explicit === '0') return false;

    try {
      const parsed = new URL(connectionString);
      const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
      if (sslMode === 'disable') return false;
      if (sslMode === 'require' || sslMode === 'verify-full' || sslMode === 'verify-ca') {
        return true;
      }

      const host = parsed.hostname.toLowerCase();
      const isLocalOrDockerHost =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === 'postgres' ||
        host.endsWith('.orb.local') ||
        host.endsWith('.internal');

      return !isLocalOrDockerHost;
    } catch {
      return false;
    }
  }

  async onModuleInit() {
    const connectionString =
      process.env.DATABASE_URL ||
      process.env.DIRECT_URL ||
      'postgresql://nexestate_app:nexestate_app@postgres.nexestate.orb.local:5432/nexestate';

    const ssl = this.shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false;
    const defaultMax = process.env.VERCEL ? 5 : 20;
    const parsedMax = Number.parseInt(process.env.DATABASE_POOL_MAX ?? '', 10);
    const max = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : defaultMax;

    this.pool = new Pool({
      connectionString,
      ssl,
      max,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 8000,
    });

    try {
      await this.ensureDefaultOrganization('org-default', 'My Property Portfolio');
      this.logger.log('PostgreSQL Pool initialized and connected to database.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`PostgreSQL initialization warning: ${msg}`);
    }
  }

  async onModuleDestroy() {
    if (this.pool) {
      await this.pool.end();
    }
  }

  // --- Real PostgreSQL Tenant Operations ---

  async tenantQuery<T extends pg.QueryResultRow = any>(
    orgId: string,
    sql: string,
    params: any[] = [],
  ): Promise<pg.QueryResult<T>> {
    const client = await this.pool.connect();
    try {
      await client.query("SELECT set_config('app.current_organization_id', $1, false);", [orgId]);
      return await client.query<T>(sql, params);
    } finally {
      await client.query('RESET app.current_organization_id;').catch(() => {});
      client.release();
    }
  }

  async tenantTransaction<T>(
    orgId: string,
    fn: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN;');
      await client.query("SELECT set_config('app.current_organization_id', $1, true);", [orgId]);
      const result = await fn(client);
      await client.query('COMMIT;');
      return result;
    } catch (err) {
      await client.query('ROLLBACK;');
      throw err;
    } finally {
      client.release();
    }
  }

  async ensureDefaultOrganization(
    orgId = 'org-default',
    name = 'My Property Portfolio',
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("SELECT set_config('app.current_organization_id', $1, false);", [orgId]);
      await client.query(
        `INSERT INTO organizations (id, name, default_currency, timezone)
         VALUES ($1, $2, 'INR', 'Asia/Kolkata')
         ON CONFLICT (id) DO NOTHING;`,
        [orgId, name],
      );
    } finally {
      await client.query('RESET app.current_organization_id;').catch(() => {});
      client.release();
    }
  }

  async ensureOrganizationAndOwnerMember(params: {
    organizationId: string;
    organizationName: string;
    userId: string;
    email?: string | null;
    fullName?: string | null;
  }): Promise<void> {
    await this.tenantTransaction(params.organizationId, async (client) => {
      await client.query(
        `INSERT INTO organizations (id, name, default_currency, timezone)
         VALUES ($1, $2, 'INR', 'Asia/Kolkata')
         ON CONFLICT (id) DO NOTHING;`,
        [params.organizationId, params.organizationName],
      );

      await client.query(
        `INSERT INTO organization_members (
           id, organization_id, user_id, email, full_name, role, status
         )
         VALUES ($1, $2, $3, $4, $5, 'owner', 'active')
         ON CONFLICT (organization_id, user_id) DO UPDATE SET
           email = COALESCE(EXCLUDED.email, organization_members.email),
           full_name = COALESCE(EXCLUDED.full_name, organization_members.full_name),
           updated_at = CURRENT_TIMESTAMP;`,
        [
          crypto.randomUUID(),
          params.organizationId,
          params.userId,
          params.email ?? null,
          params.fullName ?? null,
        ],
      );
    });
  }

  // --- In-memory fallback methods for existing shop & pos unit tests ---

  private seedInitialInMemoryData() {
    const orgId = 'org-default';
    const now = new Date().toISOString();

    this.organizations.set(orgId, {
      id: orgId,
      name: 'Apex Properties & Commercial Complex',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      createdAt: now,
      updatedAt: now,
    });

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

    const snackBizId = 'biz-snack';
    const biryaniBizId = 'biz-biryani';

    this.businesses.set(snackBizId, {
      id: snackBizId,
      organizationId: orgId,
      name: 'Sri Krishna Snacks & FMCG',
      businessType: 'retail_fmcg',
      contactName: 'Ramesh Kumar',
      contactPhone: '+91 98450 11223',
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
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    const snackProduct: Product = {
      id: 'prod-snack-1',
      businessId: snackBizId,
      organizationId: orgId,
      name: "Lay's Magic Masala 50g",
      sku: 'LAYS-MM-50G',
      barcode: '8901491101837',
      category: 'Chips & Snacks',
      costPricePaise: 1600,
      mrpPaise: 2000,
      sellingPricePaise: 2000,
      gstRateBps: 1200,
      taxInclusive: true,
      hsnSacCode: '21069099',
      brand: "Lay's",
      packSize: '50g',
      currentStock: 65,
      lowStockThreshold: 15,
      unit: 'packet',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.products.set(snackProduct.id, snackProduct);

    const today = new Date().toISOString().split('T')[0];
    this.shopExpenses.push(
      {
        id: 'exp-snack-1',
        businessId: snackBizId,
        organizationId: orgId,
        expenseDate: today,
        category: 'PACKAGING',
        amountPaise: 35000,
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
        amountPaise: 12000,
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
        amountPaise: 25000,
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
        amountPaise: 48000,
        paymentMode: 'CASH',
        payee: 'Apex Pack Supplies',
        notes: '100 aluminium meal containers with lids',
        createdAt: now,
      },
    );
  }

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

  getProductById(id: string): Product | undefined {
    return this.products.get(id);
  }

  getProductByBarcode(businessId: string, barcode: string): Product | undefined {
    return Array.from(this.products.values()).find(
      (p) => p.businessId === businessId && p.isActive && p.barcode === barcode,
    );
  }

  getProductsByBusiness(businessId: string): Product[] {
    return Array.from(this.products.values()).filter(
      (p) => p.businessId === businessId && p.isActive,
    );
  }

  createProduct(data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>): Product {
    const id = `prod-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date().toISOString();
    const product: Product = {
      ...data,
      gstRateBps: data.gstRateBps ?? 0,
      taxInclusive: data.taxInclusive ?? true,
      id,
      createdAt: now,
      updatedAt: now,
    };
    this.products.set(id, product);
    return product;
  }

  getBarcodeReference(barcode: string): BarcodeReference | undefined {
    return this.barcodeReferences.get(barcode);
  }

  getBarcodeReferenceCount(): number {
    return this.barcodeReferences.size;
  }

  upsertBarcodeReferences(items: BarcodeReference[]): number {
    const now = new Date().toISOString();
    for (const item of items) {
      this.barcodeReferences.set(item.barcode, {
        ...item,
        updatedAt: now,
      });
    }
    return items.length;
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

  createSalesOrder(orderData: {
    businessId: string;
    organizationId?: string;
    paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
    cashTenderedPaise?: number;
    discountPaise?: number;
    taxPaise?: number;
    customerNotes?: string;
    items: Array<{
      productId?: string;
      itemType?: 'inventory' | 'custom_otc';
      customName?: string;
      unitPricePaise?: number;
      barcode?: string;
      quantity: number;
    }>;
  }): SalesOrder {
    const business = this.businesses.get(orderData.businessId);
    if (!business) {
      throw new Error(`Business ${orderData.businessId} not found`);
    }

    const orderId = `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const count = this.salesOrders.size + 1;
    const orderNumber = `INV-${dateStr}-${count.toString().padStart(4, '0')}`;

    let subtotalPaise = 0;
    let exclusiveItemTaxPaise = 0;
    const orderItems: SalesOrderItem[] = [];

    for (const item of orderData.items) {
      if (item.quantity <= 0) {
        throw new Error(`Invalid item quantity ${item.quantity}`);
      }

      const isCustomOtc =
        item.itemType === 'custom_otc' || (!item.productId && Boolean(item.customName));

      if (isCustomOtc) {
        const customName = item.customName?.trim();
        if (!customName || item.unitPricePaise === undefined || item.unitPricePaise < 0) {
          throw new Error('Custom OTC item requires customName and non-negative unitPricePaise');
        }
        const itemTotal = item.unitPricePaise * item.quantity;
        subtotalPaise += itemTotal;
        orderItems.push({
          id: `item-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          salesOrderId: orderId,
          productId: null,
          itemType: 'custom_otc',
          barcode: item.barcode ?? null,
          productName: customName,
          mrpPaise: null,
          hsnSacCode: null,
          gstRateBps: 0,
          taxInclusive: true,
          taxPaise: 0,
          unitPricePaise: item.unitPricePaise,
          quantity: item.quantity,
          totalPaise: itemTotal,
        });
        continue;
      }

      if (!item.productId) {
        throw new Error('Order item requires productId or customName');
      }

      const product = this.products.get(item.productId);
      if (!product || product.businessId !== orderData.businessId) {
        throw new Error(`Product ${item.productId} invalid for business ${orderData.businessId}`);
      }

      const itemTotal = product.sellingPricePaise * item.quantity;
      const gstRateBps = product.gstRateBps ?? 0;
      const taxInclusive = product.taxInclusive ?? true;
      const itemTaxPaise =
        gstRateBps > 0
          ? taxInclusive
            ? Math.round((itemTotal * gstRateBps) / (10000 + gstRateBps))
            : Math.round((itemTotal * gstRateBps) / 10000)
          : 0;
      if (!taxInclusive) {
        exclusiveItemTaxPaise += itemTaxPaise;
      }
      subtotalPaise += itemTotal;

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
        itemType: 'inventory',
        barcode: product.barcode ?? null,
        productName: product.name,
        mrpPaise: product.mrpPaise ?? null,
        hsnSacCode: product.hsnSacCode ?? null,
        gstRateBps,
        taxInclusive,
        taxPaise: itemTaxPaise,
        unitPricePaise: product.sellingPricePaise,
        quantity: item.quantity,
        totalPaise: itemTotal,
      });
    }

    const discountPaise = Math.min(subtotalPaise, orderData.discountPaise ?? 0);
    const taxPaise = (orderData.taxPaise ?? 0) + exclusiveItemTaxPaise;
    const totalPaise = Math.max(0, subtotalPaise - discountPaise) + taxPaise;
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
      taxPaise,
      discountPaise,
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

  getDayEndReconciliation(businessId: string, targetDate?: string, openingCashPaise = 0) {
    const business = this.businesses.get(businessId);
    const date = targetDate ?? new Date().toISOString().split('T')[0];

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

    const netCashTodayPaise = totalCashSalesPaise - totalCashExpensesPaise;
    const expectedCashInDrawerPaise = openingCashPaise + netCashTodayPaise;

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
      netCashTodayPaise,
      expectedCashInDrawerPaise,
      summaryFormatted: {
        openingCash: `₹${(openingCashPaise / 100).toFixed(2)}`,
        cashSales: `₹${(totalCashSalesPaise / 100).toFixed(2)}`,
        upiSales: `₹${(totalUpiSalesPaise / 100).toFixed(2)}`,
        cashExpenses: `₹${(totalCashExpensesPaise / 100).toFixed(2)}`,
        upiExpenses: `₹${(totalUpiExpensesPaise / 100).toFixed(2)}`,
        netCashToday: `₹${(netCashTodayPaise / 100).toFixed(2)}`,
        expectedCashInDrawer: `₹${(expectedCashInDrawerPaise / 100).toFixed(2)}`,
      },
    };
  }
}
