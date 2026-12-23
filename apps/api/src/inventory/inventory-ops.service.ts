import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { getTodayKolkata } from '../common/date.util.js';
import { isAcceptableTaxId } from '../common/tax.util.js';
import type {
  InventoryAuditLine,
  InventoryAuditSession,
  ProductBarcodeAlias,
  ProductBomItem,
  StockReceiving,
  StockReceivingItem,
  Supplier,
  WeightedBarcodeRule,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  AddProductBarcodeDto,
  CreateAuditSessionDto,
  CreateStockReceivingDto,
  CreateSupplierDto,
  SetProductBomDto,
  TransferStockDto,
  UpdateSupplierDto,
  UpsertAuditCountsDto,
  UpsertWeightedBarcodeRuleDto,
} from './dto/inventory-ops.dto.js';

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

@Injectable()
export class InventoryOpsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // --- OSPOS-01: Suppliers ---
  async listSuppliers(orgId: string, businessId?: string): Promise<Supplier[]> {
    const conds = ['organization_id = $1'];
    const params: unknown[] = [orgId];
    if (businessId) {
      conds.push('(business_id IS NULL OR business_id = $2)');
      params.push(businessId);
    }
    const res = await this.db.tenantQuery<Supplier>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              name, supplier_type AS "supplierType", phone, email, gstin,
              tax_state_name AS "taxStateName", address, notes,
              is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt"
       FROM public.suppliers
       WHERE ${conds.join(' AND ')}
       ORDER BY is_active DESC, LOWER(name) ASC;`,
      params,
    );
    return res.rows.map((r) => ({
      ...r,
      createdAt: toIso(r.createdAt) ?? '',
      updatedAt: toIso(r.updatedAt) ?? '',
    }));
  }

  async createSupplier(
    orgId: string,
    dto: CreateSupplierDto,
  ): Promise<Supplier> {
    const gstin = dto.gstin?.trim().toUpperCase() || null;
    if (gstin && !isAcceptableTaxId(gstin)) {
      throw new BadRequestException(
        'Supplier GSTIN failed format/check-digit validation.',
      );
    }
    const id = `sup-${crypto.randomUUID().slice(0, 12)}`;
    const res = await this.db.tenantQuery<Supplier>(
      orgId,
      `INSERT INTO public.suppliers (
         id, organization_id, business_id, name, supplier_type,
         phone, email, gstin, tax_state_name, address, notes, is_active
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE)
       RETURNING id, organization_id AS "organizationId", business_id AS "businessId",
                 name, supplier_type AS "supplierType", phone, email, gstin,
                 tax_state_name AS "taxStateName", address, notes,
                 is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt";`,
      [
        id,
        orgId,
        dto.businessId ?? null,
        dto.name.trim(),
        dto.supplierType ?? 'goods',
        dto.phone?.trim() || null,
        dto.email?.trim().toLowerCase() || null,
        gstin,
        dto.taxStateName?.trim() || null,
        dto.address?.trim() || null,
        dto.notes?.trim() || null,
      ],
    );
    const row = res.rows[0];
    return {
      ...row,
      createdAt: toIso(row.createdAt) ?? '',
      updatedAt: toIso(row.updatedAt) ?? '',
    };
  }

  async updateSupplier(
    orgId: string,
    id: string,
    dto: UpdateSupplierDto,
  ): Promise<Supplier> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      params.push(dto.name.trim());
    }
    if (dto.supplierType !== undefined) {
      fields.push(`supplier_type = $${idx++}`);
      params.push(dto.supplierType);
    }
    if (dto.phone !== undefined) {
      fields.push(`phone = $${idx++}`);
      params.push(dto.phone?.trim() || null);
    }
    if (dto.email !== undefined) {
      fields.push(`email = $${idx++}`);
      params.push(dto.email?.trim().toLowerCase() || null);
    }
    if (dto.gstin !== undefined) {
      const gstin = dto.gstin?.trim().toUpperCase() || null;
      if (gstin && !isAcceptableTaxId(gstin)) {
        throw new BadRequestException(
          'Supplier GSTIN failed format/check-digit validation.',
        );
      }
      fields.push(`gstin = $${idx++}`);
      params.push(gstin);
    }
    if (dto.taxStateName !== undefined) {
      fields.push(`tax_state_name = $${idx++}`);
      params.push(dto.taxStateName?.trim() || null);
    }
    if (dto.address !== undefined) {
      fields.push(`address = $${idx++}`);
      params.push(dto.address?.trim() || null);
    }
    if (dto.notes !== undefined) {
      fields.push(`notes = $${idx++}`);
      params.push(dto.notes?.trim() || null);
    }
    if (dto.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      params.push(dto.isActive);
    }
    fields.push('updated_at = CURRENT_TIMESTAMP');
    params.push(orgId, id);

    const res = await this.db.tenantQuery<Supplier>(
      orgId,
      `UPDATE public.suppliers SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND id = $${idx}
       RETURNING id, organization_id AS "organizationId", business_id AS "businessId",
                 name, supplier_type AS "supplierType", phone, email, gstin,
                 tax_state_name AS "taxStateName", address, notes,
                 is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt";`,
      params,
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Supplier '${id}' not found.`);
    }
    return {
      ...res.rows[0],
      createdAt: toIso(res.rows[0].createdAt) ?? '',
      updatedAt: toIso(res.rows[0].updatedAt) ?? '',
    };
  }

  // --- OSPOS-01: Batch Stock Receivings ---
  async listReceivings(
    orgId: string,
    businessId: string,
  ): Promise<StockReceiving[]> {
    const res = await this.db.tenantQuery<StockReceiving>(
      orgId,
      `SELECT r.id, r.organization_id AS "organizationId", r.business_id AS "businessId",
              r.supplier_id AS "supplierId", s.name AS "supplierName",
              r.receiving_number AS "receivingNumber",
              r.reference_number AS "referenceNumber",
              r.received_date AS "receivedDate",
              r.payment_method AS "paymentMethod",
              r.total_paise AS "totalPaise",
              r.finance_transaction_id AS "financeTransactionId",
              r.notes, r.created_by AS "createdBy", r.created_at AS "createdAt"
       FROM public.stock_receivings r
       LEFT JOIN public.suppliers s ON s.id = r.supplier_id
       WHERE r.organization_id = $1 AND r.business_id = $2
       ORDER BY r.received_date DESC, r.created_at DESC
       LIMIT 100;`,
      [orgId, businessId],
    );
    return res.rows.map((r) => ({
      ...r,
      totalPaise: Number(r.totalPaise),
      createdAt: toIso(r.createdAt) ?? '',
    }));
  }

  async createStockReceiving(
    orgId: string,
    businessId: string,
    dto: CreateStockReceivingDto,
    actorId?: string,
  ): Promise<StockReceiving> {
    const receivingId = `rcv-${crypto.randomUUID().slice(0, 12)}`;
    const receivedDate = dto.receivedDate ?? getTodayKolkata();
    const receivingNumber = `RCV-${receivedDate.replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    await this.db.tenantTransaction(orgId, async (client) => {
      let supplierName: string | null = null;
      if (dto.supplierId) {
        const sRes = await client.query<{ name: string }>(
          `SELECT name FROM public.suppliers WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
          [orgId, dto.supplierId],
        );
        if (!sRes.rows[0]) {
          throw new NotFoundException(
            `Supplier '${dto.supplierId}' not found.`,
          );
        }
        supplierName = sRes.rows[0].name;
      }

      let totalPaise = 0;
      const prepared: Array<{
        productId: string;
        quantityPacks: number;
        packMultiplier: number;
        baseUnitsAdded: number;
        unitCostPaise: number;
        lineTotalPaise: number;
        newStock: number;
      }> = [];

      const runningStock = new Map<string, number>();
      for (const item of dto.items) {
        const pRes = await client.query<{ id: string; current_stock: number }>(
          `SELECT id, current_stock FROM public.products
           WHERE organization_id = $1 AND business_id = $2 AND id = $3 AND is_active = TRUE
           FOR UPDATE;`,
          [orgId, businessId, item.productId],
        );
        const prod = pRes.rows[0];
        if (!prod) {
          throw new NotFoundException(
            `Product '${item.productId}' not found in this business.`,
          );
        }
        const mult = item.packMultiplier ?? 1;
        const baseUnits = item.quantityPacks * mult;
        const lineTotal = item.quantityPacks * item.unitCostPaise;
        totalPaise += lineTotal;
        // Cumulative per product: duplicate lines for one product must not
        // each compute newStock from the same pre-receiving snapshot.
        const baseStock =
          runningStock.get(item.productId) ?? Number(prod.current_stock);
        const newStock = baseStock + baseUnits;
        runningStock.set(item.productId, newStock);
        prepared.push({
          productId: item.productId,
          quantityPacks: item.quantityPacks,
          packMultiplier: mult,
          baseUnitsAdded: baseUnits,
          unitCostPaise: item.unitCostPaise,
          lineTotalPaise: lineTotal,
          newStock,
        });
      }

      let financeTransactionId: string | null = null;
      if (dto.financeAccountId && totalPaise > 0) {
        const accRes = await client.query<{ id: string }>(
          `SELECT id FROM public.finance_accounts
           WHERE organization_id = $1 AND id = $2 AND status = 'active' LIMIT 1;`,
          [orgId, dto.financeAccountId],
        );
        if (!accRes.rows[0]) {
          throw new BadRequestException(
            'Selected finance account is invalid or archived.',
          );
        }
        await client.query(
          `INSERT INTO public.finance_categories (id, organization_id, name, kind, is_system)
           VALUES ($1, $2, 'Supplies & Inventory', 'expense', TRUE)
           ON CONFLICT (organization_id, kind, name) DO NOTHING;`,
          [`fcat-${crypto.randomUUID().slice(0, 12)}`, orgId],
        );
        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM public.finance_categories
           WHERE organization_id = $1 AND kind = 'expense' AND name = 'Supplies & Inventory' LIMIT 1;`,
          [orgId],
        );
        financeTransactionId = `fin-${crypto.randomUUID().slice(0, 12)}`;
        const txNum = `FIN-${receivedDate.replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const finMethod =
          dto.paymentMethod && dto.paymentMethod !== 'CREDIT'
            ? dto.paymentMethod
            : 'UPI';
        await client.query(
          `INSERT INTO public.finance_transactions (
             id, organization_id, transaction_number, transaction_date, transaction_type,
             account_id, category_id, amount_paise, payment_method, counterparty,
             reference_number, business_id, source_type, source_id, status, recorded_by, notes
           ) VALUES ($1,$2,$3,$4,'expense',$5,$6,$7,$8,$9,$10,$11,'stock_receiving',$12,'posted',$13,$14);`,
          [
            financeTransactionId,
            orgId,
            txNum,
            receivedDate,
            dto.financeAccountId,
            catRes.rows[0]?.id,
            totalPaise,
            finMethod,
            supplierName ?? 'Supplier Delivery',
            dto.referenceNumber?.trim() || receivingNumber,
            businessId,
            receivingId,
            actorId ?? null,
            dto.notes?.trim() || `Batch receiving ${receivingNumber}`,
          ],
        );
      }

      await client.query(
        `INSERT INTO public.stock_receivings (
           id, organization_id, business_id, supplier_id, receiving_number,
           reference_number, received_date, payment_method, total_paise,
           finance_transaction_id, notes, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12);`,
        [
          receivingId,
          orgId,
          businessId,
          dto.supplierId ?? null,
          receivingNumber,
          dto.referenceNumber?.trim() || null,
          receivedDate,
          dto.paymentMethod ?? null,
          totalPaise,
          financeTransactionId,
          dto.notes?.trim() || null,
          actorId ?? null,
        ],
      );

      for (const line of prepared) {
        await client.query(
          `INSERT INTO public.stock_receiving_items (
             id, organization_id, receiving_id, product_id,
             quantity_packs, pack_multiplier, base_units_added,
             unit_cost_paise, line_total_paise
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9);`,
          [
            `rcvi-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            receivingId,
            line.productId,
            line.quantityPacks,
            line.packMultiplier,
            line.baseUnitsAdded,
            line.unitCostPaise,
            line.lineTotalPaise,
          ],
        );

        const costPerBaseUnit =
          line.packMultiplier > 0
            ? Math.round(line.unitCostPaise / line.packMultiplier)
            : line.unitCostPaise;

        if (dto.updateProductCost) {
          await client.query(
            `UPDATE public.products
             SET current_stock = $1, cost_price_paise = $2, updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $3 AND id = $4;`,
            [line.newStock, costPerBaseUnit, orgId, line.productId],
          );
        } else {
          await client.query(
            `UPDATE public.products
             SET current_stock = $1, updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $2 AND id = $3;`,
            [line.newStock, orgId, line.productId],
          );
        }

        await client.query(
          `INSERT INTO public.inventory_transactions (
             id, business_id, product_id, type, quantity, balance_after,
             reference_id, supplier_name, unit_cost_paise, reason_code, notes, created_by
           ) VALUES ($1,$2,$3,'STOCK_IN',$4,$5,$6,$7,$8,'receiving',$9,$10);`,
          [
            `tx-${crypto.randomUUID().slice(0, 12)}`,
            businessId,
            line.productId,
            line.baseUnitsAdded,
            line.newStock,
            receivingId,
            supplierName,
            costPerBaseUnit,
            `Receiving ${receivingNumber}`,
            actorId ?? null,
          ],
        );
      }

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.stock_receiving.created',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'stock_receiving',
        resourceId: receivingId,
        metadata: {
          businessId,
          receivingNumber,
          itemCount: prepared.length,
          totalPaise,
        },
      });
    });

    const itemsRes = await this.db.tenantQuery<StockReceivingItem>(
      orgId,
      `SELECT ri.id, ri.receiving_id AS "receivingId", ri.product_id AS "productId",
              p.name AS "productName", ri.quantity_packs AS "quantityPacks",
              ri.pack_multiplier AS "packMultiplier",
              ri.base_units_added AS "baseUnitsAdded",
              ri.unit_cost_paise AS "unitCostPaise",
              ri.line_total_paise AS "lineTotalPaise"
       FROM public.stock_receiving_items ri
       JOIN public.products p ON p.id = ri.product_id
       WHERE ri.receiving_id = $1;`,
      [receivingId],
    );
    const list = await this.listReceivings(orgId, businessId);
    const head = list.find((r) => r.id === receivingId);
    return {
      ...head!,
      items: itemsRes.rows.map((i) => ({
        ...i,
        unitCostPaise: Number(i.unitCostPaise),
        lineTotalPaise: Number(i.lineTotalPaise),
      })),
    };
  }

  // --- POSNIC-05: Product Barcode Aliases ---
  async listProductBarcodes(
    orgId: string,
    businessId: string,
    productId: string,
  ): Promise<ProductBarcodeAlias[]> {
    const res = await this.db.tenantQuery<ProductBarcodeAlias>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              product_id AS "productId", barcode, pack_multiplier AS "packMultiplier",
              label, is_primary AS "isPrimary", created_at AS "createdAt"
       FROM public.product_barcodes
       WHERE organization_id = $1 AND business_id = $2 AND product_id = $3
       ORDER BY is_primary DESC, created_at ASC;`,
      [orgId, businessId, productId],
    );
    return res.rows.map((r) => ({ ...r, createdAt: toIso(r.createdAt) ?? '' }));
  }

  async addProductBarcode(
    orgId: string,
    businessId: string,
    productId: string,
    dto: AddProductBarcodeDto,
  ): Promise<ProductBarcodeAlias> {
    const prodRes = await this.db.tenantQuery<{ id: string }>(
      orgId,
      `SELECT id FROM public.products
       WHERE organization_id = $1 AND business_id = $2 AND id = $3 LIMIT 1;`,
      [orgId, businessId, productId],
    );
    if (!prodRes.rows[0]) {
      throw new NotFoundException(
        `Product '${productId}' not found in this business.`,
      );
    }
    const id = `pbc-${crypto.randomUUID().slice(0, 12)}`;
    try {
      const res = await this.db.tenantQuery<ProductBarcodeAlias>(
        orgId,
        `INSERT INTO public.product_barcodes (
           id, organization_id, business_id, product_id, barcode,
           pack_multiplier, label, is_primary
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, organization_id AS "organizationId", business_id AS "businessId",
                   product_id AS "productId", barcode, pack_multiplier AS "packMultiplier",
                   label, is_primary AS "isPrimary", created_at AS "createdAt";`,
        [
          id,
          orgId,
          businessId,
          productId,
          dto.barcode.trim(),
          dto.packMultiplier ?? 1,
          dto.label?.trim() || null,
          Boolean(dto.isPrimary),
        ],
      );
      return {
        ...res.rows[0],
        createdAt: toIso(res.rows[0].createdAt) ?? '',
      };
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === '23505') {
        throw new ConflictException(
          `Barcode '${dto.barcode.trim()}' is already assigned in this business.`,
        );
      }
      throw err;
    }
  }

  async deleteProductBarcode(
    orgId: string,
    businessId: string,
    barcodeId: string,
  ): Promise<{ deleted: boolean }> {
    const res = await this.db.tenantQuery(
      orgId,
      `DELETE FROM public.product_barcodes
       WHERE organization_id = $1 AND business_id = $2 AND id = $3;`,
      [orgId, businessId, barcodeId],
    );
    return { deleted: (res.rowCount ?? 0) > 0 };
  }

  // --- POSNIC-04: Cycle-Count Stock Audits ---
  async listAuditSessions(
    orgId: string,
    businessId: string,
  ): Promise<InventoryAuditSession[]> {
    const res = await this.db.tenantQuery<InventoryAuditSession>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              audit_number AS "auditNumber", status, notes,
              total_variance_units AS "totalVarianceUnits",
              total_cost_impact_paise AS "totalCostImpactPaise",
              created_by AS "createdBy", confirmed_by AS "confirmedBy",
              created_at AS "createdAt", confirmed_at AS "confirmedAt",
              cancelled_at AS "cancelledAt"
       FROM public.inventory_audit_sessions
       WHERE organization_id = $1 AND business_id = $2
       ORDER BY created_at DESC LIMIT 50;`,
      [orgId, businessId],
    );
    return res.rows.map((r) => ({
      ...r,
      totalCostImpactPaise: Number(r.totalCostImpactPaise),
      createdAt: toIso(r.createdAt) ?? '',
      confirmedAt: toIso(r.confirmedAt),
      cancelledAt: toIso(r.cancelledAt),
    }));
  }

  async getAuditSession(
    orgId: string,
    businessId: string,
    sessionId: string,
  ): Promise<InventoryAuditSession> {
    const sRes = await this.db.tenantQuery<InventoryAuditSession>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              audit_number AS "auditNumber", status, notes,
              total_variance_units AS "totalVarianceUnits",
              total_cost_impact_paise AS "totalCostImpactPaise",
              created_by AS "createdBy", confirmed_by AS "confirmedBy",
              created_at AS "createdAt", confirmed_at AS "confirmedAt",
              cancelled_at AS "cancelledAt"
       FROM public.inventory_audit_sessions
       WHERE organization_id = $1 AND business_id = $2 AND id = $3 LIMIT 1;`,
      [orgId, businessId, sessionId],
    );
    const session = sRes.rows[0];
    if (!session) {
      throw new NotFoundException(`Audit session '${sessionId}' not found.`);
    }
    const lRes = await this.db.tenantQuery<InventoryAuditLine>(
      orgId,
      `SELECT l.id, l.session_id AS "sessionId", l.product_id AS "productId",
              p.name AS "productName", p.sku,
              l.expected_stock AS "expectedStock",
              l.counted_stock AS "countedStock",
              l.variance, l.unit_cost_paise AS "unitCostPaise",
              l.cost_impact_paise AS "costImpactPaise"
       FROM public.inventory_audit_lines l
       JOIN public.products p ON p.id = l.product_id
       WHERE l.session_id = $1
       ORDER BY LOWER(p.name) ASC;`,
      [sessionId],
    );
    return {
      ...session,
      totalCostImpactPaise: Number(session.totalCostImpactPaise),
      createdAt: toIso(session.createdAt) ?? '',
      confirmedAt: toIso(session.confirmedAt),
      cancelledAt: toIso(session.cancelledAt),
      lines: lRes.rows.map((l) => ({
        ...l,
        unitCostPaise: Number(l.unitCostPaise),
        costImpactPaise: Number(l.costImpactPaise),
      })),
    };
  }

  async createAuditSession(
    orgId: string,
    businessId: string,
    dto: CreateAuditSessionDto,
    actorId?: string,
  ): Promise<InventoryAuditSession> {
    const id = `aud-${crypto.randomUUID().slice(0, 12)}`;
    const num = `CNT-${getTodayKolkata().replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    await this.db.tenantTransaction(orgId, async (client) => {
      await client.query(
        `INSERT INTO public.inventory_audit_sessions (
           id, organization_id, business_id, audit_number, status, notes, created_by
         ) VALUES ($1,$2,$3,$4,'draft',$5,$6);`,
        [
          id,
          orgId,
          businessId,
          num,
          dto.notes?.trim() || null,
          actorId ?? null,
        ],
      );

      const prodSql = dto.productIds?.length
        ? `SELECT id, current_stock, cost_price_paise FROM public.products
           WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE AND id = ANY($3::varchar[]);`
        : `SELECT id, current_stock, cost_price_paise FROM public.products
           WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE;`;
      const prodParams = dto.productIds?.length
        ? [orgId, businessId, dto.productIds]
        : [orgId, businessId];
      const products = await client.query<{
        id: string;
        current_stock: number;
        cost_price_paise: number;
      }>(prodSql, prodParams);

      for (const p of products.rows) {
        const expected = Number(p.current_stock);
        await client.query(
          `INSERT INTO public.inventory_audit_lines (
             id, organization_id, session_id, product_id,
             expected_stock, counted_stock, variance, unit_cost_paise, cost_impact_paise
           ) VALUES ($1,$2,$3,$4,$5,$5,0,$6,0);`,
          [
            `aul-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            id,
            p.id,
            expected,
            Number(p.cost_price_paise ?? 0),
          ],
        );
      }
    });

    return this.getAuditSession(orgId, businessId, id);
  }

  async upsertAuditCounts(
    orgId: string,
    businessId: string,
    sessionId: string,
    dto: UpsertAuditCountsDto,
  ): Promise<InventoryAuditSession> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const sRes = await client.query<{ status: string }>(
        `SELECT status FROM public.inventory_audit_sessions
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE;`,
        [orgId, businessId, sessionId],
      );
      if (!sRes.rows[0]) {
        throw new NotFoundException(`Audit session '${sessionId}' not found.`);
      }
      if (sRes.rows[0].status !== 'draft') {
        throw new ConflictException(
          'Only draft audit sessions can be updated.',
        );
      }

      const unknownProductIds: string[] = [];
      for (const line of dto.lines) {
        const lRes = await client.query<{
          id: string;
          expected_stock: number;
          unit_cost_paise: string | number;
        }>(
          `SELECT id, expected_stock, unit_cost_paise
           FROM public.inventory_audit_lines
           WHERE session_id = $1 AND product_id = $2 LIMIT 1;`,
          [sessionId, line.productId],
        );
        const existing = lRes.rows[0];
        if (!existing) {
          unknownProductIds.push(line.productId);
          continue;
        }
        const variance = line.countedStock - Number(existing.expected_stock);
        const costImpact = variance * Number(existing.unit_cost_paise);
        await client.query(
          `UPDATE public.inventory_audit_lines
           SET counted_stock = $1, variance = $2, cost_impact_paise = $3
           WHERE id = $4;`,
          [line.countedStock, variance, costImpact, existing.id],
        );
      }
      if (unknownProductIds.length > 0) {
        throw new BadRequestException(
          `Product(s) not in this audit session: ${unknownProductIds.join(', ')}`,
        );
      }

      await client.query(
        `UPDATE public.inventory_audit_sessions
         SET total_variance_units = COALESCE((SELECT SUM(variance) FROM public.inventory_audit_lines WHERE session_id = $1), 0),
             total_cost_impact_paise = COALESCE((SELECT SUM(cost_impact_paise) FROM public.inventory_audit_lines WHERE session_id = $1), 0)
         WHERE id = $1;`,
        [sessionId],
      );
    });
    return this.getAuditSession(orgId, businessId, sessionId);
  }

  async confirmAuditSession(
    orgId: string,
    businessId: string,
    sessionId: string,
    actorId?: string,
  ): Promise<InventoryAuditSession> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const sRes = await client.query<{ status: string; audit_number: string }>(
        `SELECT status, audit_number FROM public.inventory_audit_sessions
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE;`,
        [orgId, businessId, sessionId],
      );
      const session = sRes.rows[0];
      if (!session) {
        throw new NotFoundException(`Audit session '${sessionId}' not found.`);
      }
      if (session.status !== 'draft') {
        throw new ConflictException(
          `Audit session is already ${session.status}.`,
        );
      }

      const lines = await client.query<{
        product_id: string;
        counted_stock: number;
        variance: number;
        unit_cost_paise: string | number;
      }>(
        `SELECT product_id, counted_stock, variance, unit_cost_paise
         FROM public.inventory_audit_lines
         WHERE session_id = $1 AND variance != 0;`,
        [sessionId],
      );

      for (const l of lines.rows) {
        await client.query(
          `UPDATE public.products
           SET current_stock = $1, updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND business_id = $3 AND id = $4;`,
          [l.counted_stock, orgId, businessId, l.product_id],
        );
        await client.query(
          `INSERT INTO public.inventory_transactions (
             id, business_id, product_id, type, quantity, balance_after,
             reference_id, unit_cost_paise, reason_code, notes, created_by
           ) VALUES ($1,$2,$3,'ADJUSTMENT',$4,$5,$6,$7,'count_variance',$8,$9);`,
          [
            `tx-${crypto.randomUUID().slice(0, 12)}`,
            businessId,
            l.product_id,
            l.variance,
            l.counted_stock,
            sessionId,
            Number(l.unit_cost_paise),
            `Cycle count ${session.audit_number}`,
            actorId ?? null,
          ],
        );
      }

      await client.query(
        `UPDATE public.inventory_audit_sessions
         SET status = 'completed', confirmed_by = $1, confirmed_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [actorId ?? null, sessionId],
      );

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.inventory_audit.confirmed',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'inventory_audit_session',
        resourceId: sessionId,
        metadata: { businessId, adjustedProducts: lines.rows.length },
      });
    });

    return this.getAuditSession(orgId, businessId, sessionId);
  }

  // --- OSPOS-07: Product Combo / BOM ---
  async getProductBom(
    orgId: string,
    businessId: string,
    productId: string,
  ): Promise<ProductBomItem[]> {
    const res = await this.db.tenantQuery<ProductBomItem>(
      orgId,
      `SELECT b.id, b.parent_product_id AS "parentProductId",
              b.component_product_id AS "componentProductId",
              p.name AS "componentName", p.current_stock AS "componentStock",
              b.component_quantity AS "componentQuantity"
       FROM public.product_bom_items b
       JOIN public.products p ON p.id = b.component_product_id
       WHERE b.organization_id = $1 AND b.business_id = $2 AND b.parent_product_id = $3
       ORDER BY LOWER(p.name) ASC;`,
      [orgId, businessId, productId],
    );
    return res.rows;
  }

  async setProductBom(
    orgId: string,
    businessId: string,
    parentProductId: string,
    dto: SetProductBomDto,
  ): Promise<ProductBomItem[]> {
    for (const item of dto.items) {
      if (item.componentProductId === parentProductId) {
        throw new BadRequestException(
          'A combo product cannot reference itself.',
        );
      }
    }
    const componentIds = dto.items.map((i) => i.componentProductId);
    if (new Set(componentIds).size !== componentIds.length) {
      throw new BadRequestException('Duplicate BOM component in items.');
    }
    await this.db.tenantTransaction(orgId, async (client) => {
      const parentRes = await client.query<{ id: string }>(
        `SELECT id FROM public.products
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 LIMIT 1;`,
        [orgId, businessId, parentProductId],
      );
      if (!parentRes.rows[0]) {
        throw new NotFoundException(
          `Parent product '${parentProductId}' not found in this business.`,
        );
      }
      if (componentIds.length > 0) {
        const compRes = await client.query<{ id: string }>(
          `SELECT id FROM public.products
           WHERE organization_id = $1 AND business_id = $2 AND id = ANY($3::varchar[]);`,
          [orgId, businessId, componentIds],
        );
        const found = new Set(compRes.rows.map((r) => r.id));
        const missing = componentIds.filter((id) => !found.has(id));
        if (missing.length > 0) {
          throw new BadRequestException(
            `BOM component product(s) not found in this business: ${missing.join(', ')}`,
          );
        }
      }
      await client.query(
        `DELETE FROM public.product_bom_items
         WHERE organization_id = $1 AND business_id = $2 AND parent_product_id = $3;`,
        [orgId, businessId, parentProductId],
      );
      for (const item of dto.items) {
        await client.query(
          `INSERT INTO public.product_bom_items (
             id, organization_id, business_id, parent_product_id,
             component_product_id, component_quantity
           ) VALUES ($1,$2,$3,$4,$5,$6);`,
          [
            `bom-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            businessId,
            parentProductId,
            item.componentProductId,
            item.componentQuantity,
          ],
        );
      }
    });
    return this.getProductBom(orgId, businessId, parentProductId);
  }

  // --- OSPOS-08: Inter-Business Stock Transfer ---
  async transferStock(
    orgId: string,
    dto: TransferStockDto,
    actorId?: string,
  ): Promise<{
    transferRef: string;
    sourceBalanceAfter: number;
    targetProductId: string;
    targetBalanceAfter: number;
  }> {
    if (dto.sourceBusinessId === dto.targetBusinessId) {
      throw new BadRequestException(
        'Source and target businesses must differ.',
      );
    }
    const transferRef = `TRF-${getTodayKolkata().replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    return this.db.tenantTransaction(orgId, async (client) => {
      const srcRes = await client.query<{
        id: string;
        sku: string;
        barcode: string | null;
        name: string;
        category: string;
        cost_price_paise: number;
        selling_price_paise: number;
        mrp_paise: number | null;
        gst_rate_bps: number;
        tax_inclusive: boolean;
        hsn_sac_code: string | null;
        unit: string;
        current_stock: number;
      }>(
        `SELECT id, sku, barcode, name, category, cost_price_paise, selling_price_paise,
                mrp_paise, gst_rate_bps, tax_inclusive, hsn_sac_code, unit, current_stock
         FROM public.products
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 AND is_active = TRUE
         FOR UPDATE;`,
        [orgId, dto.sourceBusinessId, dto.sourceProductId],
      );
      const src = srcRes.rows[0];
      if (!src) {
        throw new NotFoundException('Source product not found.');
      }
      const srcStock = Number(src.current_stock);
      if (srcStock < dto.quantity) {
        throw new ConflictException(
          `Insufficient stock at source (${srcStock} available, ${dto.quantity} requested).`,
        );
      }

      let tgtRow: { id: string; current_stock: number } | undefined;
      if (dto.targetProductId) {
        const tRes = await client.query<{ id: string; current_stock: number }>(
          `SELECT id, current_stock FROM public.products
           WHERE organization_id = $1 AND business_id = $2 AND id = $3 AND is_active = TRUE
           FOR UPDATE;`,
          [orgId, dto.targetBusinessId, dto.targetProductId],
        );
        tgtRow = tRes.rows[0];
        if (!tgtRow) throw new NotFoundException('Target product not found.');
      } else {
        const tRes = await client.query<{ id: string; current_stock: number }>(
          `SELECT id, current_stock FROM public.products
           WHERE organization_id = $1 AND business_id = $2 AND sku = $3 AND is_active = TRUE
           FOR UPDATE LIMIT 1;`,
          [orgId, dto.targetBusinessId, src.sku],
        );
        tgtRow = tRes.rows[0];
        if (!tgtRow) {
          const newProdId = `prod-${crypto.randomUUID().slice(0, 12)}`;
          await client.query(
            `INSERT INTO public.products (
               id, organization_id, business_id, name, sku, barcode, category,
               cost_price_paise, selling_price_paise, mrp_paise,
               gst_rate_bps, tax_inclusive, hsn_sac_code, unit, current_stock, low_stock_threshold, is_active
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0,5,TRUE);`,
            [
              newProdId,
              orgId,
              dto.targetBusinessId,
              src.name,
              src.sku,
              src.barcode,
              src.category,
              src.cost_price_paise,
              src.selling_price_paise,
              src.mrp_paise,
              src.gst_rate_bps,
              src.tax_inclusive,
              src.hsn_sac_code,
              src.unit,
            ],
          );
          tgtRow = { id: newProdId, current_stock: 0 };
        }
      }

      const nextSrc = srcStock - dto.quantity;
      const nextTgt = Number(tgtRow.current_stock) + dto.quantity;

      await client.query(
        `UPDATE public.products SET current_stock = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
        [nextSrc, src.id],
      );
      await client.query(
        `UPDATE public.products SET current_stock = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
        [nextTgt, tgtRow.id],
      );

      await client.query(
        `INSERT INTO public.inventory_transactions (
           id, business_id, product_id, type, quantity, balance_after,
           reference_id, reason_code, notes, created_by
         ) VALUES ($1,$2,$3,'STOCK_OUT',$4,$5,$6,'transfer',$7,$8);`,
        [
          `tx-${crypto.randomUUID().slice(0, 12)}`,
          dto.sourceBusinessId,
          src.id,
          -dto.quantity,
          nextSrc,
          transferRef,
          dto.notes?.trim() || `Transfer out to ${dto.targetBusinessId}`,
          actorId ?? null,
        ],
      );
      await client.query(
        `INSERT INTO public.inventory_transactions (
           id, business_id, product_id, type, quantity, balance_after,
           reference_id, reason_code, notes, created_by
         ) VALUES ($1,$2,$3,'STOCK_IN',$4,$5,$6,'transfer',$7,$8);`,
        [
          `tx-${crypto.randomUUID().slice(0, 12)}`,
          dto.targetBusinessId,
          tgtRow.id,
          dto.quantity,
          nextTgt,
          transferRef,
          dto.notes?.trim() || `Transfer in from ${dto.sourceBusinessId}`,
          actorId ?? null,
        ],
      );

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.stock_transfer.completed',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'stock_transfer',
        resourceId: transferRef,
        metadata: {
          sourceBusinessId: dto.sourceBusinessId,
          targetBusinessId: dto.targetBusinessId,
          quantity: dto.quantity,
        },
      });

      return {
        transferRef,
        sourceBalanceAfter: nextSrc,
        targetProductId: tgtRow.id,
        targetBalanceAfter: nextTgt,
      };
    });
  }

  // --- OSPOS-10: Weighted Barcode Rule ---
  async getWeightedBarcodeRule(
    orgId: string,
    businessId: string,
  ): Promise<WeightedBarcodeRule> {
    const res = await this.db.tenantQuery<WeightedBarcodeRule>(
      orgId,
      `SELECT organization_id AS "organizationId", business_id AS "businessId",
              enabled, prefix, mode,
              item_code_digits AS "itemCodeDigits",
              value_digits AS "valueDigits"
       FROM public.business_weighted_barcode_rules
       WHERE organization_id = $1 AND business_id = $2 LIMIT 1;`,
      [orgId, businessId],
    );
    return (
      res.rows[0] ?? {
        organizationId: orgId,
        businessId,
        enabled: false,
        prefix: '21',
        mode: 'weight_grams',
        itemCodeDigits: 5,
        valueDigits: 5,
      }
    );
  }

  async upsertWeightedBarcodeRule(
    orgId: string,
    businessId: string,
    dto: UpsertWeightedBarcodeRuleDto,
  ): Promise<WeightedBarcodeRule> {
    await this.db.tenantQuery(
      orgId,
      `INSERT INTO public.business_weighted_barcode_rules (
         organization_id, business_id, enabled, prefix, mode,
         item_code_digits, value_digits, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,CURRENT_TIMESTAMP)
       ON CONFLICT (organization_id, business_id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         prefix = EXCLUDED.prefix,
         mode = EXCLUDED.mode,
         item_code_digits = EXCLUDED.item_code_digits,
         value_digits = EXCLUDED.value_digits,
         updated_at = CURRENT_TIMESTAMP;`,
      [
        orgId,
        businessId,
        dto.enabled,
        dto.prefix,
        dto.mode,
        dto.itemCodeDigits,
        dto.valueDigits,
      ],
    );
    return this.getWeightedBarcodeRule(orgId, businessId);
  }
}
