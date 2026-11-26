import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { DayEndReconciliation, ShopExpense } from '../common/types.js';
import { formatIndianRupees } from '../common/money.util.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';

@Injectable()
export class ExpensesService {
  constructor(private readonly db: DatabaseService) {}

  getExpenses(businessId: string, date?: string): ShopExpense[] {
    return this.db.getShopExpenses(businessId, date);
  }

  createExpense(businessId: string, dto: CreateExpenseDto): ShopExpense {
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

  getDayEndReconciliation(businessId: string, date?: string): DayEndReconciliation {
    const raw = this.db.getDayEndReconciliation(businessId, date);

    return {
      ...raw,
      summaryFormatted: {
        openingCash: formatIndianRupees(raw.openingCashPaise),
        cashSales: formatIndianRupees(raw.totalCashSalesPaise),
        upiSales: formatIndianRupees(raw.totalUpiSalesPaise),
        cashExpenses: formatIndianRupees(raw.totalCashExpensesPaise),
        upiExpenses: formatIndianRupees(raw.totalUpiExpensesPaise),
        expectedCashInDrawer: formatIndianRupees(raw.expectedCashInDrawerPaise),
      },
    };
  }
}
