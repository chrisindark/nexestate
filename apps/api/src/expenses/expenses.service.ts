import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import {
  DayEndReconciliation,
  PaymentState,
  ShopExpense,
  VendorBill,
  VendorBillPayment,
  VendorBillPaymentStatus,
} from '../common/types.js';
import { getTodayKolkata, parseYmd, toYmdString } from '../common/date.util.js';
import { formatIndianRupees } from '../common/money.util.js';
import { computeRoundOffPaise } from '../pos/gst-invoice.util.js';
import { postPosFinanceTxInTx } from '../pos/pos-finance.util.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import {
  CreateVendorBillDto,
  RecordVendorBillPaymentDto,
  UpdateVendorBillPaymentStateDto,
} from './dto/vendor-bill.dto.js';

interface ShopExpenseRow {
  id: string;
  business_id: string;
  organization_id: string;
  expense_date: string;
  category: ShopExpense['category'];
  amount_paise: number;
  payment_mode: ShopExpense['paymentMode'];
  payee: string;
  notes: string | null;
  created_at: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function shortId(prefix: string, hexLength: number): string {
  return `${prefix}${randomUUID().replace(/-/g, '').slice(0, hexLength)}`;
}

function mapExpense(row: ShopExpenseRow): ShopExpense {
  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    expenseDate: row.expense_date,
    category: row.category,
    amountPaise: row.amount_paise,
    paymentMode: row.payment_mode,
    payee: row.payee,
    notes: row.notes ?? undefined,
    createdAt: toIsoString(row.created_at),
  };
}

function formatReconciliation(
  values: Omit<DayEndReconciliation, 'summaryFormatted'>,
): DayEndReconciliation {
  return {
    ...values,
    summaryFormatted: {
      openingCash: formatIndianRupees(values.openingCashPaise),
      cashSales: formatIndianRupees(values.totalCashSalesPaise),
      upiSales: formatIndianRupees(values.totalUpiSalesPaise),
      cashExpenses: formatIndianRupees(values.totalCashExpensesPaise),
      upiExpenses: formatIndianRupees(values.totalUpiExpensesPaise),
      netCashToday: formatIndianRupees(values.netCashTodayPaise),
      expectedCashInDrawer: formatIndianRupees(
        values.expectedCashInDrawerPaise,
      ),
    },
  };
}

@Injectable()
export class ExpensesService {
  constructor(private readonly db: DatabaseService) {}

  async getExpenses(
    orgId: string,
    businessId: string,
    date?: string,
  ): Promise<ShopExpense[]> {
    const params: any[] = [orgId, businessId];
    let sql = `
      SELECT id, business_id, organization_id, expense_date, category,
             amount_paise, payment_mode, payee, notes, created_at
      FROM shop_expenses
      WHERE organization_id = $1 AND business_id = $2
    `;
    if (date) {
      params.push(date);
      sql += ` AND expense_date = $${params.length}::date`;
    }
    sql += ' ORDER BY expense_date DESC, created_at DESC, id';

    const result = await this.db.tenantQuery(orgId, sql, params);
    return result.rows.map((row: ShopExpenseRow) => mapExpense(row));
  }

  async createExpense(
    orgId: string,
    businessId: string,
    dto: CreateExpenseDto,
  ): Promise<ShopExpense> {
    const businessResult = await this.db.tenantQuery(
      orgId,
      'SELECT id FROM businesses WHERE organization_id = $1 AND id = $2',
      [orgId, businessId],
    );
    if (!businessResult.rows[0]) {
      throw new NotFoundException(`Business with ID '${businessId}' not found`);
    }

    const result = await this.db.tenantQuery(
      orgId,
      `INSERT INTO shop_expenses (
         id, business_id, organization_id, expense_date, category,
         amount_paise, payment_mode, payee, notes, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, business_id, organization_id, expense_date, category,
                 amount_paise, payment_mode, payee, notes, created_at`,
      [
        shortId('exp-', 32),
        businessId,
        orgId,
        dto.expenseDate,
        dto.category,
        dto.amountPaise,
        dto.paymentMode,
        dto.payee,
        dto.notes ?? null,
        new Date().toISOString(),
      ],
    );
    return mapExpense(result.rows[0] as ShopExpenseRow);
  }

  async getDayEndReconciliation(
    orgId: string,
    businessId: string,
    date?: string,
    openingCashPaise = 0,
  ): Promise<DayEndReconciliation> {
    const targetDate = date ?? getTodayKolkata();

    const businessResult = await this.db.tenantQuery(
      orgId,
      'SELECT name FROM businesses WHERE organization_id = $1 AND id = $2',
      [orgId, businessId],
    );
    const businessName =
      (businessResult.rows[0] as { name: string } | undefined)?.name ?? 'Shop';

    const salesResult = await this.db.tenantQuery(
      orgId,
      `SELECT
         COUNT(DISTINCT so.id)::int AS "totalSalesCount",
         COALESCE(SUM(p.amount_paise) FILTER (WHERE p.payment_method = 'CASH' AND p.payment_state = 'CAPTURED'), 0)::int AS "cashSales",
         COALESCE(SUM(p.amount_paise) FILTER (WHERE p.payment_method = 'UPI' AND p.payment_state = 'CAPTURED'), 0)::int AS "upiSales"
       FROM sales_orders so
       LEFT JOIN sales_order_payments p ON p.sales_order_id = so.id
       WHERE so.organization_id = $1 AND so.business_id = $2 AND so.status = 'COMPLETED'
         AND so.document_type = 'TAX_INVOICE'
         AND (so.created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date`,
      [orgId, businessId, targetDate],
    );
    const sales = salesResult.rows[0] as {
      totalSalesCount: number;
      cashSales: number;
      upiSales: number;
    };

    const collectionResult = await this.db.tenantQuery<{
      cashCollected: number;
      upiCollected: number;
    }>(
      orgId,
      `SELECT
         COALESCE(SUM(amount_paise) FILTER (WHERE payment_method = 'CASH' AND payment_state = 'CAPTURED' AND status = 'POSTED'), 0)::int AS "cashCollected",
         COALESCE(SUM(amount_paise) FILTER (WHERE payment_method = 'UPI' AND payment_state = 'CAPTURED' AND status = 'POSTED'), 0)::int AS "upiCollected"
       FROM pos_customer_payments
       WHERE organization_id = $1 AND business_id = $2 AND payment_date = $3::date`,
      [orgId, businessId, targetDate],
    );
    const collected = collectionResult.rows[0] ?? {
      cashCollected: 0,
      upiCollected: 0,
    };

    const refundsResult = await this.db.tenantQuery<{
      cashRefunds: number;
      upiRefunds: number;
    }>(
      orgId,
      `SELECT
         COALESCE(SUM(total_refund_paise) FILTER (WHERE refund_method = 'CASH' AND status = 'COMPLETED'), 0)::int AS "cashRefunds",
         COALESCE(SUM(total_refund_paise) FILTER (WHERE refund_method = 'UPI' AND status = 'COMPLETED'), 0)::int AS "upiRefunds"
       FROM sales_returns
       WHERE organization_id = $1 AND business_id = $2
         AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date`,
      [orgId, businessId, targetDate],
    );
    const refunds = refundsResult.rows[0] ?? {
      cashRefunds: 0,
      upiRefunds: 0,
    };

    const expensesResult = await this.db.tenantQuery(
      orgId,
      `SELECT
         COUNT(*)::int AS "totalExpenseCount",
         COALESCE(SUM(amount_paise) FILTER (WHERE payment_mode = 'CASH'), 0)::int AS "cashExpenses",
         COALESCE(SUM(amount_paise) FILTER (WHERE payment_mode = 'UPI'), 0)::int AS "upiExpenses"
       FROM shop_expenses
       WHERE organization_id = $1 AND business_id = $2 AND expense_date = $3::date`,
      [orgId, businessId, targetDate],
    );
    const expenses = expensesResult.rows[0] as {
      totalExpenseCount: number;
      cashExpenses: number;
      upiExpenses: number;
    };

    const vendorPayResult = await this.db.tenantQuery<{
      cashPaid: number;
      upiPaid: number;
    }>(
      orgId,
      `SELECT
         COALESCE(SUM(vbp.amount_paise) FILTER (WHERE vbp.payment_method = 'CASH' AND vbp.payment_state = 'CAPTURED'), 0)::int AS "cashPaid",
         COALESCE(SUM(vbp.amount_paise) FILTER (WHERE vbp.payment_method = 'UPI' AND vbp.payment_state = 'CAPTURED'), 0)::int AS "upiPaid"
       FROM vendor_bill_payments vbp
       JOIN vendor_bills vb ON vb.id = vbp.vendor_bill_id
       WHERE vbp.organization_id = $1 AND vb.business_id = $2 AND vbp.payment_date = $3::date`,
      [orgId, businessId, targetDate],
    );
    const vendorPaid = vendorPayResult.rows[0] ?? { cashPaid: 0, upiPaid: 0 };

    const totalCashSalesPaise =
      sales.cashSales + collected.cashCollected - refunds.cashRefunds;
    const totalUpiSalesPaise =
      sales.upiSales + collected.upiCollected - refunds.upiRefunds;
    const totalCashExpensesPaise = expenses.cashExpenses + vendorPaid.cashPaid;
    const totalUpiExpensesPaise = expenses.upiExpenses + vendorPaid.upiPaid;

    const netCashTodayPaise = totalCashSalesPaise - totalCashExpensesPaise;
    const expectedCashInDrawerPaise = openingCashPaise + netCashTodayPaise;

    return formatReconciliation({
      businessId,
      businessName,
      date: targetDate,
      openingCashPaise,
      totalCashSalesPaise,
      totalUpiSalesPaise,
      totalSalesCount: sales.totalSalesCount,
      totalCashExpensesPaise,
      totalUpiExpensesPaise,
      totalExpenseCount: expenses.totalExpenseCount,
      netCashTodayPaise,
      expectedCashInDrawerPaise,
    });
  }

  // =========================================================================
  // Vendor Billing (Partial Settlements, Open Dues & Async States)
  // =========================================================================

  async listVendorBills(
    orgId: string,
    businessId?: string,
  ): Promise<VendorBill[]> {
    const params: unknown[] = [orgId];
    let filterSql = '';
    if (businessId) {
      params.push(businessId);
      filterSql = ' AND business_id = $2';
    }

    const billRes = await this.db.tenantQuery<{
      id: string;
      organization_id: string;
      business_id: string | null;
      property_id: string | null;
      bill_number: string;
      vendor_name: string;
      vendor_gstin: string | null;
      category: string;
      bill_date: string | Date;
      due_date: string | Date | null;
      subtotal_paise: string | number;
      tax_paise: string | number;
      cgst_paise?: string | number | null;
      sgst_paise?: string | number | null;
      igst_paise?: string | number | null;
      supplier_state_name?: string | null;
      itc_eligible?: boolean | null;
      round_off_paise: string | number;
      total_paise: string | number;
      paid_paise: string | number;
      amount_due_paise: string | number;
      payment_status: VendorBillPaymentStatus;
      notes: string | null;
      created_at: Date | string;
    }>(
      orgId,
      `SELECT * FROM vendor_bills
       WHERE organization_id = $1${filterSql}
       ORDER BY bill_date DESC, created_at DESC`,
      params,
    );
    if (billRes.rows.length === 0) return [];

    const payRes = await this.db.tenantQuery<{
      id: string;
      vendor_bill_id: string;
      payment_date: string | Date;
      amount_paise: string | number;
      payment_method: VendorBillPayment['paymentMethod'];
      payment_state: PaymentState;
      external_reference: string | null;
      finance_account_id: string | null;
      finance_transaction_id: string | null;
      notes: string | null;
      created_at: Date | string;
    }>(
      orgId,
      `SELECT * FROM vendor_bill_payments
       WHERE organization_id = $1 AND vendor_bill_id = ANY($2::text[])
       ORDER BY created_at ASC`,
      [orgId, billRes.rows.map((r) => r.id)],
    );
    const payByBill = new Map<string, VendorBillPayment[]>();
    for (const p of payRes.rows) {
      const list = payByBill.get(p.vendor_bill_id) ?? [];
      list.push({
        id: p.id,
        vendorBillId: p.vendor_bill_id,
        paymentDate: toYmdString(p.payment_date) ?? getTodayKolkata(),
        amountPaise: Number(p.amount_paise),
        paymentMethod: p.payment_method,
        paymentState: p.payment_state,
        externalReference: p.external_reference ?? null,
        financeAccountId: p.finance_account_id ?? null,
        financeTransactionId: p.finance_transaction_id ?? null,
        notes: p.notes ?? null,
        createdAt: toIsoString(p.created_at),
      });
      payByBill.set(p.vendor_bill_id, list);
    }

    return billRes.rows.map((b) => ({
      id: b.id,
      organizationId: b.organization_id,
      businessId: b.business_id ?? null,
      propertyId: b.property_id ?? null,
      billNumber: b.bill_number,
      vendorName: b.vendor_name,
      vendorGstin: b.vendor_gstin ?? null,
      category: b.category,
      billDate: toYmdString(b.bill_date) ?? getTodayKolkata(),
      dueDate: toYmdString(b.due_date),
      subtotalPaise: Number(b.subtotal_paise),
      taxPaise: Number(b.tax_paise),
      cgstPaise: Number(b.cgst_paise ?? 0),
      sgstPaise: Number(b.sgst_paise ?? 0),
      igstPaise: Number(b.igst_paise ?? 0),
      supplierStateName: b.supplier_state_name ?? null,
      itcEligible: b.itc_eligible !== false,
      roundOffPaise: Number(b.round_off_paise),
      totalPaise: Number(b.total_paise),
      paidPaise: Number(b.paid_paise),
      amountDuePaise: Number(b.amount_due_paise),
      paymentStatus: b.payment_status,
      notes: b.notes ?? null,
      createdAt: toIsoString(b.created_at),
      payments: payByBill.get(b.id) ?? [],
    }));
  }

  async createVendorBill(
    orgId: string,
    businessId: string | null,
    dto: CreateVendorBillDto,
    actorId?: string,
  ): Promise<VendorBill> {
    parseYmd(dto.billDate);
    if (dto.dueDate) parseYmd(dto.dueDate);

    if (businessId) {
      const bizRes = await this.db.tenantQuery<{ id: string }>(
        orgId,
        `SELECT id FROM businesses WHERE organization_id = $1 AND id = $2`,
        [orgId, businessId],
      );
      if (!bizRes.rows[0]) {
        throw new BadRequestException(
          `Business '${businessId}' not found in this organization.`,
        );
      }
    }
    if (dto.propertyId) {
      const propRes = await this.db.tenantQuery<{ id: string }>(
        orgId,
        `SELECT id FROM properties WHERE organization_id = $1 AND id = $2`,
        [orgId, dto.propertyId],
      );
      if (!propRes.rows[0]) {
        throw new BadRequestException(
          `Property '${dto.propertyId}' not found in this organization.`,
        );
      }
    }

    const taxPaise = dto.taxPaise ?? 0;
    const cgstPaise = dto.cgstPaise ?? 0;
    const sgstPaise = dto.sgstPaise ?? 0;
    const igstPaise = dto.igstPaise ?? 0;
    if (cgstPaise + sgstPaise + igstPaise > taxPaise) {
      throw new BadRequestException(
        'Sum of CGST, SGST, and IGST cannot exceed total vendor bill tax.',
      );
    }
    const itcEligible = dto.itcEligible !== false;
    const rawTotal = dto.subtotalPaise + taxPaise;
    const roundOffPaise = dto.autoRoundOff
      ? computeRoundOffPaise(rawTotal)
      : (dto.roundOffPaise ?? 0);
    const totalPaise = rawTotal + roundOffPaise;
    if (totalPaise <= 0) {
      throw new BadRequestException('Vendor bill total must be positive.');
    }

    try {
      const res = await this.db.tenantQuery<{ id: string }>(
        orgId,
        `INSERT INTO vendor_bills (
           id, organization_id, business_id, property_id, bill_number,
           vendor_name, vendor_gstin, supplier_state_name, category, bill_date, due_date,
           subtotal_paise, tax_paise, cgst_paise, sgst_paise, igst_paise,
           itc_eligible, round_off_paise, total_paise,
           paid_paise, amount_due_paise, payment_status, notes, created_by
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10, $11,
           $12, $13, $14, $15, $16,
           $17, $18, $19,
           0, $19, 'UNPAID', $20, $21
         ) RETURNING id`,
        [
          shortId('vbill-', 30),
          orgId,
          businessId,
          dto.propertyId ?? null,
          dto.billNumber.trim(),
          dto.vendorName.trim(),
          dto.vendorGstin?.trim().toUpperCase() || null,
          dto.supplierStateName?.trim() || null,
          dto.category?.trim() || 'SUPPLIES',
          dto.billDate,
          dto.dueDate ?? null,
          dto.subtotalPaise,
          taxPaise,
          cgstPaise,
          sgstPaise,
          igstPaise,
          itcEligible,
          roundOffPaise,
          totalPaise,
          dto.notes?.trim() || null,
          actorId ?? null,
        ],
      );
      const list = await this.listVendorBills(orgId, businessId ?? undefined);
      return list.find((b) => b.id === res.rows[0].id)!;
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException(
          `Vendor bill '${dto.billNumber.trim()}' already exists.`,
        );
      }
      throw err;
    }
  }

  async recordVendorBillPayment(
    orgId: string,
    billId: string,
    dto: RecordVendorBillPaymentDto,
    actorId?: string,
  ): Promise<VendorBill> {
    const paymentDate = dto.paymentDate?.trim() || getTodayKolkata();
    parseYmd(paymentDate);
    const paymentState: PaymentState = dto.paymentState ?? 'CAPTURED';

    await this.db.tenantTransaction(orgId, async (client) => {
      const billRes = await client.query<{
        id: string;
        business_id: string | null;
        property_id: string | null;
        bill_number: string;
        vendor_name: string;
        total_paise: string | number;
        paid_paise: string | number;
        amount_due_paise: string | number;
        payment_status: VendorBillPaymentStatus;
      }>(
        `SELECT id, business_id, property_id, bill_number, vendor_name,
                total_paise, paid_paise, amount_due_paise, payment_status
         FROM vendor_bills
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE`,
        [orgId, billId],
      );
      const bill = billRes.rows[0];
      if (!bill) {
        throw new NotFoundException(`Vendor bill '${billId}' not found`);
      }
      if (bill.payment_status === 'VOIDED') {
        throw new ConflictException('Cannot pay a voided vendor bill.');
      }
      const openDue = Number(bill.amount_due_paise);
      if (dto.amountPaise > openDue) {
        throw new BadRequestException(
          `Payment (${dto.amountPaise} paise) exceeds remaining due (${openDue} paise).`,
        );
      }

      const payId = shortId('vpay-', 31);
      let financeTxId: string | null = null;
      if (paymentState === 'CAPTURED' && dto.postToLedger !== false) {
        financeTxId = await postPosFinanceTxInTx(client, orgId, {
          transactionType: 'expense',
          categoryKind: 'expense',
          preferredCategoryNames: [
            'Supplies',
            'Inventory Purchases',
            'Other Expenses',
          ],
          amountPaise: dto.amountPaise,
          paymentMethod: dto.paymentMethod,
          counterparty: bill.vendor_name,
          referenceNumber: bill.bill_number,
          businessId: bill.business_id,
          propertyId: bill.property_id,
          sourceType: 'vendor_payment',
          sourceId: payId,
          financeAccountId: dto.financeAccountId,
          actorId,
          transactionDate: paymentDate,
          notes: `Vendor settlement ${bill.bill_number} (${bill.vendor_name})`,
        });
      }

      await client.query(
        `INSERT INTO vendor_bill_payments (
           id, organization_id, vendor_bill_id, payment_date, amount_paise,
           payment_method, payment_state, external_reference, finance_account_id,
           finance_transaction_id, recorded_by, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          payId,
          orgId,
          billId,
          paymentDate,
          dto.amountPaise,
          dto.paymentMethod,
          paymentState,
          dto.externalReference?.trim() || null,
          dto.financeAccountId?.trim() || null,
          financeTxId,
          actorId ?? null,
          dto.notes?.trim() || null,
        ],
      );

      if (paymentState === 'CAPTURED') {
        const nextPaid = Number(bill.paid_paise) + dto.amountPaise;
        const nextDue = openDue - dto.amountPaise;
        const nextStatus: VendorBillPaymentStatus =
          nextDue <= 0 ? 'PAID' : 'PARTIALLY_PAID';
        await client.query(
          `UPDATE vendor_bills
           SET paid_paise = $1,
               amount_due_paise = $2,
               payment_status = $3,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $4 AND id = $5`,
          [nextPaid, nextDue, nextStatus, orgId, billId],
        );
      }
    });

    const bills = await this.listVendorBills(orgId);
    return bills.find((b) => b.id === billId)!;
  }

  async updateVendorBillPaymentState(
    orgId: string,
    billId: string,
    paymentId: string,
    dto: UpdateVendorBillPaymentStateDto,
    actorId?: string,
  ): Promise<VendorBill> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const res = await client.query<{
        id: string;
        vendor_bill_id: string;
        payment_date: string | Date;
        amount_paise: string | number;
        payment_method: VendorBillPayment['paymentMethod'];
        payment_state: PaymentState;
        finance_account_id: string | null;
        business_id: string | null;
        property_id: string | null;
        bill_number: string;
        vendor_name: string;
        paid_paise: string | number;
        amount_due_paise: string | number;
      }>(
        `SELECT vbp.*, vb.business_id, vb.property_id, vb.bill_number, vb.vendor_name,
                vb.paid_paise, vb.amount_due_paise
         FROM vendor_bill_payments vbp
         JOIN vendor_bills vb ON vb.id = vbp.vendor_bill_id
         WHERE vbp.organization_id = $1 AND vbp.vendor_bill_id = $2 AND vbp.id = $3
         FOR UPDATE`,
        [orgId, billId, paymentId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException('Vendor bill payment leg not found.');
      }
      if (row.payment_state !== 'PENDING') {
        throw new ConflictException(
          `Only PENDING payments can transition to ${dto.paymentState}.`,
        );
      }

      const amt = Number(row.amount_paise);
      let financeTxId: string | null = null;
      if (dto.paymentState === 'CAPTURED') {
        const openDue = Number(row.amount_due_paise);
        if (amt > openDue) {
          throw new BadRequestException(
            'Captured payment exceeds remaining vendor bill due.',
          );
        }
        if (dto.postToLedger !== false) {
          financeTxId = await postPosFinanceTxInTx(client, orgId, {
            transactionType: 'expense',
            categoryKind: 'expense',
            preferredCategoryNames: [
              'Supplies',
              'Inventory Purchases',
              'Other Expenses',
            ],
            amountPaise: amt,
            paymentMethod: row.payment_method,
            counterparty: row.vendor_name,
            referenceNumber: row.bill_number,
            businessId: row.business_id,
            propertyId: row.property_id,
            sourceType: 'vendor_payment',
            sourceId: row.id,
            financeAccountId: dto.financeAccountId ?? row.finance_account_id,
            actorId,
            transactionDate: toYmdString(row.payment_date) ?? getTodayKolkata(),
            notes: `Vendor settlement ${row.bill_number} (${row.vendor_name}) captured`,
          });
        }

        const nextPaid = Number(row.paid_paise) + amt;
        const nextDue = openDue - amt;
        const nextStatus: VendorBillPaymentStatus =
          nextDue <= 0 ? 'PAID' : 'PARTIALLY_PAID';
        await client.query(
          `UPDATE vendor_bills
           SET paid_paise = $1,
               amount_due_paise = $2,
               payment_status = $3,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $4 AND id = $5`,
          [nextPaid, nextDue, nextStatus, orgId, billId],
        );
      }

      await client.query(
        `UPDATE vendor_bill_payments
         SET payment_state = $1,
             external_reference = COALESCE($2, external_reference),
             finance_transaction_id = COALESCE($3, finance_transaction_id),
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $4 AND id = $5`,
        [
          dto.paymentState,
          dto.externalReference?.trim() || null,
          financeTxId,
          orgId,
          paymentId,
        ],
      );
    });

    const bills = await this.listVendorBills(orgId);
    return bills.find((b) => b.id === billId)!;
  }
}
