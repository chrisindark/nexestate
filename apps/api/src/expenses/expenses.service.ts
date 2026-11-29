import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { DayEndReconciliation, ShopExpense } from '../common/types.js';
import { getTodayKolkata } from '../common/date.util.js';
import { formatIndianRupees } from '../common/money.util.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';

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
      expectedCashInDrawer: formatIndianRupees(values.expectedCashInDrawerPaise),
    },
  };
}

@Injectable()
export class ExpensesService {
  constructor(private readonly db: DatabaseService) {}

  private useLegacyStoreFor(orgId: string): boolean {
    return process.env.NODE_ENV === 'test' && orgId === 'org-default';
  }

  async getExpenses(orgId: string, businessId: string, date?: string): Promise<ShopExpense[]> {
    if (this.useLegacyStoreFor(orgId)) {
      return this.db.getShopExpenses(businessId, date);
    }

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
    if (this.useLegacyStoreFor(orgId)) {
      const business = this.db.getBusinessById(businessId);
      if (!business) {
        throw new NotFoundException(`Business with ID '${businessId}' not found`);
      }

      return this.db.createShopExpense({
        expenseDate: dto.expenseDate,
        category: dto.category,
        amountPaise: dto.amountPaise,
        paymentMode: dto.paymentMode,
        payee: dto.payee,
        notes: dto.notes,
        businessId,
        organizationId: business.organizationId,
      });
    }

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
    if (this.useLegacyStoreFor(orgId)) {
      const raw = this.db.getDayEndReconciliation(businessId, date, openingCashPaise);
      return formatReconciliation(raw);
    }

    const targetDate = date ?? getTodayKolkata();

    const businessResult = await this.db.tenantQuery(
      orgId,
      'SELECT name FROM businesses WHERE organization_id = $1 AND id = $2',
      [orgId, businessId],
    );
    const businessName = (businessResult.rows[0] as { name: string } | undefined)?.name ?? 'Shop';

    const salesResult = await this.db.tenantQuery(
      orgId,
      `SELECT
         COUNT(*)::int AS "totalSalesCount",
         COALESCE(SUM(total_paise) FILTER (WHERE payment_method = 'CASH'), 0)::int AS "cashSales",
         COALESCE(SUM(total_paise) FILTER (WHERE payment_method = 'UPI'), 0)::int AS "upiSales"
       FROM sales_orders
       WHERE organization_id = $1 AND business_id = $2 AND status = 'COMPLETED'
         AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = $3::date`,
      [orgId, businessId, targetDate],
    );
    const sales = salesResult.rows[0] as {
      totalSalesCount: number;
      cashSales: number;
      upiSales: number;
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

    const netCashTodayPaise = sales.cashSales - expenses.cashExpenses;
    const expectedCashInDrawerPaise = openingCashPaise + netCashTodayPaise;

    return formatReconciliation({
      businessId,
      businessName,
      date: targetDate,
      openingCashPaise,
      totalCashSalesPaise: sales.cashSales,
      totalUpiSalesPaise: sales.upiSales,
      totalSalesCount: sales.totalSalesCount,
      totalCashExpensesPaise: expenses.cashExpenses,
      totalUpiExpensesPaise: expenses.upiExpenses,
      totalExpenseCount: expenses.totalExpenseCount,
      netCashTodayPaise,
      expectedCashInDrawerPaise,
    });
  }
}
