import { Controller, Get, Post, Param, Body, Query } from '@nestjs/common';
import { assertEntityScope } from '../auth/access-control.util.js';
import { CurrentUser, RequireAccess, RequiresModule } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { ExpensesService } from './expenses.service.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';

@RequiresModule('pos')
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get(':businessId')
  @RequireAccess('pos', 'read')
  getExpenses(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.expensesService.getExpenses(orgId, businessId, date);
  }

  @Post(':businessId')
  @RequireAccess('pos', 'operate')
  createExpense(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.expensesService.createExpense(orgId, businessId, dto);
  }

  @Get(':businessId/reconciliation')
  @RequireAccess('pos', 'read')
  getDayEndReconciliation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
    @Query('openingCash') openingCash?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const openingCashPaise = openingCash ? Math.round(parseFloat(openingCash) * 100) : 0;
    return this.expensesService.getDayEndReconciliation(
      orgId,
      businessId,
      date,
      openingCashPaise,
    );
  }
}
