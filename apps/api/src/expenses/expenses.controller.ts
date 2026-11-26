import { Controller, Get, Post, Param, Body, Query } from '@nestjs/common';
import { ExpensesService } from './expenses.service.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';

@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get(':businessId')
  getExpenses(
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
  ) {
    return this.expensesService.getExpenses(businessId, date);
  }

  @Post(':businessId')
  createExpense(
    @Param('businessId') businessId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.expensesService.createExpense(businessId, dto);
  }

  @Get(':businessId/reconciliation')
  getDayEndReconciliation(
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
  ) {
    return this.expensesService.getDayEndReconciliation(businessId, date);
  }
}
