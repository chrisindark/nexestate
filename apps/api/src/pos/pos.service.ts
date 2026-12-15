import crypto, { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getTodayKolkata, parseYmd } from '../common/date.util.js';
import {
  formatKolkataTimestamp,
  paiseToRupees,
  rupeesToPaise,
} from '../common/money.util.js';
import { captureServiceError } from '../common/sentry.js';
import type {
  FinanceAccountType,
  OtcItem,
  OtcRecipeIngredient,
  PaymentMethod,
  PosDailySummary,
  PrintableReceipt,
  RentPaymentMethod,
  SalesOrder,
  SalesOrderItem,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { QuotaExceededException } from '../quotas/quota-exceeded.exception.js';
import { QuotasService } from '../quotas/quotas.service.js';
import {
  amountInWords,
  buildGstTaxSummary,
  indianFinancialYear,
} from './gst-invoice.util.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { CreateOtcItemDto, UpdateOtcItemDto } from './dto/otc-item.dto.js';
import { SetOtcRecipeDto } from './dto/recipe.dto.js';
import { VoidOrderDto } from './dto/void-order.dto.js';
import {
  PosCashiersService,
  type VerifiedCashierActor,
} from './pos-cashiers.service.js';

interface SalesOrderRow {
  id: string;
  business_id: string;
  organization_id: string;
  order_number: string;
  invoice_number: string | null;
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
  cashier_id: string | null;
  cashier_name: string | null;
  override_by_cashier_id: string | null;
  override_by_cashier_name: string | null;
  void_override_by_cashier_id: string | null;
  void_override_by_cashier_name: string | null;
  created_at: Date | string;
}

interface SalesOrderItemRow {
  id: string;
  sales_order_id: string;
  product_id: string | null;
  otc_item_id: string | null;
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
  gstin: string | null;
  address: string | null;
  state_name: string | null;
}

interface OtcItemRow {
  id: string;
  business_id: string;
  organization_id: string;
  name: string;
  category: string;
  default_price_paise: number;
  gst_rate_bps: number | null;
  tax_inclusive: boolean | null;
  sort_order: number;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

interface OtcRecipeRow {
  id: string;
  otc_item_id: string;
  ingredient_product_id: string;
  ingredient_name: string;
  ingredient_unit: string;
  quantity_per_unit: number;
  current_stock: number;
}

function computeLineItemTaxPaise(
  totalPaise: number,
  gstRateBps: number,
  taxInclusive: boolean,
): number {
  if (gstRateBps <= 0) return 0;
  return taxInclusive
    ? Math.round((totalPaise * gstRateBps) / (10000 + gstRateBps))
    : Math.round((totalPaise * gstRateBps) / 10000);
}

function mapOtcItem(
  row: OtcItemRow,
  recipeIngredients: OtcRecipeIngredient[] = [],
): OtcItem {
  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    name: row.name,
    category: row.category || 'General',
    defaultPricePaise: Number(row.default_price_paise),
    gstRateBps: Number(row.gst_rate_bps ?? 0),
    taxInclusive: row.tax_inclusive ?? true,
    sortOrder: Number(row.sort_order ?? 0),
    isActive: row.is_active ?? true,
    recipeIngredients,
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
    otcItemId: row.otc_item_id ?? null,
    itemType: row.item_type ?? (row.product_id ? 'inventory' : 'custom_otc'),
    barcode: row.barcode ?? null,
    productName: row.product_name,
    mrpPaise:
      row.mrp_paise !== null && row.mrp_paise !== undefined
        ? Number(row.mrp_paise)
        : null,
    hsnSacCode: row.hsn_sac_code ?? null,
    gstRateBps: Number(row.gst_rate_bps ?? 0),
    taxInclusive: row.tax_inclusive ?? true,
    taxPaise: Number(row.tax_paise ?? 0),
    unitPricePaise: Number(row.unit_price_paise),
    quantity: Number(row.quantity),
    totalPaise: Number(row.total_paise),
  };
}

function mapOrder(
  row: SalesOrderRow,
  items: SalesOrderItem[] = [],
): SalesOrder {
  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    orderNumber: row.order_number,
    invoiceNumber: row.invoice_number ?? null,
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
    cashierId: row.cashier_id ?? null,
    cashierName: row.cashier_name ?? null,
    overrideByCashierId: row.override_by_cashier_id ?? null,
    overrideByCashierName: row.override_by_cashier_name ?? null,
    voidOverrideByCashierId: row.void_override_by_cashier_id ?? null,
    voidOverrideByCashierName: row.void_override_by_cashier_name ?? null,
    createdAt: toIsoString(row.created_at),
    items,
  };
}

function orderNumberFor(date: Date): string {
  // Invoice dates follow business time (IST), matching day-end reconciliation.
  const datePart = getTodayKolkata(date).replace(/-/g, '');
  const sequence = `${Date.now().toString().slice(-6)}${Math.floor(
    Math.random() * 1000,
  )
    .toString()
    .padStart(3, '0')}`;
  return `INV-${datePart}-${sequence}`;
}

/**
 * Allocate the next sequential invoice number inside the checkout transaction.
 * Rolling back the checkout also rolls back the counter, so numbers stay gapless
 * and unique per business per Indian financial year.
 */
async function nextInvoiceNumber(
  client: pg.PoolClient,
  orgId: string,
  businessId: string,
  date: Date,
): Promise<string> {
  const financialYear = indianFinancialYear(date);
  const result = await client.query<{ last_number: string }>(
    `INSERT INTO pos_invoice_sequences (organization_id, business_id, financial_year, last_number)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (organization_id, business_id, financial_year)
     DO UPDATE SET last_number = pos_invoice_sequences.last_number + 1,
                   updated_at = CURRENT_TIMESTAMP
     RETURNING last_number`,
    [orgId, businessId, financialYear],
  );
  const sequence = Number(result.rows[0].last_number);
  return `INV-${financialYear}-${String(sequence).padStart(6, '0')}`;
}

@Injectable()
export class PosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
    private readonly funnel: FunnelService,
    private readonly cashiers: PosCashiersService,
    private readonly audit: AuditService,
  ) {}

  async listOtcItems(
    orgId: string,
    businessId: string,
    includeInactive = false,
  ): Promise<OtcItem[]> {
    const activeFilter = includeInactive ? '' : 'AND is_active = TRUE';
    const result = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, name, category,
              default_price_paise, gst_rate_bps, tax_inclusive, sort_order, is_active, created_at, updated_at
       FROM otc_items
       WHERE organization_id = $1 AND business_id = $2 ${activeFilter}
       ORDER BY sort_order ASC, LOWER(name) ASC`,
      [orgId, businessId],
    );
    const rows = result.rows as OtcItemRow[];
    if (rows.length === 0) return [];

    const recipeRes = await this.db.tenantQuery(
      orgId,
      `SELECT r.id, r.otc_item_id, r.ingredient_product_id, r.quantity_per_unit,
              p.name AS ingredient_name, p.unit AS ingredient_unit, p.current_stock
       FROM otc_item_recipes r
       JOIN products p ON p.id = r.ingredient_product_id
       WHERE r.organization_id = $1 AND r.otc_item_id = ANY($2::text[])
       ORDER BY LOWER(p.name) ASC`,
      [orgId, rows.map((r) => r.id)],
    );
    const recipesByItem = new Map<string, OtcRecipeIngredient[]>();
    for (const r of recipeRes.rows as OtcRecipeRow[]) {
      const list = recipesByItem.get(r.otc_item_id) ?? [];
      list.push({
        id: r.id,
        otcItemId: r.otc_item_id,
        ingredientProductId: r.ingredient_product_id,
        ingredientName: r.ingredient_name,
        ingredientUnit: r.ingredient_unit,
        quantityPerUnit: Number(r.quantity_per_unit),
        currentStock: Number(r.current_stock),
      });
      recipesByItem.set(r.otc_item_id, list);
    }

    return rows.map((row) => mapOtcItem(row, recipesByItem.get(row.id) ?? []));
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
             default_price_paise, gst_rate_bps, tax_inclusive, sort_order, is_active, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $10)
           RETURNING id, business_id, organization_id, name, category,
                     default_price_paise, gst_rate_bps, tax_inclusive, sort_order, is_active, created_at, updated_at`,
          [
            id,
            businessId,
            orgId,
            trimmedName,
            category,
            dto.defaultPricePaise,
            dto.gstRateBps ?? 0,
            dto.taxInclusive ?? true,
            dto.sortOrder ?? 0,
            nowIso,
          ],
        );
        return mapOtcItem(res.rows[0] as OtcItemRow);
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') {
          throw new ConflictException(
            `OTC item "${trimmedName}" already exists for this business.`,
          );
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

    const updatedRow = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const existingRes = await client.query(
          `SELECT id, business_id, organization_id, name, category,
                default_price_paise, gst_rate_bps, tax_inclusive, sort_order, is_active, created_at, updated_at
         FROM otc_items
         WHERE organization_id = $1 AND business_id = $2 AND id = $3
         FOR UPDATE`,
          [orgId, businessId, itemId],
        );
        const existing = existingRes.rows[0] as OtcItemRow | undefined;
        if (!existing) {
          throw new NotFoundException(`OTC item ${itemId} not found`);
        }

        const nextName =
          dto.name !== undefined ? dto.name.trim() : existing.name;
        if (!nextName) {
          throw new BadRequestException('OTC item name cannot be empty.');
        }
        const nextCategory =
          dto.category !== undefined
            ? dto.category.trim() || 'General'
            : existing.category;
        const nextPrice = dto.defaultPricePaise ?? existing.default_price_paise;
        const nextGst = dto.gstRateBps ?? Number(existing.gst_rate_bps ?? 0);
        const nextTaxInclusive =
          dto.taxInclusive ?? existing.tax_inclusive ?? true;
        const nextSortOrder = dto.sortOrder ?? existing.sort_order;
        const nextActive = dto.isActive ?? existing.is_active;

        try {
          const updatedRes = await client.query(
            `UPDATE otc_items
           SET name = $1,
               category = $2,
               default_price_paise = $3,
               gst_rate_bps = $4,
               tax_inclusive = $5,
               sort_order = $6,
               is_active = $7,
               updated_at = $8
           WHERE organization_id = $9 AND business_id = $10 AND id = $11
           RETURNING id, business_id, organization_id, name, category,
                     default_price_paise, gst_rate_bps, tax_inclusive, sort_order, is_active, created_at, updated_at`,
            [
              nextName,
              nextCategory,
              nextPrice,
              nextGst,
              nextTaxInclusive,
              nextSortOrder,
              nextActive,
              nowIso,
              orgId,
              businessId,
              itemId,
            ],
          );
          return updatedRes.rows[0] as OtcItemRow;
        } catch (err: unknown) {
          const pgErr = err as { code?: string };
          if (pgErr.code === '23505') {
            throw new ConflictException(
              `OTC item "${nextName}" already exists for this business.`,
            );
          }
          throw err;
        }
      },
    );

    const list = await this.listOtcItems(orgId, businessId, true);
    return list.find((i) => i.id === itemId) ?? mapOtcItem(updatedRow);
  }

  async setOtcItemRecipe(
    orgId: string,
    businessId: string,
    itemId: string,
    dto: SetOtcRecipeDto,
  ): Promise<OtcItem> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const otcRes = await client.query<{ id: string }>(
        `SELECT id FROM otc_items WHERE organization_id = $1 AND business_id = $2 AND id = $3`,
        [orgId, businessId, itemId],
      );
      if (!otcRes.rows[0]) {
        throw new NotFoundException(`OTC item ${itemId} not found`);
      }

      const deduped = new Map<string, number>();
      for (const ing of dto.ingredients) {
        deduped.set(
          ing.ingredientProductId,
          (deduped.get(ing.ingredientProductId) ?? 0) + ing.quantityPerUnit,
        );
      }

      if (deduped.size > 0) {
        const prodCheck = await client.query<{ id: string }>(
          `SELECT id FROM products
           WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE
             AND id = ANY($3::text[])`,
          [orgId, businessId, Array.from(deduped.keys())],
        );
        if (prodCheck.rows.length !== deduped.size) {
          throw new BadRequestException(
            'One or more recipe ingredients do not belong to this business or are inactive.',
          );
        }
      }

      await client.query(
        `DELETE FROM otc_item_recipes WHERE organization_id = $1 AND otc_item_id = $2`,
        [orgId, itemId],
      );

      for (const [ingredientProductId, quantityPerUnit] of deduped.entries()) {
        await client.query(
          `INSERT INTO otc_item_recipes (
             id, organization_id, business_id, otc_item_id, ingredient_product_id, quantity_per_unit
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            shortId('rec-', 32),
            orgId,
            businessId,
            itemId,
            ingredientProductId,
            quantityPerUnit,
          ],
        );
      }
    });

    const items = await this.listOtcItems(orgId, businessId, true);
    const updated = items.find((i) => i.id === itemId);
    if (!updated) throw new NotFoundException(`OTC item ${itemId} not found`);
    return updated;
  }

  async deleteOtcItem(
    orgId: string,
    businessId: string,
    itemId: string,
  ): Promise<{ deleted: true; id: string }> {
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

  private preferredAccountTypeForPayment(
    method: PaymentMethod,
  ): FinanceAccountType {
    if (method === 'CASH') return 'cash';
    if (method === 'UPI') return 'upi';
    return 'bank';
  }

  private toFinancePaymentMethod(method: PaymentMethod): RentPaymentMethod {
    if (method === 'CASH' || method === 'UPI' || method === 'CARD')
      return method;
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
      const preferredType = this.preferredAccountTypeForPayment(
        params.paymentMethod,
      );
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
      throw new BadRequestException(
        'Unable to resolve Finance account or category for POS sale.',
      );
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
    options?: {
      cashierToken?: string;
      user?: AuthenticatedUser;
    },
  ): Promise<SalesOrder> {
    let rejectedOverrideContext: Record<string, unknown> | null = null;
    try {
      const order = await this.db.tenantTransaction(orgId, async (client) => {
        const businessResult = await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM businesses WHERE organization_id = $1 AND id = $2',
          [orgId, businessId],
        );
        const business = businessResult.rows[0];
        if (!business) {
          throw new BadRequestException(`Business ${businessId} not found`);
        }

        const cashierCtx = await this.cashiers.resolveOptionalCashierInTx(
          client,
          orgId,
          businessId,
          options?.cashierToken,
          true,
        );

        await this.quotas.lockQuotaSlot(client, orgId, 'posOrdersPerMonth');
        await this.quotas.assertCanCreate(orgId, 'posOrdersPerMonth', client);

        const now = new Date();
        const orderId = shortId('ord-', 32);
        const orderNumber = orderNumberFor(now);
        const invoiceNumber = await nextInvoiceNumber(
          client,
          orgId,
          businessId,
          now,
        );
        const orderItems: SalesOrderItem[] = [];
        let subtotalPaise = 0;
        let exclusiveItemTaxPaise = 0;

        for (const item of dto.items) {
          if (item.quantity <= 0) {
            throw new BadRequestException(
              `Invalid item quantity ${item.quantity}`,
            );
          }

          const isCustomOtc =
            item.itemType === 'custom_otc' ||
            Boolean(item.otcItemId) ||
            (!item.productId && Boolean(item.customName));

          if (isCustomOtc) {
            let resolvedOtc: OtcItemRow | undefined;
            if (item.otcItemId) {
              const otcRes = await client.query<OtcItemRow>(
                `SELECT id, business_id, organization_id, name, category,
                        default_price_paise, gst_rate_bps, tax_inclusive, sort_order,
                        is_active, created_at, updated_at
                 FROM otc_items
                 WHERE organization_id = $1 AND business_id = $2 AND id = $3`,
                [orgId, businessId, item.otcItemId],
              );
              resolvedOtc = otcRes.rows[0];
              if (!resolvedOtc) {
                throw new BadRequestException(
                  `Menu item ${item.otcItemId} invalid for business ${businessId}`,
                );
              }
            }

            const customName = item.customName?.trim() || resolvedOtc?.name;
            if (!customName) {
              throw new BadRequestException(
                'Custom over-the-counter item requires a name.',
              );
            }
            const unitPricePaise =
              item.unitPricePaise !== undefined
                ? item.unitPricePaise
                : resolvedOtc
                  ? Number(resolvedOtc.default_price_paise)
                  : undefined;
            if (unitPricePaise === undefined || unitPricePaise < 0) {
              throw new BadRequestException(
                `Custom item "${customName}" requires a valid unit price in paise.`,
              );
            }

            const gstRateBps =
              item.gstRateBps ?? Number(resolvedOtc?.gst_rate_bps ?? 0);
            const taxInclusive =
              item.taxInclusive ?? resolvedOtc?.tax_inclusive ?? true;
            const itemTotalPaise = unitPricePaise * item.quantity;
            const itemTaxPaise = computeLineItemTaxPaise(
              itemTotalPaise,
              gstRateBps,
              taxInclusive,
            );
            if (!taxInclusive) {
              exclusiveItemTaxPaise += itemTaxPaise;
            }
            subtotalPaise += itemTotalPaise;

            if (resolvedOtc) {
              const recipeRows = await client.query<{
                ingredient_product_id: string;
                quantity_per_unit: number;
              }>(
                `SELECT ingredient_product_id, quantity_per_unit
                 FROM otc_item_recipes
                 WHERE organization_id = $1 AND otc_item_id = $2`,
                [orgId, resolvedOtc.id],
              );

              for (const rec of recipeRows.rows) {
                const needed = Number(rec.quantity_per_unit) * item.quantity;
                const ingRes = await client.query<{
                  id: string;
                  name: string;
                  current_stock: number;
                }>(
                  `SELECT id, name, current_stock FROM products
                   WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
                  [orgId, rec.ingredient_product_id],
                );
                const ing = ingRes.rows[0];
                if (!ing) continue;
                if (Number(ing.current_stock) < needed) {
                  throw new BadRequestException(
                    `Insufficient ingredient stock for ${customName}: needs ${needed} of ${ing.name}, has ${ing.current_stock}`,
                  );
                }
                const nextIngStock = Number(ing.current_stock) - needed;
                await client.query(
                  `UPDATE products SET current_stock = $1, updated_at = $2
                   WHERE organization_id = $3 AND id = $4`,
                  [nextIngStock, now.toISOString(), orgId, ing.id],
                );
                await client.query(
                  `INSERT INTO inventory_transactions (
                     id, business_id, product_id, type, quantity, balance_after,
                     reference_id, notes, created_at
                   ) VALUES ($1, $2, $3, 'STOCK_OUT', $4, $5, $6, $7, $8)`,
                  [
                    shortId('tx-', 33),
                    businessId,
                    ing.id,
                    -needed,
                    nextIngStock,
                    orderNumber,
                    `Recipe deduction for ${customName} (${orderNumber})`,
                    now.toISOString(),
                  ],
                );
              }
            }

            orderItems.push({
              id: shortId('item-', 31),
              salesOrderId: orderId,
              productId: null,
              otcItemId: resolvedOtc?.id ?? null,
              itemType: 'custom_otc',
              barcode: item.barcode?.trim() || null,
              productName: customName,
              mrpPaise: null,
              hsnSacCode: null,
              gstRateBps,
              taxInclusive,
              taxPaise: itemTaxPaise,
              unitPricePaise,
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
            throw new BadRequestException(
              `Insufficient stock for ${product.name}`,
            );
          }

          const balanceAfter = Number(product.current_stock) - item.quantity;
          const unitPricePaise = Number(product.selling_price_paise);
          const itemTotalPaise = unitPricePaise * item.quantity;
          const gstRateBps = Number(product.gst_rate_bps ?? 0);
          const taxInclusive = product.tax_inclusive ?? true;
          const itemTaxPaise = computeLineItemTaxPaise(
            itemTotalPaise,
            gstRateBps,
            taxInclusive,
          );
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
            mrpPaise:
              product.mrp_paise !== null ? Number(product.mrp_paise) : null,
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
        const totalPaise =
          Math.max(0, subtotalPaise - discountPaise) + taxPaise;

        let overrideCashier: VerifiedCashierActor | null = null;
        const discountBps =
          subtotalPaise > 0
            ? Math.round((discountPaise * 10000) / subtotalPaise)
            : 0;
        if (
          discountPaise > 0 &&
          discountBps > cashierCtx.settings.cashierDiscountLimitBps
        ) {
          // The discount limit is enforced whenever the shop has an active
          // Shift Manager profile, regardless of whether terminal PIN
          // unlock is required. Without any manager profile there is nobody
          // who could approve, so the limit is inert.
          const managerExists = await this.cashiers.hasActiveManagerInTx(
            client,
            orgId,
            businessId,
          );
          if (managerExists) {
            if (cashierCtx.cashier?.role === 'manager') {
              overrideCashier = cashierCtx.cashier;
            } else if (
              !dto.managerOverrideCashierId ||
              !dto.managerOverridePin
            ) {
              rejectedOverrideContext = {
                operation: 'checkout_discount',
                discountPaise,
                discountBps,
                cashierId: cashierCtx.cashier?.cashierId ?? null,
                managerCashierId: dto.managerOverrideCashierId ?? null,
                failureKind: 'missing',
              };
              throw new ForbiddenException(
                `Discounts above ${(cashierCtx.settings.cashierDiscountLimitBps / 100).toFixed(1)}% require a Shift Manager PIN override. Select a manager and enter their PIN.`,
              );
            } else {
              const result = await this.cashiers.verifyManagerOverridePinInTx(
                client,
                orgId,
                businessId,
                dto.managerOverrideCashierId,
                dto.managerOverridePin,
              );
              if (!result.ok) {
                rejectedOverrideContext = {
                  operation: 'checkout_discount',
                  discountPaise,
                  discountBps,
                  cashierId: cashierCtx.cashier?.cashierId ?? null,
                  managerCashierId: dto.managerOverrideCashierId,
                  failureKind: result.kind,
                };
                throw new ForbiddenException(
                  result.kind === 'locked'
                    ? 'This manager profile is temporarily locked after too many wrong PINs. Ask another manager to approve.'
                    : 'Valid Shift Manager PIN is required for discounts above the counter limit.',
                );
              }
              overrideCashier = result.manager;
            }
          }
        }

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
             id, business_id, organization_id, order_number, invoice_number, subtotal_paise,
             tax_paise, discount_paise, total_paise, payment_method,
             cash_tendered_paise, change_returned_paise, status, customer_notes,
             cashier_id, cashier_name, override_by_cashier_id, override_by_cashier_name, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'COMPLETED', $13, $14, $15, $16, $17, $18)`,
          [
            orderId,
            businessId,
            orgId,
            orderNumber,
            invoiceNumber,
            subtotalPaise,
            taxPaise,
            discountPaise,
            totalPaise,
            dto.paymentMethod,
            dto.cashTenderedPaise ?? null,
            changeReturnedPaise,
            dto.customerNotes?.trim() || null,
            cashierCtx.cashier?.cashierId ?? null,
            cashierCtx.cashier?.displayName ?? null,
            overrideCashier?.cashierId ?? null,
            overrideCashier?.displayName ?? null,
            now.toISOString(),
          ],
        );

        for (const item of orderItems) {
          await client.query(
            `INSERT INTO sales_order_items (
               id, sales_order_id, product_id, otc_item_id, item_type, barcode, product_name,
               mrp_paise, hsn_sac_code, gst_rate_bps, tax_inclusive, tax_paise,
               unit_price_paise, quantity, total_paise
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
            [
              item.id,
              orderId,
              item.productId ?? null,
              item.otcItemId ?? null,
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
          dto.postToLedger !== false &&
          dto.paymentMethod !== 'CREDIT' &&
          totalPaise > 0;

        if (shouldPostToLedger) {
          const financeTxId = await this.postOrderToFinanceLedgerInTx(
            client,
            orgId,
            {
              orderId,
              orderNumber,
              businessId,
              businessName: business.name,
              totalPaise,
              paymentMethod: dto.paymentMethod,
              financeAccountId: dto.financeAccountId,
              actorId,
            },
          );
          await client.query(
            `UPDATE sales_orders SET finance_transaction_id = $1
             WHERE organization_id = $2 AND id = $3`,
            [financeTxId, orgId, orderId],
          );
        }

        const orderResult = await client.query(
          `SELECT id, business_id, organization_id, order_number, invoice_number, subtotal_paise,
                  tax_paise, discount_paise, total_paise, payment_method,
                  cash_tendered_paise, change_returned_paise, status,
                  voided_at, void_reason, finance_transaction_id,
                  customer_notes, cashier_id, cashier_name,
                  override_by_cashier_id, override_by_cashier_name,
                  void_override_by_cashier_id, void_override_by_cashier_name, created_at
           FROM sales_orders
           WHERE organization_id = $1 AND id = $2`,
          [orgId, orderId],
        );

        const mappedOrder = mapOrder(
          orderResult.rows[0] as SalesOrderRow,
          orderItems,
        );
        // Atomic with the sale: audit storage failure rolls the checkout
        // back instead of silently losing the cashier-identity record.
        await this.audit.record({
          client,
          category: 'pos',
          action: 'pos.checkout.completed',
          organizationId: orgId,
          user: options?.user,
          actorUserId: actorId ?? undefined,
          resourceType: 'sales_order',
          resourceId: mappedOrder.id,
          metadata: {
            businessId,
            orderNumber: mappedOrder.orderNumber,
            invoiceNumber: mappedOrder.invoiceNumber ?? null,
            paymentMethod: mappedOrder.paymentMethod,
            totalPaise: mappedOrder.totalPaise,
            discountPaise: mappedOrder.discountPaise,
            cashierId: mappedOrder.cashierId ?? null,
            cashierName: mappedOrder.cashierName ?? null,
            overrideByCashierId: mappedOrder.overrideByCashierId ?? null,
            overrideByCashierName: mappedOrder.overrideByCashierName ?? null,
          },
        });
        return mappedOrder;
      });
      await this.funnel.recordMilestone(orgId, 'first_pos_checkout_completed', {
        actorUserId: actorId ?? undefined,
        metadata: {
          orderId: order.id,
          businessId,
          totalPaise: order.totalPaise,
        },
      });
      return order;
    } catch (err: unknown) {
      if (rejectedOverrideContext) {
        await this.cashiers.recordManagerOverrideFailure(
          orgId,
          businessId,
          options?.user,
          rejectedOverrideContext,
        );
      }
      if (
        err instanceof BadRequestException ||
        err instanceof ConflictException ||
        err instanceof ForbiddenException ||
        err instanceof UnauthorizedException ||
        err instanceof QuotaExceededException
      )
        throw err;
      captureServiceError(err, {
        service: 'PosService',
        operation: 'checkout',
      });
      const message = err instanceof Error ? err.message : 'Checkout failed';
      throw new BadRequestException(message);
    }
  }

  async voidOrder(
    orgId: string,
    orderId: string,
    dto: VoidOrderDto,
    actorId?: string,
    options?: {
      cashierToken?: string;
      user?: AuthenticatedUser;
    },
  ): Promise<SalesOrder> {
    let rejectedOverrideBusinessId: string | null = null;
    let rejectedContext: Record<string, unknown> | null = null;
    let voidAuditMeta: Record<string, unknown> | null = null;

    try {
      await this.db.tenantTransaction(orgId, async (client) => {
        const orderRes = await client.query<SalesOrderRow>(
          `SELECT id, business_id, organization_id, order_number, invoice_number, subtotal_paise,
                  tax_paise, discount_paise, total_paise, payment_method,
                  cash_tendered_paise, change_returned_paise, status,
                  voided_at, void_reason, finance_transaction_id,
                  customer_notes, cashier_id, cashier_name,
                  override_by_cashier_id, override_by_cashier_name,
                  void_override_by_cashier_id, void_override_by_cashier_name, created_at
           FROM sales_orders
           WHERE organization_id = $1 AND id = $2
           FOR UPDATE`,
          [orgId, orderId],
        );
        const order = orderRes.rows[0];
        if (!order) {
          throw new NotFoundException(`Order ${orderId} not found`);
        }

        const cashierCtx = await this.cashiers.resolveOptionalCashierInTx(
          client,
          orgId,
          order.business_id,
          options?.cashierToken,
          true,
        );

        let overrideManager: VerifiedCashierActor | null = null;
        // Voids require Shift Manager approval whenever the shop has an
        // active manager profile, regardless of terminal PIN settings.
        const managerExists = await this.cashiers.hasActiveManagerInTx(
          client,
          orgId,
          order.business_id,
        );
        if (managerExists) {
          if (cashierCtx.cashier?.role === 'manager') {
            overrideManager = cashierCtx.cashier;
          } else if (!dto.managerOverrideCashierId || !dto.managerOverridePin) {
            rejectedOverrideBusinessId = order.business_id;
            rejectedContext = {
              operation: 'void_order',
              orderId,
              orderNumber: order.order_number,
              cashierId: cashierCtx.cashier?.cashierId ?? null,
              managerCashierId: dto.managerOverrideCashierId ?? null,
              failureKind: 'missing',
            };
            throw new ForbiddenException(
              'Manager PIN approval is required to void orders. Select a manager and enter their PIN.',
            );
          } else {
            const result = await this.cashiers.verifyManagerOverridePinInTx(
              client,
              orgId,
              order.business_id,
              dto.managerOverrideCashierId,
              dto.managerOverridePin,
            );
            if (!result.ok) {
              rejectedOverrideBusinessId = order.business_id;
              rejectedContext = {
                operation: 'void_order',
                orderId,
                orderNumber: order.order_number,
                cashierId: cashierCtx.cashier?.cashierId ?? null,
                managerCashierId: dto.managerOverrideCashierId,
                failureKind: result.kind,
              };
              throw new ForbiddenException(
                result.kind === 'locked'
                  ? 'This manager profile is temporarily locked after too many wrong PINs. Ask another manager to approve.'
                  : 'Valid Shift Manager PIN is required to void this order.',
              );
            }
            overrideManager = result.manager;
          }
        }

        voidAuditMeta = {
          businessId: order.business_id,
          orderNumber: order.order_number,
          reason: dto.reason.trim(),
          cashierId: cashierCtx.cashier?.cashierId ?? null,
          cashierName: cashierCtx.cashier?.displayName ?? null,
          voidOverrideByCashierId: overrideManager?.cashierId ?? null,
          voidOverrideByCashierName: overrideManager?.displayName ?? null,
        };
        if (order.status === 'VOIDED') {
          throw new ConflictException(
            `Order '${order.order_number}' is already voided.`,
          );
        }

        const itemsRes = await client.query<SalesOrderItemRow>(
          `SELECT id, sales_order_id, product_id, otc_item_id, item_type, barcode, product_name,
                mrp_paise, hsn_sac_code, gst_rate_bps, tax_inclusive, tax_paise,
                unit_price_paise, quantity, total_paise
         FROM sales_order_items
         WHERE sales_order_id = $1`,
          [orderId],
        );

        const nowIso = new Date().toISOString();
        for (const item of itemsRes.rows) {
          if (!item.product_id) continue;

          const prodRes = await client.query<{
            id: string;
            current_stock: number;
          }>(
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

        // Restore any recipe-deducted ingredients tied to this order
        const recipeDedRes = await client.query<{
          product_id: string;
          quantity: number;
        }>(
          `SELECT product_id, quantity
         FROM inventory_transactions
         WHERE business_id = $1
           AND reference_id = $2
           AND type = 'STOCK_OUT'
           AND notes LIKE 'Recipe deduction%'`,
          [order.business_id, order.order_number],
        );
        for (const tx of recipeDedRes.rows) {
          const restoreQty = Math.abs(Number(tx.quantity));
          if (restoreQty <= 0) continue;
          const prodRes = await client.query<{
            id: string;
            current_stock: number;
          }>(
            `SELECT id, current_stock FROM products
           WHERE organization_id = $1 AND id = $2
           FOR UPDATE`,
            [orgId, tx.product_id],
          );
          const prod = prodRes.rows[0];
          if (!prod) continue;
          const nextStock = Number(prod.current_stock) + restoreQty;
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
              restoreQty,
              nextStock,
              order.order_number,
              `Recipe ingredient restored from voided POS order ${order.order_number}`,
              nowIso,
            ],
          );
        }

        await client.query(
          `UPDATE sales_orders
         SET status = 'VOIDED',
             voided_at = CURRENT_TIMESTAMP,
             void_reason = $1,
             void_override_by_cashier_id = COALESCE($2, void_override_by_cashier_id),
             void_override_by_cashier_name = COALESCE($3, void_override_by_cashier_name)
         WHERE organization_id = $4 AND id = $5`,
          [
            dto.reason.trim(),
            overrideManager?.cashierId ?? null,
            overrideManager?.displayName ?? null,
            orgId,
            orderId,
          ],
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
          [
            `POS order ${order.order_number} voided: ${dto.reason.trim()}`,
            actorId ?? null,
            orgId,
            orderId,
          ],
        );

        // Atomic with the void: audit failure rolls the void back instead
        // of silently losing the cashier/manager identity record.
        if (voidAuditMeta) {
          await this.audit.record({
            client,
            category: 'pos',
            action: 'pos.order.voided',
            organizationId: orgId,
            user: options?.user,
            actorUserId: actorId ?? undefined,
            resourceType: 'sales_order',
            resourceId: orderId,
            metadata: voidAuditMeta,
          });
        }
      });

      return this.getOrderById(orgId, orderId);
    } catch (err: unknown) {
      if (rejectedOverrideBusinessId && rejectedContext) {
        await this.cashiers.recordManagerOverrideFailure(
          orgId,
          rejectedOverrideBusinessId,
          options?.user,
          rejectedContext,
        );
      }
      throw err;
    }
  }

  async getOrders(
    orgId: string,
    businessId: string,
    limit = 50,
  ): Promise<SalesOrder[]> {
    const ordersResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, order_number, invoice_number, subtotal_paise,
              tax_paise, discount_paise, total_paise, payment_method,
              cash_tendered_paise, change_returned_paise, status,
              voided_at, void_reason, finance_transaction_id,
              customer_notes, cashier_id, cashier_name,
              override_by_cashier_id, override_by_cashier_name,
                  void_override_by_cashier_id, void_override_by_cashier_name, created_at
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
      `SELECT id, sales_order_id, product_id, otc_item_id, item_type, barcode, product_name,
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
    const orderResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, order_number, invoice_number, subtotal_paise,
              tax_paise, discount_paise, total_paise, payment_method,
              cash_tendered_paise, change_returned_paise, status,
              voided_at, void_reason, finance_transaction_id,
              customer_notes, cashier_id, cashier_name,
              override_by_cashier_id, override_by_cashier_name,
                  void_override_by_cashier_id, void_override_by_cashier_name, created_at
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
      `SELECT id, sales_order_id, product_id, otc_item_id, item_type, barcode, product_name,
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

  async getPrintableReceipt(
    orgId: string,
    orderId: string,
  ): Promise<PrintableReceipt> {
    const order = await this.getOrderById(orgId, orderId);

    const businessResult = await this.db.tenantQuery(
      orgId,
      `SELECT b.name, b.business_type, b.gstin, b.address, b.state_name,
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
      gstin: business?.gstin ?? null,
      address: business?.address ?? null,
      state_name: business?.state_name ?? null,
    });
  }

  private buildReceipt(
    order: SalesOrder,
    business: {
      name: string;
      business_type: string;
      space_identifier: string;
      gstin: string | null;
      address: string | null;
      state_name: string | null;
    },
  ): PrintableReceipt {
    const includedTaxPaise = order.items.reduce((sum, item) => {
      if (item.taxInclusive !== false && item.taxPaise && item.taxPaise > 0) {
        return sum + item.taxPaise;
      }
      return sum;
    }, 0);

    const exclusiveItemTaxPaise = order.items.reduce(
      (sum, item) =>
        sum + (item.taxInclusive === false ? (item.taxPaise ?? 0) : 0),
      0,
    );
    const manualTaxPaise = Math.max(0, order.taxPaise - exclusiveItemTaxPaise);
    const taxSummary = buildGstTaxSummary(
      order.items,
      order.discountPaise,
      false,
      manualTaxPaise,
    );
    const sumTaxHead = (field: 'cgstRupees' | 'sgstRupees' | 'igstRupees') =>
      taxSummary.reduce((sum, line) => sum + rupeesToPaise(line[field]), 0);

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
      includedTaxRupees:
        includedTaxPaise > 0 ? paiseToRupees(includedTaxPaise) : undefined,
      discountRupees: paiseToRupees(order.discountPaise),
      totalRupees: paiseToRupees(order.totalPaise),
      paymentMethod: order.paymentMethod,
      cashTenderedRupees: order.cashTenderedPaise
        ? paiseToRupees(order.cashTenderedPaise)
        : undefined,
      changeReturnedRupees: order.changeReturnedPaise
        ? paiseToRupees(order.changeReturnedPaise)
        : undefined,
      invoiceNumber: order.invoiceNumber ?? order.orderNumber,
      isTaxInvoice: Boolean(order.invoiceNumber),
      sellerGstin: business.gstin,
      sellerAddress: business.address,
      placeOfSupply: business.state_name,
      cgstRupees: paiseToRupees(sumTaxHead('cgstRupees')),
      sgstRupees: paiseToRupees(sumTaxHead('sgstRupees')),
      igstRupees: paiseToRupees(sumTaxHead('igstRupees')),
      taxSummary,
      amountInWords: amountInWords(order.totalPaise),
      cashierName: order.cashierName ?? null,
    };
  }

  async getDailySummary(
    orgId: string,
    businessId: string,
    dateInput?: string,
  ): Promise<PosDailySummary> {
    const targetDate = dateInput?.trim() || getTodayKolkata();
    parseYmd(targetDate);

    const bizRes = await this.db.tenantQuery<{ id: string; name: string }>(
      orgId,
      `SELECT id, name FROM businesses WHERE organization_id = $1 AND id = $2`,
      [orgId, businessId],
    );
    const business = bizRes.rows[0];
    if (!business) {
      throw new NotFoundException(`Business '${businessId}' not found`);
    }

    const totalsRes = await this.db.tenantQuery<{
      completedOrdersCount: number;
      voidedOrdersCount: number;
      grossSubtotalPaise: string;
      discountPaise: string;
      taxPaise: string;
      netSalesPaise: string;
      voidedTotalPaise: string;
    }>(
      orgId,
      `SELECT
         COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS "completedOrdersCount",
         COUNT(*) FILTER (WHERE status = 'VOIDED')::int AS "voidedOrdersCount",
         COALESCE(SUM(subtotal_paise) FILTER (WHERE status = 'COMPLETED'), 0)::bigint AS "grossSubtotalPaise",
         COALESCE(SUM(discount_paise) FILTER (WHERE status = 'COMPLETED'), 0)::bigint AS "discountPaise",
         COALESCE(SUM(tax_paise) FILTER (WHERE status = 'COMPLETED'), 0)::bigint AS "taxPaise",
         COALESCE(SUM(total_paise) FILTER (WHERE status = 'COMPLETED'), 0)::bigint AS "netSalesPaise",
         COALESCE(SUM(total_paise) FILTER (WHERE status = 'VOIDED'), 0)::bigint AS "voidedTotalPaise"
       FROM sales_orders
       WHERE organization_id = $1
         AND business_id = $2
         AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date`,
      [orgId, businessId, targetDate],
    );

    const methodRes = await this.db.tenantQuery<{
      paymentMethod: PaymentMethod;
      count: number;
      totalPaise: string;
    }>(
      orgId,
      `SELECT payment_method AS "paymentMethod",
              COUNT(*)::int AS count,
              COALESCE(SUM(total_paise), 0)::bigint AS "totalPaise"
       FROM sales_orders
       WHERE organization_id = $1
         AND business_id = $2
         AND status = 'COMPLETED'
         AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date
       GROUP BY payment_method`,
      [orgId, businessId, targetDate],
    );

    const itemRes = await this.db.tenantQuery<{
      productName: string;
      itemType: 'inventory' | 'custom_otc';
      quantitySold: string;
      revenuePaise: string;
      taxPaise: string;
    }>(
      orgId,
      `SELECT soi.product_name AS "productName",
              COALESCE(soi.item_type, 'inventory') AS "itemType",
              COALESCE(SUM(soi.quantity), 0)::bigint AS "quantitySold",
              COALESCE(SUM(soi.total_paise), 0)::bigint AS "revenuePaise",
              COALESCE(SUM(soi.tax_paise), 0)::bigint AS "taxPaise"
       FROM sales_order_items soi
       JOIN sales_orders so ON so.id = soi.sales_order_id
       WHERE so.organization_id = $1
         AND so.business_id = $2
         AND so.status = 'COMPLETED'
         AND (so.created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date
       GROUP BY soi.product_name, COALESCE(soi.item_type, 'inventory')
       ORDER BY "revenuePaise" DESC, "quantitySold" DESC`,
      [orgId, businessId, targetDate],
    );

    const byPaymentMethod: PosDailySummary['byPaymentMethod'] = {
      CASH: { count: 0, totalPaise: 0 },
      UPI: { count: 0, totalPaise: 0 },
      CARD: { count: 0, totalPaise: 0 },
      CREDIT: { count: 0, totalPaise: 0 },
    };
    for (const row of methodRes.rows) {
      byPaymentMethod[row.paymentMethod] = {
        count: Number(row.count ?? 0),
        totalPaise: Number(row.totalPaise ?? 0),
      };
    }

    const t = totalsRes.rows[0];
    return {
      businessId,
      businessName: business.name,
      date: targetDate,
      timezone: 'Asia/Kolkata',
      completedOrdersCount: Number(t?.completedOrdersCount ?? 0),
      voidedOrdersCount: Number(t?.voidedOrdersCount ?? 0),
      grossSubtotalPaise: Number(t?.grossSubtotalPaise ?? 0),
      discountPaise: Number(t?.discountPaise ?? 0),
      taxPaise: Number(t?.taxPaise ?? 0),
      netSalesPaise: Number(t?.netSalesPaise ?? 0),
      voidedTotalPaise: Number(t?.voidedTotalPaise ?? 0),
      byPaymentMethod,
      byItem: itemRes.rows.map((r) => ({
        productName: r.productName,
        itemType: r.itemType,
        quantitySold: Number(r.quantitySold ?? 0),
        revenuePaise: Number(r.revenuePaise ?? 0),
        taxPaise: Number(r.taxPaise ?? 0),
      })),
    };
  }
}
