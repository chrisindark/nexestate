import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { PosCashiersService } from '../pos/pos-cashiers.service.js';
import {
  firstPresentValue,
  parseBooleanFlag,
  parseCsvRecords,
  parseRupeesInputToPaise,
} from '../common/csv.util.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import {
  BarcodeKind,
  BarcodeReference,
  BarcodeReferenceSyncPage,
  InventoryTransaction,
  Product,
} from '../common/types.js';
import {
  BulkImportProductsDto,
  BulkProductRowDto,
} from './dto/bulk-import-products.dto.js';
import { CopyProductsDto } from './dto/copy-products.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';
import {
  autoDetectBarcodeKind,
  generateInternalEan13,
  isValidGtin,
} from './barcode.util.js';
import {
  maskProductCost,
  maskTransactionCost,
  shouldHideCostProfit,
} from './cost-visibility.util.js';
import {
  type ParsedWeightedBarcode,
  parseWeightedBarcode,
  type WeightedBarcodeRuleConfig,
} from './weighted-barcode.util.js';

interface ProductRow {
  id: string;
  business_id: string;
  organization_id: string;
  name: string;
  sku: string;
  barcode: string | null;
  barcode_kind: BarcodeKind | null;
  category: string;
  cost_price_paise: number;
  mrp_paise: number | null;
  selling_price_paise: number;
  gst_rate_bps: number;
  tax_inclusive: boolean;
  hsn_sac_code: string | null;
  brand: string | null;
  pack_size: string | null;
  current_stock: number;
  low_stock_threshold: number;
  unit: string;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

interface BarcodeReferenceRow {
  barcode: string;
  name: string;
  brand: string | null;
  pack_size: string | null;
  category: string | null;
  source: string;
  updated_at: Date | string;
}

interface InventoryTransactionRow {
  id: string;
  business_id: string;
  product_id: string;
  product_name?: string | null;
  product_unit?: string | null;
  type: InventoryTransaction['type'];
  quantity: number;
  balance_after: number;
  reference_id: string | null;
  supplier_name?: string | null;
  unit_cost_paise?: string | number | null;
  notes: string | null;
  created_at: Date | string;
}

export interface BulkImportRowError {
  rowNumber: number;
  sku?: string;
  barcode?: string;
  message: string;
}

export interface BulkImportProductsResult {
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  dryRun?: boolean;
  errors: BulkImportRowError[];
  rowOutcomes?: Array<{
    rowNumber: number;
    action: 'create' | 'update' | 'skip';
  }>;
}

export interface CopyProductsResult {
  targetBusinessId: string;
  targetBusinessName: string;
  totalRequested: number;
  copiedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: Array<{ productId: string; sku?: string; message: string }>;
}

export type BarcodeScanResult =
  | {
      status: 'found_in_inventory';
      product: Product;
      packMultiplier?: number;
      weightedScan?: ParsedWeightedBarcode;
    }
  | { status: 'found_in_reference'; reference: BarcodeReference }
  | { status: 'not_found'; barcode: string };

const PRODUCT_SELECT_COLS = `
  id, business_id, organization_id, name, sku, barcode, barcode_kind, category,
  cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
  tax_inclusive, hsn_sac_code, brand, pack_size,
  current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
`;

const CSV_TEMPLATE_HEADER =
  'name,sku,barcode,barcode_kind,category,unit,brand,pack_size,cost_price_rupees,mrp_rupees,selling_price_rupees,gst_percent,tax_inclusive,hsn_sac_code,current_stock,low_stock_threshold\n';

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    name: row.name,
    sku: row.sku,
    barcode: row.barcode ?? undefined,
    barcodeKind: row.barcode_kind ?? null,
    category: row.category,
    costPricePaise: Number(row.cost_price_paise),
    mrpPaise:
      row.mrp_paise !== null && row.mrp_paise !== undefined
        ? Number(row.mrp_paise)
        : null,
    sellingPricePaise: Number(row.selling_price_paise),
    gstRateBps: Number(row.gst_rate_bps ?? 0),
    taxInclusive: row.tax_inclusive ?? true,
    hsnSacCode: row.hsn_sac_code ?? null,
    brand: row.brand ?? null,
    packSize: row.pack_size ?? null,
    currentStock: Number(row.current_stock),
    lowStockThreshold: Number(row.low_stock_threshold),
    unit: row.unit,
    isActive: row.is_active,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapBarcodeReference(row: BarcodeReferenceRow): BarcodeReference {
  return {
    barcode: row.barcode,
    name: row.name,
    brand: row.brand ?? null,
    packSize: row.pack_size ?? null,
    category: row.category ?? null,
    source: row.source,
    updatedAt: toIsoString(row.updated_at),
  };
}

/**
 * Classifies a barcode at the write boundary. A user may force "custom" for an
 * internal code, but cannot claim a non-GTIN value is shared catalog data.
 */
function resolveBarcodeKindForWrite(
  barcode: string | null,
  requested?: BarcodeKind,
): BarcodeKind | null {
  if (!barcode) {
    if (requested) {
      throw new BadRequestException(
        'Choose a barcode before setting its kind.',
      );
    }
    return null;
  }
  if (requested === 'gtin' && !isValidGtin(barcode)) {
    throw new BadRequestException(
      `Barcode '${barcode}' is not a valid GTIN. Choose "custom" for an internal code.`,
    );
  }
  return requested ?? autoDetectBarcodeKind(barcode);
}

function mapInventoryTransaction(
  row: InventoryTransactionRow,
): InventoryTransaction {
  return {
    id: row.id,
    businessId: row.business_id,
    productId: row.product_id,
    productName: row.product_name ?? undefined,
    unit: row.product_unit ?? undefined,
    type: row.type,
    quantity: Number(row.quantity),
    balanceAfter: Number(row.balance_after),
    referenceId: row.reference_id ?? undefined,
    supplierName: row.supplier_name ?? null,
    unitCostPaise:
      row.unit_cost_paise !== null && row.unit_cost_paise !== undefined
        ? Number(row.unit_cost_paise)
        : null,
    notes: row.notes ?? undefined,
    createdAt: toIsoString(row.created_at),
  };
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

function shortId(prefix: string, hexLength: number): string {
  return `${prefix}${randomUUID().replace(/-/g, '').slice(0, hexLength)}`;
}

function sanitizeSkuFromText(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function normalizeSku(raw: string): string {
  return raw.trim().replace(/\s+/g, '-').toUpperCase().slice(0, 64);
}

function parseGstPercentToBps(raw: string | number | undefined): number | null {
  if (raw === undefined) return 0;
  const str =
    typeof raw === 'number' ? String(raw) : raw.trim().replace(/%/g, '');
  if (!str) return 0;
  const pct = Number(str);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return Math.round(pct * 100);
}

function parseNonNegativeInt(
  raw: string | number | undefined,
  fallback: number,
): number | null {
  if (raw === undefined) return fallback;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw);
  }
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly db: DatabaseService,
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
        namespace: CACHE_NAMESPACES.INVENTORY,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  getImportTemplateCsv(): string {
    return CSV_TEMPLATE_HEADER;
  }

  async getProducts(
    orgId: string,
    businessId: string,
    query?: { search?: string; category?: string; barcode?: string },
  ): Promise<Product[]> {
    const key = hashCacheKey({
      businessId,
      search: query?.search?.trim() || null,
      category: query?.category?.trim() || null,
      barcode: query?.barcode?.trim() || null,
    });
    return this.cached(orgId, `products:${key}`, () =>
      this.loadProducts(orgId, businessId, query),
    );
  }

  private async loadProducts(
    orgId: string,
    businessId: string,
    query?: { search?: string; category?: string; barcode?: string },
  ): Promise<Product[]> {
    const params: unknown[] = [orgId, businessId];
    let sql = `
      SELECT ${PRODUCT_SELECT_COLS}
      FROM products
      WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE
    `;

    if (query?.category) {
      params.push(query.category.toLowerCase());
      sql += ` AND LOWER(category) = $${params.length}`;
    }

    if (query?.barcode) {
      params.push(query.barcode);
      sql += ` AND barcode = $${params.length}`;
    }

    if (query?.search) {
      const term = `%${query.search.toLowerCase()}%`;
      params.push(term, term, term, term, term, term);
      const n = params.length;
      sql += ` AND (
        LOWER(name) LIKE $${n - 5}
        OR LOWER(sku) LIKE $${n - 4}
        OR LOWER(COALESCE(barcode, '')) LIKE $${n - 3}
        OR LOWER(category) LIKE $${n - 2}
        OR LOWER(COALESCE(brand, '')) LIKE $${n - 1}
        OR LOWER(COALESCE(hsn_sac_code, '')) LIKE $${n}
      )`;
    }

    sql += ' ORDER BY created_at DESC, id';

    const result = await this.db.tenantQuery(orgId, sql, params);
    return result.rows.map((row: ProductRow) => mapProduct(row));
  }

  async getProductById(orgId: string, id: string): Promise<Product> {
    return this.cached(orgId, `product:by-id:${id}`, () =>
      this.loadProductById(orgId, id),
    );
  }

  private async loadProductById(orgId: string, id: string): Promise<Product> {
    const result = await this.db.tenantQuery(
      orgId,
      `SELECT ${PRODUCT_SELECT_COLS}
       FROM products
       WHERE organization_id = $1 AND id = $2`,
      [orgId, id],
    );

    const row = result.rows[0] as ProductRow | undefined;
    if (!row) {
      throw new NotFoundException(`Product with ID '${id}' not found`);
    }
    return mapProduct(row);
  }

  async getProductByBarcode(
    orgId: string,
    businessId: string,
    barcode: string,
  ): Promise<Product> {
    const key = hashCacheKey({ businessId, barcode });
    return this.cached(orgId, `product:by-barcode:${key}`, () =>
      this.loadProductByBarcode(orgId, businessId, barcode),
    );
  }

  private async loadProductByBarcode(
    orgId: string,
    businessId: string,
    barcode: string,
  ): Promise<Product> {
    const result = await this.db.tenantQuery(
      orgId,
      `SELECT ${PRODUCT_SELECT_COLS}
       FROM products
       WHERE organization_id = $1 AND business_id = $2 AND barcode = $3 AND is_active = TRUE`,
      [orgId, businessId, barcode],
    );

    const row = result.rows[0] as ProductRow | undefined;
    if (!row) {
      throw new NotFoundException(
        `Product with barcode '${barcode}' not found for business '${businessId}'`,
      );
    }
    return mapProduct(row);
  }

  async getBarcodeReferenceStats(orgId: string): Promise<{ count: number }> {
    const result = await this.db.tenantQuery<{ cnt: string | number }>(
      orgId,
      'SELECT COUNT(*)::int AS cnt FROM barcode_reference',
    );
    return { count: Number(result.rows[0]?.cnt ?? 0) };
  }

  async syncBarcodeReference(
    orgId: string,
    query?: { updatedAfter?: string; cursor?: string; limit?: number },
  ): Promise<BarcodeReferenceSyncPage> {
    const pageLimit = Math.min(5000, Math.max(1, query?.limit ?? 2000));
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (query?.updatedAfter?.trim()) {
      params.push(query.updatedAfter.trim());
      conditions.push(`updated_at > $${params.length}::timestamptz`);
    }
    if (query?.cursor?.trim()) {
      params.push(query.cursor.trim());
      conditions.push(`barcode > $${params.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(pageLimit + 1);

    const [rowsRes, countRes] = await Promise.all([
      this.db.tenantQuery<BarcodeReferenceRow>(
        orgId,
        `SELECT barcode, name, brand, pack_size, category, source, updated_at
         FROM barcode_reference
         ${whereClause}
         ORDER BY barcode ASC
         LIMIT $${params.length}`,
        params,
      ),
      this.db.tenantQuery<{ cnt: string | number }>(
        orgId,
        'SELECT COUNT(*)::int AS cnt FROM barcode_reference',
      ),
    ]);

    const hasMore = rowsRes.rows.length > pageLimit;
    const sliced = hasMore ? rowsRes.rows.slice(0, pageLimit) : rowsRes.rows;
    const nextCursor = hasMore ? sliced[sliced.length - 1].barcode : null;

    // The watermark must never advance past the newest row actually
    // returned: a row edited between the SELECT and `new Date()` would be
    // skipped by every future delta (updatedAfter = syncedAt).
    const maxUpdatedAt = sliced.reduce<string | null>((max, row) => {
      const updatedAt = row.updated_at ? toIsoString(row.updated_at) : null;
      return updatedAt && (!max || updatedAt > max) ? updatedAt : max;
    }, null);

    return {
      items: sliced.map(mapBarcodeReference),
      nextCursor,
      totalCount: Number(countRes.rows[0]?.cnt ?? 0),
      syncedAt:
        maxUpdatedAt ?? query?.updatedAfter?.trim() ?? new Date().toISOString(),
    };
  }

  async getBarcodeReference(
    orgId: string,
    barcode: string,
  ): Promise<BarcodeReference> {
    const code = barcode.trim();
    const result = await this.db.tenantQuery<BarcodeReferenceRow>(
      orgId,
      `SELECT barcode, name, brand, pack_size, category, source, updated_at
       FROM barcode_reference
       WHERE barcode = $1`,
      [code],
    );
    const row = result.rows[0];
    if (!row) {
      throw new NotFoundException(
        `Barcode '${code}' not found in reference catalog`,
      );
    }
    return mapBarcodeReference(row);
  }

  async scanBarcode(
    orgId: string,
    businessId: string,
    barcode: string,
  ): Promise<BarcodeScanResult> {
    const code = barcode.trim();
    if (!code) {
      throw new BadRequestException('Barcode is required.');
    }

    const productResult = await this.db.tenantQuery<ProductRow>(
      orgId,
      `SELECT ${PRODUCT_SELECT_COLS}
       FROM products
       WHERE organization_id = $1 AND business_id = $2 AND barcode = $3 AND is_active = TRUE
       LIMIT 1`,
      [orgId, businessId, code],
    );
    if (productResult.rows[0]) {
      return {
        status: 'found_in_inventory',
        product: mapProduct(productResult.rows[0]),
        packMultiplier: 1,
      };
    }

    // Check alternate/pack barcode aliases
    const aliasResult = await this.db.tenantQuery<
      ProductRow & { pack_multiplier: number }
    >(
      orgId,
      `SELECT p.id, p.business_id, p.organization_id, p.name, p.sku, p.barcode, p.barcode_kind, p.category,
              p.cost_price_paise, p.mrp_paise, p.selling_price_paise, p.gst_rate_bps,
              p.tax_inclusive, p.hsn_sac_code, p.brand, p.pack_size,
              p.current_stock, p.low_stock_threshold, p.unit, p.is_active,
              p.created_at, p.updated_at, pb.pack_multiplier
       FROM public.product_barcodes pb
       JOIN public.products p ON p.id = pb.product_id
       WHERE pb.organization_id = $1 AND pb.business_id = $2
         AND pb.barcode = $3 AND p.is_active = TRUE
       LIMIT 1`,
      [orgId, businessId, code],
    );
    if (aliasResult.rows[0]) {
      return {
        status: 'found_in_inventory',
        product: mapProduct(aliasResult.rows[0]),
        packMultiplier: Number(aliasResult.rows[0].pack_multiplier ?? 1),
      };
    }

    // Check weighted/price-embedded scale barcode rule
    const ruleRes = await this.db.tenantQuery<{
      enabled: boolean;
      prefix: string;
      mode: WeightedBarcodeRuleConfig['mode'];
      item_code_digits: number;
      value_digits: number;
    }>(
      orgId,
      `SELECT enabled, prefix, mode, item_code_digits, value_digits
       FROM public.business_weighted_barcode_rules
       WHERE organization_id = $1 AND business_id = $2 LIMIT 1`,
      [orgId, businessId],
    );
    if (ruleRes.rows[0]?.enabled) {
      const parsed = parseWeightedBarcode(code, {
        enabled: true,
        prefix: ruleRes.rows[0].prefix,
        mode: ruleRes.rows[0].mode,
        itemCodeDigits: Number(ruleRes.rows[0].item_code_digits),
        valueDigits: Number(ruleRes.rows[0].value_digits),
      });
      if (parsed) {
        const wRes = await this.db.tenantQuery<ProductRow>(
          orgId,
          `SELECT ${PRODUCT_SELECT_COLS}
           FROM products
           WHERE organization_id = $1 AND business_id = $2
             AND (sku = $3 OR barcode = $3) AND is_active = TRUE
           LIMIT 1`,
          [orgId, businessId, parsed.itemCode],
        );
        if (wRes.rows[0]) {
          return {
            status: 'found_in_inventory',
            product: mapProduct(wRes.rows[0]),
            packMultiplier: 1,
            weightedScan: parsed,
          };
        }
      }
    }

    const refResult = await this.db.tenantQuery<BarcodeReferenceRow>(
      orgId,
      `SELECT barcode, name, brand, pack_size, category, source, updated_at
       FROM barcode_reference
       WHERE barcode = $1`,
      [code],
    );
    if (refResult.rows[0]) {
      return {
        status: 'found_in_reference',
        reference: mapBarcodeReference(refResult.rows[0]),
      };
    }

    return { status: 'not_found', barcode: code };
  }

  private async allocateInternalBarcodeInTx(
    client: Pick<pg.PoolClient, 'query'>,
    orgId: string,
    businessId: string,
  ): Promise<string> {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const code = generateInternalEan13();
      const res = await client.query(
        `SELECT 1 FROM public.products
         WHERE organization_id = $1 AND business_id = $2 AND barcode = $3
         UNION ALL
         SELECT 1 FROM public.product_barcodes
         WHERE organization_id = $1 AND business_id = $2 AND barcode = $3
         LIMIT 1`,
        [orgId, businessId, code],
      );
      if (!res.rows[0]) return code;
    }
    throw new BadRequestException(
      'Could not allocate a unique internal barcode. Please retry.',
    );
  }

  async createProduct(
    orgId: string,
    businessId: string,
    dto: CreateProductDto,
  ): Promise<Product> {
    const cleanBarcode = dto.barcode?.trim() || undefined;
    let barcodeKind = resolveBarcodeKindForWrite(
      cleanBarcode ?? null,
      dto.barcodeKind,
    );
    const normalizedSku = normalizeSku(dto.sku);
    if (!normalizedSku) {
      throw new BadRequestException('SKU code is required.');
    }
    const gstRateBps = dto.gstRateBps ?? 0;
    const taxInclusive = dto.taxInclusive ?? true;
    const hsnSacCode = dto.hsnSacCode?.trim() || null;
    const brand = dto.brand?.trim() || null;
    const packSize = dto.packSize?.trim() || null;
    const mrpPaise = dto.mrpPaise ?? null;

    const now = new Date().toISOString();
    try {
      const created = await this.db.tenantTransaction(orgId, async (client) => {
        const businessResult = await client.query(
          'SELECT id FROM businesses WHERE organization_id = $1 AND id = $2',
          [orgId, businessId],
        );
        if (!businessResult.rows[0]) {
          throw new NotFoundException(`Business '${businessId}' not found`);
        }

        let resolvedBarcode: string | null = cleanBarcode ?? null;
        if (cleanBarcode) {
          const duplicate = await client.query(
            'SELECT name FROM products WHERE organization_id = $1 AND business_id = $2 AND barcode = $3 AND is_active = TRUE',
            [orgId, businessId, cleanBarcode],
          );
          const existing = duplicate.rows[0] as { name: string } | undefined;
          if (existing) {
            throw new BadRequestException(
              `Product with barcode '${cleanBarcode}' already exists: ${existing.name}`,
            );
          }
        } else {
          resolvedBarcode = await this.allocateInternalBarcodeInTx(
            client,
            orgId,
            businessId,
          );
          barcodeKind = 'custom';
        }

        const result = await client.query(
          `INSERT INTO products (
             id, business_id, organization_id, name, sku, barcode, barcode_kind, category,
             cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
             tax_inclusive, hsn_sac_code, brand, pack_size,
             current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9, $10, $11, $12,
             $13, $14, $15, $16,
             $17, $18, $19, $20, $21, $22
           )
           RETURNING ${PRODUCT_SELECT_COLS}`,
          [
            shortId('prod-', 31),
            businessId,
            orgId,
            dto.name.trim(),
            normalizedSku,
            resolvedBarcode,
            barcodeKind,
            dto.category.trim(),
            dto.costPricePaise,
            mrpPaise,
            dto.sellingPricePaise,
            gstRateBps,
            taxInclusive,
            hsnSacCode,
            brand,
            packSize,
            dto.currentStock,
            dto.lowStockThreshold ?? 10,
            dto.unit.trim(),
            dto.isActive ?? true,
            now,
            now,
          ],
        );
        return mapProduct(result.rows[0] as ProductRow);
      });
      await this.funnel.recordMilestone(orgId, 'first_pos_product_created', {
        metadata: { productId: created.id, businessId },
      });
      return created;
    } catch (err: unknown) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException(
          `Product with SKU '${normalizedSku}' already exists for this business`,
        );
      }
      throw err;
    }
  }

  async bulkImportProducts(
    orgId: string,
    businessId: string,
    dto: BulkImportProductsDto,
    options?: {
      dryRun?: boolean;
      preParsedRecords?: Array<{
        rowNumber: number;
        values: Record<string, string>;
      }>;
    },
  ): Promise<BulkImportProductsResult> {
    const mode = dto.mode ?? 'upsert';
    const stockMode = dto.stockMode ?? 'set';
    const dryRun = options?.dryRun === true;
    const errors: BulkImportRowError[] = [];

    interface ParsedCandidate {
      rowNumber: number;
      name?: string;
      sku?: string;
      barcode?: string;
      barcodeKind: BarcodeKind | null;
      category?: string;
      unit?: string;
      brand?: string | null;
      packSize?: string | null;
      costPricePaise: number | null;
      mrpPaise: number | null;
      sellingPricePaise: number | null;
      gstRateBps: number | null;
      taxInclusive: boolean | null;
      stockProvided: boolean;
      lowStockProvided: boolean;
      hsnSacCode: string | null;
      currentStock: number;
      lowStockThreshold: number;
    }

    const candidates: ParsedCandidate[] = [];

    if (
      (options?.preParsedRecords && options.preParsedRecords.length > 0) ||
      (dto.csvText && dto.csvText.trim())
    ) {
      const records = options?.preParsedRecords
        ? options.preParsedRecords
        : parseCsvRecords(dto.csvText ?? '');
      for (const rec of records) {
        const v = rec.values;
        const barcode = firstPresentValue(v, [
          'barcode',
          'ean',
          'upc',
          'gtin',
          'code',
        ])?.slice(0, 64);
        const barcodeKindRaw = firstPresentValue(v, [
          'barcode_kind',
          'barcode_type',
        ]);
        const rawSku = firstPresentValue(v, ['sku', 'sku_code', 'item_code']);
        const name = firstPresentValue(v, [
          'name',
          'product_name',
          'item_name',
        ])?.slice(0, 255);
        const sku = rawSku
          ? normalizeSku(rawSku)
          : barcode
            ? sanitizeSkuFromText(`SKU-${barcode}`)
            : name
              ? sanitizeSkuFromText(name)
              : undefined;

        const category = firstPresentValue(v, [
          'category',
          'product_category',
          'group',
        ])?.slice(0, 100);
        const unit =
          firstPresentValue(v, ['unit', 'uom'])?.slice(0, 32) || undefined;
        const brand =
          firstPresentValue(v, ['brand', 'brands'])?.slice(0, 128) ?? null;
        const packSize =
          firstPresentValue(v, [
            'pack_size',
            'quantity',
            'net_weight',
            'size',
          ])?.slice(0, 64) ?? null;
        const hsnSacCode =
          firstPresentValue(v, [
            'hsn_sac_code',
            'hsn_code',
            'hsn',
            'sac',
            'sac_code',
          ])?.slice(0, 16) ?? null;

        const costRaw = firstPresentValue(v, [
          'cost_price_rupees',
          'cost_price',
          'purchase_price',
          'purchase_rate',
          'cost',
        ]);
        const mrpRaw = firstPresentValue(v, ['mrp_rupees', 'mrp']);
        const sellingRaw = firstPresentValue(v, [
          'selling_price_rupees',
          'selling_price',
          'sale_price',
          'rate',
          'price',
        ]);
        const gstRaw = firstPresentValue(v, [
          'gst_percent',
          'gst',
          'tax_percent',
          'gst_rate',
        ]);
        const taxIncRaw = firstPresentValue(v, [
          'tax_inclusive',
          'gst_inclusive',
          'inclusive',
        ]);
        const stockRaw = firstPresentValue(v, [
          'current_stock',
          'opening_stock',
          'stock',
          'qty',
          'quantity_in_stock',
        ]);
        const lowStockRaw = firstPresentValue(v, [
          'low_stock_threshold',
          'reorder_level',
        ]);

        const costPricePaise = costRaw
          ? parseRupeesInputToPaise(costRaw)
          : null;
        const mrpPaise = mrpRaw ? parseRupeesInputToPaise(mrpRaw) : null;
        const parsedSelling = sellingRaw
          ? parseRupeesInputToPaise(sellingRaw)
          : null;
        const sellingPricePaise = parsedSelling ?? mrpPaise;
        const gstRateBps =
          gstRaw !== undefined ? parseGstPercentToBps(gstRaw) : null;
        const currentStock = parseNonNegativeInt(stockRaw, 0);
        const lowStockThreshold = parseNonNegativeInt(lowStockRaw, 10);

        const requestedKind = barcodeKindRaw?.trim().toLowerCase();
        if (
          requestedKind &&
          requestedKind !== 'auto' &&
          requestedKind !== 'gtin' &&
          requestedKind !== 'custom'
        ) {
          errors.push({
            rowNumber: rec.rowNumber,
            barcode,
            message: `Invalid barcode_kind "${barcodeKindRaw}" (use gtin, custom, or auto).`,
          });
          continue;
        }
        let barcodeKind: BarcodeKind | null;
        try {
          barcodeKind = resolveBarcodeKindForWrite(
            barcode ?? null,
            requestedKind === 'gtin' || requestedKind === 'custom'
              ? requestedKind
              : undefined,
          );
        } catch (err: unknown) {
          errors.push({
            rowNumber: rec.rowNumber,
            barcode,
            message: err instanceof Error ? err.message : 'Invalid barcode.',
          });
          continue;
        }

        if (!sku) {
          errors.push({
            rowNumber: rec.rowNumber,
            barcode,
            message: 'SKU (or barcode / product name) is required.',
          });
          continue;
        }
        if (costRaw && costPricePaise === null) {
          errors.push({
            rowNumber: rec.rowNumber,
            sku,
            barcode,
            message: `Invalid cost price "${costRaw}".`,
          });
          continue;
        }
        if (mrpRaw && mrpPaise === null) {
          errors.push({
            rowNumber: rec.rowNumber,
            sku,
            barcode,
            message: `Invalid MRP "${mrpRaw}".`,
          });
          continue;
        }
        if (sellingRaw && parsedSelling === null) {
          errors.push({
            rowNumber: rec.rowNumber,
            sku,
            barcode,
            message: `Invalid selling price "${sellingRaw}".`,
          });
          continue;
        }
        // Selling-price presence is enforced in-transaction, where an
        // existing product's price can satisfy an upsert row that omits it.
        if (gstRaw !== undefined && gstRateBps === null) {
          errors.push({
            rowNumber: rec.rowNumber,
            sku,
            barcode,
            message: `Invalid GST % "${gstRaw}" (expected 0 to 100).`,
          });
          continue;
        }
        if (currentStock === null || lowStockThreshold === null) {
          errors.push({
            rowNumber: rec.rowNumber,
            sku,
            barcode,
            message:
              'Stock and low-stock threshold must be non-negative integers.',
          });
          continue;
        }

        candidates.push({
          rowNumber: rec.rowNumber,
          name,
          sku,
          barcode,
          barcodeKind,
          category,
          unit,
          brand,
          packSize,
          costPricePaise,
          mrpPaise,
          sellingPricePaise,
          gstRateBps,
          taxInclusive:
            taxIncRaw !== undefined ? parseBooleanFlag(taxIncRaw, true) : null,
          hsnSacCode,
          currentStock,
          lowStockThreshold,
          stockProvided: stockRaw !== undefined,
          lowStockProvided: lowStockRaw !== undefined,
        });
      }
    } else if (dto.rows && dto.rows.length > 0) {
      for (let idx = 0; idx < dto.rows.length; idx += 1) {
        const row: BulkProductRowDto = dto.rows[idx];
        const rowNumber = idx + 1;
        const barcode = row.barcode?.trim().slice(0, 64) || undefined;
        const rawSku = row.sku?.trim();
        const name = row.name?.trim().slice(0, 255);
        const sku = rawSku
          ? normalizeSku(rawSku)
          : barcode
            ? sanitizeSkuFromText(`SKU-${barcode}`)
            : name
              ? sanitizeSkuFromText(name)
              : undefined;

        const mrpPaise = row.mrpPaise ?? null;
        const sellingPricePaise = row.sellingPricePaise ?? mrpPaise;
        const gstRateBps =
          row.gstRateBps ??
          (row.gstPercent !== undefined
            ? Math.round(row.gstPercent * 100)
            : null);

        let barcodeKind: BarcodeKind | null;
        try {
          barcodeKind = resolveBarcodeKindForWrite(
            barcode ?? null,
            row.barcodeKind,
          );
        } catch (err: unknown) {
          errors.push({
            rowNumber,
            barcode,
            message: err instanceof Error ? err.message : 'Invalid barcode.',
          });
          continue;
        }

        if (!sku) {
          errors.push({
            rowNumber,
            barcode,
            message: 'SKU (or barcode / product name) is required.',
          });
          continue;
        }
        if (sellingPricePaise !== null && sellingPricePaise < 0) {
          errors.push({
            rowNumber,
            sku,
            barcode,
            message: 'Selling price cannot be negative.',
          });
          continue;
        }
        if (gstRateBps !== null && (gstRateBps < 0 || gstRateBps > 10000)) {
          errors.push({
            rowNumber,
            sku,
            barcode,
            message: 'GST rate must be between 0% and 100%.',
          });
          continue;
        }

        candidates.push({
          rowNumber,
          name,
          sku,
          barcode,
          barcodeKind,
          category: row.category?.trim().slice(0, 100),
          unit: row.unit?.trim().slice(0, 32) || undefined,
          brand: row.brand?.trim().slice(0, 128) || null,
          packSize: row.packSize?.trim().slice(0, 64) || null,
          costPricePaise: row.costPricePaise ?? null,
          mrpPaise,
          sellingPricePaise,
          gstRateBps,
          taxInclusive: row.taxInclusive ?? null,
          hsnSacCode: row.hsnSacCode?.trim().slice(0, 16) || null,
          currentStock: row.currentStock ?? 0,
          lowStockThreshold: row.lowStockThreshold ?? 10,
          stockProvided: row.currentStock !== undefined,
          lowStockProvided: row.lowStockThreshold !== undefined,
        });
      }
    } else {
      throw new BadRequestException(
        'Provide csvText or rows to bulk import products.',
      );
    }

    const totalRows = candidates.length + errors.length;
    if (candidates.length === 0) {
      return {
        totalRows,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        failedCount: errors.length,
        dryRun,
        errors,
      };
    }

    const result = await this.db.tenantTransaction(orgId, async (client) => {
      const businessRes = await client.query(
        'SELECT id FROM businesses WHERE organization_id = $1 AND id = $2',
        [orgId, businessId],
      );
      if (!businessRes.rows[0]) {
        throw new NotFoundException(`Business '${businessId}' not found`);
      }

      // Preload existing products for this business to validate SKU/barcode conflicts cleanly
      const existingProductsRes = await client.query<{
        id: string;
        sku: string;
        barcode: string | null;
        barcodeKind: BarcodeKind | null;
        name: string;
        category: string;
        unit: string;
        brand: string | null;
        packSize: string | null;
        costPricePaise: number;
        mrpPaise: number | null;
        sellingPricePaise: number;
        gstRateBps: number;
        taxInclusive: boolean;
        hsnSacCode: string | null;
        current_stock: number;
        lowStockThreshold: number;
      }>(
        `SELECT id, sku, barcode, barcode_kind AS "barcodeKind", name, category,
                unit, brand, pack_size AS "packSize",
                cost_price_paise AS "costPricePaise", mrp_paise AS "mrpPaise",
                selling_price_paise AS "sellingPricePaise",
                gst_rate_bps AS "gstRateBps", tax_inclusive AS "taxInclusive",
                hsn_sac_code AS "hsnSacCode", current_stock,
                low_stock_threshold AS "lowStockThreshold"
         FROM products
         WHERE organization_id = $1 AND business_id = $2`,
        [orgId, businessId],
      );

      interface ExistingProduct {
        id: string;
        barcode: string | null;
        barcodeKind: BarcodeKind | null;
        name: string;
        category: string;
        unit: string;
        brand: string | null;
        packSize: string | null;
        costPricePaise: number;
        mrpPaise: number | null;
        sellingPricePaise: number;
        gstRateBps: number;
        taxInclusive: boolean;
        hsnSacCode: string | null;
        currentStock: number;
        lowStockThreshold: number;
      }
      const bySku = new Map<string, ExistingProduct>();
      const byBarcode = new Map<string, { id: string; sku: string }>();
      for (const row of existingProductsRes.rows) {
        bySku.set(row.sku, {
          id: row.id,
          barcode: row.barcode,
          barcodeKind: row.barcodeKind,
          name: row.name,
          category: row.category,
          unit: row.unit,
          brand: row.brand,
          packSize: row.packSize,
          costPricePaise: Number(row.costPricePaise),
          mrpPaise: row.mrpPaise === null ? null : Number(row.mrpPaise),
          sellingPricePaise: Number(row.sellingPricePaise),
          gstRateBps: Number(row.gstRateBps),
          taxInclusive: row.taxInclusive,
          hsnSacCode: row.hsnSacCode,
          currentStock: Number(row.current_stock),
          lowStockThreshold: Number(row.lowStockThreshold),
        });
        if (row.barcode) {
          byBarcode.set(row.barcode, { id: row.id, sku: row.sku });
        }
      }

      // Preload matching barcode_reference records in one query for enrichment
      const candidateBarcodes = Array.from(
        new Set(
          candidates
            .map((c) => c.barcode)
            .filter((b): b is string => Boolean(b)),
        ),
      );
      const refMap = new Map<string, BarcodeReference>();
      if (candidateBarcodes.length > 0) {
        const refRes = await client.query<BarcodeReferenceRow>(
          `SELECT barcode, name, brand, pack_size, category, source, updated_at
           FROM barcode_reference
           WHERE barcode = ANY($1::varchar[])`,
          [candidateBarcodes],
        );
        for (const r of refRes.rows) {
          refMap.set(r.barcode, mapBarcodeReference(r));
        }
      }

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const rowOutcomes: Array<{
        rowNumber: number;
        action: 'create' | 'update' | 'skip';
      }> = [];
      const nowIso = new Date().toISOString();

      for (const c of candidates) {
        const ref = c.barcode ? refMap.get(c.barcode) : undefined;
        const existing = bySku.get(c.sku!);
        // Row values win, then the workspace's existing product (upsert
        // merge: absent columns must not wipe stored data), then the
        // barcode reference catalog.
        const resolvedName = c.name || existing?.name || ref?.name;
        const resolvedCategory =
          c.category || existing?.category || ref?.category || 'General';
        const resolvedBrand = c.brand ?? existing?.brand ?? ref?.brand ?? null;
        const resolvedPackSize =
          c.packSize ?? existing?.packSize ?? ref?.packSize ?? null;

        if (!resolvedName) {
          errors.push({
            rowNumber: c.rowNumber,
            sku: c.sku,
            barcode: c.barcode,
            message:
              'Product name is required (not found in barcode reference).',
          });
          continue;
        }
        if (existing) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
            rowOutcomes.push({ rowNumber: c.rowNumber, action: 'skip' });
            continue;
          }

          const barcodeOwner = c.barcode ? byBarcode.get(c.barcode) : undefined;
          if (barcodeOwner && barcodeOwner.id !== existing.id) {
            errors.push({
              rowNumber: c.rowNumber,
              sku: c.sku,
              barcode: c.barcode,
              message: `Barcode '${c.barcode}' already belongs to SKU '${barcodeOwner.sku}'.`,
            });
            continue;
          }

          const resolvedCostPricePaise =
            c.costPricePaise ?? existing.costPricePaise;
          const resolvedMrpPaise = c.mrpPaise ?? existing.mrpPaise;
          const resolvedSellingPricePaise =
            c.sellingPricePaise ?? existing.sellingPricePaise;
          if (resolvedSellingPricePaise === null) {
            errors.push({
              rowNumber: c.rowNumber,
              sku: c.sku,
              barcode: c.barcode,
              message:
                'Selling price or MRP is required (none in row or existing product).',
            });
            continue;
          }
          const resolvedGstRateBps = c.gstRateBps ?? existing.gstRateBps;
          const resolvedTaxInclusive = c.taxInclusive ?? existing.taxInclusive;
          const resolvedUnit = c.unit ?? existing.unit;
          const resolvedHsnSacCode = c.hsnSacCode ?? existing.hsnSacCode;
          const resolvedBarcode = c.barcode ?? existing.barcode;
          const resolvedBarcodeKind = c.barcode
            ? c.barcodeKind
            : existing.barcodeKind;
          const resolvedLowStockThreshold = c.lowStockProvided
            ? c.lowStockThreshold
            : existing.lowStockThreshold;

          const nextStock = !c.stockProvided
            ? existing.currentStock
            : stockMode === 'add'
              ? existing.currentStock + c.currentStock
              : c.currentStock;
          const stockDelta = nextStock - existing.currentStock;

          if (!dryRun) {
            await client.query(
              `UPDATE products
               SET name = $3,
                   barcode = $4,
                   barcode_kind = $5,
                   category = $6,
                   unit = $7,
                   brand = $8,
                   pack_size = $9,
                   cost_price_paise = $10,
                   mrp_paise = $11,
                   selling_price_paise = $12,
                   gst_rate_bps = $13,
                   tax_inclusive = $14,
                   hsn_sac_code = $15,
                   current_stock = $16,
                   low_stock_threshold = $17,
                   is_active = TRUE,
                   updated_at = $18
               WHERE organization_id = $1 AND id = $2`,
              [
                orgId,
                existing.id,
                resolvedName,
                resolvedBarcode,
                resolvedBarcodeKind,
                resolvedCategory,
                resolvedUnit,
                resolvedBrand,
                resolvedPackSize,
                resolvedCostPricePaise,
                resolvedMrpPaise,
                resolvedSellingPricePaise,
                resolvedGstRateBps,
                resolvedTaxInclusive,
                resolvedHsnSacCode,
                nextStock,
                resolvedLowStockThreshold,
                nowIso,
              ],
            );

            if (stockDelta !== 0) {
              await client.query(
                `INSERT INTO inventory_transactions (
                   id, business_id, product_id, type, quantity, balance_after, notes, created_at
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                [
                  shortId('tx-', 33),
                  businessId,
                  existing.id,
                  stockDelta > 0 && stockMode === 'add'
                    ? 'STOCK_IN'
                    : 'ADJUSTMENT',
                  stockDelta,
                  nextStock,
                  `CSV bulk import (${stockMode})`,
                  nowIso,
                ],
              );
            }
          }

          if (existing.barcode && existing.barcode !== resolvedBarcode) {
            byBarcode.delete(existing.barcode);
          }
          if (resolvedBarcode) {
            byBarcode.set(resolvedBarcode, { id: existing.id, sku: c.sku! });
          }
          bySku.set(c.sku!, {
            id: existing.id,
            barcode: resolvedBarcode,
            barcodeKind: resolvedBarcodeKind,
            name: resolvedName,
            category: resolvedCategory,
            unit: resolvedUnit,
            brand: resolvedBrand,
            packSize: resolvedPackSize,
            costPricePaise: resolvedCostPricePaise,
            mrpPaise: resolvedMrpPaise,
            sellingPricePaise: resolvedSellingPricePaise,
            gstRateBps: resolvedGstRateBps,
            taxInclusive: resolvedTaxInclusive,
            hsnSacCode: resolvedHsnSacCode,
            currentStock: nextStock,
            lowStockThreshold: resolvedLowStockThreshold,
          });
          updatedCount += 1;
          rowOutcomes.push({ rowNumber: c.rowNumber, action: 'update' });
        } else {
          const barcodeOwner = c.barcode ? byBarcode.get(c.barcode) : undefined;
          if (barcodeOwner) {
            errors.push({
              rowNumber: c.rowNumber,
              sku: c.sku,
              barcode: c.barcode,
              message: `Barcode '${c.barcode}' already belongs to SKU '${barcodeOwner.sku}'.`,
            });
            continue;
          }

          if (c.sellingPricePaise === null) {
            errors.push({
              rowNumber: c.rowNumber,
              sku: c.sku,
              barcode: c.barcode,
              message: 'Selling price or MRP is required.',
            });
            continue;
          }

          const newId = shortId('prod-', 31);
          const generatedBarcode =
            !c.barcode && !dryRun
              ? await this.allocateInternalBarcodeInTx(
                  client,
                  orgId,
                  businessId,
                )
              : null;
          const insertedBarcode = c.barcode ?? generatedBarcode;
          const insertedBarcodeKind = c.barcode
            ? c.barcodeKind
            : generatedBarcode
              ? ('custom' as BarcodeKind)
              : null;
          if (!dryRun) {
            await client.query(
              `INSERT INTO products (
                 id, business_id, organization_id, name, sku, barcode, barcode_kind, category,
                 cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
                 tax_inclusive, hsn_sac_code, brand, pack_size,
                 current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
               ) VALUES (
                 $1, $2, $3, $4, $5, $6, $7, $8,
                 $9, $10, $11, $12,
                 $13, $14, $15, $16,
                 $17, $18, $19, TRUE, $20, $21
               )`,
              [
                newId,
                businessId,
                orgId,
                resolvedName,
                c.sku!,
                insertedBarcode,
                insertedBarcodeKind,
                resolvedCategory,
                c.costPricePaise ?? 0,
                c.mrpPaise,
                c.sellingPricePaise,
                c.gstRateBps ?? 0,
                c.taxInclusive ?? true,
                c.hsnSacCode,
                resolvedBrand,
                resolvedPackSize,
                c.currentStock,
                c.lowStockThreshold,
                c.unit ?? 'piece',
                nowIso,
                nowIso,
              ],
            );

            if (c.currentStock > 0) {
              await client.query(
                `INSERT INTO inventory_transactions (
                   id, business_id, product_id, type, quantity, balance_after, notes, created_at
                 ) VALUES ($1, $2, $3, 'STOCK_IN', $4, $5, $6, $7)`,
                [
                  shortId('tx-', 33),
                  businessId,
                  newId,
                  c.currentStock,
                  c.currentStock,
                  'Opening stock via CSV bulk import',
                  nowIso,
                ],
              );
            }
          }

          bySku.set(c.sku!, {
            id: newId,
            barcode: insertedBarcode ?? null,
            barcodeKind: insertedBarcodeKind,
            name: resolvedName,
            category: resolvedCategory,
            unit: c.unit ?? 'piece',
            brand: resolvedBrand,
            packSize: resolvedPackSize,
            costPricePaise: c.costPricePaise ?? 0,
            mrpPaise: c.mrpPaise,
            sellingPricePaise: c.sellingPricePaise,
            gstRateBps: c.gstRateBps ?? 0,
            taxInclusive: c.taxInclusive ?? true,
            hsnSacCode: c.hsnSacCode,
            currentStock: c.currentStock,
            lowStockThreshold: c.lowStockThreshold,
          });
          if (insertedBarcode) {
            byBarcode.set(insertedBarcode, { id: newId, sku: c.sku! });
          }
          createdCount += 1;
          rowOutcomes.push({ rowNumber: c.rowNumber, action: 'create' });
        }
      }

      return {
        totalRows,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        dryRun,
        errors,
        rowOutcomes,
      };
    });

    if (!dryRun && result.createdCount > 0) {
      await this.funnel.recordMilestone(orgId, 'first_pos_product_created', {
        metadata: {
          businessId,
          createdCount: result.createdCount,
          source: 'bulk_import',
        },
      });
    }

    return result;
  }

  async updateProduct(
    orgId: string,
    id: string,
    dto: UpdateProductDto,
  ): Promise<Product> {
    const normalizedSku =
      dto.sku !== undefined ? normalizeSku(dto.sku) : undefined;
    if (dto.sku !== undefined && !normalizedSku) {
      throw new BadRequestException('SKU code cannot be empty.');
    }

    const current = await this.getProductById(orgId, id);
    const nextSku = normalizedSku ?? current.sku;
    const nextBarcode =
      dto.barcode !== undefined
        ? dto.barcode.trim() || null
        : (current.barcode ?? null);
    const barcodeChanged = nextBarcode !== (current.barcode ?? null);
    let nextBarcodeKind: BarcodeKind | null;
    if (dto.barcodeKind !== undefined) {
      nextBarcodeKind = resolveBarcodeKindForWrite(
        nextBarcode,
        dto.barcodeKind,
      );
    } else if (!nextBarcode) {
      nextBarcodeKind = null;
    } else if (barcodeChanged) {
      nextBarcodeKind = autoDetectBarcodeKind(nextBarcode);
    } else {
      nextBarcodeKind =
        current.barcodeKind ?? autoDetectBarcodeKind(nextBarcode);
    }

    try {
      return await this.db.tenantTransaction(orgId, async (client) => {
        if (nextBarcode && nextBarcode !== current.barcode) {
          const duplicate = await client.query<{ id: string; name: string }>(
            `SELECT id, name FROM products
             WHERE organization_id = $1 AND business_id = $2 AND barcode = $3 AND id <> $4 AND is_active = TRUE`,
            [orgId, current.businessId, nextBarcode, id],
          );
          if (duplicate.rows[0]) {
            throw new BadRequestException(
              `Product with barcode '${nextBarcode}' already exists: ${duplicate.rows[0].name}`,
            );
          }
        }

        const result = await client.query(
          `UPDATE products
           SET name = $2, sku = $3, barcode = $4, barcode_kind = $5, category = $6,
               cost_price_paise = $7, mrp_paise = $8, selling_price_paise = $9,
               gst_rate_bps = $10, tax_inclusive = $11, hsn_sac_code = $12,
               brand = $13, pack_size = $14,
               low_stock_threshold = $15, unit = $16, is_active = $17,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $18
           RETURNING ${PRODUCT_SELECT_COLS}`,
          [
            orgId,
            dto.name !== undefined ? dto.name.trim() : current.name,
            nextSku,
            nextBarcode,
            nextBarcodeKind,
            dto.category !== undefined ? dto.category.trim() : current.category,
            dto.costPricePaise ?? current.costPricePaise,
            dto.mrpPaise !== undefined
              ? dto.mrpPaise
              : (current.mrpPaise ?? null),
            dto.sellingPricePaise ?? current.sellingPricePaise,
            dto.gstRateBps ?? current.gstRateBps ?? 0,
            dto.taxInclusive ?? current.taxInclusive ?? true,
            dto.hsnSacCode !== undefined
              ? dto.hsnSacCode.trim() || null
              : (current.hsnSacCode ?? null),
            dto.brand !== undefined
              ? dto.brand.trim() || null
              : (current.brand ?? null),
            dto.packSize !== undefined
              ? dto.packSize.trim() || null
              : (current.packSize ?? null),
            dto.lowStockThreshold ?? current.lowStockThreshold,
            dto.unit !== undefined ? dto.unit.trim() : current.unit,
            dto.isActive ?? current.isActive,
            id,
          ],
        );
        return mapProduct(result.rows[0] as ProductRow);
      });
    } catch (err: unknown) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException(
          `Product with SKU '${nextSku}' already exists for this business`,
        );
      }
      throw err;
    }
  }

  /**
   * On-demand internal EAN-13 assignment for an existing product with no
   * barcode. Returns the existing barcode unchanged when already present.
   */
  async generateProductBarcode(orgId: string, id: string): Promise<Product> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query<ProductRow>(
        `SELECT ${PRODUCT_SELECT_COLS}
         FROM products
         WHERE organization_id = $1 AND id = $2 AND is_active = TRUE
         FOR UPDATE`,
        [orgId, id],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundException(`Product '${id}' not found`);
      }
      if (existing.barcode?.trim()) {
        return mapProduct(existing);
      }
      const barcode = await this.allocateInternalBarcodeInTx(
        client,
        orgId,
        existing.business_id,
      );
      const updated = await client.query<ProductRow>(
        `UPDATE products
         SET barcode = $2, barcode_kind = 'custom', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $3
         RETURNING ${PRODUCT_SELECT_COLS}`,
        [orgId, barcode, id],
      );
      if (!updated.rows[0]) {
        throw new NotFoundException(`Product '${id}' not found`);
      }
      return mapProduct(updated.rows[0]);
    });
  }

  async copyProducts(
    orgId: string,
    sourceBusinessId: string,
    dto: CopyProductsDto,
  ): Promise<CopyProductsResult> {
    const targetBusinessId = dto.targetBusinessId.trim();
    if (!targetBusinessId) {
      throw new BadRequestException('Target business is required.');
    }
    if (targetBusinessId === sourceBusinessId) {
      throw new BadRequestException(
        'Source and target business must be different.',
      );
    }

    const onConflict = dto.onConflict ?? 'skip';
    const copyStock = dto.copyStock ?? false;
    const uniqueIds = Array.from(
      new Set(dto.productIds.map((id) => id.trim()).filter(Boolean)),
    );
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Select at least one product to copy.');
    }

    const errors: Array<{ productId: string; sku?: string; message: string }> =
      [];

    return this.db.tenantTransaction(orgId, async (client) => {
      const bizRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM businesses
         WHERE organization_id = $1 AND id = ANY($2::text[])`,
        [orgId, [sourceBusinessId, targetBusinessId]],
      );
      const sourceBiz = bizRes.rows.find((b) => b.id === sourceBusinessId);
      const targetBiz = bizRes.rows.find((b) => b.id === targetBusinessId);
      if (!sourceBiz) {
        throw new NotFoundException(
          `Source business '${sourceBusinessId}' not found`,
        );
      }
      if (!targetBiz) {
        throw new NotFoundException(
          `Target business '${targetBusinessId}' not found`,
        );
      }

      const sourceRes = await client.query<ProductRow>(
        `SELECT ${PRODUCT_SELECT_COLS}
         FROM products
         WHERE organization_id = $1 AND business_id = $2
           AND id = ANY($3::text[]) AND is_active = TRUE`,
        [orgId, sourceBusinessId, uniqueIds],
      );
      const sourceById = new Map(
        sourceRes.rows.map((r) => [r.id, mapProduct(r)]),
      );

      const targetRes = await client.query<{
        id: string;
        sku: string;
        barcode: string | null;
      }>(
        `SELECT id, sku, barcode
         FROM products
         WHERE organization_id = $1 AND business_id = $2`,
        [orgId, targetBusinessId],
      );
      const targetBySku = new Map<
        string,
        { id: string; barcode: string | null }
      >();
      const targetByBarcode = new Map<string, { id: string; sku: string }>();
      for (const row of targetRes.rows) {
        targetBySku.set(row.sku, { id: row.id, barcode: row.barcode });
        if (row.barcode) {
          targetByBarcode.set(row.barcode, { id: row.id, sku: row.sku });
        }
      }

      let copiedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const nowIso = new Date().toISOString();

      for (const id of uniqueIds) {
        const src = sourceById.get(id);
        if (!src) {
          errors.push({
            productId: id,
            message: 'Product not found in source business.',
          });
          continue;
        }

        const sku = normalizeSku(src.sku);
        const existingSku = targetBySku.get(sku);
        const existingBarcode = src.barcode
          ? targetByBarcode.get(src.barcode)
          : undefined;
        const copyBarcodeKind =
          src.barcodeKind ?? autoDetectBarcodeKind(src.barcode);

        if (existingSku) {
          if (onConflict === 'skip') {
            skippedCount += 1;
            continue;
          }
          if (existingBarcode && existingBarcode.id !== existingSku.id) {
            errors.push({
              productId: src.id,
              sku,
              message: `Barcode '${src.barcode}' belongs to another SKU (${existingBarcode.sku}) in ${targetBiz.name}.`,
            });
            continue;
          }

          await client.query(
            `UPDATE products
             SET name = $3,
                 barcode = $4,
                 barcode_kind = $5,
                 category = $6,
                 unit = $7,
                 brand = $8,
                 pack_size = $9,
                 cost_price_paise = $10,
                 mrp_paise = $11,
                 selling_price_paise = $12,
                 gst_rate_bps = $13,
                 tax_inclusive = $14,
                 hsn_sac_code = $15,
                 low_stock_threshold = $16,
                 is_active = TRUE,
                 updated_at = $17
             WHERE organization_id = $1 AND id = $2`,
            [
              orgId,
              existingSku.id,
              src.name,
              src.barcode ?? null,
              copyBarcodeKind,
              src.category,
              src.unit,
              src.brand ?? null,
              src.packSize ?? null,
              src.costPricePaise,
              src.mrpPaise ?? null,
              src.sellingPricePaise,
              src.gstRateBps,
              src.taxInclusive,
              src.hsnSacCode ?? null,
              src.lowStockThreshold,
              nowIso,
            ],
          );

          if (existingSku.barcode && existingSku.barcode !== src.barcode) {
            targetByBarcode.delete(existingSku.barcode);
          }
          if (src.barcode) {
            targetByBarcode.set(src.barcode, { id: existingSku.id, sku });
          }
          targetBySku.set(sku, {
            id: existingSku.id,
            barcode: src.barcode ?? null,
          });
          updatedCount += 1;
          continue;
        }

        if (existingBarcode) {
          if (onConflict === 'skip') {
            skippedCount += 1;
            continue;
          }
          errors.push({
            productId: src.id,
            sku,
            message: `Barcode '${src.barcode}' already exists on SKU '${existingBarcode.sku}' in ${targetBiz.name}.`,
          });
          continue;
        }

        const newId = shortId('prod-', 31);
        const initialStock = copyStock ? src.currentStock : 0;
        const copyTargetBarcode =
          src.barcode ??
          (await this.allocateInternalBarcodeInTx(
            client,
            orgId,
            targetBusinessId,
          ));
        const copyTargetBarcodeKind = src.barcode
          ? copyBarcodeKind
          : ('custom' as BarcodeKind);

        await client.query(
          `INSERT INTO products (
             id, business_id, organization_id, name, sku, barcode, barcode_kind, category,
             cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
             tax_inclusive, hsn_sac_code, brand, pack_size,
             current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9, $10, $11, $12,
             $13, $14, $15, $16,
             $17, $18, $19, TRUE, $20, $21
           )`,
          [
            newId,
            targetBusinessId,
            orgId,
            src.name,
            sku,
            copyTargetBarcode,
            copyTargetBarcodeKind,
            src.category,
            src.costPricePaise,
            src.mrpPaise ?? null,
            src.sellingPricePaise,
            src.gstRateBps,
            src.taxInclusive,
            src.hsnSacCode ?? null,
            src.brand ?? null,
            src.packSize ?? null,
            initialStock,
            src.lowStockThreshold,
            src.unit,
            nowIso,
            nowIso,
          ],
        );

        if (initialStock > 0) {
          await client.query(
            `INSERT INTO inventory_transactions (
               id, business_id, product_id, type, quantity, balance_after, notes, created_at
             ) VALUES ($1, $2, $3, 'STOCK_IN', $4, $5, $6, $7)`,
            [
              shortId('tx-', 33),
              targetBusinessId,
              newId,
              initialStock,
              initialStock,
              `Copied from ${sourceBiz.name}`,
              nowIso,
            ],
          );
        }

        targetBySku.set(sku, { id: newId, barcode: copyTargetBarcode });
        targetByBarcode.set(copyTargetBarcode, { id: newId, sku });
        copiedCount += 1;
      }

      return {
        targetBusinessId,
        targetBusinessName: targetBiz.name,
        totalRequested: uniqueIds.length,
        copiedCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
      };
    });
  }

  async adjustStock(
    orgId: string,
    businessId: string,
    dto: AdjustStockDto,
    options?: {
      cashierToken?: string;
      user?: AuthenticatedUser;
    },
  ): Promise<{ product: Product; transaction: InventoryTransaction }> {
    const out = await this.db.tenantTransaction(orgId, async (client) => {
      const ctx = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        options?.cashierToken,
        true,
      );
      const resolvedCashierId = ctx.cashier?.cashierId ?? null;
      const resolvedCashierName = ctx.cashier?.displayName ?? null;

      const productResult = await client.query(
        `SELECT ${PRODUCT_SELECT_COLS}
         FROM products
         WHERE organization_id = $1 AND id = $2 AND business_id = $3 AND is_active = TRUE
         FOR UPDATE`,
        [orgId, dto.productId, businessId],
      );
      const productRow = productResult.rows[0] as ProductRow | undefined;
      if (!productRow) {
        throw new NotFoundException(
          `Product '${dto.productId}' not found for stock adjustment`,
        );
      }

      const newStock = Math.max(
        0,
        Number(productRow.current_stock) + dto.quantityDelta,
      );
      const now = new Date().toISOString();

      const updatedResult = await client.query(
        `UPDATE products
         SET current_stock = $1, updated_at = $2
         WHERE organization_id = $3 AND id = $4
         RETURNING ${PRODUCT_SELECT_COLS}`,
        [newStock, now, orgId, productRow.id],
      );

      const transactionResult = await client.query(
        `INSERT INTO inventory_transactions (
           id, business_id, product_id, type, quantity, balance_after,
           reference_id, supplier_name, unit_cost_paise, reason_code, notes, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, business_id, product_id, type, quantity, balance_after,
                   reference_id, supplier_name, unit_cost_paise, reason_code, notes, created_at`,
        [
          shortId('tx-', 33),
          businessId,
          productRow.id,
          dto.type,
          dto.quantityDelta,
          newStock,
          dto.referenceId?.trim() || null,
          dto.supplierName?.trim() || null,
          dto.unitCostPaise ?? null,
          dto.reasonCode ?? null,
          dto.notes?.trim() || null,
          now,
        ],
      );

      const mappedProduct = mapProduct(updatedResult.rows[0] as ProductRow);

      // Atomic with the adjustment so the cashier identity cannot be lost.
      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.stock.adjusted',
        organizationId: orgId,
        user: options?.user,
        resourceType: 'product',
        resourceId: mappedProduct.id,
        metadata: {
          businessId,
          type: dto.type,
          quantityDelta: dto.quantityDelta,
          balanceAfter: mappedProduct.currentStock,
          cashierId: resolvedCashierId,
          cashierName: resolvedCashierName,
        },
      });

      const hideCost = shouldHideCostProfit(options?.user, ctx.cashier);
      const mappedTransaction = mapInventoryTransaction({
        ...(transactionResult.rows[0] as InventoryTransactionRow),
        product_name: productRow.name,
        product_unit: productRow.unit,
      });
      return {
        product: maskProductCost(mappedProduct, hideCost),
        transaction: maskTransactionCost(mappedTransaction, hideCost),
      };
    });

    return out;
  }

  async getTransactions(
    orgId: string,
    businessId: string,
    filters?: {
      type?: InventoryTransaction['type'];
      productId?: string;
      limit?: number;
    },
  ): Promise<InventoryTransaction[]> {
    const where: string[] = ['b.organization_id = $1', 'it.business_id = $2'];
    const params: unknown[] = [orgId, businessId];
    let idx = 3;

    if (filters?.type) {
      where.push(`it.type = $${idx++}`);
      params.push(filters.type);
    }
    if (filters?.productId) {
      where.push(`it.product_id = $${idx++}`);
      params.push(filters.productId);
    }
    const limit = Math.min(Math.max(filters?.limit ?? 100, 1), 500);
    params.push(limit);

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT it.id, it.business_id, it.product_id, it.type, it.quantity, it.balance_after,
              it.reference_id, it.supplier_name, it.unit_cost_paise, it.notes, it.created_at,
              p.name AS product_name, p.unit AS product_unit
       FROM inventory_transactions it
       JOIN businesses b ON b.id = it.business_id
       JOIN products p ON p.id = it.product_id
       WHERE ${where.join(' AND ')}
       ORDER BY it.created_at DESC, it.id DESC
       LIMIT $${idx};`,
      params,
    );

    return (res.rows as InventoryTransactionRow[]).map(mapInventoryTransaction);
  }

  async getLowStockProducts(
    orgId: string,
    businessId: string,
  ): Promise<Product[]> {
    return this.cached(orgId, `products:low-stock:${businessId}`, () =>
      this.loadLowStockProducts(orgId, businessId),
    );
  }

  private async loadLowStockProducts(
    orgId: string,
    businessId: string,
  ): Promise<Product[]> {
    const result = await this.db.tenantQuery(
      orgId,
      `SELECT ${PRODUCT_SELECT_COLS}
       FROM products
       WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE
         AND current_stock <= low_stock_threshold
       ORDER BY current_stock ASC, id`,
      [orgId, businessId],
    );
    return result.rows.map((row: ProductRow) => mapProduct(row));
  }
}
