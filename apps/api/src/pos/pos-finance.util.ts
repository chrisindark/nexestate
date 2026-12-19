import crypto from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type pg from 'pg';
import { getTodayKolkata } from '../common/date.util.js';
import type {
  FinanceAccountType,
  FinanceSourceType,
  FinanceTransactionType,
  RentPaymentMethod,
} from '../common/types.js';

export function preferredFinanceAccountType(
  method: string,
): FinanceAccountType {
  if (method === 'CASH') return 'cash';
  if (method === 'UPI') return 'upi';
  if (method === 'CARD' || method === 'BANK_TRANSFER') return 'bank';
  return 'other';
}

export function toFinanceMethod(method: string): RentPaymentMethod {
  if (
    method === 'CASH' ||
    method === 'UPI' ||
    method === 'BANK_TRANSFER' ||
    method === 'CHEQUE' ||
    method === 'CARD'
  ) {
    return method;
  }
  return 'OTHER';
}

/**
 * Post an income/expense/refund row into `finance_transactions` inside an
 * open transaction while preserving idempotency via `source_type` + `source_id`.
 */
export async function postPosFinanceTxInTx(
  client: pg.PoolClient,
  orgId: string,
  params: {
    transactionType: FinanceTransactionType;
    categoryKind: 'income' | 'expense';
    preferredCategoryNames: string[];
    amountPaise: number;
    paymentMethod: string;
    counterparty: string;
    referenceNumber: string;
    businessId?: string | null;
    propertyId?: string | null;
    sourceType: FinanceSourceType;
    sourceId: string;
    financeAccountId?: string | null;
    actorId?: string | null;
    notes: string;
    transactionDate?: string;
  },
): Promise<string> {
  if (params.amountPaise <= 0) {
    throw new BadRequestException('Finance ledger amount must be positive.');
  }

  let accountId = params.financeAccountId?.trim() || '';
  if (accountId) {
    const accCheck = await client.query<{ id: string }>(
      `SELECT id FROM finance_accounts
       WHERE organization_id = $1 AND id = $2 AND status = 'active'`,
      [orgId, accountId],
    );
    if (!accCheck.rows[0]) {
      throw new BadRequestException(
        `Finance account '${accountId}' is invalid or archived.`,
      );
    }
  } else {
    const preferredType = preferredFinanceAccountType(params.paymentMethod);
    const accLookup = await client.query<{ id: string }>(
      `SELECT id FROM finance_accounts
       WHERE organization_id = $1 AND status = 'active'
       ORDER BY (account_type = $2) DESC, created_at ASC
       LIMIT 1`,
      [orgId, preferredType],
    );
    accountId = accLookup.rows[0]?.id ?? '';
  }

  let categoryId = (
    await client.query<{ id: string }>(
      `SELECT id FROM finance_categories
       WHERE organization_id = $1 AND kind = $2
       ORDER BY (name = ANY($3::text[])) DESC, is_system DESC, created_at ASC
       LIMIT 1`,
      [orgId, params.categoryKind, params.preferredCategoryNames],
    )
  ).rows[0]?.id;

  if (!accountId && !params.financeAccountId?.trim()) {
    const defAccId = `facc-${crypto.randomUUID().slice(0, 12)}`;
    const accType = preferredFinanceAccountType(params.paymentMethod);
    const accName =
      accType === 'cash'
        ? 'Cash Drawer'
        : accType === 'upi'
          ? 'UPI Business Account'
          : 'Primary Bank Account';
    await client.query(
      `INSERT INTO finance_accounts (id, organization_id, name, account_type, opening_balance_paise)
       VALUES ($1, $2, $3, $4, 0)
       ON CONFLICT (organization_id, name) DO NOTHING`,
      [defAccId, orgId, accName, accType],
    );
    accountId =
      (
        await client.query<{ id: string }>(
          `SELECT id FROM finance_accounts
           WHERE organization_id = $1 AND status = 'active'
           ORDER BY (account_type = $2) DESC, created_at ASC
           LIMIT 1`,
          [orgId, accType],
        )
      ).rows[0]?.id ?? '';
  }

  if (!categoryId) {
    const fallbackName =
      params.categoryKind === 'income' ? 'Retail & Cafe Sales' : 'Supplies';
    await client.query(
      `INSERT INTO finance_categories (id, organization_id, name, kind, is_system)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT (organization_id, kind, name) DO NOTHING`,
      [
        `fcat-${crypto.randomUUID().slice(0, 12)}`,
        orgId,
        fallbackName,
        params.categoryKind,
      ],
    );
    categoryId = (
      await client.query<{ id: string }>(
        `SELECT id FROM finance_categories
         WHERE organization_id = $1 AND kind = $2
         ORDER BY is_system DESC, created_at ASC
         LIMIT 1`,
        [orgId, params.categoryKind],
      )
    ).rows[0]?.id;
  }

  if (!accountId || !categoryId) {
    throw new BadRequestException(
      'Unable to resolve Finance account or category for posting.',
    );
  }

  const txDate = params.transactionDate ?? getTodayKolkata();
  const countRes = await client.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM finance_transactions WHERE organization_id = $1`,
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
       property_id, business_id, source_type, source_id, status, recorded_by, notes
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10, $11,
       $12, $13, $14, $15, 'posted', $16, $17
     )`,
    [
      financeTxId,
      orgId,
      txNumber,
      txDate,
      params.transactionType,
      accountId,
      categoryId,
      params.amountPaise,
      toFinanceMethod(params.paymentMethod),
      params.counterparty,
      params.referenceNumber,
      params.propertyId ?? null,
      params.businessId ?? null,
      params.sourceType,
      params.sourceId,
      params.actorId ?? null,
      params.notes,
    ],
  );

  return financeTxId;
}

/** Recalculate cached open credit (`outstanding_credit_paise`) on a customer inside tx. */
export async function syncCustomerCreditBalanceInTx(
  client: pg.PoolClient,
  orgId: string,
  customerId: string,
): Promise<number> {
  const sumRes = await client.query<{ open_due: string }>(
    `SELECT COALESCE(SUM(amount_due_paise), 0)::bigint AS open_due
     FROM sales_orders
     WHERE organization_id = $1
       AND customer_id = $2
       AND status = 'COMPLETED'
       AND payment_status IN ('UNPAID', 'PARTIALLY_PAID')
       AND document_type <> 'ESTIMATE'`,
    [orgId, customerId],
  );
  const openDue = Number(sumRes.rows[0]?.open_due ?? 0);
  await client.query(
    `UPDATE pos_customers
     SET outstanding_credit_paise = $1,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = $2 AND id = $3`,
    [openDue, orgId, customerId],
  );
  return openDue;
}

/** Recompute `advance_balance_paise` from active captured unallocated receipts. */
export async function syncCustomerAdvanceBalanceInTx(
  client: pg.PoolClient,
  orgId: string,
  customerId: string,
): Promise<number> {
  const sumRes = await client.query<{ adv: string }>(
    `SELECT COALESCE(SUM(unallocated_paise), 0)::bigint AS adv
     FROM pos_customer_payments
     WHERE organization_id = $1
       AND customer_id = $2
       AND status = 'POSTED'
       AND payment_state = 'CAPTURED'`,
    [orgId, customerId],
  );
  const advancePaise = Number(sumRes.rows[0]?.adv ?? 0);
  await client.query(
    `UPDATE pos_customers
     SET advance_balance_paise = $1,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = $2 AND id = $3`,
    [advancePaise, orgId, customerId],
  );
  return advancePaise;
}
