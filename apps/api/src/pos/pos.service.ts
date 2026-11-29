import crypto, { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import { getTodayKolkata } from '../common/date.util.js';
import { formatKolkataTimestamp, paiseToRupees } from '../common/money.util.js';
import type {
  FinanceAccountType,
  OtcItem,
  PaymentMethod,
  PrintableReceipt,
  RentPaymentMethod,
  SalesOrder,
  SalesOrderItem,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { CreateOtcItemDto, UpdateOtcItemDto } from './dto/otc-item.dto.js';
import { VoidOrderDto } from './dto/void-order.dto.js';

interface SalesOrderRow {
  id: string;
  business_id: string;
  organization_id: string;
  order_number: string;
  subtotal_paise: number;
  tax_paise: number;
  discount_paise: number;
  total_paise: number;
  payment_method: SalesOrder['paymentMethod'];
  cash_tendered_paise: number | null;
  change_returned_paise: number | null;
  status: SalesOrder['status'];
  voided_at: Date | string | null;
  void_reason: string | null;
  finance_transaction_id: string | null;
  customer_notes: string | null;
  created_at: Date | string;
}

interface SalesOrderItemRow {
  id: string;
  sales_order_id: string;
  product_id: string | null;
  item_type: 'inventory' | 'custom_otc' | null;
  barcode: string | null;
  product_name: string;
  mrp_paise: number | null;
  hsn_sac_code: string | null;
  gst_rate_bps: number | null;
  tax_inclusive: boolean | null;
  tax_paise: number | null;
  unit_price_paise: number;
  quantity: number;
  total_paise: number;
}

interface BusinessReceiptRow {
  name: string;
  business_type: string;
  space_identifier: string | null;
}

interface OtcItemRow {
  id: string;
  business_id: string;
  organization_id: string;
  name: string;
  category: string;
  default_price_paise: number;
  sort_order: number;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapOtcItem(row: OtcItemRow): OtcItem {
  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    name: row.name,
    category: row.category || 'General',
    defaultPricePaise: Number(row.default_price_paise),
    sortOrder: Number(row.sort_order ?? 0),
    isActive: row.is_active ?? true,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function shortId(prefix: string, hexLength: number): string {
  return `${prefix}${randomUUID().replace(/-/g, '').slice(0, hexLength)}`;
}

function mapOrderItem(row: SalesOrderItemRow): SalesOrderItem {
  return {
    id: row.id,
    salesOrderId: row.sales_order_id,
    productId: row.product_id ?? null,
    itemType: row.item_type ?? (row.product_id ? 'inventory' : 'custom_otc'),
    barcode: row.barcode ?? null,
    productName: row.product_name,
    mrpPaise: row.mrp_paise !== null && row.mrp_paise !== undefined ? Number(row.mrp_paise) : null,
    hsnSacCode: row.hsn_sac_code ?? null,
    gstRateBps: Number(row.gst_rate_bps ?? 0),
    taxInclusive: row.tax_inclusive ?? true,
    taxPaise: Number(row.tax_paise ?? 0),
    unitPricePaise: Number(row.unit_price_paise),
    quantity: Number(row.quantity),
    totalPaise: Number(row.total_paise),
  };
}

function mapOrder(row: SalesOrderRow, items: SalesOrderItem[] = []): SalesOrder {
  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    orderNumber: row.order_number,
    subtotalPaise: Number(row.subtotal_paise),
    taxPaise: Number(row.tax_paise),
    discountPaise: Number(row.discount_paise),
    totalPaise: Number(row.total_paise),
    paymentMethod: row.payment_method,
    cashTenderedPaise: row.cash_tendered_paise ?? undefined,
    changeReturnedPaise: row.change_returned_paise ?? undefined,
    status: row.status,
    voidedAt: row.voided_at ? toIsoString(row.voided_at) : null,
    voidReason: row.void_reason ?? null,
    financeTransactionId: row.finance_transaction_id ?? null,
    customerNotes: row.customer_notes ?? undefined,
    createdAt: toIsoString(row.created_at),
    items,
  };
}

function orderNumberFor(date: Date): string {
  const datePart = date.toISOString().slice(0, 10).replace(/-/g, '');
  const sequence = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, '0')}`;
  return `INV-${datePart}-${sequence}`;
}

@Injectable()
export class PosService {
  private readonly legacyOtcItems = new Map<string, OtcItem>();

  constructor(private readonly db: DatabaseService) {}

  private useLegacyStoreFor(orgId: string): boolean {
    return process.env.NODE_ENV === 'test' && orgId === 'org-default';
  }

  async listOtcItems(
    orgId: string,
    businessId: string,
    includeInactive = false,
  ): Promise<OtcItem[]> {
    if (this.useLegacyStoreFor(orgId)) {
      return Array.from(this.legacyOtcItems.values())
        .filter(
          (item) =>
            item.organizationId === orgId &&
            item.businessId === businessId &&
            (includeInactive || item.isActive),
        )
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    }

    const activeFilter = includeInactive ? '' : 'AND is_active = TRUE';
    const result = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, name, category,
              default_price_paise, sort_order, is_active, created_at, updated_at
       FROM otc_items
       WHERE organization_id = $1 AND business_id = $2 ${activeFilter}
       ORDER BY sort_order ASC, LOWER(name) ASC`,
      [orgId, businessId],
    );
    return (result.rows as OtcItemRow[]).map(mapOtcItem);
  }

  async createOtcItem(
    orgId: string,
    businessId: string,
    dto: CreateOtcItemDto,
  ): Promise<OtcItem> {
    const trimmedName = dto.name.trim();
    if (!trimmedName) {
      throw new BadRequestException('OTC item name is required.');
    }
    const category = dto.category?.trim() || 'General';
    const nowIso = new Date().toISOString();

    if (this.useLegacyStoreFor(orgId)) {
      const business = this.db.getBusinessById(businessId);
      if (!business) {
        throw new NotFoundException(`Business ${businessId} not found`);
      }
      const duplicate = Array.from(this.legacyOtcItems.values()).find(
        (item) =>
          item.businessId === businessId &&
          item.isActive &&
          item.name.toLowerCase() === trimmedName.toLowerCase(),
      );
      if (duplicate) {
        throw new ConflictException(`OTC item "${trimmedName}" already exists for this business.`);
      }
      const created: OtcItem = {
        id: shortId('otc-', 32),
        businessId,
        organizationId: orgId,
        name: trimmedName,
        category,
        defaultPricePaise: dto.defaultPricePaise,
        sortOrder: dto.sortOrder ?? 0,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.legacyOtcItems.set(created.id, created);
      return created;
    }

    return this.db.tenantTransaction(orgId, async (client) => {
      const bizRes = await client.query<{ id: string }>(
        'SELECT id FROM businesses WHERE organization_id = $1 AND id = $2',
        [orgId, businessId],
      );
      if (!bizRes.rows[0]) {
        throw new NotFoundException(`Business ${businessId} not found`);
      }

      const id = shortId('otc-', 32);
      try {
        const res = await client.query(
          `INSERT INTO otc_items (
             id, business_id, organization_id, name, category,
             default_price_paise, sort_order, is_active, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, $8)
           RETURNING id, business_id, organization_id, name, category,
                     default_price_paise, sort_order, is_active, created_at, updated_at`,
          [
            id,
            businessId,
            orgId,
            trimmedName,
            category,
            dto.defaultPricePaise,
            dto.sortOrder ?? 0,
            nowIso,
          ],
        );
        return mapOtcItem(res.rows[0] as OtcItemRow);
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') {
          throw new ConflictException(`OTC item "${trimmedName}" already exists for this business.`);
        }
        throw err;
      }
    });
  }

  async updateOtcItem(
    orgId: string,
    businessId: string,
    itemId: string,
    dto: UpdateOtcItemDto,
  ): Promise<OtcItem> {
    const nowIso = new Date().toISOString();

    if (this.useLegacyStoreFor(orgId)) {
      const existing = this.legacyOtcItems.get(itemId);
      if (!existing || existing.organizationId !== orgId || existing.businessId !== businessId) {
        throw new NotFoundException(`OTC item ${itemId} not found`);
      }
      const nextName = dto.name !== undefined ? dto.name.trim() : existing.name;
      if (!nextName) {
        throw new BadRequestException('OTC item name cannot be empty.');
      }
      const nextActive = dto.isActive ?? existing.isActive;
      if (nextActive) {
        const dup = Array.from(this.legacyOtcItems.values()).find(
          (i) =>
            i.id !== itemId &&
            i.businessId === businessId &&
            i.isActive &&
            i.name.toLowerCase() === nextName.toLowerCase(),
        );
        if (dup) {
          throw new ConflictException(`OTC item "${nextName}" already exists for this business.`);
        }
      }
      const updated: OtcItem = {
        ...existing,
        name: nextName,
        category: dto.category !== undefined ? dto.category.trim() || 'General' : existing.category,
        defaultPricePaise: dto.defaultPricePaise ?? existing.defaultPricePaise,
        sortOrder: dto.sortOrder ?? existing.sortOrder,
        isActive: nextActive,
        updatedAt: nowIso,
      };
      this.legacyOtcItems.set(itemId, updated);
      return updated;
    }

    return this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query(
        `SELECT id, business_id, organization_id, name, category,
                default_price_paise, sort_order, is_active, created_at, updated_at
         FROM otc_items
         WHERE organization_id = $1 AND business_id = $2 AND id = $3
         FOR UPDATE`,
        [orgId, businessId, itemId],
      );
      const existing = existingRes.rows[0] as OtcItemRow | undefined;
      if (!existing) {
        throw new NotFoundException(`OTC item ${itemId} not found`);
      }

      const nextName = dto.name !== undefined ? dto.name.trim() : existing.name;
      if (!nextName) {
        throw new BadRequestException('OTC item name cannot be empty.');
      }
      const nextCategory =
        dto.category !== undefined ? dto.category.trim() || 'General' : existing.category;
      const nextPrice = dto.defaultPricePaise ?? existing.default_price_paise;
      const nextSortOrder = dto.sortOrder ?? existing.sort_order;
      const nextActive = dto.isActive ?? existing.is_active;

      try {
        const updatedRes = await client.query(
          `UPDATE otc_items
           SET name = $1,
               category = $2,
               default_price_paise = $3,
               sort_order = $4,
               is_active = $5,
               updated_at = $6
           WHERE organization_id = $7 AND business_id = $8 AND id = $9
           RETURNING id, business_id, organization_id, name, category,
                     default_price_paise, sort_order, is_active, created_at, updated_at`,
          [
            nextName,
            nextCategory,
            nextPrice,
            nextSortOrder,
            nextActive,
            nowIso,
            orgId,
            businessId,
            itemId,
          ],
        );
        return mapOtcItem(updatedRes.rows[0] as OtcItemRow);
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') {
          throw new ConflictException(`OTC item "${nextName}" already exists for this business.`);
        }
        throw err;
      }
    });
  }

  async deleteOtcItem(
    orgId: string,
    businessId: string,
    itemId: string,
  ): Promise<{ deleted: true; id: string }> {
    if (this.useLegacyStoreFor(orgId)) {
      const existing = this.legacyOtcItems.get(itemId);
      if (!existing || existing.organizationId !== orgId || existing.businessId !== businessId) {
        throw new NotFoundException(`OTC item ${itemId} not found`);
      }
      this.legacyOtcItems.delete(itemId);
      return { deleted: true, id: itemId };
    }

    const res = await this.db.tenantQuery(
      orgId,
      `DELETE FROM otc_items
       WHERE organization_id = $1 AND business_id = $2 AND id = $3
       RETURNING id`,
      [orgId, businessId, itemId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundException(`OTC item ${itemId} not found`);
    }
    return { deleted: true, id: itemId };
  }

  private preferredAccountTypeForPayment(method: PaymentMethod): FinanceAccountType {
    if (method === 'CASH') return 'cash';
    if (method === 'UPI') return 'upi';
    return 'bank';
  }

  private toFinancePaymentMethod(method: PaymentMethod): RentPaymentMethod {
    if (method === 'CASH' || method === 'UPI' || method === 'CARD') return method;
    return 'OTHER';
  }

  private async postOrderToFinanceLedgerInTx(
    client: pg.PoolClient,
    orgId: string,
    params: {
      orderId: string;
      orderNumber: string;
      businessId: string;
      businessName: string;
      totalPaise: number;
      paymentMethod: PaymentMethod;
      financeAccountId?: string;
      actorId?: string;
    },
  ): Promise<string> {
    // Ensure default finance accounts & categories exist for the org
    const defaultAccounts: Array<{ name: string; type: FinanceAccountType }> = [
      { name: 'Cash Drawer', type: 'cash' },
      { name: 'Primary Bank Account', type: 'bank' },
      { name: 'UPI Business Account', type: 'upi' },
    ];
    for (const acc of defaultAccounts) {
      await client.query(
        `INSERT INTO finance_accounts (id, organization_id, name, account_type, opening_balance_paise)
         VALUES ($1, $2, $3, $4, 0)
         ON CONFLICT (organization_id, name) DO NOTHING;`,
        [`facc-${crypto.randomUUID().slice(0, 12)}`, orgId, acc.name, acc.type],
      );
    }

    await client.query(
      `INSERT INTO finance_categories (id, organization_id, name, kind, is_system)
       VALUES ($1, $2, 'Retail & Cafe Sales', 'income', TRUE)
       ON CONFLICT (organization_id, kind, name) DO NOTHING;`,
      [`fcat-${crypto.randomUUID().slice(0, 12)}`, orgId],
    );

    let accountId = params.financeAccountId;
    if (accountId) {
      const accCheck = await client.query<{ id: string }>(
        `SELECT id FROM finance_accounts
         WHERE organization_id = $1 AND id = $2 AND status = 'active';`,
        [orgId, accountId],
      );
      if (accCheck.rows.length === 0) {
        throw new BadRequestException(
          `Finance account '${accountId}' is invalid or archived.`,
        );
      }
    } else {
      const preferredType = this.preferredAccountTypeForPayment(params.paymentMethod);
      const accLookup = await client.query<{ id: string }>(
        `SELECT id FROM finance_accounts
         WHERE organization_id = $1 AND status = 'active'
         ORDER BY (account_type = $2) DESC, created_at ASC
         LIMIT 1;`,
        [orgId, preferredType],
      );
      accountId = accLookup.rows[0]?.id;
    }

    const catLookup = await client.query<{ id: string }>(
      `SELECT id FROM finance_categories
       WHERE organization_id = $1 AND kind = 'income' AND name = 'Retail & Cafe Sales'
       LIMIT 1;`,
      [orgId],
    );
    const categoryId = catLookup.rows[0]?.id;
    if (!accountId || !categoryId) {
      throw new BadRequestException('Unable to resolve Finance account or category for POS sale.');
    }

    const txDate = getTodayKolkata();
    const countRes = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM finance_transactions WHERE organization_id = $1;`,
      [orgId],
    );
    const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
    const ym = txDate.slice(0, 7).replace('-', '');
    const txNumber = `FIN-${ym}-${String(seq).padStart(4, '0')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;
    const financeTxId = `fin-${crypto.randomUUID().slice(0, 12)}`;

    await client.query(
      `INSERT INTO finance_transactions (
        id, organization_id, transaction_number, transaction_date, transaction_type,
        account_id, category_id, amount_paise, payment_method, counterparty, reference_number,
        business_id, source_type, source_id, status, recorded_by, notes
      ) VALUES (
        $1, $2, $3, $4, 'income',
        $5, $6, $7, $8, $9, $10,
        $11, 'pos_sale', $12, 'posted', $13, $14
      );`,
      [
        financeTxId,
        orgId,
        txNumber,
        txDate,
        accountId,
        categoryId,
        params.totalPaise,
        this.toFinancePaymentMethod(params.paymentMethod),
        params.businessName,
        params.orderNumber,
        params.businessId,
        params.orderId,
        params.actorId ?? null,
        `POS Sale ${params.orderNumber}`,
      ],
    );

    return financeTxId;
  }

  async checkout(
    orgId: string,
    businessId: string,
    dto: CheckoutDto,
    actorId?: string,
  ): Promise<SalesOrder> {
    if (this.useLegacyStoreFor(orgId)) {
      try {
        return this.db.createSalesOrder({
          businessId,
          paymentMethod: dto.paymentMethod,
          cashTenderedPaise: dto.cashTenderedPaise,
          discountPaise: dto.discountPaise,
          taxPaise: dto.taxPaise,
          customerNotes: dto.customerNotes,
          items: dto.items,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Checkout failed';
        throw new BadRequestException(message);
      }
    }

    try {
      return await this.db.tenantTransaction(orgId, async (client) => {
        const businessResult = await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM businesses WHERE organization_id = $1 AND id = $2',
          [orgId, businessId],
        );
        const business = businessResult.rows[0];
        if (!business) {
          throw new BadRequestException(`Business ${businessId} not found`);
        }

        const now = new Date();
        const orderId = shortId('ord-', 32);
        const orderNumber = orderNumberFor(now);
        const orderItems: SalesOrderItem[] = [];
        let subtotalPaise = 0;
        let exclusiveItemTaxPaise = 0;

        for (const item of dto.items) {
          if (item.quantity <= 0) {
            throw new BadRequestException(`Invalid item quantity ${item.quantity}`);
          }

          const isCustomOtc =
            item.itemType === 'custom_otc' || (!item.productId && Boolean(item.customName));

          if (isCustomOtc) {
            const customName = item.customName?.trim();
            if (!customName) {
              throw new BadRequestException('Custom over-the-counter item requires a name.');
            }
            if (item.unitPricePaise === undefined || item.unitPricePaise < 0) {
              throw new BadRequestException(
                `Custom item "${customName}" requires a valid unit price in paise.`,
              );
            }

            const itemTotalPaise = item.unitPricePaise * item.quantity;
            subtotalPaise += itemTotalPaise;

            orderItems.push({
              id: shortId('item-', 31),
              salesOrderId: orderId,
              productId: null,
              itemType: 'custom_otc',
              barcode: item.barcode?.trim() || null,
              productName: customName,
              mrpPaise: null,
              hsnSacCode: null,
              gstRateBps: 0,
              taxInclusive: true,
              taxPaise: 0,
              unitPricePaise: item.unitPricePaise,
              quantity: item.quantity,
              totalPaise: itemTotalPaise,
            });
            continue;
          }

          if (!item.productId) {
            throw new BadRequestException(
              'Each item must specify either productId or customName with unitPricePaise.',
            );
          }

          const productResult = await client.query(
            `SELECT id, name, barcode, mrp_paise, selling_price_paise,
                    hsn_sac_code, gst_rate_bps, tax_inclusive, current_stock
             FROM products
             WHERE organization_id = $1 AND id = $2 AND business_id = $3 AND is_active = TRUE
             FOR UPDATE`,
            [orgId, item.productId, businessId],
          );
          const product = productResult.rows[0] as
            | {
                id: string;
                name: string;
                barcode: string | null;
                mrp_paise: number | null;
                selling_price_paise: number;
                hsn_sac_code: string | null;
                gst_rate_bps: number;
                tax_inclusive: boolean;
                current_stock: number;
              }
            | undefined;
          if (!product) {
            throw new BadRequestException(
              `Product ${item.productId} invalid for business ${businessId}`,
            );
          }
          if (product.current_stock < item.quantity) {
            throw new BadRequestException(`Insufficient stock for ${product.name}`);
          }

          const balanceAfter = Number(product.current_stock) - item.quantity;
          const unitPricePaise = Number(product.selling_price_paise);
          const itemTotalPaise = unitPricePaise * item.quantity;
          const gstRateBps = Number(product.gst_rate_bps ?? 0);
          const taxInclusive = product.tax_inclusive ?? true;
          const itemTaxPaise =
            gstRateBps > 0
              ? taxInclusive
                ? Math.round((itemTotalPaise * gstRateBps) / (10000 + gstRateBps))
                : Math.round((itemTotalPaise * gstRateBps) / 10000)
              : 0;
          if (!taxInclusive) {
            exclusiveItemTaxPaise += itemTaxPaise;
          }
          subtotalPaise += itemTotalPaise;

          await client.query(
            `UPDATE products SET current_stock = $1, updated_at = $2
             WHERE organization_id = $3 AND id = $4`,
            [balanceAfter, now.toISOString(), orgId, product.id],
          );

          await client.query(
            `INSERT INTO inventory_transactions (
               id, business_id, product_id, type, quantity, balance_after,
               reference_id, notes, created_at
             ) VALUES ($1, $2, $3, 'STOCK_OUT', $4, $5, $6, $7, $8)`,
            [
              shortId('tx-', 33),
              businessId,
              product.id,
              -item.quantity,
              balanceAfter,
              orderNumber,
              `Sold via POS Order ${orderNumber}`,
              now.toISOString(),
            ],
          );

          orderItems.push({
            id: shortId('item-', 31),
            salesOrderId: orderId,
            productId: product.id,
            itemType: 'inventory',
            barcode: product.barcode ?? null,
            productName: product.name,
            mrpPaise: product.mrp_paise !== null ? Number(product.mrp_paise) : null,
            hsnSacCode: product.hsn_sac_code ?? null,
            gstRateBps,
            taxInclusive,
            taxPaise: itemTaxPaise,
            unitPricePaise,
            quantity: item.quantity,
            totalPaise: itemTotalPaise,
          });
        }

        const discountPaise = Math.min(subtotalPaise, dto.discountPaise ?? 0);
        const taxPaise = (dto.taxPaise ?? 0) + exclusiveItemTaxPaise;
        const totalPaise = Math.max(0, subtotalPaise - discountPaise) + taxPaise;

        if (
          dto.paymentMethod === 'CASH' &&
          dto.cashTenderedPaise !== undefined &&
          dto.cashTenderedPaise < totalPaise
        ) {
          throw new BadRequestException(
            'Cash tendered must be at least the total payable amount.',
          );
        }

        const changeReturnedPaise =
          dto.paymentMethod === 'CASH' && dto.cashTenderedPaise !== undefined
            ? Math.max(0, dto.cashTenderedPaise - totalPaise)
            : 0;

        await client.query(
          `INSERT INTO sales_orders (
             id, business_id, organization_id, order_number, subtotal_paise,
             tax_paise, discount_paise, total_paise, payment_method,
             cash_tendered_paise, change_returned_paise, status, customer_notes, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'COMPLETED', $12, $13)`,
          [
            orderId,
            businessId,
            orgId,
            orderNumber,
            subtotalPaise,
            taxPaise,
            discountPaise,
            totalPaise,
            dto.paymentMethod,
            dto.cashTenderedPaise ?? null,
            changeReturnedPaise,
            dto.customerNotes?.trim() || null,
            now.toISOString(),
          ],
        );

        for (const item of orderItems) {
          await client.query(
            `INSERT INTO sales_order_items (
               id, sales_order_id, product_id, item_type, barcode, product_name,
               mrp_paise, hsn_sac_code, gst_rate_bps, tax_inclusive, tax_paise,
               unit_price_paise, quantity, total_paise
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
            [
              item.id,
              orderId,
              item.productId ?? null,
              item.itemType ?? 'inventory',
              item.barcode ?? null,
              item.productName,
              item.mrpPaise ?? null,
              item.hsnSacCode ?? null,
              item.gstRateBps ?? 0,
              item.taxInclusive ?? true,
              item.taxPaise ?? 0,
              item.unitPricePaise,
              item.quantity,
              item.totalPaise,
            ],
          );
        }

        const shouldPostToLedger =
          dto.postToLedger !== false && dto.paymentMethod !== 'CREDIT' && totalPaise > 0;

        if (shouldPostToLedger) {
          const financeTxId = await this.postOrderToFinanceLedgerInTx(client, orgId, {
            orderId,
            orderNumber,
            businessId,
            businessName: business.name,
            totalPaise,
            paymentMethod: dto.paymentMethod,
            financeAccountId: dto.financeAccountId,
            actorId,
          });
          await client.query(
            `UPDATE sales_orders SET finance_transaction_id = $1
             WHERE organization_id = $2 AND id = $3`,
            [financeTxId, orgId, orderId],
          );
        }

        const orderResult = await client.query(
          `SELECT id, business_id, organization_id, order_number, subtotal_paise,
                  tax_paise, discount_paise, total_paise, payment_method,
                  cash_tendered_paise, change_returned_paise, status,
                  voided_at, void_reason, finance_transaction_id,
                  customer_notes, created_at
           FROM sales_orders
           WHERE organization_id = $1 AND id = $2`,
          [orgId, orderId],
        );

        return mapOrder(orderResult.rows[0] as SalesOrderRow, orderItems);
      });
    } catch (err: unknown) {
      if (err instanceof BadRequestException || err instanceof ConflictException) throw err;
      const message = err instanceof Error ? err.message : 'Checkout failed';
      throw new BadRequestException(message);
    }
  }

  async voidOrder(
    orgId: string,
    orderId: string,
    dto: VoidOrderDto,
    actorId?: string,
  ): Promise<SalesOrder> {
    if (this.useLegacyStoreFor(orgId)) {
      throw new BadRequestException('Voiding is only supported on PostgreSQL orders.');
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      const orderRes = await client.query<SalesOrderRow>(
        `SELECT id, business_id, organization_id, order_number, subtotal_paise,
                tax_paise, discount_paise, total_paise, payment_method,
                cash_tendered_paise, change_returned_paise, status,
                voided_at, void_reason, finance_transaction_id,
                customer_notes, created_at
         FROM sales_orders
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE`,
        [orgId, orderId],
      );
      const order = orderRes.rows[0];
      if (!order) {
        throw new NotFoundException(`Order with ID '${orderId}' not found`);
      }
      if (order.status === 'VOIDED') {
        throw new ConflictException(`Order '${order.order_number}' is already voided.`);
      }

      const itemsRes = await client.query<SalesOrderItemRow>(
        `SELECT id, sales_order_id, product_id, item_type, barcode, product_name,
                mrp_paise, hsn_sac_code, gst_rate_bps, tax_inclusive, tax_paise,
                unit_price_paise, quantity, total_paise
         FROM sales_order_items
         WHERE sales_order_id = $1`,
        [orderId],
      );

      const nowIso = new Date().toISOString();
      for (const item of itemsRes.rows) {
        if (!item.product_id) continue;

        const prodRes = await client.query<{ id: string; current_stock: number }>(
          `SELECT id, current_stock FROM products
           WHERE organization_id = $1 AND id = $2
           FOR UPDATE`,
          [orgId, item.product_id],
        );
        const prod = prodRes.rows[0];
        if (!prod) continue;

        const nextStock = Number(prod.current_stock) + Number(item.quantity);
        await client.query(
          `UPDATE products SET current_stock = $1, updated_at = $2
           WHERE organization_id = $3 AND id = $4`,
          [nextStock, nowIso, orgId, prod.id],
        );

        await client.query(
          `INSERT INTO inventory_transactions (
             id, business_id, product_id, type, quantity, balance_after,
             reference_id, notes, created_at
           ) VALUES ($1, $2, $3, 'STOCK_IN', $4, $5, $6, $7, $8)`,
          [
            shortId('tx-', 33),
            order.business_id,
            prod.id,
            Number(item.quantity),
            nextStock,
            order.order_number,
            `Restored from voided POS order ${order.order_number}: ${dto.reason.trim()}`,
            nowIso,
          ],
        );
      }

      await client.query(
        `UPDATE sales_orders
         SET status = 'VOIDED',
             voided_at = CURRENT_TIMESTAMP,
             void_reason = $1
         WHERE organization_id = $2 AND id = $3`,
        [dto.reason.trim(), orgId, orderId],
      );

      await client.query(
        `UPDATE finance_transactions
         SET status = 'reversed',
             reversed_at = CURRENT_TIMESTAMP,
             reversal_reason = $1,
             reversed_by = $2
         WHERE organization_id = $3
           AND source_type = 'pos_sale'
           AND source_id = $4
           AND status = 'posted'`,
        [`POS order ${order.order_number} voided: ${dto.reason.trim()}`, actorId ?? null, orgId, orderId],
      );
    });

    return this.getOrderById(orgId, orderId);
  }

  async getOrders(orgId: string, businessId: string, limit = 50): Promise<SalesOrder[]> {
    if (this.useLegacyStoreFor(orgId)) {
      return this.db.getSalesOrders(businessId, limit);
    }

    const ordersResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, order_number, subtotal_paise,
              tax_paise, discount_paise, total_paise, payment_method,
              cash_tendered_paise, change_returned_paise, status,
              voided_at, void_reason, finance_transaction_id,
              customer_notes, created_at
       FROM sales_orders
       WHERE organization_id = $1 AND business_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT $3`,
      [orgId, businessId, limit],
    );
    const rows = ordersResult.rows as SalesOrderRow[];
    if (rows.length === 0) return [];

    const itemsResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, sales_order_id, product_id, item_type, barcode, product_name,
              mrp_paise, hsn_sac_code, gst_rate_bps, tax_inclusive, tax_paise,
              unit_price_paise, quantity, total_paise
       FROM sales_order_items
       WHERE sales_order_id = ANY($1::text[])
       ORDER BY sales_order_id, id`,
      [rows.map((row) => row.id)],
    );
    const itemsByOrder = new Map<string, SalesOrderItem[]>();
    for (const row of itemsResult.rows as SalesOrderItemRow[]) {
      const items = itemsByOrder.get(row.sales_order_id) ?? [];
      items.push(mapOrderItem(row));
      itemsByOrder.set(row.sales_order_id, items);
    }

    return rows.map((row) => mapOrder(row, itemsByOrder.get(row.id) ?? []));
  }

  async getOrderById(orgId: string, id: string): Promise<SalesOrder> {
    if (this.useLegacyStoreFor(orgId)) {
      const order = this.db.getSalesOrderById(id);
      if (!order) {
        throw new NotFoundException(`Order with ID '${id}' not found`);
      }
      return order;
    }

    const orderResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, order_number, subtotal_paise,
              tax_paise, discount_paise, total_paise, payment_method,
              cash_tendered_paise, change_returned_paise, status,
              voided_at, void_reason, finance_transaction_id,
              customer_notes, created_at
       FROM sales_orders
       WHERE organization_id = $1 AND id = $2`,
      [orgId, id],
    );
    const row = orderResult.rows[0] as SalesOrderRow | undefined;
    if (!row) {
      throw new NotFoundException(`Order with ID '${id}' not found`);
    }

    const itemsResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, sales_order_id, product_id, item_type, barcode, product_name,
              mrp_paise, hsn_sac_code, gst_rate_bps, tax_inclusive, tax_paise,
              unit_price_paise, quantity, total_paise
       FROM sales_order_items
       WHERE sales_order_id = $1
       ORDER BY id`,
      [id],
    );
    const items = (itemsResult.rows as SalesOrderItemRow[]).map(mapOrderItem);
    return mapOrder(row, items);
  }

  async getPrintableReceipt(orgId: string, orderId: string): Promise<PrintableReceipt> {
    const order = await this.getOrderById(orgId, orderId);

    if (this.useLegacyStoreFor(orgId)) {
      const business = this.db.getBusinessById(order.businessId);
      return this.buildReceipt(order, {
        name: business?.name ?? 'Nexestate Shop',
        business_type: business?.businessType ?? 'Retail Store',
        space_identifier: business?.spaceName ?? 'Shop',
      });
    }

    const businessResult = await this.db.tenantQuery(
      orgId,
      `SELECT b.name, b.business_type,
              (
                SELECT s.identifier
                FROM business_space_assignments a
                JOIN spaces s ON s.id = a.space_id
                WHERE a.business_id = b.id
                  AND a.organization_id = $1
                  AND a.status = 'active'
                  AND (a.end_date IS NULL OR a.end_date >= CURRENT_DATE)
                ORDER BY a.start_date DESC, a.created_at DESC
                LIMIT 1
              ) AS space_identifier
       FROM businesses b
       WHERE b.organization_id = $1 AND b.id = $2`,
      [orgId, order.businessId],
    );
    const business = businessResult.rows[0] as BusinessReceiptRow | undefined;

    return this.buildReceipt(order, {
      name: business?.name ?? 'Nexestate Shop',
      business_type: business?.business_type ?? 'Retail Store',
      space_identifier: business?.space_identifier ?? 'Shop',
    });
  }

  private buildReceipt(
    order: SalesOrder,
    business: { name: string; business_type: string; space_identifier: string },
  ): PrintableReceipt {
    const includedTaxPaise = order.items.reduce((sum, item) => {
      if (item.taxInclusive !== false && item.taxPaise && item.taxPaise > 0) {
        return sum + item.taxPaise;
      }
      return sum;
    }, 0);

    return {
      shopName: business.name,
      businessType: business.business_type,
      spaceIdentifier: business.space_identifier,
      orderNumber: order.orderNumber,
      status: order.status,
      createdAtFormatted: formatKolkataTimestamp(order.createdAt),
      items: order.items.map((item) => ({
        productName: item.productName,
        itemType: item.itemType,
        hsnSacCode: item.hsnSacCode ?? null,
        gstRateBps: item.gstRateBps ?? 0,
        taxInclusive: item.taxInclusive ?? true,
        taxRupees: item.taxPaise ? paiseToRupees(item.taxPaise) : undefined,
        quantity: item.quantity,
        unitPriceRupees: paiseToRupees(item.unitPricePaise),
        totalRupees: paiseToRupees(item.totalPaise),
      })),
      subtotalRupees: paiseToRupees(order.subtotalPaise),
      taxRupees: paiseToRupees(order.taxPaise),
      includedTaxRupees: includedTaxPaise > 0 ? paiseToRupees(includedTaxPaise) : undefined,
      discountRupees: paiseToRupees(order.discountPaise),
      totalRupees: paiseToRupees(order.totalPaise),
      paymentMethod: order.paymentMethod,
      cashTenderedRupees: order.cashTenderedPaise
        ? paiseToRupees(order.cashTenderedPaise)
        : undefined,
      changeReturnedRupees: order.changeReturnedPaise
        ? paiseToRupees(order.changeReturnedPaise)
        : undefined,
    };
  }
}
