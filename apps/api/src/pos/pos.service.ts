import crypto, { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { getTodayKolkata, parseYmd } from '../common/date.util.js';
import {
  formatKolkataTimestamp,
  paiseToRupees,
  rupeesToPaise,
} from '../common/money.util.js';
import { captureServiceError } from '../common/sentry.js';
import type {
  OtcItem,
  OtcRecipeIngredient,
  OrderDocumentType,
  OrderPaymentMethod,
  OrderPaymentStatus,
  PaymentMethod,
  PaymentState,
  PosDailySummary,
  PrintableReceipt,
  SalesOrder,
  SalesOrderItem,
  SalesOrderPayment,
  SalesReturn,
  SalesReturnItem,
  SplitTenderMethod,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { QuotaExceededException } from '../quotas/quota-exceeded.exception.js';
import { QuotasService } from '../quotas/quotas.service.js';
import {
  allocateDocumentNumberInTx,
  amountInWords,
  buildGstTaxSummary,
  computeRoundOffPaise,
  sanitizeTerminalPrefix,
} from './gst-invoice.util.js';
import {
  postPosFinanceTxInTx,
  syncCustomerAdvanceBalanceInTx,
  syncCustomerCreditBalanceInTx,
} from './pos-finance.util.js';
import { deriveOrderPaymentStatus } from './pos-ledger.service.js';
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
  document_type?: OrderDocumentType | null;
  terminal_prefix?: string | null;
  subtotal_paise: number;
  tax_paise: number;
  discount_paise: number;
  round_off_paise?: number | null;
  total_paise: number;
  paid_paise?: number | string | null;
  amount_due_paise?: number | string | null;
  returned_paise?: number | string | null;
  payment_status?: OrderPaymentStatus | null;
  payment_method: OrderPaymentMethod;
  cash_tendered_paise: number | null;
  change_returned_paise: number | null;
  status: SalesOrder['status'];
  voided_at: Date | string | null;
  void_reason: string | null;
  finance_transaction_id: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_notes: string | null;
  client_idempotency_key?: string | null;
  discount_reason?: string | null;
  price_override_reason?: string | null;
  cashier_id: string | null;
  cashier_name: string | null;
  override_by_cashier_id: string | null;
  override_by_cashier_name: string | null;
  void_override_by_cashier_id: string | null;
  void_override_by_cashier_name: string | null;
  shift_id?: string | null;
  receipt_print_count?: number | string | null;
  last_printed_at?: Date | string | null;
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
  returned_quantity?: number | null;
  total_paise: number;
}

interface SalesOrderPaymentRow {
  id: string;
  sales_order_id: string;
  payment_method: SplitTenderMethod;
  amount_paise: string | number;
  tendered_paise: string | number | null;
  change_returned_paise: string | number;
  payment_state: PaymentState;
  external_reference: string | null;
  finance_account_id: string | null;
  finance_transaction_id: string | null;
  customer_payment_id: string | null;
  cashier_id: string | null;
  cashier_name: string | null;
  captured_at: Date | string | null;
  failed_reason: string | null;
  created_at: Date | string;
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
    returnedQuantity: Number(row.returned_quantity ?? 0),
    totalPaise: Number(row.total_paise),
  };
}

function mapOrderPayment(row: SalesOrderPaymentRow): SalesOrderPayment {
  return {
    id: row.id,
    salesOrderId: row.sales_order_id,
    paymentMethod: row.payment_method,
    amountPaise: Number(row.amount_paise),
    tenderedPaise:
      row.tendered_paise !== null && row.tendered_paise !== undefined
        ? Number(row.tendered_paise)
        : null,
    changeReturnedPaise: Number(row.change_returned_paise ?? 0),
    paymentState: row.payment_state,
    externalReference: row.external_reference ?? null,
    financeAccountId: row.finance_account_id ?? null,
    financeTransactionId: row.finance_transaction_id ?? null,
    customerPaymentId: row.customer_payment_id ?? null,
    cashierId: row.cashier_id ?? null,
    cashierName: row.cashier_name ?? null,
    capturedAt: row.captured_at ? toIsoString(row.captured_at) : null,
    failedReason: row.failed_reason ?? null,
    createdAt: toIsoString(row.created_at),
  };
}

/**
 * SHA-256 fingerprint of everything about a checkout that defines the sale
 * itself. Stored with the client idempotency key so an offline-sync replay
 * carrying the same key but an edited cart is rejected (409) instead of
 * silently returning the original order. Auth-adjacent fields (manager
 * override PIN) and transport metadata (offlineCreatedAt) are excluded.
 */
function computeCheckoutPayloadHash(
  dto: CheckoutDto,
  options?: { includeTerminalPrefix?: boolean },
): string {
  const canonical = {
    documentType: dto.documentType ?? 'TAX_INVOICE',
    // terminalPrefix is excluded from the current hash: a network-after-
    // commit retry may legitimately add the offline device prefix when
    // queueing, which must not change the sale's identity. The legacy
    // variant (with prefix) is still accepted on replay for orders
    // created before this change.
    terminalPrefix: options?.includeTerminalPrefix
      ? dto.terminalPrefix?.trim() || null
      : null,
    customerId: dto.customerId ?? null,
    paymentMethod: dto.paymentMethod ?? null,
    postToLedger: dto.postToLedger ?? null,
    allowPartial: dto.allowPartial ?? null,
    discountPaise: dto.discountPaise ?? null,
    taxPaise: dto.taxPaise ?? null,
    roundOffPaise: dto.roundOffPaise ?? null,
    autoRoundOff: dto.autoRoundOff ?? null,
    cashTenderedPaise: dto.cashTenderedPaise ?? null,
    financeAccountId: dto.financeAccountId?.trim() || null,
    resumedHoldId: dto.resumedHoldId?.trim() || null,
    customerNotes: dto.customerNotes?.trim() || null,
    discountReason: dto.discountReason?.trim() || null,
    priceOverrideReason: dto.priceOverrideReason?.trim() || null,
    items: dto.items.map((item) => ({
      productId: item.productId ?? null,
      otcItemId: item.otcItemId ?? null,
      itemType: item.itemType ?? null,
      customName: item.customName?.trim() || null,
      unitPricePaise: item.unitPricePaise ?? null,
      gstRateBps: item.gstRateBps ?? null,
      taxInclusive: item.taxInclusive ?? null,
      barcode: item.barcode?.trim() || null,
      quantity: item.quantity,
    })),
    payments: (dto.payments ?? []).map((leg) => ({
      paymentMethod: leg.paymentMethod,
      amountPaise: leg.amountPaise,
      tenderedPaise: leg.tenderedPaise ?? null,
      paymentState: leg.paymentState ?? null,
      externalReference: leg.externalReference?.trim() || null,
      financeAccountId: leg.financeAccountId?.trim() || null,
    })),
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest('hex');
}

/**
 * Replay guard: a stored hash that differs from the incoming payload means
 * the client reused an idempotency key for a different sale. Orders created
 * before migration 035 have a NULL hash and skip the check.
 */
function assertIdempotencyPayloadMatches(
  storedHash: string | null | undefined,
  incomingHash: string,
  legacyHash?: string,
): void {
  if (storedHash && storedHash !== incomingHash && storedHash !== legacyHash) {
    throw new ConflictException(
      'This idempotency key was already used for a different checkout payload. Refresh the cart or use a new key to place this order.',
    );
  }
}

function mapOrder(
  row: SalesOrderRow,
  items: SalesOrderItem[] = [],
  payments?: SalesOrderPayment[],
  returns?: SalesReturn[],
): SalesOrder {
  const totalPaise = Number(row.total_paise);
  const defaultPaid =
    row.status === 'VOIDED' || row.payment_method === 'CREDIT' ? 0 : totalPaise;
  const defaultDue =
    row.status === 'COMPLETED' && row.payment_method === 'CREDIT'
      ? totalPaise
      : 0;
  const paidPaise =
    row.paid_paise !== null && row.paid_paise !== undefined
      ? Number(row.paid_paise)
      : defaultPaid;
  const amountDuePaise =
    row.amount_due_paise !== null && row.amount_due_paise !== undefined
      ? Number(row.amount_due_paise)
      : defaultDue;
  const returnedPaise = Number(row.returned_paise ?? 0);
  const paymentStatus: OrderPaymentStatus =
    row.payment_status ??
    deriveOrderPaymentStatus({
      orderStatus: row.status,
      totalPaise,
      paidPaise,
      amountDuePaise,
      returnedPaise,
    });

  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    orderNumber: row.order_number,
    invoiceNumber: row.invoice_number ?? null,
    documentType: row.document_type ?? 'TAX_INVOICE',
    terminalPrefix: row.terminal_prefix ?? 'ONLINE',
    subtotalPaise: Number(row.subtotal_paise),
    taxPaise: Number(row.tax_paise),
    discountPaise: Number(row.discount_paise),
    roundOffPaise: Number(row.round_off_paise ?? 0),
    totalPaise,
    paidPaise,
    amountDuePaise,
    returnedPaise,
    paymentStatus,
    paymentMethod: row.payment_method,
    cashTenderedPaise: row.cash_tendered_paise ?? undefined,
    changeReturnedPaise: row.change_returned_paise ?? undefined,
    status: row.status,
    voidedAt: row.voided_at ? toIsoString(row.voided_at) : null,
    voidReason: row.void_reason ?? null,
    financeTransactionId: row.finance_transaction_id ?? null,
    customerId: row.customer_id ?? null,
    customerName: row.customer_name ?? null,
    customerPhone: row.customer_phone ?? null,
    customerNotes: row.customer_notes ?? undefined,
    clientIdempotencyKey: row.client_idempotency_key ?? null,
    discountReason: row.discount_reason ?? null,
    priceOverrideReason: row.price_override_reason ?? null,
    cashierId: row.cashier_id ?? null,
    cashierName: row.cashier_name ?? null,
    overrideByCashierId: row.override_by_cashier_id ?? null,
    overrideByCashierName: row.override_by_cashier_name ?? null,
    voidOverrideByCashierId: row.void_override_by_cashier_id ?? null,
    voidOverrideByCashierName: row.void_override_by_cashier_name ?? null,
    shiftId: row.shift_id ?? null,
    receiptPrintCount: Number(row.receipt_print_count ?? 0),
    lastPrintedAt: row.last_printed_at
      ? toIsoString(row.last_printed_at)
      : null,
    createdAt: toIsoString(row.created_at),
    items,
    ...(payments !== undefined ? { payments } : {}),
    ...(returns !== undefined ? { returns } : {}),
  };
}

function orderNumberFor(date: Date): string {
  // Invoice dates follow configured business time, matching day-end reconciliation.
  const datePart = getTodayKolkata(date).replace(/-/g, '');
  const sequence = `${Date.now().toString().slice(-6)}${Math.floor(
    Math.random() * 1000,
  )
    .toString()
    .padStart(3, '0')}`;
  return `INV-${datePart}-${sequence}`;
}

@Injectable()
export class PosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
    private readonly funnel: FunnelService,
    private readonly cashiers: PosCashiersService,
    private readonly audit: AuditService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private cached<T>(
    orgId: string,
    key: string,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.POS,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  async listOtcItems(
    orgId: string,
    businessId: string,
    includeInactive = false,
  ): Promise<OtcItem[]> {
    const key = hashCacheKey({ businessId, includeInactive });
    return this.cached(orgId, `otc-items:${key}`, () =>
      this.loadOtcItems(orgId, businessId, includeInactive),
    );
  }

  private async loadOtcItems(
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

  private async postPaymentLegToFinanceInTx(
    client: pg.PoolClient,
    orgId: string,
    params: {
      legId: string;
      orderNumber: string;
      businessId: string;
      businessName: string;
      amountPaise: number;
      paymentMethod: SplitTenderMethod;
      financeAccountId?: string | null;
      actorId?: string;
    },
  ): Promise<string> {
    const defaultAccounts: Array<{
      name: string;
      type: 'cash' | 'bank' | 'upi';
    }> = [
      { name: 'Cash Drawer', type: 'cash' },
      { name: 'Primary Bank Account', type: 'bank' },
      { name: 'UPI Business Account', type: 'upi' },
    ];
    for (const acc of defaultAccounts) {
      await client.query(
        `INSERT INTO finance_accounts (id, organization_id, name, account_type, opening_balance_paise)
         VALUES ($1, $2, $3, $4, 0)
         ON CONFLICT (organization_id, name) DO NOTHING`,
        [`facc-${crypto.randomUUID().slice(0, 12)}`, orgId, acc.name, acc.type],
      );
    }

    await client.query(
      `INSERT INTO finance_categories (id, organization_id, name, kind, is_system)
       VALUES ($1, $2, 'Retail & Cafe Sales', 'income', TRUE)
       ON CONFLICT (organization_id, kind, name) DO NOTHING`,
      [`fcat-${crypto.randomUUID().slice(0, 12)}`, orgId],
    );

    return postPosFinanceTxInTx(client, orgId, {
      transactionType: 'income',
      categoryKind: 'income',
      preferredCategoryNames: ['Retail & Cafe Sales', 'Other Income'],
      amountPaise: params.amountPaise,
      paymentMethod: params.paymentMethod,
      counterparty: params.businessName,
      referenceNumber: params.orderNumber,
      businessId: params.businessId,
      sourceType: 'pos_payment',
      sourceId: params.legId,
      financeAccountId: params.financeAccountId,
      actorId: params.actorId,
      notes: `POS ${params.paymentMethod} (${params.orderNumber})`,
    });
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
      let existingIdempotentId: string | null = null;
      const resultOrder = await this.db.tenantTransaction(
        orgId,
        async (client) => {
          const businessResult = await client.query<{
            id: string;
            name: string;
            pos_invoice_prefix?: string | null;
            pos_invoice_format?: string | null;
            pos_invoice_padding?: number | null;
          }>(
            `SELECT id, name, pos_invoice_prefix, pos_invoice_format, pos_invoice_padding
             FROM businesses WHERE organization_id = $1 AND id = $2`,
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

          const idempotencyKey = dto.clientIdempotencyKey?.trim() || null;
          const payloadHash = idempotencyKey
            ? computeCheckoutPayloadHash(dto)
            : null;
          if (idempotencyKey) {
            const idemRes = await client.query<{
              id: string;
              client_idempotency_payload_hash: string | null;
            }>(
              `SELECT id, client_idempotency_payload_hash FROM sales_orders
             WHERE organization_id = $1 AND business_id = $2 AND client_idempotency_key = $3`,
              [orgId, businessId, idempotencyKey],
            );
            if (idemRes.rows[0]) {
              assertIdempotencyPayloadMatches(
                idemRes.rows[0].client_idempotency_payload_hash,
                payloadHash!,
                computeCheckoutPayloadHash(dto, {
                  includeTerminalPrefix: true,
                }),
              );
              existingIdempotentId = idemRes.rows[0].id;
              return null;
            }
          }

          await this.quotas.lockQuotaSlot(client, orgId, 'posOrdersPerMonth');
          await this.quotas.assertCanCreate(orgId, 'posOrdersPerMonth', client);

          const now = new Date();
          const orderId = shortId('ord-', 32);
          const orderNumber = orderNumberFor(now);
          const documentType: OrderDocumentType =
            dto.documentType ?? 'TAX_INVOICE';
          // Estimates are quotations: no stock movement, no payment legs, no
          // Finance posting, and no customer credit/advance effects.
          const isEstimate = documentType === 'ESTIMATE';
          const docSeq = await allocateDocumentNumberInTx(
            client,
            orgId,
            businessId,
            documentType,
            now,
            dto.terminalPrefix,
            {
              customPrefix: business.pos_invoice_prefix ?? null,
              formatTemplate: business.pos_invoice_format ?? null,
              padding: business.pos_invoice_padding ?? 6,
            },
          );
          const invoiceNumber = docSeq.number;
          const terminalPrefix = docSeq.terminalPrefix;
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
                  if (isEstimate) continue;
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
            if (!isEstimate && product.current_stock < item.quantity) {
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

            if (!isEstimate) {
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

              // Deduct combo / item-kit BOM components when configured
              const bomRows = await client.query<{
                component_product_id: string;
                component_quantity: number;
              }>(
                `SELECT component_product_id, component_quantity
                 FROM public.product_bom_items
                 WHERE organization_id = $1 AND parent_product_id = $2`,
                [orgId, product.id],
              );
              for (const bom of bomRows.rows) {
                const needed = Number(bom.component_quantity) * item.quantity;
                const compRes = await client.query<{
                  id: string;
                  name: string;
                  current_stock: number;
                }>(
                  `SELECT id, name, current_stock FROM products
                   WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
                  [orgId, bom.component_product_id],
                );
                const comp = compRes.rows[0];
                if (!comp) continue;
                if (Number(comp.current_stock) < needed) {
                  throw new BadRequestException(
                    `Insufficient combo component stock for ${product.name}: needs ${needed} of ${comp.name}, has ${comp.current_stock}`,
                  );
                }
                const nextCompStock = Number(comp.current_stock) - needed;
                await client.query(
                  `UPDATE products SET current_stock = $1, updated_at = $2
                   WHERE organization_id = $3 AND id = $4`,
                  [nextCompStock, now.toISOString(), orgId, comp.id],
                );
                await client.query(
                  `INSERT INTO inventory_transactions (
                     id, business_id, product_id, type, quantity, balance_after,
                     reference_id, reason_code, notes, created_at
                   ) VALUES ($1, $2, $3, 'STOCK_OUT', $4, $5, $6, 'bom_deduction', $7, $8)`,
                  [
                    shortId('tx-', 33),
                    businessId,
                    comp.id,
                    -needed,
                    nextCompStock,
                    orderNumber,
                    `Combo BOM deduction for ${product.name} (${orderNumber})`,
                    now.toISOString(),
                  ],
                );
              }
            }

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
          const rawTotalPaise =
            Math.max(0, subtotalPaise - discountPaise) + taxPaise;
          const roundOffPaise = dto.autoRoundOff
            ? computeRoundOffPaise(rawTotalPaise)
            : (dto.roundOffPaise ?? 0);
          const totalPaise = Math.max(0, rawTotalPaise + roundOffPaise);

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

          // Normalize single vs split-tender payment legs
          interface NormalizedLeg {
            id: string;
            paymentMethod: SplitTenderMethod;
            amountPaise: number;
            tenderedPaise: number | null;
            changeReturnedPaise: number;
            paymentState: PaymentState;
            externalReference: string | null;
            financeAccountId: string | null;
            customerPaymentId: string | null;
            financeTransactionId: string | null;
          }

          const rawLegs =
            dto.payments && dto.payments.length > 0
              ? dto.payments
              : totalPaise > 0
                ? [
                    {
                      paymentMethod: (dto.paymentMethod &&
                      dto.paymentMethod !== 'SPLIT'
                        ? dto.paymentMethod
                        : 'CASH') as SplitTenderMethod,
                      amountPaise: totalPaise,
                      tenderedPaise: dto.cashTenderedPaise,
                      paymentState: 'CAPTURED' as PaymentState,
                      financeAccountId: dto.financeAccountId,
                    },
                  ]
                : [];

          if (
            !isEstimate &&
            dto.paymentMethod === 'SPLIT' &&
            !(dto.payments && dto.payments.length > 0)
          ) {
            throw new BadRequestException(
              'Split tender checkout requires at least one payment leg.',
            );
          }

          const legsTotal = rawLegs.reduce((sum, l) => sum + l.amountPaise, 0);
          if (!isEstimate && legsTotal > totalPaise) {
            throw new BadRequestException(
              'Sum of split payment legs cannot exceed bill total payable.',
            );
          }
          if (!isEstimate && legsTotal < totalPaise && !dto.allowPartial) {
            throw new BadRequestException(
              'Payment legs must cover the full bill total unless partial settlement is enabled.',
            );
          }

          const normalizedLegs: NormalizedLeg[] = isEstimate
            ? []
            : rawLegs.map((leg) => {
                const isCash = leg.paymentMethod === 'CASH';
                const tendered =
                  isCash && leg.tenderedPaise !== undefined
                    ? leg.tenderedPaise
                    : null;
                if (isCash && tendered !== null && tendered < leg.amountPaise) {
                  throw new BadRequestException(
                    'Cash tendered must be at least the cash tender amount.',
                  );
                }
                const change =
                  isCash && tendered !== null
                    ? Math.max(0, tendered - leg.amountPaise)
                    : 0;
                const state: PaymentState =
                  leg.paymentMethod === 'CASH' ||
                  leg.paymentMethod === 'CREDIT' ||
                  leg.paymentMethod === 'ADVANCE'
                    ? 'CAPTURED'
                    : (leg.paymentState ?? 'CAPTURED');
                // postToLedger:false means "do not recognize this money in Finance
                // yet" — record finance-postable legs as PENDING (capturable later
                // via the payment-state endpoint) instead of CAPTURED-without-posting.
                const effectiveState: PaymentState =
                  dto.postToLedger === false &&
                  leg.paymentMethod !== 'CREDIT' &&
                  leg.paymentMethod !== 'ADVANCE'
                    ? 'PENDING'
                    : state;
                return {
                  id: shortId('pay-', 32),
                  paymentMethod: leg.paymentMethod,
                  amountPaise: leg.amountPaise,
                  tenderedPaise: tendered,
                  changeReturnedPaise: change,
                  paymentState: effectiveState,
                  externalReference: leg.externalReference?.trim() || null,
                  financeAccountId:
                    leg.financeAccountId?.trim() ||
                    dto.financeAccountId?.trim() ||
                    null,
                  customerPaymentId: null,
                  financeTransactionId: null,
                };
              });

          const headerPaymentMethod: OrderPaymentMethod =
            normalizedLegs.length === 0
              ? (dto.paymentMethod ?? 'CASH')
              : normalizedLegs.length === 1 && legsTotal === totalPaise
                ? (normalizedLegs[0].paymentMethod as OrderPaymentMethod)
                : 'SPLIT';

          const cashLeg = normalizedLegs.find(
            (l) => l.paymentMethod === 'CASH',
          );
          const cashTenderedHeader =
            cashLeg?.tenderedPaise ??
            (headerPaymentMethod === 'CASH'
              ? (dto.cashTenderedPaise ?? null)
              : null);
          const changeReturnedHeader = normalizedLegs.reduce(
            (sum, l) => sum + l.changeReturnedPaise,
            0,
          );

          let paidPaise = 0;
          for (const leg of normalizedLegs) {
            if (
              leg.paymentMethod !== 'CREDIT' &&
              leg.paymentState === 'CAPTURED'
            ) {
              paidPaise += leg.amountPaise;
            }
          }
          const amountDuePaise = Math.max(0, totalPaise - paidPaise);
          const paymentStatus = deriveOrderPaymentStatus({
            orderStatus: 'COMPLETED',
            totalPaise,
            paidPaise,
            amountDuePaise,
            returnedPaise: 0,
          });

          let resolvedCustomer:
            | {
                id: string;
                name: string;
                phone: string | null;
                credit_limit_paise: string | number | null;
                outstanding_credit_paise: string | number;
                advance_balance_paise: string | number;
              }
            | undefined;
          if (dto.customerId) {
            const custRes = await client.query<{
              id: string;
              name: string;
              phone: string | null;
              credit_limit_paise: string | number | null;
              outstanding_credit_paise: string | number;
              advance_balance_paise: string | number;
            }>(
              `SELECT id, name, phone, credit_limit_paise, outstanding_credit_paise, advance_balance_paise
             FROM pos_customers
             WHERE organization_id = $1 AND business_id = $2 AND id = $3
             FOR UPDATE`,
              [orgId, businessId, dto.customerId],
            );
            resolvedCustomer = custRes.rows[0];
            if (!resolvedCustomer) {
              throw new BadRequestException(
                `Customer '${dto.customerId}' not found for business ${businessId}`,
              );
            }
            if (
              !isEstimate &&
              amountDuePaise > 0 &&
              resolvedCustomer.credit_limit_paise !== null
            ) {
              const limit = Number(resolvedCustomer.credit_limit_paise);
              const nextDue =
                Number(resolvedCustomer.outstanding_credit_paise) +
                amountDuePaise;
              if (nextDue > limit) {
                throw new BadRequestException(
                  `Order would exceed ${resolvedCustomer.name}'s credit limit (${limit} paise).`,
                );
              }
            }
          } else if (
            normalizedLegs.some((l) => l.paymentMethod === 'ADVANCE')
          ) {
            throw new BadRequestException(
              'A customer profile must be selected to redeem Advance balance.',
            );
          }

          const totalAdvanceNeeded = normalizedLegs
            .filter((l) => l.paymentMethod === 'ADVANCE')
            .reduce((s, l) => s + l.amountPaise, 0);
          if (totalAdvanceNeeded > 0 && resolvedCustomer) {
            if (
              Number(resolvedCustomer.advance_balance_paise) <
              totalAdvanceNeeded
            ) {
              throw new BadRequestException(
                `Insufficient customer advance balance (${resolvedCustomer.advance_balance_paise} paise available).`,
              );
            }
          }

          await client.query(
            `INSERT INTO sales_orders (
             id, business_id, organization_id, order_number, invoice_number, subtotal_paise,
             tax_paise, discount_paise, total_paise, payment_method,
             cash_tendered_paise, change_returned_paise, status, customer_notes,
             cashier_id, cashier_name, override_by_cashier_id, override_by_cashier_name, created_at,
             document_type, terminal_prefix, round_off_paise, paid_paise, amount_due_paise,
             returned_paise, payment_status, customer_id, client_idempotency_key,
             discount_reason, price_override_reason, offline_created_at, synced_at,
             client_idempotency_payload_hash
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, 'COMPLETED', $13,
             $14, $15, $16, $17, $18,
             $19, $20, $21, $22, $23,
             0, $24, $25, $26,
             $27, $28, $29, $30, $31
           )`,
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
              headerPaymentMethod,
              cashTenderedHeader,
              changeReturnedHeader,
              dto.customerNotes?.trim() || null,
              cashierCtx.cashier?.cashierId ?? null,
              cashierCtx.cashier?.displayName ?? null,
              overrideCashier?.cashierId ?? null,
              overrideCashier?.displayName ?? null,
              now.toISOString(),
              documentType,
              terminalPrefix,
              roundOffPaise,
              paidPaise,
              amountDuePaise,
              paymentStatus,
              resolvedCustomer?.id ?? null,
              idempotencyKey,
              dto.discountReason?.trim() || null,
              dto.priceOverrideReason?.trim() || null,
              dto.offlineCreatedAt?.trim() || null,
              dto.offlineCreatedAt ? now.toISOString() : null,
              payloadHash,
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

          // Consume FIFO unallocated advance receipts if ADVANCE leg(s) present
          if (totalAdvanceNeeded > 0 && resolvedCustomer) {
            const advRes = await client.query<{
              id: string;
              unallocated_paise: string | number;
            }>(
              `SELECT id, unallocated_paise
             FROM pos_customer_payments
             WHERE organization_id = $1 AND business_id = $2 AND customer_id = $3
               AND status = 'POSTED' AND payment_state = 'CAPTURED' AND unallocated_paise > 0
             ORDER BY created_at ASC, id ASC
             FOR UPDATE`,
              [orgId, businessId, resolvedCustomer.id],
            );
            let advPoolIdx = 0;
            let advPoolRem = Number(advRes.rows[0]?.unallocated_paise ?? 0);
            for (const leg of normalizedLegs) {
              if (leg.paymentMethod !== 'ADVANCE') continue;
              let needed = leg.amountPaise;
              while (needed > 0 && advPoolIdx < advRes.rows.length) {
                if (advPoolRem <= 0) {
                  advPoolIdx += 1;
                  advPoolRem = Number(
                    advRes.rows[advPoolIdx]?.unallocated_paise ?? 0,
                  );
                  continue;
                }
                const srcRow = advRes.rows[advPoolIdx];
                const take = Math.min(needed, advPoolRem);
                await client.query(
                  `UPDATE pos_customer_payments
                 SET allocated_paise = allocated_paise + $1,
                     unallocated_paise = unallocated_paise - $1,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE organization_id = $2 AND id = $3`,
                  [take, orgId, srcRow.id],
                );
                await client.query(
                  `INSERT INTO pos_payment_allocations (
                   id, organization_id, business_id, customer_payment_id,
                   sales_order_id, amount_paise, status, created_by
                 ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7)`,
                  [
                    shortId('calloc-', 29),
                    orgId,
                    businessId,
                    srcRow.id,
                    orderId,
                    take,
                    actorId ?? null,
                  ],
                );
                if (!leg.customerPaymentId) {
                  leg.customerPaymentId = srcRow.id;
                }
                advPoolRem -= take;
                needed -= take;
              }
              if (needed > 0) {
                throw new BadRequestException(
                  `Insufficient customer advance balance: ${needed} paise of the ADVANCE leg could not be backed by unallocated advance receipts.`,
                );
              }
            }
            await syncCustomerAdvanceBalanceInTx(
              client,
              orgId,
              resolvedCustomer.id,
            );
          }

          const shouldPostToLedger =
            dto.postToLedger !== false && totalPaise > 0;
          let firstFinanceTxId: string | null = null;

          for (const leg of normalizedLegs) {
            if (
              shouldPostToLedger &&
              leg.paymentState === 'CAPTURED' &&
              leg.paymentMethod !== 'CREDIT' &&
              leg.paymentMethod !== 'ADVANCE'
            ) {
              leg.financeTransactionId = await this.postPaymentLegToFinanceInTx(
                client,
                orgId,
                {
                  legId: leg.id,
                  orderNumber,
                  businessId,
                  businessName: business.name,
                  amountPaise: leg.amountPaise,
                  paymentMethod: leg.paymentMethod,
                  financeAccountId: leg.financeAccountId,
                  actorId,
                },
              );
              if (!firstFinanceTxId) {
                firstFinanceTxId = leg.financeTransactionId;
              }
            }

            await client.query(
              `INSERT INTO sales_order_payments (
               id, organization_id, business_id, sales_order_id, payment_method,
               amount_paise, tendered_paise, change_returned_paise, payment_state,
               external_reference, finance_account_id, finance_transaction_id,
               customer_payment_id, cashier_id, cashier_name, captured_at, created_at
             ) VALUES (
               $1, $2, $3, $4, $5,
               $6, $7, $8, $9,
               $10, $11, $12,
               $13, $14, $15, $16, $17
             )`,
              [
                leg.id,
                orgId,
                businessId,
                orderId,
                leg.paymentMethod,
                leg.amountPaise,
                leg.tenderedPaise,
                leg.changeReturnedPaise,
                leg.paymentState,
                leg.externalReference,
                leg.financeAccountId,
                leg.financeTransactionId,
                leg.customerPaymentId,
                cashierCtx.cashier?.cashierId ?? null,
                cashierCtx.cashier?.displayName ?? null,
                leg.paymentState === 'CAPTURED' ? now.toISOString() : null,
                now.toISOString(),
              ],
            );
          }

          if (firstFinanceTxId) {
            await client.query(
              `UPDATE sales_orders SET finance_transaction_id = $1
             WHERE organization_id = $2 AND id = $3`,
              [firstFinanceTxId, orgId, orderId],
            );
          }

          if (resolvedCustomer && amountDuePaise > 0 && !isEstimate) {
            await syncCustomerCreditBalanceInTx(
              client,
              orgId,
              resolvedCustomer.id,
            );
          }

          if (dto.resumedHoldId?.trim()) {
            const holdRes = await client.query(
              `UPDATE pos_held_orders
             SET status = 'RESUMED',
                 resumed_order_id = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $2 AND business_id = $3 AND id = $4 AND status = 'HELD'`,
              [orderId, orgId, businessId, dto.resumedHoldId.trim()],
            );
            if ((holdRes.rowCount ?? 0) === 0) {
              throw new ConflictException(
                'Held bill was already resumed or cancelled on another terminal.',
              );
            }
          }

          // Tag the sale with the business's single OPEN shift (migration
          // 038). FOR UPDATE serializes against a concurrent shift close:
          // the loser either tags the still-open shift or sees it closed
          // and tags nothing, never a just-frozen shift.
          const activeShiftRes = isEstimate
            ? { rows: [] as Array<{ id?: string }> }
            : await client.query<{ id?: string }>(
                `SELECT id FROM pos_shifts
                 WHERE organization_id = $1 AND business_id = $2 AND status = 'OPEN'
                 ORDER BY opened_at DESC
                 LIMIT 1
                 FOR UPDATE`,
                [orgId, businessId],
              );
          const activeShiftId = activeShiftRes.rows[0]?.id ?? null;
          if (activeShiftId) {
            await client.query(
              `UPDATE sales_orders SET shift_id = $1 WHERE organization_id = $2 AND id = $3`,
              [activeShiftId, orgId, orderId],
            );
          }

          const orderResult = await client.query(
            `SELECT id, business_id, organization_id, order_number, invoice_number,
                  document_type, terminal_prefix, subtotal_paise, tax_paise,
                  discount_paise, round_off_paise, total_paise, paid_paise,
                  amount_due_paise, returned_paise, payment_status, payment_method,
                  cash_tendered_paise, change_returned_paise, status,
                  voided_at, void_reason, finance_transaction_id, customer_id,
                  customer_notes, client_idempotency_key, discount_reason,
                  price_override_reason, cashier_id, cashier_name,
                  override_by_cashier_id, override_by_cashier_name,
                  void_override_by_cashier_id, void_override_by_cashier_name,
                  shift_id, receipt_print_count, last_printed_at, created_at
           FROM sales_orders
           WHERE organization_id = $1 AND id = $2`,
            [orgId, orderId],
          );

          const mappedPayments: SalesOrderPayment[] = normalizedLegs.map(
            (l) => ({
              id: l.id,
              salesOrderId: orderId,
              paymentMethod: l.paymentMethod,
              amountPaise: l.amountPaise,
              tenderedPaise: l.tenderedPaise,
              changeReturnedPaise: l.changeReturnedPaise,
              paymentState: l.paymentState,
              externalReference: l.externalReference,
              financeAccountId: l.financeAccountId,
              financeTransactionId: l.financeTransactionId,
              customerPaymentId: l.customerPaymentId,
              cashierId: cashierCtx.cashier?.cashierId ?? null,
              cashierName: cashierCtx.cashier?.displayName ?? null,
              capturedAt:
                l.paymentState === 'CAPTURED' ? now.toISOString() : null,
              failedReason: null,
              createdAt: now.toISOString(),
            }),
          );

          const mappedRow = orderResult.rows[0] as SalesOrderRow;
          if (resolvedCustomer) {
            mappedRow.customer_name = resolvedCustomer.name;
            mappedRow.customer_phone = resolvedCustomer.phone;
          }
          const mappedOrder = mapOrder(
            mappedRow,
            orderItems,
            mappedPayments,
            [],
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
              documentType: mappedOrder.documentType,
              terminalPrefix: mappedOrder.terminalPrefix,
              paymentMethod: mappedOrder.paymentMethod,
              paymentStatus: mappedOrder.paymentStatus,
              totalPaise: mappedOrder.totalPaise,
              paidPaise: mappedOrder.paidPaise,
              amountDuePaise: mappedOrder.amountDuePaise,
              roundOffPaise: mappedOrder.roundOffPaise,
              discountPaise: mappedOrder.discountPaise,
              cashierId: mappedOrder.cashierId ?? null,
              cashierName: mappedOrder.cashierName ?? null,
              overrideByCashierId: mappedOrder.overrideByCashierId ?? null,
              overrideByCashierName: mappedOrder.overrideByCashierName ?? null,
            },
          });
          return mappedOrder;
        },
      );
      if (existingIdempotentId) {
        return this.getOrderById(orgId, existingIdempotentId);
      }
      const order = resultOrder!;
      // Estimates are quotations, not sales — they must not count as the
      // first completed checkout activation milestone.
      if (order.documentType !== 'ESTIMATE') {
        await this.funnel.recordMilestone(
          orgId,
          'first_pos_checkout_completed',
          {
            actorUserId: actorId ?? undefined,
            metadata: {
              orderId: order.id,
              businessId,
              totalPaise: order.totalPaise,
            },
          },
        );
      }
      return order;
    } catch (err: unknown) {
      // Concurrent offline replay with the same idempotency key: the unique
      // index rejects the loser — return the winner's order instead of 500.
      const idemKey = dto.clientIdempotencyKey?.trim();
      if (idemKey && (err as { code?: string }).code === '23505') {
        const dupRes = await this.db.tenantQuery<{
          id: string;
          client_idempotency_payload_hash: string | null;
        }>(
          orgId,
          `SELECT id, client_idempotency_payload_hash FROM sales_orders
           WHERE organization_id = $1 AND business_id = $2 AND client_idempotency_key = $3`,
          [orgId, businessId, idemKey],
        );
        if (dupRes.rows[0]) {
          assertIdempotencyPayloadMatches(
            dupRes.rows[0].client_idempotency_payload_hash,
            computeCheckoutPayloadHash(dto),
            computeCheckoutPayloadHash(dto, { includeTerminalPrefix: true }),
          );
          return this.getOrderById(orgId, dupRes.rows[0].id);
        }
      }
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
                  tax_paise, discount_paise, round_off_paise, total_paise, paid_paise,
                  amount_due_paise, returned_paise, payment_status, document_type, terminal_prefix,
                  payment_method,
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
        if (Number(order.returned_paise ?? 0) > 0) {
          throw new ConflictException(
            `Order '${order.order_number}' has processed returns/credit notes and cannot be voided. Reverse the returns first.`,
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
          // Estimates never deducted stock, so there is nothing to restore.
          if (order.document_type === 'ESTIMATE') break;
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
             payment_status = 'VOIDED',
             amount_due_paise = 0,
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
             AND status = 'posted'
             AND (
               (source_type = 'pos_sale' AND source_id = $4)
               OR (
                 source_type = 'pos_payment'
                 AND source_id IN (
                   SELECT id FROM sales_order_payments
                   WHERE organization_id = $3 AND sales_order_id = $4
                 )
               )
             )`,
          [
            `POS order ${order.order_number} voided: ${dto.reason.trim()}`,
            actorId ?? null,
            orgId,
            orderId,
          ],
        );

        // Reverse any customer advance / invoice settlement allocations tied to this voided order
        const allocRes = await client.query<{
          id: string;
          customer_payment_id: string;
          amount_paise: string | number;
        }>(
          `SELECT id, customer_payment_id, amount_paise
           FROM pos_payment_allocations
           WHERE organization_id = $1 AND sales_order_id = $2 AND status = 'ACTIVE'
           FOR UPDATE`,
          [orgId, orderId],
        );
        for (const alloc of allocRes.rows) {
          const amt = Number(alloc.amount_paise);
          await client.query(
            `UPDATE pos_payment_allocations SET status = 'REVERSED'
             WHERE organization_id = $1 AND id = $2`,
            [orgId, alloc.id],
          );
          await client.query(
            `UPDATE pos_customer_payments
             SET allocated_paise = GREATEST(0, allocated_paise - $1),
                 unallocated_paise = unallocated_paise + $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $2 AND id = $3`,
            [amt, orgId, alloc.customer_payment_id],
          );
        }

        if (order.customer_id) {
          await syncCustomerCreditBalanceInTx(client, orgId, order.customer_id);
          if (allocRes.rows.length > 0) {
            await syncCustomerAdvanceBalanceInTx(
              client,
              orgId,
              order.customer_id,
            );
          }
        }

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

  private async loadOrderRelations(
    orgId: string,
    orderIds: string[],
  ): Promise<{
    itemsByOrder: Map<string, SalesOrderItem[]>;
    paymentsByOrder: Map<string, SalesOrderPayment[]>;
    returnsByOrder: Map<string, SalesReturn[]>;
  }> {
    const itemsResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, sales_order_id, product_id, otc_item_id, item_type, barcode, product_name,
              mrp_paise, hsn_sac_code, gst_rate_bps, tax_inclusive, tax_paise,
              unit_price_paise, quantity, COALESCE(returned_quantity, 0) AS returned_quantity,
              total_paise
       FROM sales_order_items
       WHERE sales_order_id = ANY($1::text[])
       ORDER BY sales_order_id, id`,
      [orderIds],
    );
    const itemsByOrder = new Map<string, SalesOrderItem[]>();
    for (const row of itemsResult.rows as SalesOrderItemRow[]) {
      const items = itemsByOrder.get(row.sales_order_id) ?? [];
      items.push(mapOrderItem(row));
      itemsByOrder.set(row.sales_order_id, items);
    }

    const payResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, sales_order_id, payment_method, amount_paise, tendered_paise,
              change_returned_paise, payment_state, external_reference,
              finance_account_id, finance_transaction_id, customer_payment_id,
              cashier_id, cashier_name, captured_at, failed_reason, created_at
       FROM sales_order_payments
       WHERE organization_id = $1 AND sales_order_id = ANY($2::text[])
       ORDER BY created_at ASC, id ASC`,
      [orgId, orderIds],
    );
    const paymentsByOrder = new Map<string, SalesOrderPayment[]>();
    for (const row of (payResult.rows ?? []) as SalesOrderPaymentRow[]) {
      const legs = paymentsByOrder.get(row.sales_order_id) ?? [];
      legs.push(mapOrderPayment(row));
      paymentsByOrder.set(row.sales_order_id, legs);
    }

    const retResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, sales_order_id, credit_note_number,
              terminal_prefix, subtotal_paise, tax_paise, round_off_paise,
              total_refund_paise, refund_method, finance_transaction_id, reason,
              cashier_id, cashier_name, override_by_cashier_id,
              override_by_cashier_name, status, created_at
       FROM sales_returns
       WHERE organization_id = $1 AND sales_order_id = ANY($2::text[])
       ORDER BY created_at DESC`,
      [orgId, orderIds],
    );
    const returnsRows = (retResult.rows ?? []) as Array<{
      id: string;
      business_id: string;
      organization_id: string;
      sales_order_id: string;
      credit_note_number: string;
      terminal_prefix: string;
      subtotal_paise: string | number;
      tax_paise: string | number;
      round_off_paise: string | number;
      total_refund_paise: string | number;
      refund_method: SalesReturn['refundMethod'];
      finance_transaction_id: string | null;
      reason: string;
      cashier_id: string | null;
      cashier_name: string | null;
      override_by_cashier_id: string | null;
      override_by_cashier_name: string | null;
      status: 'COMPLETED' | 'VOIDED';
      created_at: Date | string;
    }>;

    const returnItemsByReturn = new Map<string, SalesReturnItem[]>();
    if (returnsRows.length > 0) {
      const riResult = await this.db.tenantQuery(
        orgId,
        `SELECT id, sales_return_id, sales_order_item_id, product_id, product_name,
                quantity, unit_price_paise, tax_paise, refund_total_paise, restock
         FROM sales_return_items
         WHERE organization_id = $1 AND sales_return_id = ANY($2::text[])
         ORDER BY id`,
        [orgId, returnsRows.map((r) => r.id)],
      );
      for (const ri of (riResult.rows ?? []) as Array<{
        id: string;
        sales_return_id: string;
        sales_order_item_id: string;
        product_id: string | null;
        product_name: string;
        quantity: number;
        unit_price_paise: string | number;
        tax_paise: string | number;
        refund_total_paise: string | number;
        restock: boolean;
      }>) {
        const list = returnItemsByReturn.get(ri.sales_return_id) ?? [];
        list.push({
          id: ri.id,
          salesReturnId: ri.sales_return_id,
          salesOrderItemId: ri.sales_order_item_id,
          productId: ri.product_id ?? null,
          productName: ri.product_name,
          quantity: Number(ri.quantity),
          unitPricePaise: Number(ri.unit_price_paise),
          taxPaise: Number(ri.tax_paise ?? 0),
          refundTotalPaise: Number(ri.refund_total_paise),
          restock: ri.restock,
        });
        returnItemsByReturn.set(ri.sales_return_id, list);
      }
    }

    const returnsByOrder = new Map<string, SalesReturn[]>();
    for (const r of returnsRows) {
      const list = returnsByOrder.get(r.sales_order_id) ?? [];
      list.push({
        id: r.id,
        businessId: r.business_id,
        organizationId: r.organization_id,
        salesOrderId: r.sales_order_id,
        creditNoteNumber: r.credit_note_number,
        terminalPrefix: r.terminal_prefix,
        subtotalPaise: Number(r.subtotal_paise),
        taxPaise: Number(r.tax_paise ?? 0),
        roundOffPaise: Number(r.round_off_paise ?? 0),
        totalRefundPaise: Number(r.total_refund_paise),
        refundMethod: r.refund_method,
        financeTransactionId: r.finance_transaction_id ?? null,
        reason: r.reason,
        cashierId: r.cashier_id ?? null,
        cashierName: r.cashier_name ?? null,
        overrideByCashierId: r.override_by_cashier_id ?? null,
        overrideByCashierName: r.override_by_cashier_name ?? null,
        status: r.status,
        createdAt: toIsoString(r.created_at),
        items: returnItemsByReturn.get(r.id) ?? [],
      });
      returnsByOrder.set(r.sales_order_id, list);
    }

    return { itemsByOrder, paymentsByOrder, returnsByOrder };
  }

  async getOrders(
    orgId: string,
    businessId: string,
    limit = 50,
  ): Promise<SalesOrder[]> {
    const key = hashCacheKey({ businessId, limit });
    return this.cached(orgId, `orders:${key}`, () =>
      this.loadOrders(orgId, businessId, limit),
    );
  }

  private async loadOrders(
    orgId: string,
    businessId: string,
    limit = 50,
  ): Promise<SalesOrder[]> {
    const ordersResult = await this.db.tenantQuery(
      orgId,
      `SELECT so.id, so.business_id, so.organization_id, so.order_number, so.invoice_number,
              so.document_type, so.terminal_prefix, so.subtotal_paise, so.tax_paise,
              so.discount_paise, so.round_off_paise, so.total_paise, so.paid_paise,
              so.amount_due_paise, so.returned_paise, so.payment_status, so.payment_method,
              so.cash_tendered_paise, so.change_returned_paise, so.status,
              so.voided_at, so.void_reason, so.finance_transaction_id,
              so.customer_id, c.name AS customer_name, c.phone AS customer_phone,
              so.customer_notes, so.client_idempotency_key, so.discount_reason,
              so.price_override_reason, so.cashier_id, so.cashier_name,
              so.override_by_cashier_id, so.override_by_cashier_name,
              so.void_override_by_cashier_id, so.void_override_by_cashier_name,
              so.shift_id, so.receipt_print_count, so.last_printed_at, so.created_at
       FROM sales_orders so
       LEFT JOIN pos_customers c ON c.id = so.customer_id
       WHERE so.organization_id = $1 AND so.business_id = $2
       ORDER BY so.created_at DESC, so.id DESC
       LIMIT $3`,
      [orgId, businessId, limit],
    );
    const rows = ordersResult.rows as SalesOrderRow[];
    if (rows.length === 0) return [];

    const { itemsByOrder, paymentsByOrder, returnsByOrder } =
      await this.loadOrderRelations(
        orgId,
        rows.map((r) => r.id),
      );

    return rows.map((row) =>
      mapOrder(
        row,
        itemsByOrder.get(row.id) ?? [],
        paymentsByOrder.get(row.id) ?? [],
        returnsByOrder.get(row.id) ?? [],
      ),
    );
  }

  async getOrderById(orgId: string, id: string): Promise<SalesOrder> {
    const orderResult = await this.db.tenantQuery(
      orgId,
      `SELECT id, business_id, organization_id, order_number, invoice_number,
              document_type, terminal_prefix, subtotal_paise, tax_paise,
              discount_paise, round_off_paise, total_paise, paid_paise,
              amount_due_paise, returned_paise, payment_status, payment_method,
              cash_tendered_paise, change_returned_paise, status,
              voided_at, void_reason, finance_transaction_id, customer_id,
              customer_notes, client_idempotency_key, discount_reason,
              price_override_reason, cashier_id, cashier_name,
              override_by_cashier_id, override_by_cashier_name,
              void_override_by_cashier_id, void_override_by_cashier_name,
              shift_id, receipt_print_count, last_printed_at, created_at
       FROM sales_orders
       WHERE organization_id = $1 AND id = $2`,
      [orgId, id],
    );
    const row = orderResult.rows[0] as SalesOrderRow | undefined;
    if (!row) {
      throw new NotFoundException(`Order with ID '${id}' not found`);
    }

    if (row.customer_id) {
      const custRes = await this.db.tenantQuery<{
        name: string;
        phone: string | null;
      }>(
        orgId,
        `SELECT name, phone FROM pos_customers WHERE organization_id = $1 AND id = $2`,
        [orgId, row.customer_id],
      );
      if (custRes.rows[0]) {
        row.customer_name = custRes.rows[0].name;
        row.customer_phone = custRes.rows[0].phone;
      }
    }

    const { itemsByOrder, paymentsByOrder, returnsByOrder } =
      await this.loadOrderRelations(orgId, [id]);
    return mapOrder(
      row,
      itemsByOrder.get(id) ?? [],
      paymentsByOrder.get(id) ?? [],
      returnsByOrder.get(id) ?? [],
    );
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
      roundOffRupees:
        order.roundOffPaise !== 0
          ? paiseToRupees(order.roundOffPaise)
          : undefined,
      totalRupees: paiseToRupees(order.totalPaise),
      paidRupees: paiseToRupees(order.paidPaise),
      amountDueRupees: paiseToRupees(order.amountDuePaise),
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      payments: (order.payments ?? []).map((p) => ({
        paymentMethod: p.paymentMethod,
        amountRupees: paiseToRupees(p.amountPaise),
        paymentState: p.paymentState,
        externalReference: p.externalReference ?? null,
      })),
      cashTenderedRupees: order.cashTenderedPaise
        ? paiseToRupees(order.cashTenderedPaise)
        : undefined,
      changeReturnedRupees: order.changeReturnedPaise
        ? paiseToRupees(order.changeReturnedPaise)
        : undefined,
      invoiceNumber: order.invoiceNumber ?? order.orderNumber,
      documentType: order.documentType,
      documentTitle:
        order.documentType === 'ESTIMATE'
          ? 'Estimate / Non-Tax Bill'
          : 'Tax Invoice',
      terminalPrefix: sanitizeTerminalPrefix(order.terminalPrefix),
      isTaxInvoice:
        Boolean(order.invoiceNumber) && order.documentType !== 'ESTIMATE',
      sellerGstin: business.gstin,
      sellerAddress: business.address,
      placeOfSupply: business.state_name,
      cgstRupees: paiseToRupees(sumTaxHead('cgstRupees')),
      sgstRupees: paiseToRupees(sumTaxHead('sgstRupees')),
      igstRupees: paiseToRupees(sumTaxHead('igstRupees')),
      taxSummary,
      amountInWords: amountInWords(order.totalPaise),
      cashierName: order.cashierName ?? null,
      customerName: order.customerName ?? null,
      customerPhone: order.customerPhone ?? null,
      orderId: order.id,
      printCount: order.receiptPrintCount ?? 0,
      isDuplicate: (order.receiptPrintCount ?? 0) > 1,
      lastPrintedAt: order.lastPrintedAt ?? null,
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
         AND COALESCE(document_type, 'TAX_INVOICE') <> 'ESTIMATE'
         AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date`,
      [orgId, businessId, targetDate],
    );

    // Estimates are quotations (no legs, no sale), so all three summary
    // queries exclude them; the ledger/day-end reports do the same. The
    // CREDIT bucket below is credit *extended* on completed bills, not
    // cash collected — CREDIT legs are CAPTURED by convention with
    // paid_paise = 0 (see migration 034 backfill semantics), so collection
    // totals must never sum CAPTURED legs without excluding CREDIT.
    const methodRes = await this.db.tenantQuery<{
      paymentMethod: PaymentMethod;
      count: number;
      totalPaise: string;
    }>(
      orgId,
      `SELECT p.payment_method AS "paymentMethod",
              COUNT(DISTINCT p.sales_order_id)::int AS count,
              COALESCE(SUM(p.amount_paise), 0)::bigint AS "totalPaise"
       FROM sales_order_payments p
       JOIN sales_orders so ON so.id = p.sales_order_id
       WHERE so.organization_id = $1
         AND so.business_id = $2
         AND so.status = 'COMPLETED'
         AND COALESCE(so.document_type, 'TAX_INVOICE') <> 'ESTIMATE'
         AND p.payment_state = 'CAPTURED'
         AND p.payment_method IN ('CASH', 'UPI', 'CARD', 'CREDIT')
         AND (so.created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date
       GROUP BY p.payment_method`,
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
         AND COALESCE(so.document_type, 'TAX_INVOICE') <> 'ESTIMATE'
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
