import { Controller, Get, Post, Param, Body, Query } from '@nestjs/common';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { ExpensesService } from './expenses.service.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';

@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get(':businessId')
  getExpenses(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
  ) {
    return this.expensesService.getExpenses(orgId, businessId, date);
  }

  @Post(':businessId')
  createExpense(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.expensesService.createExpense(orgId, businessId, dto);
  }

  @Get(':businessId/reconciliation')
  getDayEndReconciliation(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
    @Query('openingCash') openingCash?: string,
  ) {
    const openingCashPaise = openingCash ? Math.round(parseFloat(openingCash) * 100) : 0;
    return this.expensesService.getDayEndReconciliation(
      orgId,
      businessId,
      date,
      openingCashPaise,
    );
  }
}
