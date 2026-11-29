import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import type pg from 'pg';
import {
  cleanOpenFoodFactsCategory,
  firstPresentValue,
  parseBooleanFlag,
  parseCsvRecords,
  parseRupeesInputToPaise,
} from '../common/csv.util.js';
import { DatabaseService } from '../database/database.service.js';
import {
  BarcodeReference,
  InventoryTransaction,
  Product,
} from '../common/types.js';
import { BulkImportProductsDto, BulkProductRowDto } from './dto/bulk-import-products.dto.js';
import { CopyProductsDto } from './dto/copy-products.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ImportBarcodeReferenceDto } from './dto/import-barcode-reference.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';

interface ProductRow {
  id: string;
  business_id: string;
  organization_id: string;
  name: string;
  sku: string;
  barcode: string | null;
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
  type: InventoryTransaction['type'];
  quantity: number;
  balance_after: number;
  reference_id: string | null;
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
  errors: BulkImportRowError[];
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

export interface ImportBarcodeReferenceResult {
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  errors: Array<{ rowNumber: number; barcode?: string; message: string }>;
}

export type BarcodeScanResult =
  | { status: 'found_in_inventory'; product: Product }
  | { status: 'found_in_reference'; reference: BarcodeReference }
  | { status: 'not_found'; barcode: string };

const PRODUCT_SELECT_COLS = `
  id, business_id, organization_id, name, sku, barcode, category,
  cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
  tax_inclusive, hsn_sac_code, brand, pack_size,
  current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
`;

const CSV_TEMPLATE_HEADER =
  'name,sku,barcode,category,unit,brand,pack_size,cost_price_rupees,mrp_rupees,selling_price_rupees,gst_percent,tax_inclusive,hsn_sac_code,current_stock,low_stock_threshold\n';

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
    category: row.category,
    costPricePaise: Number(row.cost_price_paise),
    mrpPaise: row.mrp_paise !== null && row.mrp_paise !== undefined ? Number(row.mrp_paise) : null,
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

function mapInventoryTransaction(row: InventoryTransactionRow): InventoryTransaction {
  return {
    id: row.id,
    businessId: row.business_id,
    productId: row.product_id,
    type: row.type,
    quantity: row.quantity,
    balanceAfter: row.balance_after,
    referenceId: row.reference_id ?? undefined,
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
  return raw
    .trim()
    .replace(/\s+/g, '-')
    .toUpperCase()
    .slice(0, 64);
}

function parseGstPercentToBps(raw: string | number | undefined): number | null {
  if (raw === undefined) return 0;
  const str = typeof raw === 'number' ? String(raw) : raw.trim().replace(/%/g, '');
  if (!str) return 0;
  const pct = Number(str);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return Math.round(pct * 100);
}

function parseNonNegativeInt(raw: string | number | undefined, fallback: number): number | null {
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
  constructor(private readonly db: DatabaseService) {}

  private useLegacyStoreFor(orgId: string): boolean {
    return process.env.NODE_ENV === 'test' && orgId === 'org-default';
  }

  getImportTemplateCsv(): string {
    return CSV_TEMPLATE_HEADER;
  }

  private filterProducts(
    products: Product[],
    query?: { search?: string; category?: string; barcode?: string },
  ): Product[] {
    let filtered = products;

    if (query?.category) {
      filtered = filtered.filter(
        (p) => p.category.toLowerCase() === query.category?.toLowerCase(),
      );
    }

    if (query?.barcode) {
      filtered = filtered.filter((p) => p.barcode === query.barcode);
    }

    if (query?.search) {
      const q = query.search.toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.includes(q)) ||
          (p.brand && p.brand.toLowerCase().includes(q)) ||
          (p.hsnSacCode && p.hsnSacCode.toLowerCase().includes(q)) ||
          p.category.toLowerCase().includes(q),
      );
    }

    return filtered;
  }

  async getProducts(
    orgId: string,
    businessId: string,
    query?: { search?: string; category?: string; barcode?: string },
  ): Promise<Product[]> {
    if (this.useLegacyStoreFor(orgId)) {
      return this.filterProducts(this.db.getProductsByBusiness(businessId), query);
    }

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
    if (this.useLegacyStoreFor(orgId)) {
      const product = this.db.getProductById(id);
      if (!product) {
        throw new NotFoundException(`Product with ID '${id}' not found`);
      }
      return product;
    }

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
    if (this.useLegacyStoreFor(orgId)) {
      const product = this.db.getProductByBarcode(businessId, barcode);
      if (!product) {
        throw new NotFoundException(
          `Product with barcode '${barcode}' not found for business '${businessId}'`,
        );
      }
      return product;
    }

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

  private syncBarcodedProductsLegacy(products: Product[]): number {
    const items: BarcodeReference[] = [];
    for (const p of products) {
      const code = p.barcode?.trim();
      if (!code || !p.name.trim()) continue;
      const existing = this.db.getBarcodeReference(code);
      items.push({
        barcode: code,
        name: p.name.trim().slice(0, 255),
        brand: p.brand?.trim().slice(0, 128) || existing?.brand || null,
        packSize: p.packSize?.trim().slice(0, 64) || existing?.packSize || null,
        category:
          p.category && p.category !== 'General'
            ? p.category.slice(0, 128)
            : (existing?.category ?? p.category ?? null),
        source: existing?.source === 'openfoodfacts' ? existing.source : 'merchant_catalog',
      });
    }
    if (items.length === 0) return 0;
    return this.db.upsertBarcodeReferences(items);
  }

  private async syncBarcodedProductsTx(
    client: pg.PoolClient,
    products: Array<{
      barcode?: string | null;
      name: string;
      brand?: string | null;
      packSize?: string | null;
      category?: string | null;
    }>,
  ): Promise<number> {
    const deduped = new Map<
      string,
      {
        barcode: string;
        name: string;
        brand: string | null;
        packSize: string | null;
        category: string | null;
      }
    >();

    for (const p of products) {
      const barcode = p.barcode?.trim().slice(0, 64);
      const name = p.name.trim().slice(0, 255);
      if (!barcode || !name) continue;
      deduped.set(barcode, {
        barcode,
        name,
        brand: p.brand?.trim().slice(0, 128) || null,
        packSize: p.packSize?.trim().slice(0, 64) || null,
        category: p.category?.trim().slice(0, 128) || null,
      });
    }

    const items = Array.from(deduped.values());
    if (items.length === 0) return 0;

    const batchSize = 500;
    for (let i = 0; i < items.length; i += batchSize) {
      const chunk = items.slice(i, i + batchSize);
      await client.query(
        `INSERT INTO public.barcode_reference (
           barcode, name, brand, pack_size, category, source, created_at, updated_at
         )
         SELECT u.barcode, u.name, u.brand, u.pack_size, u.category, 'merchant_catalog', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
         FROM UNNEST(
           $1::varchar[],
           $2::varchar[],
           $3::varchar[],
           $4::varchar[],
           $5::varchar[]
         ) AS u(barcode, name, brand, pack_size, category)
         ON CONFLICT (barcode) DO UPDATE SET
           name = EXCLUDED.name,
           brand = COALESCE(EXCLUDED.brand, barcode_reference.brand),
           pack_size = COALESCE(EXCLUDED.pack_size, barcode_reference.pack_size),
           category = COALESCE(
             NULLIF(EXCLUDED.category, 'General'),
             barcode_reference.category,
             EXCLUDED.category
           ),
           source = CASE
             WHEN barcode_reference.source = 'openfoodfacts' THEN barcode_reference.source
             ELSE 'merchant_catalog'
           END,
           updated_at = CURRENT_TIMESTAMP`,
        [
          chunk.map((item) => item.barcode),
          chunk.map((item) => item.name),
          chunk.map((item) => item.brand),
          chunk.map((item) => item.packSize),
          chunk.map((item) => item.category),
        ],
      );
    }

    return items.length;
  }

  async syncBusinessCatalogToBarcodeReference(
    orgId: string,
    businessId: string,
  ): Promise<{ syncedCount: number; totalReferenceCount: number }> {
    if (this.useLegacyStoreFor(orgId)) {
      const business = this.db.getBusinessById(businessId);
      if (!business) {
        throw new NotFoundException(`Business '${businessId}' not found`);
      }
      const products = this.db
        .getProductsByBusiness(businessId)
        .filter((p) => p.isActive && Boolean(p.barcode?.trim()));
      const syncedCount = this.syncBarcodedProductsLegacy(products);
      return {
        syncedCount,
        totalReferenceCount: this.db.getBarcodeReferenceCount(),
      };
    }

    return this.db.tenantTransaction(orgId, async (client) => {
      const bizRes = await client.query(
        'SELECT id FROM businesses WHERE organization_id = $1 AND id = $2',
        [orgId, businessId],
      );
      if (!bizRes.rows[0]) {
        throw new NotFoundException(`Business '${businessId}' not found`);
      }

      const prodRes = await client.query<{
        barcode: string;
        name: string;
        brand: string | null;
        pack_size: string | null;
        category: string | null;
      }>(
        `SELECT barcode, name, brand, pack_size, category
         FROM products
         WHERE organization_id = $1
           AND business_id = $2
           AND is_active = TRUE
           AND barcode IS NOT NULL
           AND TRIM(barcode) <> ''`,
        [orgId, businessId],
      );

      const syncedCount = await this.syncBarcodedProductsTx(
        client,
        prodRes.rows.map((r) => ({
          barcode: r.barcode,
          name: r.name,
          brand: r.brand,
          packSize: r.pack_size,
          category: r.category,
        })),
      );

      const countRes = await client.query<{ cnt: string | number }>(
        'SELECT COUNT(*)::int AS cnt FROM barcode_reference',
      );

      return {
        syncedCount,
        totalReferenceCount: Number(countRes.rows[0]?.cnt ?? 0),
      };
    });
  }

  async getBarcodeReferenceStats(orgId: string): Promise<{ count: number }> {
    if (this.useLegacyStoreFor(orgId)) {
      return { count: this.db.getBarcodeReferenceCount() };
    }

    const result = await this.db.tenantQuery<{ cnt: string | number }>(
      orgId,
      'SELECT COUNT(*)::int AS cnt FROM barcode_reference',
    );
    return { count: Number(result.rows[0]?.cnt ?? 0) };
  }

  async getBarcodeReference(orgId: string, barcode: string): Promise<BarcodeReference> {
    const code = barcode.trim();
    if (this.useLegacyStoreFor(orgId)) {
      const ref = this.db.getBarcodeReference(code);
      if (!ref) {
        throw new NotFoundException(`Barcode '${code}' not found in reference catalog`);
      }
      return ref;
    }

    const result = await this.db.tenantQuery<BarcodeReferenceRow>(
      orgId,
      `SELECT barcode, name, brand, pack_size, category, source, updated_at
       FROM barcode_reference
       WHERE barcode = $1`,
      [code],
    );
    const row = result.rows[0];
    if (!row) {
      throw new NotFoundException(`Barcode '${code}' not found in reference catalog`);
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

    if (this.useLegacyStoreFor(orgId)) {
      const product = this.db.getProductByBarcode(businessId, code);
      if (product) return { status: 'found_in_inventory', product };

      const reference = this.db.getBarcodeReference(code);
      if (reference) return { status: 'found_in_reference', reference };

      return { status: 'not_found', barcode: code };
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
      return { status: 'found_in_inventory', product: mapProduct(productResult.rows[0]) };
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

  async importBarcodeReference(
    orgId: string,
    dto: ImportBarcodeReferenceDto,
  ): Promise<ImportBarcodeReferenceResult> {
    const source = dto.source?.trim() || 'openfoodfacts';
    const errors: Array<{ rowNumber: number; barcode?: string; message: string }> = [];
    const deduped = new Map<string, BarcodeReference>();

    let totalRows = 0;

    if (dto.csvText && dto.csvText.trim()) {
      const records = parseCsvRecords(dto.csvText);
      totalRows = records.length;

      for (const rec of records) {
        const barcode = firstPresentValue(rec.values, ['barcode', 'code', 'ean', 'gtin'])?.slice(
          0,
          64,
        );
        const name = firstPresentValue(rec.values, [
          'name',
          'product_name',
          'product_name_en',
          'generic_name',
        ])?.slice(0, 255);
        const brand = firstPresentValue(rec.values, ['brand', 'brands'])?.slice(0, 128) ?? null;
        const packSize =
          firstPresentValue(rec.values, ['pack_size', 'quantity', 'net_weight', 'size'])?.slice(
            0,
            64,
          ) ?? null;
        const rawCategory = firstPresentValue(rec.values, [
          'category',
          'categories_en',
          'categories',
          'main_category_en',
        ]);
        const category = cleanOpenFoodFactsCategory(rawCategory) ?? null;

        if (!barcode) {
          errors.push({ rowNumber: rec.rowNumber, message: 'Missing barcode / code column.' });
          continue;
        }
        if (!name) {
          errors.push({
            rowNumber: rec.rowNumber,
            barcode,
            message: 'Missing product name.',
          });
          continue;
        }

        deduped.set(barcode, {
          barcode,
          name,
          brand,
          packSize,
          category,
          source,
        });
      }
    } else if (dto.rows && dto.rows.length > 0) {
      totalRows = dto.rows.length;
      dto.rows.forEach((row, index) => {
        const barcode = row.barcode?.trim().slice(0, 64);
        const name = row.name?.trim().slice(0, 255);
        if (!barcode || !name) {
          errors.push({
            rowNumber: index + 1,
            barcode,
            message: 'Both barcode and name are required.',
          });
          return;
        }
        deduped.set(barcode, {
          barcode,
          name,
          brand: row.brand?.trim().slice(0, 128) || null,
          packSize: row.packSize?.trim().slice(0, 64) || null,
          category: row.category?.trim().slice(0, 128) || null,
          source,
        });
      });
    } else {
      throw new BadRequestException('Provide csvText or rows to import into barcode reference.');
    }

    const items = Array.from(deduped.values());
    if (items.length === 0) {
      return {
        totalRows,
        importedCount: 0,
        skippedCount: totalRows,
        errors,
      };
    }

    if (this.useLegacyStoreFor(orgId)) {
      this.db.upsertBarcodeReferences(items);
      return {
        totalRows,
        importedCount: items.length,
        skippedCount: totalRows - items.length,
        errors,
      };
    }

    const batchSize = 1000;
    await this.db.tenantTransaction(orgId, async (client) => {
      for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        await client.query(
          `INSERT INTO public.barcode_reference (
             barcode, name, brand, pack_size, category, source, created_at, updated_at
           )
           SELECT u.barcode, u.name, u.brand, u.pack_size, u.category, u.source, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
           FROM UNNEST(
             $1::varchar[],
             $2::varchar[],
             $3::varchar[],
             $4::varchar[],
             $5::varchar[],
             $6::varchar[]
           ) AS u(barcode, name, brand, pack_size, category, source)
           ON CONFLICT (barcode) DO UPDATE SET
             name = EXCLUDED.name,
             brand = COALESCE(EXCLUDED.brand, barcode_reference.brand),
             pack_size = COALESCE(EXCLUDED.pack_size, barcode_reference.pack_size),
             category = COALESCE(EXCLUDED.category, barcode_reference.category),
             source = EXCLUDED.source,
             updated_at = CURRENT_TIMESTAMP`,
          [
            chunk.map((item) => item.barcode),
            chunk.map((item) => item.name),
            chunk.map((item) => item.brand ?? null),
            chunk.map((item) => item.packSize ?? null),
            chunk.map((item) => item.category ?? null),
            chunk.map((item) => item.source),
          ],
        );
      }
    });

    return {
      totalRows,
      importedCount: items.length,
      skippedCount: totalRows - items.length,
      errors,
    };
  }

  async createProduct(
    orgId: string,
    businessId: string,
    dto: CreateProductDto,
  ): Promise<Product> {
    const cleanBarcode = dto.barcode?.trim() || undefined;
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

    if (this.useLegacyStoreFor(orgId)) {
      const business = this.db.getBusinessById(businessId);
      if (!business) {
        throw new NotFoundException(`Business '${businessId}' not found`);
      }

      if (cleanBarcode) {
        const existing = this.db.getProductByBarcode(businessId, cleanBarcode);
        if (existing) {
          throw new BadRequestException(
            `Product with barcode '${cleanBarcode}' already exists: ${existing.name}`,
          );
        }
      }

      const createdProduct = this.db.createProduct({
        name: dto.name.trim(),
        sku: normalizedSku,
        barcode: cleanBarcode,
        category: dto.category.trim(),
        costPricePaise: dto.costPricePaise,
        mrpPaise,
        sellingPricePaise: dto.sellingPricePaise,
        gstRateBps,
        taxInclusive,
        hsnSacCode,
        brand,
        packSize,
        currentStock: dto.currentStock,
        businessId,
        organizationId: business.organizationId,
        unit: dto.unit.trim(),
        lowStockThreshold: dto.lowStockThreshold ?? 10,
        isActive: dto.isActive ?? true,
      });
      this.syncBarcodedProductsLegacy([createdProduct]);
      return createdProduct;
    }

    const now = new Date().toISOString();
    try {
      return await this.db.tenantTransaction(orgId, async (client) => {
        const businessResult = await client.query(
          'SELECT id FROM businesses WHERE organization_id = $1 AND id = $2',
          [orgId, businessId],
        );
        if (!businessResult.rows[0]) {
          throw new NotFoundException(`Business '${businessId}' not found`);
        }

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
        }

        const result = await client.query(
          `INSERT INTO products (
             id, business_id, organization_id, name, sku, barcode, category,
             cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
             tax_inclusive, hsn_sac_code, brand, pack_size,
             current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11,
             $12, $13, $14, $15,
             $16, $17, $18, $19, $20, $21
           )
           RETURNING ${PRODUCT_SELECT_COLS}`,
          [
            shortId('prod-', 31),
            businessId,
            orgId,
            dto.name.trim(),
            normalizedSku,
            cleanBarcode ?? null,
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
        const created = mapProduct(result.rows[0] as ProductRow);
        if (created.barcode) {
          await this.syncBarcodedProductsTx(client, [created]);
        }
        return created;
      });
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
  ): Promise<BulkImportProductsResult> {
    const mode = dto.mode ?? 'upsert';
    const stockMode = dto.stockMode ?? 'set';
    const errors: BulkImportRowError[] = [];

    interface ParsedCandidate {
      rowNumber: number;
      name?: string;
      sku?: string;
      barcode?: string;
      category?: string;
      unit: string;
      brand?: string | null;
      packSize?: string | null;
      costPricePaise: number;
      mrpPaise: number | null;
      sellingPricePaise: number | null;
      gstRateBps: number;
      taxInclusive: boolean;
      hsnSacCode: string | null;
      currentStock: number;
      lowStockThreshold: number;
    }

    const candidates: ParsedCandidate[] = [];

    if (dto.csvText && dto.csvText.trim()) {
      const records = parseCsvRecords(dto.csvText);
      for (const rec of records) {
        const v = rec.values;
        const barcode = firstPresentValue(v, ['barcode', 'ean', 'upc', 'gtin', 'code'])?.slice(
          0,
          64,
        );
        const rawSku = firstPresentValue(v, ['sku', 'sku_code', 'item_code']);
        const name = firstPresentValue(v, ['name', 'product_name', 'item_name'])?.slice(0, 255);
        const sku = rawSku
          ? normalizeSku(rawSku)
          : barcode
            ? sanitizeSkuFromText(`SKU-${barcode}`)
            : name
              ? sanitizeSkuFromText(name)
              : undefined;

        const category = firstPresentValue(v, ['category', 'product_category', 'group'])?.slice(
          0,
          100,
        );
        const unit =
          firstPresentValue(v, ['unit', 'uom'])?.slice(0, 32) || 'piece';
        const brand = firstPresentValue(v, ['brand', 'brands'])?.slice(0, 128) ?? null;
        const packSize =
          firstPresentValue(v, ['pack_size', 'quantity', 'net_weight', 'size'])?.slice(0, 64) ??
          null;
        const hsnSacCode =
          firstPresentValue(v, ['hsn_sac_code', 'hsn_code', 'hsn', 'sac', 'sac_code'])?.slice(
            0,
            16,
          ) ?? null;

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
        const gstRaw = firstPresentValue(v, ['gst_percent', 'gst', 'tax_percent', 'gst_rate']);
        const taxIncRaw = firstPresentValue(v, ['tax_inclusive', 'gst_inclusive', 'inclusive']);
        const stockRaw = firstPresentValue(v, [
          'current_stock',
          'opening_stock',
          'stock',
          'qty',
          'quantity_in_stock',
        ]);
        const lowStockRaw = firstPresentValue(v, ['low_stock_threshold', 'reorder_level']);

        const costPricePaise = costRaw ? parseRupeesInputToPaise(costRaw) : 0;
        const mrpPaise = mrpRaw ? parseRupeesInputToPaise(mrpRaw) : null;
        const parsedSelling = sellingRaw ? parseRupeesInputToPaise(sellingRaw) : null;
        const sellingPricePaise = parsedSelling ?? mrpPaise;
        const gstRateBps = parseGstPercentToBps(gstRaw);
        const currentStock = parseNonNegativeInt(stockRaw, 0);
        const lowStockThreshold = parseNonNegativeInt(lowStockRaw, 10);

        if (!sku) {
          errors.push({
            rowNumber: rec.rowNumber,
            barcode,
            message: 'SKU (or barcode / product name) is required.',
          });
          continue;
        }
        if (costPricePaise === null) {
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
        if (sellingPricePaise === null) {
          errors.push({
            rowNumber: rec.rowNumber,
            sku,
            barcode,
            message: 'Selling price or MRP is required.',
          });
          continue;
        }
        if (gstRateBps === null) {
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
            message: 'Stock and low-stock threshold must be non-negative integers.',
          });
          continue;
        }

        candidates.push({
          rowNumber: rec.rowNumber,
          name,
          sku,
          barcode,
          category,
          unit,
          brand,
          packSize,
          costPricePaise,
          mrpPaise,
          sellingPricePaise,
          gstRateBps,
          taxInclusive: parseBooleanFlag(taxIncRaw, true),
          hsnSacCode,
          currentStock,
          lowStockThreshold,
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
          (row.gstPercent !== undefined ? Math.round(row.gstPercent * 100) : 0);

        if (!sku) {
          errors.push({
            rowNumber,
            barcode,
            message: 'SKU (or barcode / product name) is required.',
          });
          continue;
        }
        if (sellingPricePaise === null || sellingPricePaise < 0) {
          errors.push({
            rowNumber,
            sku,
            barcode,
            message: 'Selling price or MRP is required.',
          });
          continue;
        }
        if (gstRateBps < 0 || gstRateBps > 10000) {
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
          category: row.category?.trim().slice(0, 100),
          unit: row.unit?.trim().slice(0, 32) || 'piece',
          brand: row.brand?.trim().slice(0, 128) || null,
          packSize: row.packSize?.trim().slice(0, 64) || null,
          costPricePaise: row.costPricePaise ?? 0,
          mrpPaise,
          sellingPricePaise,
          gstRateBps,
          taxInclusive: row.taxInclusive ?? true,
          hsnSacCode: row.hsnSacCode?.trim().slice(0, 16) || null,
          currentStock: row.currentStock ?? 0,
          lowStockThreshold: row.lowStockThreshold ?? 10,
        });
      }
    } else {
      throw new BadRequestException('Provide csvText or rows to bulk import products.');
    }

    const totalRows = candidates.length + errors.length;
    if (candidates.length === 0) {
      return {
        totalRows,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        failedCount: errors.length,
        errors,
      };
    }

    if (this.useLegacyStoreFor(orgId)) {
      const business = this.db.getBusinessById(businessId);
      if (!business) {
        throw new NotFoundException(`Business '${businessId}' not found`);
      }

      const existingBySku = new Map(
        this.db.getProductsByBusiness(businessId).map((p) => [p.sku, p]),
      );
      const existingByBarcode = new Map(
        this.db
          .getProductsByBusiness(businessId)
          .filter((p) => Boolean(p.barcode))
          .map((p) => [p.barcode!, p]),
      );

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const c of candidates) {
        const ref = c.barcode ? this.db.getBarcodeReference(c.barcode) : undefined;
        const resolvedName = c.name || ref?.name;
        const resolvedCategory = c.category || ref?.category || 'General';
        const resolvedBrand = c.brand ?? ref?.brand ?? null;
        const resolvedPackSize = c.packSize ?? ref?.packSize ?? null;

        if (!resolvedName) {
          errors.push({
            rowNumber: c.rowNumber,
            sku: c.sku,
            barcode: c.barcode,
            message: 'Product name is required (not found in barcode reference).',
          });
          continue;
        }

        const existing = existingBySku.get(c.sku!);
        if (existing) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
            continue;
          }
          const barcodeConflict = c.barcode ? existingByBarcode.get(c.barcode) : undefined;
          if (barcodeConflict && barcodeConflict.id !== existing.id) {
            errors.push({
              rowNumber: c.rowNumber,
              sku: c.sku,
              barcode: c.barcode,
              message: `Barcode '${c.barcode}' belongs to another SKU (${barcodeConflict.sku}).`,
            });
            continue;
          }
          const nextStock =
            stockMode === 'add'
              ? existing.currentStock + c.currentStock
              : c.currentStock;
          const updated = this.db.updateProduct(existing.id, {
            name: resolvedName,
            barcode: c.barcode,
            category: resolvedCategory,
            unit: c.unit,
            brand: resolvedBrand,
            packSize: resolvedPackSize,
            costPricePaise: c.costPricePaise,
            mrpPaise: c.mrpPaise,
            sellingPricePaise: c.sellingPricePaise!,
            gstRateBps: c.gstRateBps,
            taxInclusive: c.taxInclusive,
            hsnSacCode: c.hsnSacCode,
            currentStock: nextStock,
            lowStockThreshold: c.lowStockThreshold,
          });
          if (updated) {
            existingBySku.set(updated.sku, updated);
            if (updated.barcode) existingByBarcode.set(updated.barcode, updated);
          }
          updatedCount += 1;
        } else {
          const barcodeConflict = c.barcode ? existingByBarcode.get(c.barcode) : undefined;
          if (barcodeConflict) {
            errors.push({
              rowNumber: c.rowNumber,
              sku: c.sku,
              barcode: c.barcode,
              message: `Barcode '${c.barcode}' already exists on SKU ${barcodeConflict.sku}.`,
            });
            continue;
          }
          const created = this.db.createProduct({
            businessId,
            organizationId: business.organizationId,
            name: resolvedName,
            sku: c.sku!,
            barcode: c.barcode,
            category: resolvedCategory,
            unit: c.unit,
            brand: resolvedBrand,
            packSize: resolvedPackSize,
            costPricePaise: c.costPricePaise,
            mrpPaise: c.mrpPaise,
            sellingPricePaise: c.sellingPricePaise!,
            gstRateBps: c.gstRateBps,
            taxInclusive: c.taxInclusive,
            hsnSacCode: c.hsnSacCode,
            currentStock: c.currentStock,
            lowStockThreshold: c.lowStockThreshold,
            isActive: true,
          });
          existingBySku.set(created.sku, created);
          if (created.barcode) existingByBarcode.set(created.barcode, created);
          createdCount += 1;
        }
      }

      this.syncBarcodedProductsLegacy(
        Array.from(existingBySku.values()).filter((p) => Boolean(p.barcode)),
      );

      return {
        totalRows,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
      };
    }

    return this.db.tenantTransaction(orgId, async (client) => {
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
        current_stock: number;
      }>(
        `SELECT id, sku, barcode, current_stock
         FROM products
         WHERE organization_id = $1 AND business_id = $2`,
        [orgId, businessId],
      );

      const bySku = new Map<string, { id: string; barcode: string | null; currentStock: number }>();
      const byBarcode = new Map<string, { id: string; sku: string }>();
      for (const row of existingProductsRes.rows) {
        bySku.set(row.sku, {
          id: row.id,
          barcode: row.barcode,
          currentStock: Number(row.current_stock),
        });
        if (row.barcode) {
          byBarcode.set(row.barcode, { id: row.id, sku: row.sku });
        }
      }

      // Preload matching barcode_reference records in one query for enrichment
      const candidateBarcodes = Array.from(
        new Set(candidates.map((c) => c.barcode).filter((b): b is string => Boolean(b))),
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
      const nowIso = new Date().toISOString();
      const importedForRefSync: Array<{
        barcode?: string | null;
        name: string;
        brand?: string | null;
        packSize?: string | null;
        category?: string | null;
      }> = [];

      for (const c of candidates) {
        const ref = c.barcode ? refMap.get(c.barcode) : undefined;
        const resolvedName = c.name || ref?.name;
        const resolvedCategory = c.category || ref?.category || 'General';
        const resolvedBrand = c.brand ?? ref?.brand ?? null;
        const resolvedPackSize = c.packSize ?? ref?.packSize ?? null;

        if (!resolvedName) {
          errors.push({
            rowNumber: c.rowNumber,
            sku: c.sku,
            barcode: c.barcode,
            message: 'Product name is required (not found in barcode reference).',
          });
          continue;
        }

        const existing = bySku.get(c.sku!);
        if (existing) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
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

          const nextStock =
            stockMode === 'add'
              ? existing.currentStock + c.currentStock
              : c.currentStock;
          const stockDelta = nextStock - existing.currentStock;

          await client.query(
            `UPDATE products
             SET name = $3,
                 barcode = $4,
                 category = $5,
                 unit = $6,
                 brand = $7,
                 pack_size = $8,
                 cost_price_paise = $9,
                 mrp_paise = $10,
                 selling_price_paise = $11,
                 gst_rate_bps = $12,
                 tax_inclusive = $13,
                 hsn_sac_code = $14,
                 current_stock = $15,
                 low_stock_threshold = $16,
                 is_active = TRUE,
                 updated_at = $17
             WHERE organization_id = $1 AND id = $2`,
            [
              orgId,
              existing.id,
              resolvedName,
              c.barcode ?? null,
              resolvedCategory,
              c.unit,
              resolvedBrand,
              resolvedPackSize,
              c.costPricePaise,
              c.mrpPaise,
              c.sellingPricePaise!,
              c.gstRateBps,
              c.taxInclusive,
              c.hsnSacCode,
              nextStock,
              c.lowStockThreshold,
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
                stockDelta > 0 && stockMode === 'add' ? 'STOCK_IN' : 'ADJUSTMENT',
                stockDelta,
                nextStock,
                `CSV bulk import (${stockMode})`,
                nowIso,
              ],
            );
          }

          if (existing.barcode && existing.barcode !== c.barcode) {
            byBarcode.delete(existing.barcode);
          }
          if (c.barcode) {
            byBarcode.set(c.barcode, { id: existing.id, sku: c.sku! });
          }
          bySku.set(c.sku!, {
            id: existing.id,
            barcode: c.barcode ?? null,
            currentStock: nextStock,
          });
          if (c.barcode) {
            importedForRefSync.push({
              barcode: c.barcode,
              name: resolvedName,
              brand: resolvedBrand,
              packSize: resolvedPackSize,
              category: resolvedCategory,
            });
          }
          updatedCount += 1;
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

          const newId = shortId('prod-', 31);
          await client.query(
            `INSERT INTO products (
               id, business_id, organization_id, name, sku, barcode, category,
               cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
               tax_inclusive, hsn_sac_code, brand, pack_size,
               current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11,
               $12, $13, $14, $15,
               $16, $17, $18, TRUE, $19, $20
             )`,
            [
              newId,
              businessId,
              orgId,
              resolvedName,
              c.sku!,
              c.barcode ?? null,
              resolvedCategory,
              c.costPricePaise,
              c.mrpPaise,
              c.sellingPricePaise!,
              c.gstRateBps,
              c.taxInclusive,
              c.hsnSacCode,
              resolvedBrand,
              resolvedPackSize,
              c.currentStock,
              c.lowStockThreshold,
              c.unit,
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

          bySku.set(c.sku!, {
            id: newId,
            barcode: c.barcode ?? null,
            currentStock: c.currentStock,
          });
          if (c.barcode) {
            byBarcode.set(c.barcode, { id: newId, sku: c.sku! });
            importedForRefSync.push({
              barcode: c.barcode,
              name: resolvedName,
              brand: resolvedBrand,
              packSize: resolvedPackSize,
              category: resolvedCategory,
            });
          }
          createdCount += 1;
        }
      }

      if (importedForRefSync.length > 0) {
        await this.syncBarcodedProductsTx(client, importedForRefSync);
      }

      return {
        totalRows,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
      };
    });
  }

  async updateProduct(orgId: string, id: string, dto: UpdateProductDto): Promise<Product> {
    const normalizedSku = dto.sku !== undefined ? normalizeSku(dto.sku) : undefined;
    if (dto.sku !== undefined && !normalizedSku) {
      throw new BadRequestException('SKU code cannot be empty.');
    }

    if (this.useLegacyStoreFor(orgId)) {
      const patch: Partial<Product> = {};
      if (dto.name !== undefined) patch.name = dto.name;
      if (normalizedSku !== undefined) patch.sku = normalizedSku;
      if (dto.barcode !== undefined) patch.barcode = dto.barcode;
      if (dto.category !== undefined) patch.category = dto.category;
      if (dto.costPricePaise !== undefined) patch.costPricePaise = dto.costPricePaise;
      if (dto.mrpPaise !== undefined) patch.mrpPaise = dto.mrpPaise;
      if (dto.sellingPricePaise !== undefined) patch.sellingPricePaise = dto.sellingPricePaise;
      if (dto.gstRateBps !== undefined) patch.gstRateBps = dto.gstRateBps;
      if (dto.taxInclusive !== undefined) patch.taxInclusive = dto.taxInclusive;
      if (dto.hsnSacCode !== undefined) patch.hsnSacCode = dto.hsnSacCode;
      if (dto.brand !== undefined) patch.brand = dto.brand;
      if (dto.packSize !== undefined) patch.packSize = dto.packSize;
      if (dto.lowStockThreshold !== undefined) patch.lowStockThreshold = dto.lowStockThreshold;
      if (dto.unit !== undefined) patch.unit = dto.unit;
      if (dto.isActive !== undefined) patch.isActive = dto.isActive;
      const updated = this.db.updateProduct(id, patch);
      if (!updated) {
        throw new NotFoundException(`Product with ID '${id}' not found`);
      }
      if (updated.isActive && updated.barcode) {
        this.syncBarcodedProductsLegacy([updated]);
      }
      return updated;
    }

    const current = await this.getProductById(orgId, id);
    const nextSku = normalizedSku ?? current.sku;
    const nextBarcode =
      dto.barcode !== undefined ? dto.barcode.trim() || null : (current.barcode ?? null);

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
           SET name = $2, sku = $3, barcode = $4, category = $5,
               cost_price_paise = $6, mrp_paise = $7, selling_price_paise = $8,
               gst_rate_bps = $9, tax_inclusive = $10, hsn_sac_code = $11,
               brand = $12, pack_size = $13,
               low_stock_threshold = $14, unit = $15, is_active = $16,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $17
           RETURNING ${PRODUCT_SELECT_COLS}`,
          [
            orgId,
            dto.name !== undefined ? dto.name.trim() : current.name,
            nextSku,
            nextBarcode,
            dto.category !== undefined ? dto.category.trim() : current.category,
            dto.costPricePaise ?? current.costPricePaise,
            dto.mrpPaise !== undefined ? dto.mrpPaise : (current.mrpPaise ?? null),
            dto.sellingPricePaise ?? current.sellingPricePaise,
            dto.gstRateBps ?? current.gstRateBps ?? 0,
            dto.taxInclusive ?? current.taxInclusive ?? true,
            dto.hsnSacCode !== undefined
              ? dto.hsnSacCode.trim() || null
              : (current.hsnSacCode ?? null),
            dto.brand !== undefined ? dto.brand.trim() || null : (current.brand ?? null),
            dto.packSize !== undefined
              ? dto.packSize.trim() || null
              : (current.packSize ?? null),
            dto.lowStockThreshold ?? current.lowStockThreshold,
            dto.unit !== undefined ? dto.unit.trim() : current.unit,
            dto.isActive ?? current.isActive,
            id,
          ],
        );
        const updated = mapProduct(result.rows[0] as ProductRow);
        if (updated.isActive && updated.barcode) {
          await this.syncBarcodedProductsTx(client, [updated]);
        }
        return updated;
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
      throw new BadRequestException('Source and target business must be different.');
    }

    const onConflict = dto.onConflict ?? 'skip';
    const copyStock = dto.copyStock ?? false;
    const uniqueIds = Array.from(new Set(dto.productIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Select at least one product to copy.');
    }

    const errors: Array<{ productId: string; sku?: string; message: string }> = [];

    if (this.useLegacyStoreFor(orgId)) {
      const sourceBiz = this.db.getBusinessById(sourceBusinessId);
      if (!sourceBiz) {
        throw new NotFoundException(`Source business '${sourceBusinessId}' not found`);
      }
      const targetBiz = this.db.getBusinessById(targetBusinessId);
      if (!targetBiz) {
        throw new NotFoundException(`Target business '${targetBusinessId}' not found`);
      }

      const sourceProducts = this.db
        .getProductsByBusiness(sourceBusinessId)
        .filter((p) => uniqueIds.includes(p.id));
      const sourceById = new Map(sourceProducts.map((p) => [p.id, p]));

      const targetProducts = this.db.getProductsByBusiness(targetBusinessId);
      const targetBySku = new Map(targetProducts.map((p) => [p.sku, p]));
      const targetByBarcode = new Map(
        targetProducts.filter((p) => Boolean(p.barcode)).map((p) => [p.barcode!, p]),
      );

      let copiedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const id of uniqueIds) {
        const src = sourceById.get(id);
        if (!src) {
          errors.push({ productId: id, message: 'Product not found in source business.' });
          continue;
        }
        const sku = normalizeSku(src.sku);
        const existingSku = targetBySku.get(sku);
        const existingBarcode = src.barcode ? targetByBarcode.get(src.barcode) : undefined;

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
          const updated = this.db.updateProduct(existingSku.id, {
            name: src.name,
            barcode: src.barcode,
            category: src.category,
            unit: src.unit,
            brand: src.brand ?? null,
            packSize: src.packSize ?? null,
            costPricePaise: src.costPricePaise,
            mrpPaise: src.mrpPaise ?? null,
            sellingPricePaise: src.sellingPricePaise,
            gstRateBps: src.gstRateBps,
            taxInclusive: src.taxInclusive,
            hsnSacCode: src.hsnSacCode ?? null,
            lowStockThreshold: src.lowStockThreshold,
          });
          if (updated) {
            targetBySku.set(updated.sku, updated);
            if (updated.barcode) targetByBarcode.set(updated.barcode, updated);
          }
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

        const created = this.db.createProduct({
          businessId: targetBusinessId,
          organizationId: targetBiz.organizationId,
          name: src.name,
          sku,
          barcode: src.barcode,
          category: src.category,
          costPricePaise: src.costPricePaise,
          mrpPaise: src.mrpPaise ?? null,
          sellingPricePaise: src.sellingPricePaise,
          gstRateBps: src.gstRateBps,
          taxInclusive: src.taxInclusive,
          hsnSacCode: src.hsnSacCode ?? null,
          brand: src.brand ?? null,
          packSize: src.packSize ?? null,
          currentStock: copyStock ? src.currentStock : 0,
          lowStockThreshold: src.lowStockThreshold,
          unit: src.unit,
          isActive: true,
        });
        targetBySku.set(created.sku, created);
        if (created.barcode) targetByBarcode.set(created.barcode, created);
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
    }

    return this.db.tenantTransaction(orgId, async (client) => {
      const bizRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM businesses
         WHERE organization_id = $1 AND id = ANY($2::text[])`,
        [orgId, [sourceBusinessId, targetBusinessId]],
      );
      const sourceBiz = bizRes.rows.find((b) => b.id === sourceBusinessId);
      const targetBiz = bizRes.rows.find((b) => b.id === targetBusinessId);
      if (!sourceBiz) {
        throw new NotFoundException(`Source business '${sourceBusinessId}' not found`);
      }
      if (!targetBiz) {
        throw new NotFoundException(`Target business '${targetBusinessId}' not found`);
      }

      const sourceRes = await client.query<ProductRow>(
        `SELECT ${PRODUCT_SELECT_COLS}
         FROM products
         WHERE organization_id = $1 AND business_id = $2
           AND id = ANY($3::text[]) AND is_active = TRUE`,
        [orgId, sourceBusinessId, uniqueIds],
      );
      const sourceById = new Map(sourceRes.rows.map((r) => [r.id, mapProduct(r)]));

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
      const targetBySku = new Map<string, { id: string; barcode: string | null }>();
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
          errors.push({ productId: id, message: 'Product not found in source business.' });
          continue;
        }

        const sku = normalizeSku(src.sku);
        const existingSku = targetBySku.get(sku);
        const existingBarcode = src.barcode ? targetByBarcode.get(src.barcode) : undefined;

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
                 category = $5,
                 unit = $6,
                 brand = $7,
                 pack_size = $8,
                 cost_price_paise = $9,
                 mrp_paise = $10,
                 selling_price_paise = $11,
                 gst_rate_bps = $12,
                 tax_inclusive = $13,
                 hsn_sac_code = $14,
                 low_stock_threshold = $15,
                 is_active = TRUE,
                 updated_at = $16
             WHERE organization_id = $1 AND id = $2`,
            [
              orgId,
              existingSku.id,
              src.name,
              src.barcode ?? null,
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
          targetBySku.set(sku, { id: existingSku.id, barcode: src.barcode ?? null });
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

        await client.query(
          `INSERT INTO products (
             id, business_id, organization_id, name, sku, barcode, category,
             cost_price_paise, mrp_paise, selling_price_paise, gst_rate_bps,
             tax_inclusive, hsn_sac_code, brand, pack_size,
             current_stock, low_stock_threshold, unit, is_active, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11,
             $12, $13, $14, $15,
             $16, $17, $18, TRUE, $19, $20
           )`,
          [
            newId,
            targetBusinessId,
            orgId,
            src.name,
            sku,
            src.barcode ?? null,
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

        targetBySku.set(sku, { id: newId, barcode: src.barcode ?? null });
        if (src.barcode) {
          targetByBarcode.set(src.barcode, { id: newId, sku });
        }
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
  ): Promise<{ product: Product; transaction: InventoryTransaction }> {
    if (this.useLegacyStoreFor(orgId)) {
      const result = this.db.adjustStock(
        businessId,
        dto.productId,
        dto.quantityDelta,
        dto.type,
        dto.notes,
      );
      if (!result) {
        throw new NotFoundException(
          `Product '${dto.productId}' not found for stock adjustment`,
        );
      }
      return result;
    }

    return this.db.tenantTransaction(orgId, async (client) => {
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

      const newStock = Math.max(0, Number(productRow.current_stock) + dto.quantityDelta);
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
           id, business_id, product_id, type, quantity, balance_after, notes, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, business_id, product_id, type, quantity, balance_after,
                   reference_id, notes, created_at`,
        [
          shortId('tx-', 33),
          businessId,
          productRow.id,
          dto.type,
          dto.quantityDelta,
          newStock,
          dto.notes ?? null,
          now,
        ],
      );

      return {
        product: mapProduct(updatedResult.rows[0] as ProductRow),
        transaction: mapInventoryTransaction(transactionResult.rows[0] as InventoryTransactionRow),
      };
    });
  }

  async getLowStockProducts(orgId: string, businessId: string): Promise<Product[]> {
    if (this.useLegacyStoreFor(orgId)) {
      return this.db.getLowStockProducts(businessId);
    }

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
