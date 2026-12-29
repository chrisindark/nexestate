import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type pg from 'pg';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { runSequentially } from '../common/async.util.js';
import {
  daysInMonth,
  formatYmd,
  getTodayKolkata,
  parseYmd,
  toYmdString,
} from '../common/date.util.js';
import type {
  FinanceAccount,
  FinanceAccountType,
  FinanceAllocationSummary,
  FinanceCategory,
  FinanceCategoryKind,
  FinanceCategorySummary,
  FinanceDomain,
  FinanceReconciliationReport,
  FinanceSourceType,
  FinanceSummary,
  FinanceTransaction,
  FinanceTransactionType,
  RentPaymentMethod,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { CreateFinanceAccountDto } from './dto/create-account.dto.js';
import { CreateFinanceCategoryDto } from './dto/create-category.dto.js';
import { CreateFinanceTransactionDto } from './dto/create-transaction.dto.js';
import { CorrectFinanceTransactionDto } from './dto/correct-transaction.dto.js';
import { ReconcileSourceDto } from './dto/reconcile-source.dto.js';
import { RefundFinanceTransactionDto } from './dto/refund-transaction.dto.js';
import { ReverseFinanceTransactionDto } from './dto/reverse-transaction.dto.js';
import {
  buildFinanceTransactionsCsv,
  computeCashFlowTotals,
} from './finance-calculator.util.js';

const DEFAULT_ACCOUNTS: Array<{ name: string; type: FinanceAccountType }> = [
  { name: 'Cash Drawer', type: 'cash' },
  { name: 'Primary Bank Account', type: 'bank' },
  { name: 'UPI Business Account', type: 'upi' },
];

const DEFAULT_CATEGORIES: Array<{ name: string; kind: FinanceCategoryKind }> = [
  { name: 'Rent Collections', kind: 'income' },
  { name: 'Retail & Cafe Sales', kind: 'income' },
  { name: 'Lodge & Guesthouse', kind: 'income' },
  { name: 'Dormitory Collections', kind: 'income' },
  { name: 'Other Income', kind: 'income' },
  { name: 'Property Maintenance', kind: 'expense' },
  { name: 'Utilities & Electricity', kind: 'expense' },
  { name: 'Staff & Operations', kind: 'expense' },
  { name: 'Supplies & Inventory', kind: 'expense' },
  { name: 'Taxes & Compliance', kind: 'expense' },
  { name: 'Other Expense', kind: 'expense' },
];

@Injectable()
export class FinanceService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private defaultDateRange(): {
    fromDate: string;
    toDate: string;
    asOfDate: string;
  } {
    const asOfDate = getTodayKolkata();
    const parts = parseYmd(asOfDate);
    return {
      fromDate: formatYmd(parts.year, parts.month, 1),
      toDate: formatYmd(
        parts.year,
        parts.month,
        daysInMonth(parts.year, parts.month),
      ),
      asOfDate,
    };
  }

  private resolveDateRange(
    fromDate?: string,
    toDate?: string,
  ): {
    fromDate: string;
    toDate: string;
    asOfDate: string;
  } {
    const defaults = this.defaultDateRange();
    const from = fromDate?.trim() || defaults.fromDate;
    const to = toDate?.trim() || defaults.toDate;
    parseYmd(from);
    parseYmd(to);
    if (to < from) {
      throw new BadRequestException('toDate cannot be earlier than fromDate.');
    }
    return { fromDate: from, toDate: to, asOfDate: defaults.asOfDate };
  }

  private async ensureDefaultsInTx(
    client: pg.PoolClient,
    orgId: string,
  ): Promise<void> {
    for (const acc of DEFAULT_ACCOUNTS) {
      await client.query(
        `INSERT INTO finance_accounts (id, organization_id, name, account_type, opening_balance_paise)
         VALUES ($1, $2, $3, $4, 0)
         ON CONFLICT (organization_id, name) DO NOTHING;`,
        [`facc-${crypto.randomUUID().slice(0, 12)}`, orgId, acc.name, acc.type],
      );
    }

    for (const cat of DEFAULT_CATEGORIES) {
      await client.query(
        `INSERT INTO finance_categories (id, organization_id, name, kind, is_system)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (organization_id, kind, name) DO NOTHING;`,
        [`fcat-${crypto.randomUUID().slice(0, 12)}`, orgId, cat.name, cat.kind],
      );
    }
  }

  private async ensureDefaults(orgId: string): Promise<void> {
    await this.db.tenantTransaction(orgId, async (client) => {
      await this.ensureDefaultsInTx(client, orgId);
    });
  }

  private makeTxNumber(txDate: string, seq: number): string {
    const ym = txDate.slice(0, 7).replace('-', '');
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `FIN-${ym}-${String(seq).padStart(4, '0')}-${suffix}`;
  }

  private asOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private asOptionalTimestamp(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    return typeof value === 'string' ? value : null;
  }

  private mapAccountRow(row: Record<string, unknown>): FinanceAccount {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      name: String(row.name),
      accountType: row.accountType as FinanceAccountType,
      openingBalancePaise: Number(row.openingBalancePaise ?? 0),
      currentBalancePaise: Number(row.currentBalancePaise ?? 0),
      status: row.status as FinanceAccount['status'],
      notes: (row.notes as string | null) ?? null,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapCategoryRow(row: Record<string, unknown>): FinanceCategory {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      name: String(row.name),
      kind: row.kind as FinanceCategoryKind,
      isSystem: Boolean(row.isSystem),
      status: row.status as FinanceCategory['status'],
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapTransactionRow(row: Record<string, unknown>): FinanceTransaction {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      transactionNumber: String(row.transactionNumber),
      transactionDate: toYmdString(row.transactionDate as string | Date) ?? '',
      transactionType: row.transactionType as FinanceTransactionType,
      accountId: String(row.accountId),
      accountName: this.asOptionalString(row.accountName),
      transferAccountId: (row.transferAccountId as string | null) ?? null,
      transferAccountName: this.asOptionalString(row.transferAccountName),
      categoryId: (row.categoryId as string | null) ?? null,
      categoryName: this.asOptionalString(row.categoryName),
      categoryKind: (row.categoryKind as FinanceCategoryKind | null) ?? null,
      amountPaise: Number(row.amountPaise ?? 0),
      paymentMethod: row.paymentMethod as RentPaymentMethod,
      counterparty: (row.counterparty as string | null) ?? null,
      referenceNumber: (row.referenceNumber as string | null) ?? null,
      attachmentUrl: (row.attachmentUrl as string | null) ?? null,
      attachmentName: (row.attachmentName as string | null) ?? null,
      propertyId: (row.propertyId as string | null) ?? null,
      propertyName: this.asOptionalString(row.propertyName),
      businessId: (row.businessId as string | null) ?? null,
      businessName: this.asOptionalString(row.businessName),
      leaseId: (row.leaseId as string | null) ?? null,
      leaseNumber: this.asOptionalString(row.leaseNumber),
      sourceType: row.sourceType as FinanceSourceType,
      sourceId: (row.sourceId as string | null) ?? null,
      relatedTransactionId: (row.relatedTransactionId as string | null) ?? null,
      status: row.status as FinanceTransaction['status'],
      reversedAt: this.asOptionalTimestamp(row.reversedAt),
      reversalReason: (row.reversalReason as string | null) ?? null,
      reversedBy: (row.reversedBy as string | null) ?? null,
      recordedBy: (row.recordedBy as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      createdAt: String(row.createdAt),
    };
  }

  private async validateAllocationsInTx(
    client: pg.PoolClient,
    orgId: string,
    refs: {
      accountId: string;
      transferAccountId?: string | null;
      categoryId?: string | null;
      transactionType: FinanceTransactionType;
      propertyId?: string | null;
      businessId?: string | null;
      leaseId?: string | null;
    },
  ): Promise<void> {
    const accRes = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM finance_accounts WHERE organization_id = $1 AND id = $2;`,
      [orgId, refs.accountId],
    );
    if (accRes.rows.length === 0) {
      throw new NotFoundException(
        `Finance account '${refs.accountId}' not found.`,
      );
    }
    if (accRes.rows[0].status !== 'active') {
      throw new ConflictException('Selected financial account is archived.');
    }

    if (refs.transactionType === 'transfer') {
      if (!refs.transferAccountId) {
        throw new BadRequestException(
          'transferAccountId is required for transfers.',
        );
      }
      if (refs.transferAccountId === refs.accountId) {
        throw new BadRequestException(
          'Source and destination accounts must differ.',
        );
      }
      const destRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM finance_accounts WHERE organization_id = $1 AND id = $2;`,
        [orgId, refs.transferAccountId],
      );
      if (destRes.rows.length === 0) {
        throw new NotFoundException(
          `Destination account '${refs.transferAccountId}' not found.`,
        );
      }
      if (destRes.rows[0].status !== 'active') {
        throw new ConflictException('Destination account is archived.');
      }
    } else {
      if (!refs.categoryId) {
        throw new BadRequestException(
          `categoryId is required for ${refs.transactionType} transactions.`,
        );
      }
      const catRes = await client.query<{
        id: string;
        kind: FinanceCategoryKind;
      }>(
        `SELECT id, kind FROM finance_categories WHERE organization_id = $1 AND id = $2;`,
        [orgId, refs.categoryId],
      );
      if (catRes.rows.length === 0) {
        throw new NotFoundException(
          `Finance category '${refs.categoryId}' not found.`,
        );
      }
      const expectedKind: FinanceCategoryKind =
        refs.transactionType === 'expense' ? 'expense' : 'income';
      if (catRes.rows[0].kind !== expectedKind) {
        throw new BadRequestException(
          `Category kind '${catRes.rows[0].kind}' does not match ${refs.transactionType} transaction.`,
        );
      }
    }

    if (refs.propertyId) {
      const propRes = await client.query(
        `SELECT id FROM properties WHERE organization_id = $1 AND id = $2;`,
        [orgId, refs.propertyId],
      );
      if (propRes.rows.length === 0) {
        throw new NotFoundException(`Property '${refs.propertyId}' not found.`);
      }
    }

    if (refs.businessId) {
      const bizRes = await client.query(
        `SELECT id FROM businesses WHERE organization_id = $1 AND id = $2;`,
        [orgId, refs.businessId],
      );
      if (bizRes.rows.length === 0) {
        throw new NotFoundException(`Business '${refs.businessId}' not found.`);
      }
    }

    if (refs.leaseId) {
      const leaseRes = await client.query(
        `SELECT id FROM leases WHERE organization_id = $1 AND id = $2;`,
        [orgId, refs.leaseId],
      );
      if (leaseRes.rows.length === 0) {
        throw new NotFoundException(`Lease '${refs.leaseId}' not found.`);
      }
    }
  }

  async getAccounts(orgId: string): Promise<FinanceAccount[]> {
    await this.ensureDefaults(orgId);
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        fa.id,
        fa.organization_id AS "organizationId",
        fa.name,
        fa.account_type AS "accountType",
        fa.opening_balance_paise AS "openingBalancePaise",
        fa.status,
        fa.notes,
        fa.created_at AS "createdAt",
        fa.updated_at AS "updatedAt",
        (
          fa.opening_balance_paise
          + COALESCE((
              SELECT SUM(
                CASE
                  WHEN ft.transaction_type = 'income' AND ft.account_id = fa.id THEN ft.amount_paise
                  WHEN ft.transaction_type IN ('expense', 'refund') AND ft.account_id = fa.id THEN -ft.amount_paise
                  WHEN ft.transaction_type = 'transfer' AND ft.account_id = fa.id THEN -ft.amount_paise
                  WHEN ft.transaction_type = 'transfer' AND ft.transfer_account_id = fa.id THEN ft.amount_paise
                  ELSE 0
                END
              )
              FROM finance_transactions ft
              WHERE ft.organization_id = fa.organization_id
                AND ft.status = 'posted'
                AND (ft.account_id = fa.id OR ft.transfer_account_id = fa.id)
          ), 0)
        )::bigint AS "currentBalancePaise"
      FROM finance_accounts fa
      WHERE fa.organization_id = $1
      ORDER BY fa.created_at DESC, fa.name ASC;`,
      [orgId],
    );
    return res.rows.map((r) => this.mapAccountRow(r));
  }

  async createAccount(
    orgId: string,
    dto: CreateFinanceAccountDto,
  ): Promise<FinanceAccount> {
    await this.ensureDefaults(orgId);
    const id = `facc-${crypto.randomUUID().slice(0, 12)}`;
    try {
      await this.db.tenantQuery(
        orgId,
        `INSERT INTO finance_accounts (
          id, organization_id, name, account_type, opening_balance_paise, notes
        ) VALUES ($1, $2, $3, $4, $5, $6);`,
        [
          id,
          orgId,
          dto.name.trim(),
          dto.accountType,
          dto.openingBalancePaise ?? 0,
          dto.notes?.trim() || null,
        ],
      );
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException(
          `Account '${dto.name.trim()}' already exists.`,
        );
      }
      throw err;
    }
    const accounts = await this.getAccounts(orgId);
    const created = accounts.find((a) => a.id === id);
    if (!created) throw new NotFoundException('Created account not found.');
    return created;
  }

  async getCategories(
    orgId: string,
    kind?: FinanceCategoryKind,
  ): Promise<FinanceCategory[]> {
    await this.ensureDefaults(orgId);
    const where: string[] = ['organization_id = $1'];
    const params: unknown[] = [orgId];
    if (kind) {
      where.push('kind = $2');
      params.push(kind);
    }
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        id,
        organization_id AS "organizationId",
        name,
        kind,
        is_system AS "isSystem",
        status,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      FROM finance_categories
      WHERE ${where.join(' AND ')}
      ORDER BY kind ASC, is_system DESC, name ASC;`,
      params,
    );
    return res.rows.map((r) => this.mapCategoryRow(r));
  }

  async createCategory(
    orgId: string,
    dto: CreateFinanceCategoryDto,
  ): Promise<FinanceCategory> {
    await this.ensureDefaults(orgId);
    const id = `fcat-${crypto.randomUUID().slice(0, 12)}`;
    try {
      const res = await this.db.tenantQuery(
        orgId,
        `INSERT INTO finance_categories (id, organization_id, name, kind, is_system)
         VALUES ($1, $2, $3, $4, FALSE)
         RETURNING id, organization_id AS "organizationId", name, kind, is_system AS "isSystem",
                   status, created_at AS "createdAt", updated_at AS "updatedAt";`,
        [id, orgId, dto.name.trim(), dto.kind],
      );
      return this.mapCategoryRow(res.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException(
          `Category '${dto.name.trim()}' (${dto.kind}) already exists.`,
        );
      }
      throw err;
    }
  }

  async getTransactions(
    orgId: string,
    filters?: {
      fromDate?: string;
      toDate?: string;
      transactionType?: FinanceTransactionType;
      status?: 'posted' | 'reversed';
      accountId?: string;
      categoryId?: string;
      propertyId?: string;
      businessId?: string;
      leaseId?: string;
      domain?: FinanceDomain;
      scope?: {
        businessIds: 'all' | string[];
        propertyIds: 'all' | string[];
      };
    },
  ): Promise<FinanceTransaction[]> {
    await this.ensureDefaults(orgId);
    const where: string[] = ['ft.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.scope) {
      const { businessIds, propertyIds } = filters.scope;
      if (businessIds !== 'all' || propertyIds !== 'all') {
        const scopeParts: string[] = [];
        if (businessIds === 'all') {
          scopeParts.push('ft.business_id IS NOT NULL');
        } else if (businessIds.length > 0) {
          scopeParts.push(`ft.business_id = ANY($${idx++}::text[])`);
          params.push(businessIds);
        }
        if (propertyIds === 'all') {
          scopeParts.push('ft.property_id IS NOT NULL');
        } else if (propertyIds.length > 0) {
          scopeParts.push(`ft.property_id = ANY($${idx++}::text[])`);
          params.push(propertyIds);
        }
        if (scopeParts.length === 0) {
          return [];
        }
        where.push(`(${scopeParts.join(' OR ')})`);
      }
    }

    if (filters?.domain === 'property') {
      where.push('ft.business_id IS NULL');
    } else if (filters?.domain === 'business') {
      where.push('ft.business_id IS NOT NULL');
    }

    if (filters?.fromDate) {
      parseYmd(filters.fromDate);
      where.push(`ft.transaction_date >= $${idx++}::date`);
      params.push(filters.fromDate);
    }
    if (filters?.toDate) {
      parseYmd(filters.toDate);
      where.push(`ft.transaction_date <= $${idx++}::date`);
      params.push(filters.toDate);
    }
    if (filters?.transactionType) {
      where.push(`ft.transaction_type = $${idx++}`);
      params.push(filters.transactionType);
    }
    if (filters?.status) {
      where.push(`ft.status = $${idx++}`);
      params.push(filters.status);
    }
    if (filters?.accountId) {
      where.push(
        `(ft.account_id = $${idx} OR ft.transfer_account_id = $${idx})`,
      );
      params.push(filters.accountId);
      idx += 1;
    }
    if (filters?.categoryId) {
      where.push(`ft.category_id = $${idx++}`);
      params.push(filters.categoryId);
    }
    if (filters?.propertyId) {
      where.push(`ft.property_id = $${idx++}`);
      params.push(filters.propertyId);
    }
    if (filters?.businessId) {
      where.push(`ft.business_id = $${idx++}`);
      params.push(filters.businessId);
    }
    if (filters?.leaseId) {
      where.push(`ft.lease_id = $${idx++}`);
      params.push(filters.leaseId);
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        ft.id,
        ft.organization_id AS "organizationId",
        ft.transaction_number AS "transactionNumber",
        ft.transaction_date AS "transactionDate",
        ft.transaction_type AS "transactionType",
        ft.account_id AS "accountId",
        fa.name AS "accountName",
        ft.transfer_account_id AS "transferAccountId",
        tfa.name AS "transferAccountName",
        ft.category_id AS "categoryId",
        fc.name AS "categoryName",
        fc.kind AS "categoryKind",
        ft.amount_paise AS "amountPaise",
        ft.payment_method AS "paymentMethod",
        ft.counterparty,
        ft.reference_number AS "referenceNumber",
        ft.attachment_url AS "attachmentUrl",
        ft.attachment_name AS "attachmentName",
        ft.property_id AS "propertyId",
        p.name AS "propertyName",
        ft.business_id AS "businessId",
        b.name AS "businessName",
        ft.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        ft.source_type AS "sourceType",
        ft.source_id AS "sourceId",
        ft.related_transaction_id AS "relatedTransactionId",
        ft.status,
        ft.reversed_at AS "reversedAt",
        ft.reversal_reason AS "reversalReason",
        ft.reversed_by AS "reversedBy",
        ft.recorded_by AS "recordedBy",
        ft.notes,
        ft.created_at AS "createdAt"
      FROM finance_transactions ft
      JOIN finance_accounts fa ON fa.id = ft.account_id
      LEFT JOIN finance_accounts tfa ON tfa.id = ft.transfer_account_id
      LEFT JOIN finance_categories fc ON fc.id = ft.category_id
      LEFT JOIN properties p ON p.id = ft.property_id
      LEFT JOIN businesses b ON b.id = ft.business_id
      LEFT JOIN leases l ON l.id = ft.lease_id
      WHERE ${where.join(' AND ')}
      ORDER BY ft.transaction_date DESC, ft.created_at DESC;`,
      params,
    );

    return res.rows.map((r) => this.mapTransactionRow(r));
  }

  async getTransactionById(
    orgId: string,
    id: string,
  ): Promise<FinanceTransaction> {
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        ft.id,
        ft.organization_id AS "organizationId",
        ft.transaction_number AS "transactionNumber",
        ft.transaction_date AS "transactionDate",
        ft.transaction_type AS "transactionType",
        ft.account_id AS "accountId",
        fa.name AS "accountName",
        ft.transfer_account_id AS "transferAccountId",
        tfa.name AS "transferAccountName",
        ft.category_id AS "categoryId",
        fc.name AS "categoryName",
        fc.kind AS "categoryKind",
        ft.amount_paise AS "amountPaise",
        ft.payment_method AS "paymentMethod",
        ft.counterparty,
        ft.reference_number AS "referenceNumber",
        ft.attachment_url AS "attachmentUrl",
        ft.attachment_name AS "attachmentName",
        ft.property_id AS "propertyId",
        p.name AS "propertyName",
        ft.business_id AS "businessId",
        b.name AS "businessName",
        ft.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        ft.source_type AS "sourceType",
        ft.source_id AS "sourceId",
        ft.related_transaction_id AS "relatedTransactionId",
        ft.status,
        ft.reversed_at AS "reversedAt",
        ft.reversal_reason AS "reversalReason",
        ft.reversed_by AS "reversedBy",
        ft.recorded_by AS "recordedBy",
        ft.notes,
        ft.created_at AS "createdAt"
      FROM finance_transactions ft
      JOIN finance_accounts fa ON fa.id = ft.account_id
      LEFT JOIN finance_accounts tfa ON tfa.id = ft.transfer_account_id
      LEFT JOIN finance_categories fc ON fc.id = ft.category_id
      LEFT JOIN properties p ON p.id = ft.property_id
      LEFT JOIN businesses b ON b.id = ft.business_id
      LEFT JOIN leases l ON l.id = ft.lease_id
      WHERE ft.organization_id = $1 AND ft.id = $2;`,
      [orgId, id],
    );
    if (res.rows.length === 0) {
      throw new NotFoundException(`Finance transaction '${id}' not found.`);
    }
    return this.mapTransactionRow(res.rows[0]);
  }

  private async insertTransactionInTx(
    client: pg.PoolClient,
    orgId: string,
    params: {
      transactionDate: string;
      transactionType: FinanceTransactionType;
      accountId: string;
      transferAccountId?: string | null;
      categoryId?: string | null;
      amountPaise: number;
      paymentMethod: RentPaymentMethod;
      counterparty?: string | null;
      referenceNumber?: string | null;
      attachmentUrl?: string | null;
      attachmentName?: string | null;
      propertyId?: string | null;
      businessId?: string | null;
      leaseId?: string | null;
      sourceType: FinanceSourceType;
      sourceId?: string | null;
      relatedTransactionId?: string | null;
      recordedBy?: string | null;
      notes?: string | null;
    },
  ): Promise<string> {
    const countRes = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM finance_transactions WHERE organization_id = $1;`,
      [orgId],
    );
    const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
    const txId = `fin-${crypto.randomUUID().slice(0, 12)}`;
    const txNumber = this.makeTxNumber(params.transactionDate, seq);

    await client.query(
      `INSERT INTO finance_transactions (
        id, organization_id, transaction_number, transaction_date, transaction_type,
        account_id, transfer_account_id, category_id, amount_paise, payment_method,
        counterparty, reference_number, attachment_url, attachment_name,
        property_id, business_id, lease_id, source_type, source_id, related_transaction_id,
        status, recorded_by, notes
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20,
        'posted', $21, $22
      );`,
      [
        txId,
        orgId,
        txNumber,
        params.transactionDate,
        params.transactionType,
        params.accountId,
        params.transferAccountId ?? null,
        params.categoryId ?? null,
        params.amountPaise,
        params.paymentMethod,
        params.counterparty ?? null,
        params.referenceNumber ?? null,
        params.attachmentUrl ?? null,
        params.attachmentName ?? null,
        params.propertyId ?? null,
        params.businessId ?? null,
        params.leaseId ?? null,
        params.sourceType,
        params.sourceId ?? null,
        params.relatedTransactionId ?? null,
        params.recordedBy ?? null,
        params.notes ?? null,
      ],
    );

    return txId;
  }

  async createTransaction(
    orgId: string,
    dto: CreateFinanceTransactionDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const txDate = dto.transactionDate ?? getTodayKolkata();
    const method = dto.paymentMethod ?? 'UPI';

    const txId = await this.db.tenantTransaction(orgId, async (client) => {
      await this.ensureDefaultsInTx(client, orgId);
      await this.validateAllocationsInTx(client, orgId, {
        accountId: dto.accountId,
        transferAccountId: dto.transferAccountId,
        categoryId: dto.categoryId,
        transactionType: dto.transactionType,
        propertyId: dto.propertyId,
        businessId: dto.businessId,
        leaseId: dto.leaseId,
      });

      return this.insertTransactionInTx(client, orgId, {
        transactionDate: txDate,
        transactionType: dto.transactionType,
        accountId: dto.accountId,
        transferAccountId:
          dto.transactionType === 'transfer'
            ? (dto.transferAccountId ?? null)
            : null,
        categoryId:
          dto.transactionType === 'transfer' ? null : (dto.categoryId ?? null),
        amountPaise: dto.amountPaise,
        paymentMethod: method,
        counterparty: dto.counterparty?.trim() || null,
        referenceNumber: dto.referenceNumber?.trim() || null,
        attachmentUrl: dto.attachmentUrl?.trim() || null,
        attachmentName: dto.attachmentName?.trim() || null,
        propertyId: dto.propertyId || null,
        businessId: dto.businessId || null,
        leaseId: dto.leaseId || null,
        sourceType: 'manual',
        recordedBy: actorId ?? null,
        notes: dto.notes?.trim() || null,
      });
    });

    return this.getTransactionById(orgId, txId);
  }

  async reverseTransaction(
    orgId: string,
    id: string,
    dto: ReverseFinanceTransactionDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const res = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM finance_transactions
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      if (res.rows.length === 0) {
        throw new NotFoundException(`Finance transaction '${id}' not found.`);
      }
      if (res.rows[0].status === 'reversed') {
        throw new ConflictException('Transaction has already been reversed.');
      }

      await client.query(
        `UPDATE finance_transactions
         SET status = 'reversed',
             reversed_at = CURRENT_TIMESTAMP,
             reversal_reason = $1,
             reversed_by = $2
         WHERE organization_id = $3 AND id = $4;`,
        [dto.reason.trim(), actorId ?? null, orgId, id],
      );
    });

    return this.getTransactionById(orgId, id);
  }

  async correctTransaction(
    orgId: string,
    id: string,
    dto: CorrectFinanceTransactionDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const newTxId = await this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM finance_transactions
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundException(`Finance transaction '${id}' not found.`);
      }
      const existing = existingRes.rows[0];
      if (existing.status === 'reversed') {
        throw new ConflictException(
          'Cannot correct an already-reversed transaction.',
        );
      }

      const txType = existing.transaction_type as FinanceTransactionType;
      if (txType === 'refund') {
        throw new ConflictException(
          'Refund transactions cannot be corrected directly; reverse and reissue instead.',
        );
      }
      const sourceType = existing.source_type as FinanceSourceType;
      if (
        sourceType === 'rent_payment' ||
        sourceType === 'pos_sale' ||
        sourceType === 'pos_payment' ||
        sourceType === 'pos_customer_payment' ||
        sourceType === 'pos_refund' ||
        sourceType === 'shop_expense' ||
        sourceType === 'vendor_payment' ||
        sourceType === 'lodge_payment' ||
        sourceType === 'dorm_payment'
      ) {
        throw new ConflictException(
          'Reconciled source transactions must be reversed and re-reconciled rather than corrected directly.',
        );
      }

      const nextAccountId = dto.accountId ?? String(existing.account_id);
      const nextTransferAccountId =
        txType === 'transfer'
          ? (dto.transferAccountId ??
            (existing.transfer_account_id as string | null))
          : null;
      const nextCategoryId =
        txType === 'transfer'
          ? null
          : (dto.categoryId ?? (existing.category_id as string | null));
      const nextPropertyId =
        dto.propertyId !== undefined
          ? dto.propertyId
          : (existing.property_id as string | null);
      const nextBusinessId =
        dto.businessId !== undefined
          ? dto.businessId
          : (existing.business_id as string | null);
      const nextLeaseId =
        dto.leaseId !== undefined
          ? dto.leaseId
          : (existing.lease_id as string | null);

      await this.validateAllocationsInTx(client, orgId, {
        accountId: nextAccountId,
        transferAccountId: nextTransferAccountId,
        categoryId: nextCategoryId,
        transactionType: txType,
        propertyId: nextPropertyId,
        businessId: nextBusinessId,
        leaseId: nextLeaseId,
      });

      await client.query(
        `UPDATE finance_transactions
         SET status = 'reversed',
             reversed_at = CURRENT_TIMESTAMP,
             reversal_reason = $1,
             reversed_by = $2
         WHERE organization_id = $3 AND id = $4;`,
        [
          `Superseded by correction: ${dto.reason.trim()}`,
          actorId ?? null,
          orgId,
          id,
        ],
      );

      const nextDate =
        dto.transactionDate ??
        toYmdString(existing.transaction_date as string | Date) ??
        getTodayKolkata();

      return this.insertTransactionInTx(client, orgId, {
        transactionDate: nextDate,
        transactionType: txType,
        accountId: nextAccountId,
        transferAccountId: nextTransferAccountId,
        categoryId: nextCategoryId,
        amountPaise: dto.amountPaise ?? Number(existing.amount_paise),
        paymentMethod:
          dto.paymentMethod ?? (existing.payment_method as RentPaymentMethod),
        counterparty:
          dto.counterparty !== undefined
            ? dto.counterparty?.trim() || null
            : (existing.counterparty as string | null),
        referenceNumber:
          dto.referenceNumber !== undefined
            ? dto.referenceNumber?.trim() || null
            : (existing.reference_number as string | null),
        attachmentUrl:
          dto.attachmentUrl !== undefined
            ? dto.attachmentUrl?.trim() || null
            : (existing.attachment_url as string | null),
        attachmentName:
          dto.attachmentName !== undefined
            ? dto.attachmentName?.trim() || null
            : (existing.attachment_name as string | null),
        propertyId: nextPropertyId,
        businessId: nextBusinessId,
        leaseId: nextLeaseId,
        sourceType: 'correction',
        relatedTransactionId: id,
        recordedBy: actorId ?? null,
        notes:
          dto.notes !== undefined
            ? dto.notes?.trim() || null
            : (existing.notes as string | null),
      });
    });

    return this.getTransactionById(orgId, newTxId);
  }

  async refundTransaction(
    orgId: string,
    id: string,
    dto: RefundFinanceTransactionDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const refundTxId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const origRes = await client.query(
          `SELECT * FROM finance_transactions
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
          [orgId, id],
        );
        if (origRes.rows.length === 0) {
          throw new NotFoundException(`Finance transaction '${id}' not found.`);
        }
        const orig = origRes.rows[0];
        if (orig.status !== 'posted') {
          throw new ConflictException('Cannot refund a reversed transaction.');
        }
        if (orig.transaction_type !== 'income') {
          throw new BadRequestException(
            'Only posted income transactions can be refunded.',
          );
        }

        const prevRefundRes = await client.query<{ refunded: string }>(
          `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS refunded
         FROM finance_transactions
         WHERE organization_id = $1
           AND related_transaction_id = $2
           AND transaction_type = 'refund'
           AND status = 'posted';`,
          [orgId, id],
        );
        const alreadyRefunded = Number(prevRefundRes.rows[0]?.refunded ?? 0);
        const origAmount = Number(orig.amount_paise);
        if (alreadyRefunded + dto.amountPaise > origAmount) {
          throw new BadRequestException(
            `Refund exceeds remaining refundable amount (${origAmount - alreadyRefunded} paise).`,
          );
        }

        const accountId = dto.accountId ?? String(orig.account_id);
        await this.validateAllocationsInTx(client, orgId, {
          accountId,
          categoryId: String(orig.category_id),
          transactionType: 'refund',
          propertyId: (orig.property_id as string | null) ?? null,
          businessId: (orig.business_id as string | null) ?? null,
          leaseId: (orig.lease_id as string | null) ?? null,
        });

        const refundDate = dto.transactionDate ?? getTodayKolkata();
        return this.insertTransactionInTx(client, orgId, {
          transactionDate: refundDate,
          transactionType: 'refund',
          accountId,
          categoryId: String(orig.category_id),
          amountPaise: dto.amountPaise,
          paymentMethod:
            dto.paymentMethod ?? (orig.payment_method as RentPaymentMethod),
          counterparty: (orig.counterparty as string | null) ?? null,
          referenceNumber: dto.referenceNumber?.trim() || null,
          propertyId: (orig.property_id as string | null) ?? null,
          businessId: (orig.business_id as string | null) ?? null,
          leaseId: (orig.lease_id as string | null) ?? null,
          sourceType: 'refund',
          relatedTransactionId: id,
          recordedBy: actorId ?? null,
          notes: `Refund for ${orig.transaction_number}: ${dto.reason.trim()}`,
        });
      },
    );

    return this.getTransactionById(orgId, refundTxId);
  }

  async reconcileRentPayment(
    orgId: string,
    paymentId: string,
    dto: ReconcileSourceDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const txId = await this.db.tenantTransaction(orgId, async (client) => {
      await this.ensureDefaultsInTx(client, orgId);

      const payRes = await client.query(
        `SELECT rp.id, rp.receipt_number, rp.payment_date, rp.amount_paise, rp.payment_method,
                rp.reference_number, rp.status, rp.lease_id, t.name AS tenant_name
         FROM rent_payments rp
         JOIN tenants t ON t.id = rp.tenant_id
         WHERE rp.organization_id = $1 AND rp.id = $2;`,
        [orgId, paymentId],
      );
      if (payRes.rows.length === 0) {
        throw new NotFoundException(`Rent payment '${paymentId}' not found.`);
      }
      const pay = payRes.rows[0];
      if (pay.status !== 'posted') {
        throw new ConflictException(
          'Cannot reconcile a reversed rent payment.',
        );
      }

      let categoryId = dto.categoryId;
      if (!categoryId) {
        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_categories
           WHERE organization_id = $1 AND kind = 'income' AND name = 'Rent Collections'
           LIMIT 1;`,
          [orgId],
        );
        categoryId = catRes.rows[0]?.id;
      }

      let propertyId: string | null = null;
      if (pay.lease_id) {
        const propRes = await client.query<{ property_id: string }>(
          `SELECT p.id AS property_id
           FROM lease_spaces ls
           JOIN spaces sp ON sp.id = ls.space_id
           JOIN floors f ON f.id = sp.floor_id
           JOIN buildings b ON b.id = f.building_id
           JOIN properties p ON p.id = b.property_id
           WHERE ls.organization_id = $1 AND ls.lease_id = $2
           ORDER BY ls.created_at ASC
           LIMIT 1;`,
          [orgId, pay.lease_id],
        );
        propertyId = propRes.rows[0]?.property_id ?? null;
      }

      await this.validateAllocationsInTx(client, orgId, {
        accountId: dto.accountId,
        categoryId,
        transactionType: 'income',
        propertyId,
        leaseId: (pay.lease_id as string | null) ?? null,
      });

      const txDate =
        toYmdString(pay.payment_date as string | Date) ?? getTodayKolkata();
      try {
        return await this.insertTransactionInTx(client, orgId, {
          transactionDate: txDate,
          transactionType: 'income',
          accountId: dto.accountId,
          categoryId,
          amountPaise: Number(pay.amount_paise),
          paymentMethod: pay.payment_method as RentPaymentMethod,
          counterparty: String(pay.tenant_name),
          referenceNumber:
            (pay.reference_number as string | null) ??
            String(pay.receipt_number),
          propertyId,
          leaseId: (pay.lease_id as string | null) ?? null,
          sourceType: 'rent_payment',
          sourceId: paymentId,
          recordedBy: actorId ?? null,
          notes:
            dto.notes?.trim() ||
            `Reconciled rent receipt ${pay.receipt_number}`,
        });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictException(
            `Rent receipt '${pay.receipt_number}' is already reconciled in Finance.`,
          );
        }
        throw err;
      }
    });

    return this.getTransactionById(orgId, txId);
  }

  async reconcilePosOrder(
    orgId: string,
    orderId: string,
    dto: ReconcileSourceDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const txId = await this.db.tenantTransaction(orgId, async (client) => {
      await this.ensureDefaultsInTx(client, orgId);

      const orderRes = await client.query(
        `SELECT so.id, so.business_id, so.order_number, so.total_paise, so.payment_method,
                so.status, (so.created_at AT TIME ZONE 'Asia/Kolkata')::date AS order_date,
                b.name AS business_name
         FROM sales_orders so
         JOIN businesses b ON b.id = so.business_id
         WHERE so.organization_id = $1 AND so.id = $2;`,
        [orgId, orderId],
      );
      if (orderRes.rows.length === 0) {
        throw new NotFoundException(`POS order '${orderId}' not found.`);
      }
      const order = orderRes.rows[0];
      if (order.status !== 'COMPLETED') {
        throw new ConflictException(
          'Only completed POS orders can be reconciled.',
        );
      }

      let categoryId = dto.categoryId;
      if (!categoryId) {
        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_categories
           WHERE organization_id = $1 AND kind = 'income' AND name = 'Retail & Cafe Sales'
           LIMIT 1;`,
          [orgId],
        );
        categoryId = catRes.rows[0]?.id;
      }

      const method =
        order.payment_method === 'CASH' ||
        order.payment_method === 'UPI' ||
        order.payment_method === 'CARD'
          ? (order.payment_method as RentPaymentMethod)
          : 'OTHER';

      await this.validateAllocationsInTx(client, orgId, {
        accountId: dto.accountId,
        categoryId,
        transactionType: 'income',
        businessId: String(order.business_id),
      });

      const txDate =
        toYmdString(order.order_date as string | Date) ?? getTodayKolkata();
      try {
        return await this.insertTransactionInTx(client, orgId, {
          transactionDate: txDate,
          transactionType: 'income',
          accountId: dto.accountId,
          categoryId,
          amountPaise: Number(order.total_paise),
          paymentMethod: method,
          counterparty: String(order.business_name),
          referenceNumber: String(order.order_number),
          businessId: String(order.business_id),
          sourceType: 'pos_sale',
          sourceId: orderId,
          recordedBy: actorId ?? null,
          notes:
            dto.notes?.trim() || `Reconciled POS order ${order.order_number}`,
        });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictException(
            `POS order '${order.order_number}' is already reconciled in Finance.`,
          );
        }
        throw err;
      }
    });

    return this.getTransactionById(orgId, txId);
  }

  async reconcileShopExpense(
    orgId: string,
    expenseId: string,
    dto: ReconcileSourceDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const txId = await this.db.tenantTransaction(orgId, async (client) => {
      await this.ensureDefaultsInTx(client, orgId);

      const expRes = await client.query(
        `SELECT se.id, se.business_id, se.expense_date, se.category, se.amount_paise,
                se.payment_mode, se.payee, se.notes
         FROM shop_expenses se
         WHERE se.organization_id = $1 AND se.id = $2;`,
        [orgId, expenseId],
      );
      if (expRes.rows.length === 0) {
        throw new NotFoundException(`Shop expense '${expenseId}' not found.`);
      }
      const exp = expRes.rows[0];

      let categoryId = dto.categoryId;
      if (!categoryId) {
        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_categories
           WHERE organization_id = $1 AND kind = 'expense' AND name = 'Supplies & Inventory'
           LIMIT 1;`,
          [orgId],
        );
        categoryId = catRes.rows[0]?.id;
      }

      const method: RentPaymentMethod =
        exp.payment_mode === 'CASH'
          ? 'CASH'
          : exp.payment_mode === 'UPI'
            ? 'UPI'
            : 'OTHER';

      await this.validateAllocationsInTx(client, orgId, {
        accountId: dto.accountId,
        categoryId,
        transactionType: 'expense',
        businessId: String(exp.business_id),
      });

      const txDate =
        toYmdString(exp.expense_date as string | Date) ?? getTodayKolkata();
      try {
        return await this.insertTransactionInTx(client, orgId, {
          transactionDate: txDate,
          transactionType: 'expense',
          accountId: dto.accountId,
          categoryId,
          amountPaise: Number(exp.amount_paise),
          paymentMethod: method,
          counterparty: String(exp.payee),
          businessId: String(exp.business_id),
          sourceType: 'shop_expense',
          sourceId: expenseId,
          recordedBy: actorId ?? null,
          notes:
            dto.notes?.trim() ||
            `Reconciled shop expense (${exp.category})${exp.notes ? `: ${exp.notes}` : ''}`,
        });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictException(
            'Shop expense is already reconciled in Finance.',
          );
        }
        throw err;
      }
    });

    return this.getTransactionById(orgId, txId);
  }

  async reconcileLodgePayment(
    orgId: string,
    paymentId: string,
    dto: ReconcileSourceDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const txId = await this.db.tenantTransaction(orgId, async (client) => {
      await this.ensureDefaultsInTx(client, orgId);

      const payRes = await client.query(
        `SELECT lp.id, lp.receipt_number, lp.payment_date, lp.amount_paise, lp.payment_method,
                lp.reference_number, lp.status, lr.reservation_number,
                lg.name AS guest_name, p.id AS property_id
         FROM lodge_payments lp
         JOIN lodge_reservations lr ON lr.id = lp.reservation_id
         JOIN lodge_guests lg ON lg.id = lp.guest_id
         JOIN lodge_rooms rm ON rm.id = lr.room_id
         JOIN spaces sp ON sp.id = rm.space_id
         JOIN floors f ON f.id = sp.floor_id
         JOIN buildings b ON b.id = f.building_id
         JOIN properties p ON p.id = b.property_id
         WHERE lp.organization_id = $1 AND lp.id = $2;`,
        [orgId, paymentId],
      );
      if (payRes.rows.length === 0) {
        throw new NotFoundException(`Lodge payment '${paymentId}' not found.`);
      }
      const pay = payRes.rows[0];
      if (pay.status !== 'posted') {
        throw new ConflictException(
          'Cannot reconcile a reversed lodge payment.',
        );
      }

      let categoryId = dto.categoryId;
      if (!categoryId) {
        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_categories
           WHERE organization_id = $1 AND kind = 'income' AND name = 'Lodge & Guesthouse'
           LIMIT 1;`,
          [orgId],
        );
        categoryId = catRes.rows[0]?.id;
      }

      await this.validateAllocationsInTx(client, orgId, {
        accountId: dto.accountId,
        categoryId,
        transactionType: 'income',
        propertyId: (pay.property_id as string | null) ?? null,
      });

      const txDate =
        toYmdString(pay.payment_date as string | Date) ?? getTodayKolkata();
      try {
        return await this.insertTransactionInTx(client, orgId, {
          transactionDate: txDate,
          transactionType: 'income',
          accountId: dto.accountId,
          categoryId,
          amountPaise: Number(pay.amount_paise),
          paymentMethod: pay.payment_method as RentPaymentMethod,
          counterparty: String(pay.guest_name),
          referenceNumber:
            (pay.reference_number as string | null) ??
            String(pay.receipt_number),
          propertyId: (pay.property_id as string | null) ?? null,
          sourceType: 'lodge_payment',
          sourceId: paymentId,
          recordedBy: actorId ?? null,
          notes:
            dto.notes?.trim() ||
            `Reconciled lodge receipt ${pay.receipt_number} (${pay.reservation_number})`,
        });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictException(
            `Lodge receipt '${pay.receipt_number}' is already reconciled in Finance.`,
          );
        }
        throw err;
      }
    });

    return this.getTransactionById(orgId, txId);
  }

  async reconcileDormPayment(
    orgId: string,
    paymentId: string,
    dto: ReconcileSourceDto,
    actorId?: string,
  ): Promise<FinanceTransaction> {
    const txId = await this.db.tenantTransaction(orgId, async (client) => {
      await this.ensureDefaultsInTx(client, orgId);

      const payRes = await client.query(
        `SELECT dp.id, dp.receipt_number, dp.payment_date, dp.amount_paise, dp.payment_method,
                dp.reference_number, dp.status, da.allocation_number,
                dr.name AS resident_name, p.id AS property_id
         FROM dorm_payments dp
         JOIN dorm_allocations da ON da.id = dp.allocation_id
         JOIN dorm_residents dr ON dr.id = dp.resident_id
         JOIN dorm_beds db ON db.id = da.bed_id
         JOIN dorm_rooms drm ON drm.id = db.dorm_room_id
         JOIN spaces sp ON sp.id = drm.space_id
         JOIN floors f ON f.id = sp.floor_id
         JOIN buildings b ON b.id = f.building_id
         JOIN properties p ON p.id = b.property_id
         WHERE dp.organization_id = $1 AND dp.id = $2;`,
        [orgId, paymentId],
      );
      if (payRes.rows.length === 0) {
        throw new NotFoundException(
          `Dormitory payment '${paymentId}' not found.`,
        );
      }
      const pay = payRes.rows[0];
      if (pay.status !== 'posted') {
        throw new ConflictException(
          'Cannot reconcile a reversed dormitory payment.',
        );
      }

      let categoryId = dto.categoryId;
      if (!categoryId) {
        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_categories
           WHERE organization_id = $1 AND kind = 'income' AND name = 'Dormitory Collections'
           LIMIT 1;`,
          [orgId],
        );
        categoryId = catRes.rows[0]?.id;
      }

      await this.validateAllocationsInTx(client, orgId, {
        accountId: dto.accountId,
        categoryId,
        transactionType: 'income',
        propertyId: (pay.property_id as string | null) ?? null,
      });

      const txDate =
        toYmdString(pay.payment_date as string | Date) ?? getTodayKolkata();
      try {
        return await this.insertTransactionInTx(client, orgId, {
          transactionDate: txDate,
          transactionType: 'income',
          accountId: dto.accountId,
          categoryId,
          amountPaise: Number(pay.amount_paise),
          paymentMethod: pay.payment_method as RentPaymentMethod,
          counterparty: String(pay.resident_name),
          referenceNumber:
            (pay.reference_number as string | null) ??
            String(pay.receipt_number),
          propertyId: (pay.property_id as string | null) ?? null,
          sourceType: 'dorm_payment',
          sourceId: paymentId,
          recordedBy: actorId ?? null,
          notes:
            dto.notes?.trim() ||
            `Reconciled dormitory receipt ${pay.receipt_number} (${pay.allocation_number})`,
        });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictException(
            `Dormitory receipt '${pay.receipt_number}' is already reconciled in Finance.`,
          );
        }
        throw err;
      }
    });

    return this.getTransactionById(orgId, txId);
  }

  async getSummary(
    orgId: string,
    fromDateInput?: string,
    toDateInput?: string,
    scope?: {
      businessIds: 'all' | string[];
      propertyIds: 'all' | string[];
    },
    domain: FinanceDomain = 'all',
    propertyIdInput?: string,
  ): Promise<FinanceSummary> {
    const key = hashCacheKey({
      fromDate: fromDateInput ?? null,
      toDate: toDateInput ?? null,
      domain,
      propertyId: propertyIdInput?.trim() || null,
      businessIds:
        scope === undefined
          ? null
          : scope.businessIds === 'all'
            ? 'all'
            : [...new Set(scope.businessIds)].sort(),
      propertyIds:
        scope === undefined
          ? null
          : scope.propertyIds === 'all'
            ? 'all'
            : [...new Set(scope.propertyIds)].sort(),
      today: getTodayKolkata(),
    });
    const loader = () =>
      this.loadSummary(
        orgId,
        fromDateInput,
        toDateInput,
        scope,
        domain,
        propertyIdInput,
      );
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.FINANCE,
        key: `summary:${key}`,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  private async loadSummary(
    orgId: string,
    fromDateInput?: string,
    toDateInput?: string,
    scope?: {
      businessIds: 'all' | string[];
      propertyIds: 'all' | string[];
    },
    domain: FinanceDomain = 'all',
    propertyIdInput?: string,
  ): Promise<FinanceSummary> {
    const propertyId = propertyIdInput?.trim() || undefined;
    const includeProperty = domain !== 'business';
    const includeBusiness = domain !== 'property' && !propertyId;
    const { fromDate, toDate, asOfDate } = this.resolveDateRange(
      fromDateInput,
      toDateInput,
    );
    const isScoped = Boolean(
      scope && (scope.businessIds !== 'all' || scope.propertyIds !== 'all'),
    );
    const propertyFilterIds: 'all' | string[] = !propertyId
      ? (scope?.propertyIds ?? 'all')
      : !includeProperty
        ? []
        : scope && scope.propertyIds !== 'all'
          ? scope.propertyIds.includes(propertyId)
            ? [propertyId]
            : []
          : [propertyId];
    const accounts = isScoped ? [] : await this.getAccounts(orgId);
    const totalAccountBalancePaise = accounts
      .filter((a) => a.status === 'active')
      .reduce((sum, a) => sum + a.currentBalancePaise, 0);

    const buildFtScope = (alias: string, baseParams: unknown[]) => {
      if (propertyId) {
        return buildColScope(
          `${alias}.property_id`,
          propertyFilterIds,
          baseParams,
        );
      }
      if (!scope || !isScoped) return { clause: '', params: baseParams };
      const nextParams = [...baseParams];
      let pIdx = nextParams.length + 1;
      const parts: string[] = [];
      if (scope.businessIds === 'all') {
        parts.push(`${alias}.business_id IS NOT NULL`);
      } else if (scope.businessIds.length > 0) {
        parts.push(`${alias}.business_id = ANY($${pIdx++}::text[])`);
        nextParams.push(scope.businessIds);
      }
      if (scope.propertyIds === 'all') {
        parts.push(`${alias}.property_id IS NOT NULL`);
      } else if (scope.propertyIds.length > 0) {
        parts.push(`${alias}.property_id = ANY($${pIdx++}::text[])`);
        nextParams.push(scope.propertyIds);
      }
      if (parts.length === 0)
        return { clause: 'AND FALSE', params: baseParams };
      return { clause: `AND (${parts.join(' OR ')})`, params: nextParams };
    };

    const buildColScope = (
      col: string,
      ids: 'all' | string[],
      baseParams: unknown[],
    ) => {
      if (ids === 'all') return { clause: '', params: baseParams };
      if (ids.length === 0) return { clause: 'AND FALSE', params: baseParams };
      return {
        clause: `AND ${col} = ANY($${baseParams.length + 1}::text[])`,
        params: [...baseParams, ids],
      };
    };

    const buildEntityScope = (
      bizCol: string,
      propCol: string,
      baseParams: unknown[],
    ) => {
      if (propertyId) {
        return buildColScope(propCol, propertyFilterIds, baseParams);
      }
      if (!scope || !isScoped) return { clause: '', params: baseParams };
      const nextParams = [...baseParams];
      let pIdx = nextParams.length + 1;
      const parts: string[] = [];
      if (scope.businessIds === 'all') {
        parts.push(`${bizCol} IS NOT NULL`);
      } else if (scope.businessIds.length > 0) {
        parts.push(`${bizCol} = ANY($${pIdx++}::text[])`);
        nextParams.push(scope.businessIds);
      }
      if (scope.propertyIds === 'all') {
        parts.push(`${propCol} IS NOT NULL`);
      } else if (scope.propertyIds.length > 0) {
        parts.push(`${propCol} = ANY($${pIdx++}::text[])`);
        nextParams.push(scope.propertyIds);
      }
      if (parts.length === 0)
        return { clause: 'AND FALSE', params: baseParams };
      return { clause: `AND (${parts.join(' OR ')})`, params: nextParams };
    };

    const dateParams = [orgId, fromDate, toDate];
    const emptyScope = { clause: 'AND FALSE', params: dateParams };
    const ftDomainClause = (alias: string) =>
      domain === 'property'
        ? `AND ${alias}.business_id IS NULL`
        : domain === 'business'
          ? `AND ${alias}.business_id IS NOT NULL`
          : '';
    const directScope = buildFtScope('finance_transactions', dateParams);
    const ftCatScope = buildFtScope('ft', dateParams);
    const rentScopeClause = !includeProperty
      ? emptyScope
      : propertyFilterIds === 'all'
        ? { clause: '', params: dateParams }
        : propertyFilterIds.length === 0
          ? { clause: 'AND FALSE', params: dateParams }
          : {
              clause: `AND EXISTS (
                SELECT 1 FROM lease_spaces ls
                JOIN spaces sp ON sp.id = ls.space_id
                JOIN floors f ON f.id = sp.floor_id
                JOIN buildings b ON b.id = f.building_id
                WHERE ls.organization_id = rent_payments.organization_id
                  AND ls.lease_id = rent_payments.lease_id
                  AND b.property_id = ANY($4::text[])
              )`,
              params: [...dateParams, propertyFilterIds],
            };
    const posScope = includeBusiness
      ? buildColScope('business_id', scope?.businessIds ?? 'all', dateParams)
      : emptyScope;
    const shopExpScope = includeBusiness
      ? buildColScope('business_id', scope?.businessIds ?? 'all', dateParams)
      : emptyScope;
    const lodgeTotalScope = includeProperty
      ? buildEntityScope('rm.business_id', 'b.property_id', dateParams)
      : emptyScope;
    const dormTotalScope = includeProperty
      ? buildEntityScope('drm.business_id', 'b.property_id', dateParams)
      : emptyScope;
    const propDirectScope =
      domain !== 'business'
        ? buildColScope('p.id', propertyFilterIds, dateParams)
        : emptyScope;
    const bizDirectScope = includeBusiness
      ? buildColScope('b.id', scope?.businessIds ?? 'all', dateParams)
      : emptyScope;
    const propertyRentScope = includeProperty
      ? buildColScope('lp.property_id', propertyFilterIds, dateParams)
      : emptyScope;

    const leaseDepositClause = !includeProperty
      ? emptyScope
      : propertyFilterIds === 'all'
        ? { clause: '', params: dateParams }
        : propertyFilterIds.length === 0
          ? { clause: 'AND FALSE', params: dateParams }
          : {
              clause: `AND EXISTS (
                SELECT 1 FROM lease_spaces ls
                JOIN spaces sp ON sp.id = ls.space_id
                JOIN floors f ON f.id = sp.floor_id
                JOIN buildings b ON b.id = f.building_id
                WHERE ls.organization_id = deposit_transactions.organization_id
                  AND ls.lease_id = deposit_transactions.lease_id
                  AND b.property_id = ANY($4::text[])
              )`,
              params: [...dateParams, propertyFilterIds],
            };
    const dormDepositScope = includeProperty
      ? buildEntityScope(
          'drm.business_id',
          'b.property_id',
          leaseDepositClause.params,
        )
      : emptyScope;

    // Direct Finance ledger aggregates (excluding mirrored source rows so nothing is ever double-counted)
    const [
      directTotalsRes,
      rentTotalRes,
      posTotalRes,
      lodgeTotalRes,
      dormTotalRes,
      shopExpTotalRes,
      depositNetRes,
      categoryRowsRes,
      propertyDirectRes,
      propertyRentRes,
      propertyLodgeRes,
      propertyDormRes,
      businessDirectRes,
      businessPosRes,
      businessShopExpRes,
    ] = await this.db.tenantTransaction(orgId, async (client) =>
      runSequentially([
        () =>
          client.query(
            `SELECT
          COALESCE(SUM(amount_paise) FILTER (
            WHERE transaction_type = 'income' AND source_type IN ('manual', 'correction')
          ), 0)::bigint AS "directIncomePaise",
          COALESCE(SUM(amount_paise) FILTER (
            WHERE transaction_type = 'refund'
          ), 0)::bigint AS "refundsPaise",
          COALESCE(SUM(amount_paise) FILTER (
            WHERE transaction_type = 'expense' AND source_type IN ('manual', 'correction')
          ), 0)::bigint AS "directExpensePaise",
          COALESCE(SUM(amount_paise) FILTER (
            WHERE transaction_type = 'transfer'
          ), 0)::bigint AS "transfersPaise"
        FROM finance_transactions
        WHERE organization_id = $1
          AND status = 'posted'
          AND transaction_date BETWEEN $2::date AND $3::date
          ${directScope.clause}
          ${ftDomainClause('finance_transactions')};`,
            directScope.params,
          ),
        () =>
          client.query(
            `SELECT
           COUNT(*)::int AS count,
           COALESCE(SUM(amount_paise), 0)::bigint AS total
         FROM rent_payments
         WHERE organization_id = $1
           AND status = 'posted'
           AND payment_date BETWEEN $2::date AND $3::date
           ${rentScopeClause.clause};`,
            rentScopeClause.params,
          ),
        () =>
          client.query(
            `SELECT
           COUNT(*)::int AS count,
           COALESCE(SUM(total_paise), 0)::bigint AS total
         FROM sales_orders
         WHERE organization_id = $1
           AND status = 'COMPLETED'
           AND document_type = 'TAX_INVOICE'
           AND (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date
           ${posScope.clause};`,
            posScope.params,
          ),
        () =>
          client.query(
            `SELECT
           COUNT(*)::int AS count,
           COALESCE(SUM(lp.amount_paise), 0)::bigint AS total
         FROM lodge_payments lp
         JOIN lodge_reservations lr ON lr.id = lp.reservation_id
         JOIN lodge_rooms rm ON rm.id = lr.room_id
         LEFT JOIN spaces sp ON sp.id = rm.space_id
         LEFT JOIN floors f ON f.id = sp.floor_id
         LEFT JOIN buildings b ON b.id = f.building_id
         WHERE lp.organization_id = $1
           AND lp.status = 'posted'
           AND lp.payment_date BETWEEN $2::date AND $3::date
           ${lodgeTotalScope.clause};`,
            lodgeTotalScope.params,
          ),
        () =>
          client.query(
            `SELECT
           COUNT(*)::int AS count,
           COALESCE(SUM(dp.amount_paise), 0)::bigint AS total
         FROM dorm_payments dp
         JOIN dorm_allocations da ON da.id = dp.allocation_id
         JOIN dorm_beds db ON db.id = da.bed_id
         JOIN dorm_rooms drm ON drm.id = db.dorm_room_id
         LEFT JOIN spaces sp ON sp.id = drm.space_id
         LEFT JOIN floors f ON f.id = sp.floor_id
         LEFT JOIN buildings b ON b.id = f.building_id
         WHERE dp.organization_id = $1
           AND dp.status = 'posted'
           AND dp.payment_date BETWEEN $2::date AND $3::date
           ${dormTotalScope.clause};`,
            dormTotalScope.params,
          ),
        () =>
          client.query(
            `SELECT
           COUNT(*)::int AS count,
           COALESCE(SUM(amount_paise), 0)::bigint AS total
         FROM shop_expenses
         WHERE organization_id = $1
           AND expense_date BETWEEN $2::date AND $3::date
           ${shopExpScope.clause};`,
            shopExpScope.params,
          ),
        () =>
          client.query(
            `SELECT (
           COALESCE((
             SELECT SUM(CASE WHEN transaction_type = 'received' THEN amount_paise ELSE -amount_paise END)
             FROM deposit_transactions
             WHERE organization_id = $1
               AND transaction_date BETWEEN $2::date AND $3::date
               ${leaseDepositClause.clause}
           ), 0)
           + COALESCE((
             SELECT SUM(CASE WHEN ddt.transaction_type = 'received' THEN ddt.amount_paise ELSE -ddt.amount_paise END)
             FROM dorm_deposit_transactions ddt
             JOIN dorm_allocations da ON da.id = ddt.allocation_id
             JOIN dorm_beds db ON db.id = da.bed_id
             JOIN dorm_rooms drm ON drm.id = db.dorm_room_id
             LEFT JOIN spaces sp ON sp.id = drm.space_id
             LEFT JOIN floors f ON f.id = sp.floor_id
             LEFT JOIN buildings b ON b.id = f.building_id
             WHERE ddt.organization_id = $1
               AND ddt.transaction_date BETWEEN $2::date AND $3::date
               ${dormDepositScope.clause}
           ), 0)
         )::bigint AS net;`,
            dormDepositScope.params,
          ),
        () =>
          client.query(
            `SELECT
          fc.id AS "categoryId",
          fc.name AS "categoryName",
          fc.kind,
          COALESCE(SUM(
            CASE WHEN ft.transaction_type = 'refund' THEN -ft.amount_paise ELSE ft.amount_paise END
          ), 0)::bigint AS "totalPaise",
          COUNT(*)::int AS "transactionCount"
        FROM finance_transactions ft
        JOIN finance_categories fc ON fc.id = ft.category_id
        WHERE ft.organization_id = $1
          AND ft.status = 'posted'
          AND ft.transaction_type IN ('income', 'expense', 'refund')
          AND ft.source_type IN ('manual', 'correction', 'refund')
          AND ft.transaction_date BETWEEN $2::date AND $3::date
          ${ftCatScope.clause}
          ${ftDomainClause('ft')}
        GROUP BY fc.id, fc.name, fc.kind
        ORDER BY fc.kind ASC, "totalPaise" DESC;`,
            ftCatScope.params,
          ),
        () =>
          client.query(
            `SELECT
          p.id AS "entityId",
          p.name AS "entityName",
          COALESCE(SUM(
            CASE
              WHEN ft.transaction_type = 'income' THEN ft.amount_paise
              WHEN ft.transaction_type = 'refund' THEN -ft.amount_paise
              ELSE 0
            END
          ), 0)::bigint AS "incomePaise",
          COALESCE(SUM(
            CASE WHEN ft.transaction_type = 'expense' THEN ft.amount_paise ELSE 0 END
          ), 0)::bigint AS "expensePaise"
        FROM finance_transactions ft
        JOIN properties p ON p.id = ft.property_id
        WHERE ft.organization_id = $1
          AND ft.status = 'posted'
          AND ft.source_type IN ('manual', 'correction', 'refund')
          AND ft.transaction_date BETWEEN $2::date AND $3::date
          ${propDirectScope.clause}
          ${ftDomainClause('ft')}
        GROUP BY p.id, p.name;`,
            propDirectScope.params,
          ),
        () =>
          client.query(
            `SELECT
          lp.property_id AS "entityId",
          lp.property_name AS "entityName",
          COALESCE(SUM(rp.amount_paise), 0)::bigint AS "incomePaise"
        FROM rent_payments rp
        CROSS JOIN LATERAL (
          SELECT p.id AS property_id, p.name AS property_name
          FROM lease_spaces ls
          JOIN spaces sp ON sp.id = ls.space_id
          JOIN floors f ON f.id = sp.floor_id
          JOIN buildings b ON b.id = f.building_id
          JOIN properties p ON p.id = b.property_id
          WHERE ls.organization_id = $1 AND ls.lease_id = rp.lease_id
          ORDER BY ls.created_at ASC
          LIMIT 1
        ) lp
        WHERE rp.organization_id = $1
          AND rp.status = 'posted'
          AND rp.payment_date BETWEEN $2::date AND $3::date
          ${propertyRentScope.clause}
        GROUP BY lp.property_id, lp.property_name;`,
            propertyRentScope.params,
          ),
        () =>
          client.query(
            `SELECT
          p.id AS "entityId",
          p.name AS "entityName",
          COALESCE(SUM(lp.amount_paise), 0)::bigint AS "incomePaise"
        FROM lodge_payments lp
        JOIN lodge_reservations lr ON lr.id = lp.reservation_id
        JOIN lodge_rooms rm ON rm.id = lr.room_id
        JOIN spaces sp ON sp.id = rm.space_id
        JOIN floors f ON f.id = sp.floor_id
        JOIN buildings b ON b.id = f.building_id
        JOIN properties p ON p.id = b.property_id
        WHERE lp.organization_id = $1
          AND lp.status = 'posted'
          AND lp.payment_date BETWEEN $2::date AND $3::date
          ${propDirectScope.clause}
        GROUP BY p.id, p.name;`,
            propDirectScope.params,
          ),
        () =>
          client.query(
            `SELECT
          p.id AS "entityId",
          p.name AS "entityName",
          COALESCE(SUM(dp.amount_paise), 0)::bigint AS "incomePaise"
        FROM dorm_payments dp
        JOIN dorm_allocations da ON da.id = dp.allocation_id
        JOIN dorm_beds db ON db.id = da.bed_id
        JOIN dorm_rooms drm ON drm.id = db.dorm_room_id
        JOIN spaces sp ON sp.id = drm.space_id
        JOIN floors f ON f.id = sp.floor_id
        JOIN buildings b ON b.id = f.building_id
        JOIN properties p ON p.id = b.property_id
        WHERE dp.organization_id = $1
          AND dp.status = 'posted'
          AND dp.payment_date BETWEEN $2::date AND $3::date
          ${propDirectScope.clause}
        GROUP BY p.id, p.name;`,
            propDirectScope.params,
          ),
        () =>
          client.query(
            `SELECT
          b.id AS "entityId",
          b.name AS "entityName",
          COALESCE(SUM(
            CASE
              WHEN ft.transaction_type = 'income' THEN ft.amount_paise
              WHEN ft.transaction_type = 'refund' THEN -ft.amount_paise
              ELSE 0
            END
          ), 0)::bigint AS "incomePaise",
          COALESCE(SUM(
            CASE WHEN ft.transaction_type = 'expense' THEN ft.amount_paise ELSE 0 END
          ), 0)::bigint AS "expensePaise"
        FROM finance_transactions ft
        JOIN businesses b ON b.id = ft.business_id
        WHERE ft.organization_id = $1
          AND ft.status = 'posted'
          AND ft.source_type IN ('manual', 'correction', 'refund')
          AND ft.transaction_date BETWEEN $2::date AND $3::date
          ${bizDirectScope.clause}
          ${ftDomainClause('ft')}
        GROUP BY b.id, b.name;`,
            bizDirectScope.params,
          ),
        () =>
          client.query(
            `SELECT
          b.id AS "entityId",
          b.name AS "entityName",
          COALESCE(SUM(so.total_paise), 0)::bigint AS "incomePaise"
        FROM sales_orders so
        JOIN businesses b ON b.id = so.business_id
        WHERE so.organization_id = $1
          AND so.status = 'COMPLETED'
          AND (so.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date
          ${bizDirectScope.clause}
        GROUP BY b.id, b.name;`,
            bizDirectScope.params,
          ),
        () =>
          client.query(
            `SELECT
          b.id AS "entityId",
          b.name AS "entityName",
          COALESCE(SUM(se.amount_paise), 0)::bigint AS "expensePaise"
        FROM shop_expenses se
        JOIN businesses b ON b.id = se.business_id
        WHERE se.organization_id = $1
          AND se.expense_date BETWEEN $2::date AND $3::date
          ${bizDirectScope.clause}
        GROUP BY b.id, b.name;`,
            bizDirectScope.params,
          ),
      ]),
    );

    const dt = directTotalsRes.rows[0] ?? {};
    const directIncomePaise = Number(dt.directIncomePaise ?? 0);
    const refundsPaise = Number(dt.refundsPaise ?? 0);
    const directExpensePaise = Number(dt.directExpensePaise ?? 0);
    const transfersPaise = Number(dt.transfersPaise ?? 0);
    const rentIncomePaise = Number(rentTotalRes.rows[0]?.total ?? 0);
    const rentIncomeCount = Number(rentTotalRes.rows[0]?.count ?? 0);
    const posSalesIncomePaise = Number(posTotalRes.rows[0]?.total ?? 0);
    const posSalesIncomeCount = Number(posTotalRes.rows[0]?.count ?? 0);
    const lodgeIncomePaise = Number(lodgeTotalRes.rows[0]?.total ?? 0);
    const lodgeIncomeCount = Number(lodgeTotalRes.rows[0]?.count ?? 0);
    const dormIncomePaise = Number(dormTotalRes.rows[0]?.total ?? 0);
    const dormIncomeCount = Number(dormTotalRes.rows[0]?.count ?? 0);
    const shopExpensePaise = Number(shopExpTotalRes.rows[0]?.total ?? 0);
    const shopExpenseCount = Number(shopExpTotalRes.rows[0]?.count ?? 0);
    const netDepositsPaise = Number(depositNetRes.rows[0]?.net ?? 0);

    const totals = computeCashFlowTotals({
      directIncomePaise,
      refundsPaise,
      postedRentPaymentsPaise: rentIncomePaise,
      completedPosSalesPaise: posSalesIncomePaise,
      postedLodgePaymentsPaise: lodgeIncomePaise,
      postedDormPaymentsPaise: dormIncomePaise,
      directExpensePaise,
      shopExpensesPaise: shopExpensePaise,
    });

    const byCategory: FinanceCategorySummary[] = categoryRowsRes.rows.map(
      (r) => ({
        categoryId: String(r.categoryId),
        categoryName: String(r.categoryName),
        kind: r.kind as FinanceCategoryKind,
        totalPaise: Number(r.totalPaise ?? 0),
        transactionCount: Number(r.transactionCount ?? 0),
      }),
    );

    if (rentIncomePaise > 0) {
      byCategory.push({
        categoryId: 'source:rent_payments',
        categoryName: 'Rent Collections (Rent Ledger)',
        kind: 'income',
        totalPaise: rentIncomePaise,
        transactionCount: rentIncomeCount,
      });
    }
    if (posSalesIncomePaise > 0) {
      byCategory.push({
        categoryId: 'source:pos_sales',
        categoryName: 'POS Retail & Cafe Sales',
        kind: 'income',
        totalPaise: posSalesIncomePaise,
        transactionCount: posSalesIncomeCount,
      });
    }
    if (lodgeIncomePaise > 0) {
      byCategory.push({
        categoryId: 'source:lodge_payments',
        categoryName: 'Lodge & Guesthouse Stays',
        kind: 'income',
        totalPaise: lodgeIncomePaise,
        transactionCount: lodgeIncomeCount,
      });
    }
    if (dormIncomePaise > 0) {
      byCategory.push({
        categoryId: 'source:dorm_payments',
        categoryName: 'Dormitory Collections',
        kind: 'income',
        totalPaise: dormIncomePaise,
        transactionCount: dormIncomeCount,
      });
    }
    if (shopExpensePaise > 0) {
      byCategory.push({
        categoryId: 'source:shop_expenses',
        categoryName: 'Shop Register Expenses',
        kind: 'expense',
        totalPaise: shopExpensePaise,
        transactionCount: shopExpenseCount,
      });
    }

    const propMap = new Map<string, FinanceAllocationSummary>();
    const upsertAlloc = (
      map: Map<string, FinanceAllocationSummary>,
      entityId: string,
      entityName: string,
      incomeDelta: number,
      expenseDelta: number,
    ) => {
      const existing = map.get(entityId) ?? {
        entityId,
        entityName,
        incomePaise: 0,
        expensePaise: 0,
        netPaise: 0,
      };
      existing.incomePaise += incomeDelta;
      existing.expensePaise += expenseDelta;
      existing.netPaise = existing.incomePaise - existing.expensePaise;
      map.set(entityId, existing);
    };

    for (const r of propertyDirectRes.rows) {
      upsertAlloc(
        propMap,
        String(r.entityId),
        String(r.entityName),
        Number(r.incomePaise ?? 0),
        Number(r.expensePaise ?? 0),
      );
    }
    for (const r of propertyRentRes.rows) {
      upsertAlloc(
        propMap,
        String(r.entityId),
        String(r.entityName),
        Number(r.incomePaise ?? 0),
        0,
      );
    }
    for (const r of propertyLodgeRes.rows) {
      upsertAlloc(
        propMap,
        String(r.entityId),
        String(r.entityName),
        Number(r.incomePaise ?? 0),
        0,
      );
    }
    for (const r of propertyDormRes.rows) {
      upsertAlloc(
        propMap,
        String(r.entityId),
        String(r.entityName),
        Number(r.incomePaise ?? 0),
        0,
      );
    }

    const bizMap = new Map<string, FinanceAllocationSummary>();
    for (const r of businessDirectRes.rows) {
      upsertAlloc(
        bizMap,
        String(r.entityId),
        String(r.entityName),
        Number(r.incomePaise ?? 0),
        Number(r.expensePaise ?? 0),
      );
    }
    for (const r of businessPosRes.rows) {
      upsertAlloc(
        bizMap,
        String(r.entityId),
        String(r.entityName),
        Number(r.incomePaise ?? 0),
        0,
      );
    }
    for (const r of businessShopExpRes.rows) {
      upsertAlloc(
        bizMap,
        String(r.entityId),
        String(r.entityName),
        0,
        Number(r.expensePaise ?? 0),
      );
    }

    return {
      fromDate,
      toDate,
      asOfDate,
      timezone: 'Asia/Kolkata',
      domain,
      propertyId: propertyId ?? null,
      directIncomePaise: totals.netDirectIncomePaise,
      refundsPaise,
      rentIncomePaise,
      posSalesIncomePaise,
      lodgeIncomePaise,
      dormIncomePaise,
      totalIncomePaise: totals.totalIncomePaise,
      directExpensePaise,
      shopExpensePaise,
      totalExpensePaise: totals.totalExpensePaise,
      netCashFlowPaise: totals.netCashFlowPaise,
      transfersPaise,
      netDepositsPaise,
      totalAccountBalancePaise,
      byCategory,
      byProperty: Array.from(propMap.values()).sort(
        (a, b) => b.netPaise - a.netPaise,
      ),
      byBusiness: Array.from(bizMap.values()).sort(
        (a, b) => b.netPaise - a.netPaise,
      ),
      rules: {
        excludesReversed: true,
        transfersExcludedFromPnL: true,
        depositsExcludedFromIncome: true,
        rentDoubleCountingPrevented: true,
      },
    };
  }

  async getReconciliationReport(
    orgId: string,
    fromDateInput?: string,
    toDateInput?: string,
    domain: FinanceDomain = 'all',
    propertyIdInput?: string,
  ): Promise<FinanceReconciliationReport> {
    const propertyId = propertyIdInput?.trim() || undefined;
    const includeProperty = domain !== 'business';
    const includeBusiness = domain !== 'property' && !propertyId;
    await this.ensureDefaults(orgId);
    const { fromDate, toDate, asOfDate } = this.resolveDateRange(
      fromDateInput,
      toDateInput,
    );
    const propertyParams =
      includeProperty && propertyId
        ? [orgId, fromDate, toDate, propertyId]
        : [orgId, fromDate, toDate];
    const rentPropertyClause = !includeProperty
      ? 'AND FALSE'
      : propertyId
        ? `AND EXISTS (
             SELECT 1 FROM lease_spaces ls
             JOIN spaces sp ON sp.id = ls.space_id
             JOIN floors f ON f.id = sp.floor_id
             JOIN buildings b ON b.id = f.building_id
             WHERE ls.organization_id = rp.organization_id
               AND ls.lease_id = rp.lease_id
               AND b.property_id = $4
           )`
        : '';
    const roomPropertyClause = !includeProperty
      ? 'AND FALSE'
      : propertyId
        ? 'AND b.property_id = $4'
        : '';
    const leaseDepositPropertyClause = !includeProperty
      ? 'AND FALSE'
      : propertyId
        ? `AND EXISTS (
             SELECT 1 FROM lease_spaces ls
             JOIN spaces sp ON sp.id = ls.space_id
             JOIN floors f ON f.id = sp.floor_id
             JOIN buildings b ON b.id = f.building_id
             WHERE ls.organization_id = deposit_transactions.organization_id
               AND ls.lease_id = deposit_transactions.lease_id
               AND b.property_id = $4
           )`
        : '';

    const [rentRes, posRes, shopExpRes, lodgeRes, dormRes, depositsRes] =
      await this.db.tenantTransaction(orgId, async (client) =>
        runSequentially([
          () =>
            client.query(
              `SELECT
          rp.id,
          rp.receipt_number AS "receiptNumber",
          rp.payment_date AS "paymentDate",
          t.name AS "tenantName",
          l.lease_number AS "leaseNumber",
          rp.amount_paise AS "amountPaise",
          rp.payment_method AS "paymentMethod",
          (ft.id IS NOT NULL) AS "isLinked"
        FROM rent_payments rp
        JOIN tenants t ON t.id = rp.tenant_id
        LEFT JOIN leases l ON l.id = rp.lease_id
        LEFT JOIN finance_transactions ft
          ON ft.organization_id = rp.organization_id
         AND ft.source_type = 'rent_payment'
         AND ft.source_id = rp.id
         AND ft.status = 'posted'
        WHERE rp.organization_id = $1
          AND rp.status = 'posted'
          AND rp.payment_date BETWEEN $2::date AND $3::date
          ${rentPropertyClause}
        ORDER BY rp.payment_date DESC, rp.created_at DESC;`,
              propertyParams,
            ),
          () =>
            client.query(
              `SELECT
          so.id,
          so.order_number AS "orderNumber",
          (so.created_at AT TIME ZONE 'Asia/Kolkata')::date AS "orderDate",
          b.name AS "businessName",
          so.total_paise AS "totalPaise",
          so.payment_method AS "paymentMethod",
          (ft.id IS NOT NULL) AS "isLinked"
        FROM sales_orders so
        JOIN businesses b ON b.id = so.business_id
        LEFT JOIN finance_transactions ft
          ON ft.organization_id = so.organization_id
         AND ft.source_type = 'pos_sale'
         AND ft.source_id = so.id
         AND ft.status = 'posted'
        WHERE so.organization_id = $1
          AND so.status = 'COMPLETED'
          AND (so.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date
          ${includeBusiness ? '' : 'AND FALSE'}
        ORDER BY so.created_at DESC;`,
              [orgId, fromDate, toDate],
            ),
          () =>
            client.query(
              `SELECT
          se.id,
          se.expense_date AS "expenseDate",
          b.name AS "businessName",
          se.category,
          se.payee,
          se.amount_paise AS "amountPaise",
          se.payment_mode AS "paymentMode",
          (ft.id IS NOT NULL) AS "isLinked"
        FROM shop_expenses se
        JOIN businesses b ON b.id = se.business_id
        LEFT JOIN finance_transactions ft
          ON ft.organization_id = se.organization_id
         AND ft.source_type = 'shop_expense'
         AND ft.source_id = se.id
         AND ft.status = 'posted'
        WHERE se.organization_id = $1
          AND se.expense_date BETWEEN $2::date AND $3::date
          ${includeBusiness ? '' : 'AND FALSE'}
        ORDER BY se.expense_date DESC, se.created_at DESC;`,
              [orgId, fromDate, toDate],
            ),
          () =>
            client.query(
              `SELECT
          lp.id,
          lp.receipt_number AS "receiptNumber",
          lp.payment_date AS "paymentDate",
          lg.name AS "guestName",
          lr.reservation_number AS "reservationNumber",
          sp.identifier AS "roomIdentifier",
          lp.amount_paise AS "amountPaise",
          lp.payment_method AS "paymentMethod",
          (ft.id IS NOT NULL) AS "isLinked"
        FROM lodge_payments lp
        JOIN lodge_reservations lr ON lr.id = lp.reservation_id
        JOIN lodge_guests lg ON lg.id = lp.guest_id
        JOIN lodge_rooms rm ON rm.id = lr.room_id
        JOIN spaces sp ON sp.id = rm.space_id
        JOIN floors f ON f.id = sp.floor_id
        JOIN buildings b ON b.id = f.building_id
        LEFT JOIN finance_transactions ft
          ON ft.organization_id = lp.organization_id
         AND ft.source_type = 'lodge_payment'
         AND ft.source_id = lp.id
         AND ft.status = 'posted'
        WHERE lp.organization_id = $1
          AND lp.status = 'posted'
          AND lp.payment_date BETWEEN $2::date AND $3::date
          ${roomPropertyClause}
        ORDER BY lp.payment_date DESC, lp.created_at DESC;`,
              propertyParams,
            ),
          () =>
            client.query(
              `SELECT
          dp.id,
          dp.receipt_number AS "receiptNumber",
          dp.payment_date AS "paymentDate",
          dr.name AS "residentName",
          da.allocation_number AS "allocationNumber",
          sp.identifier AS "bedIdentifier",
          dp.amount_paise AS "amountPaise",
          dp.payment_method AS "paymentMethod",
          (ft.id IS NOT NULL) AS "isLinked"
        FROM dorm_payments dp
        JOIN dorm_allocations da ON da.id = dp.allocation_id
        JOIN dorm_residents dr ON dr.id = dp.resident_id
        JOIN dorm_beds db ON db.id = da.bed_id
        JOIN dorm_rooms drm ON drm.id = db.dorm_room_id
        JOIN spaces sp ON sp.id = drm.space_id
        JOIN floors f ON f.id = sp.floor_id
        JOIN buildings b ON b.id = f.building_id
        LEFT JOIN finance_transactions ft
          ON ft.organization_id = dp.organization_id
         AND ft.source_type = 'dorm_payment'
         AND ft.source_id = dp.id
         AND ft.status = 'posted'
        WHERE dp.organization_id = $1
          AND dp.status = 'posted'
          AND dp.payment_date BETWEEN $2::date AND $3::date
          ${roomPropertyClause}
        ORDER BY dp.payment_date DESC, dp.created_at DESC;`,
              propertyParams,
            ),
          () =>
            client.query(
              `SELECT
          (COALESCE(r1.received, 0) + COALESCE(r2.received, 0))::bigint AS "receivedPaise",
          (COALESCE(r1.refunded, 0) + COALESCE(r2.refunded, 0))::bigint AS "refundedPaise",
          (COALESCE(r1.deducted, 0) + COALESCE(r2.deducted, 0))::bigint AS "deductedPaise"
        FROM (
          SELECT
            SUM(amount_paise) FILTER (WHERE transaction_type = 'received') AS received,
            SUM(amount_paise) FILTER (WHERE transaction_type = 'refunded') AS refunded,
            SUM(amount_paise) FILTER (WHERE transaction_type = 'deducted') AS deducted
          FROM deposit_transactions
          WHERE organization_id = $1
            AND transaction_date BETWEEN $2::date AND $3::date
            ${leaseDepositPropertyClause}
        ) r1
        CROSS JOIN (
          SELECT
            SUM(ddt.amount_paise) FILTER (WHERE ddt.transaction_type = 'received') AS received,
            SUM(ddt.amount_paise) FILTER (WHERE ddt.transaction_type = 'refunded') AS refunded,
            SUM(ddt.amount_paise) FILTER (WHERE ddt.transaction_type = 'deducted') AS deducted
          FROM dorm_deposit_transactions ddt
          LEFT JOIN dorm_allocations da ON da.id = ddt.allocation_id
          LEFT JOIN dorm_beds db ON db.id = da.bed_id
          JOIN dorm_rooms drm ON drm.id = db.dorm_room_id
          LEFT JOIN spaces sp ON sp.id = drm.space_id
          LEFT JOIN floors f ON f.id = sp.floor_id
          LEFT JOIN buildings b ON b.id = f.building_id
          WHERE ddt.organization_id = $1
            AND ddt.transaction_date BETWEEN $2::date AND $3::date
            ${roomPropertyClause}
        ) r2;`,
              propertyParams,
            ),
        ]),
      );

    const rentSummary = {
      totalCount: 0,
      totalPaise: 0,
      linkedCount: 0,
      linkedPaise: 0,
      unlinkedCount: 0,
      unlinkedPaise: 0,
      unlinkedItems:
        [] as FinanceReconciliationReport['rentPayments']['unlinkedItems'],
    };

    for (const r of rentRes.rows) {
      const amt = Number(r.amountPaise ?? 0);
      rentSummary.totalCount += 1;
      rentSummary.totalPaise += amt;
      if (r.isLinked) {
        rentSummary.linkedCount += 1;
        rentSummary.linkedPaise += amt;
      } else {
        rentSummary.unlinkedCount += 1;
        rentSummary.unlinkedPaise += amt;
        rentSummary.unlinkedItems.push({
          id: String(r.id),
          receiptNumber: String(r.receiptNumber),
          paymentDate: toYmdString(r.paymentDate as string | Date) ?? '',
          tenantName: String(r.tenantName),
          leaseNumber: (r.leaseNumber as string | null) ?? null,
          amountPaise: amt,
          paymentMethod: r.paymentMethod as RentPaymentMethod,
        });
      }
    }

    const posSummary = {
      totalCount: 0,
      totalPaise: 0,
      linkedCount: 0,
      linkedPaise: 0,
      unlinkedCount: 0,
      unlinkedPaise: 0,
      unlinkedItems:
        [] as FinanceReconciliationReport['posSales']['unlinkedItems'],
    };

    for (const r of posRes.rows) {
      const amt = Number(r.totalPaise ?? 0);
      posSummary.totalCount += 1;
      posSummary.totalPaise += amt;
      if (r.isLinked) {
        posSummary.linkedCount += 1;
        posSummary.linkedPaise += amt;
      } else {
        posSummary.unlinkedCount += 1;
        posSummary.unlinkedPaise += amt;
        posSummary.unlinkedItems.push({
          id: String(r.id),
          orderNumber: String(r.orderNumber),
          orderDate: toYmdString(r.orderDate as string | Date) ?? '',
          businessName: String(r.businessName),
          totalPaise: amt,
          paymentMethod: String(r.paymentMethod),
        });
      }
    }

    const shopExpSummary = {
      totalCount: 0,
      totalPaise: 0,
      linkedCount: 0,
      linkedPaise: 0,
      unlinkedCount: 0,
      unlinkedPaise: 0,
      unlinkedItems:
        [] as FinanceReconciliationReport['shopExpenses']['unlinkedItems'],
    };

    for (const r of shopExpRes.rows) {
      const amt = Number(r.amountPaise ?? 0);
      shopExpSummary.totalCount += 1;
      shopExpSummary.totalPaise += amt;
      if (r.isLinked) {
        shopExpSummary.linkedCount += 1;
        shopExpSummary.linkedPaise += amt;
      } else {
        shopExpSummary.unlinkedCount += 1;
        shopExpSummary.unlinkedPaise += amt;
        shopExpSummary.unlinkedItems.push({
          id: String(r.id),
          expenseDate: toYmdString(r.expenseDate as string | Date) ?? '',
          businessName: String(r.businessName),
          category: String(r.category),
          payee: String(r.payee),
          amountPaise: amt,
          paymentMode: String(r.paymentMode),
        });
      }
    }

    const lodgeSummary = {
      totalCount: 0,
      totalPaise: 0,
      linkedCount: 0,
      linkedPaise: 0,
      unlinkedCount: 0,
      unlinkedPaise: 0,
      unlinkedItems:
        [] as FinanceReconciliationReport['lodgePayments']['unlinkedItems'],
    };

    for (const r of lodgeRes.rows) {
      const amt = Number(r.amountPaise ?? 0);
      lodgeSummary.totalCount += 1;
      lodgeSummary.totalPaise += amt;
      if (r.isLinked) {
        lodgeSummary.linkedCount += 1;
        lodgeSummary.linkedPaise += amt;
      } else {
        lodgeSummary.unlinkedCount += 1;
        lodgeSummary.unlinkedPaise += amt;
        lodgeSummary.unlinkedItems.push({
          id: String(r.id),
          receiptNumber: String(r.receiptNumber),
          paymentDate: toYmdString(r.paymentDate as string | Date) ?? '',
          guestName: String(r.guestName),
          reservationNumber: String(r.reservationNumber),
          roomIdentifier: String(r.roomIdentifier),
          amountPaise: amt,
          paymentMethod: r.paymentMethod as RentPaymentMethod,
        });
      }
    }

    const dormSummary = {
      totalCount: 0,
      totalPaise: 0,
      linkedCount: 0,
      linkedPaise: 0,
      unlinkedCount: 0,
      unlinkedPaise: 0,
      unlinkedItems:
        [] as FinanceReconciliationReport['dormPayments']['unlinkedItems'],
    };

    for (const r of dormRes.rows) {
      const amt = Number(r.amountPaise ?? 0);
      dormSummary.totalCount += 1;
      dormSummary.totalPaise += amt;
      if (r.isLinked) {
        dormSummary.linkedCount += 1;
        dormSummary.linkedPaise += amt;
      } else {
        dormSummary.unlinkedCount += 1;
        dormSummary.unlinkedPaise += amt;
        dormSummary.unlinkedItems.push({
          id: String(r.id),
          receiptNumber: String(r.receiptNumber),
          paymentDate: toYmdString(r.paymentDate as string | Date) ?? '',
          residentName: String(r.residentName),
          allocationNumber: String(r.allocationNumber),
          bedIdentifier: String(r.bedIdentifier),
          amountPaise: amt,
          paymentMethod: r.paymentMethod as RentPaymentMethod,
        });
      }
    }

    const dep = depositsRes.rows[0] ?? {};
    const receivedPaise = Number(dep.receivedPaise ?? 0);
    const refundedPaise = Number(dep.refundedPaise ?? 0);
    const deductedPaise = Number(dep.deductedPaise ?? 0);

    return {
      fromDate,
      toDate,
      asOfDate,
      domain,
      propertyId: propertyId ?? null,
      rentPayments: rentSummary,
      posSales: posSummary,
      shopExpenses: shopExpSummary,
      lodgePayments: lodgeSummary,
      dormPayments: dormSummary,
      deposits: {
        receivedPaise,
        refundedPaise,
        deductedPaise,
        netHeldPaise: receivedPaise - refundedPaise - deductedPaise,
      },
    };
  }

  async getSourceScope(
    orgId: string,
    sourceType:
      | 'rent_payment'
      | 'pos_order'
      | 'shop_expense'
      | 'lodge_payment'
      | 'dorm_payment',
    sourceId: string,
  ): Promise<{ businessIds: string[]; propertyIds: string[] }> {
    if (sourceType === 'pos_order') {
      const res = await this.db.tenantQuery<{ business_id: string | null }>(
        orgId,
        `SELECT business_id FROM sales_orders WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, sourceId],
      );
      return {
        businessIds: res.rows[0]?.business_id ? [res.rows[0].business_id] : [],
        propertyIds: [],
      };
    }
    if (sourceType === 'shop_expense') {
      const res = await this.db.tenantQuery<{ business_id: string | null }>(
        orgId,
        `SELECT business_id FROM shop_expenses WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, sourceId],
      );
      return {
        businessIds: res.rows[0]?.business_id ? [res.rows[0].business_id] : [],
        propertyIds: [],
      };
    }
    if (sourceType === 'lodge_payment') {
      const res = await this.db.tenantQuery<{
        business_id: string | null;
        property_id: string | null;
      }>(
        orgId,
        `SELECT rm.business_id, b.property_id
         FROM lodge_payments lp
         JOIN lodge_reservations lr ON lr.id = lp.reservation_id
         JOIN lodge_rooms rm ON rm.id = lr.room_id
         LEFT JOIN spaces sp ON sp.id = rm.space_id
         LEFT JOIN floors f ON f.id = sp.floor_id
         LEFT JOIN buildings b ON b.id = f.building_id
         WHERE lp.organization_id = $1 AND lp.id = $2
         LIMIT 1;`,
        [orgId, sourceId],
      );
      return {
        businessIds: res.rows[0]?.business_id ? [res.rows[0].business_id] : [],
        propertyIds: res.rows[0]?.property_id ? [res.rows[0].property_id] : [],
      };
    }
    if (sourceType === 'dorm_payment') {
      const res = await this.db.tenantQuery<{
        business_id: string | null;
        property_id: string | null;
      }>(
        orgId,
        `SELECT drm.business_id, b.property_id
         FROM dorm_payments dp
         JOIN dorm_allocations da ON da.id = dp.allocation_id
         JOIN dorm_beds db ON db.id = da.bed_id
         JOIN dorm_rooms drm ON drm.id = db.dorm_room_id
         LEFT JOIN spaces sp ON sp.id = drm.space_id
         LEFT JOIN floors f ON f.id = sp.floor_id
         LEFT JOIN buildings b ON b.id = f.building_id
         WHERE dp.organization_id = $1 AND dp.id = $2
         LIMIT 1;`,
        [orgId, sourceId],
      );
      return {
        businessIds: res.rows[0]?.business_id ? [res.rows[0].business_id] : [],
        propertyIds: res.rows[0]?.property_id ? [res.rows[0].property_id] : [],
      };
    }
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT DISTINCT b.property_id
       FROM rent_payments rp
       JOIN lease_spaces ls ON ls.lease_id = rp.lease_id AND ls.organization_id = rp.organization_id
       JOIN spaces sp ON sp.id = ls.space_id
       JOIN floors f ON f.id = sp.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE rp.organization_id = $1 AND rp.id = $2;`,
      [orgId, sourceId],
    );
    return {
      businessIds: [],
      propertyIds: res.rows.map((r) => r.property_id),
    };
  }

  async exportTransactionsCsv(
    orgId: string,
    filters?: {
      fromDate?: string;
      toDate?: string;
      transactionType?: FinanceTransactionType;
      status?: 'posted' | 'reversed';
      propertyId?: string;
      businessId?: string;
      domain?: FinanceDomain;
      scope?: {
        businessIds: 'all' | string[];
        propertyIds: 'all' | string[];
      };
    },
  ): Promise<string> {
    const transactions = await this.getTransactions(orgId, filters);
    return buildFinanceTransactionsCsv(transactions);
  }
}
