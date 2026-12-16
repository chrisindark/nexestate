import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { assertEntityScope } from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { BusinessIdParamDto, IdParamDto } from '../common/dto/params.dto.js';
import { ExpensesService } from './expenses.service.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import {
  ExpenseReconciliationQueryDto,
  ExpensesQueryDto,
} from './dto/expenses-query.dto.js';
import {
  CreateVendorBillDto,
  RecordVendorBillPaymentDto,
  UpdateVendorBillPaymentStateDto,
  VendorBillPaymentParamsDto,
} from './dto/vendor-bill.dto.js';

@RequiresModule('pos')
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get(':businessId')
  @RequireAccess('pos', 'read')
  getExpenses(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: ExpensesQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.expensesService.getExpenses(orgId, businessId, query.date);
  }

  @Post(':businessId')
  @RequireAccess('pos', 'operate')
  createExpense(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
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
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: ExpenseReconciliationQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const openingCashPaise =
      query.openingCash !== undefined ? Math.round(query.openingCash * 100) : 0;
    return this.expensesService.getDayEndReconciliation(
      orgId,
      businessId,
      query.date,
      openingCashPaise,
    );
  }

  @Get(':businessId/vendor-bills')
  @RequireAccess('pos', 'read')
  listVendorBills(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.expensesService.listVendorBills(orgId, businessId);
  }

  @Post(':businessId/vendor-bills')
  @RequireAccess('pos', 'operate')
  createVendorBill(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateVendorBillDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.expensesService.createVendorBill(
      orgId,
      businessId,
      dto,
      user?.userId,
    );
  }

  @Post('vendor-bills/:id/payments')
  @RequireAccess('pos', 'operate')
  async recordVendorBillPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RecordVendorBillPaymentDto,
  ) {
    const bills = await this.expensesService.listVendorBills(orgId);
    const target = bills.find((b) => b.id === id);
    if (target?.businessId) {
      assertEntityScope(user, 'pos', 'operate', {
        businessId: target.businessId,
      });
    }
    return this.expensesService.recordVendorBillPayment(
      orgId,
      id,
      dto,
      user?.userId,
    );
  }

  @Patch('vendor-bills/:billId/payments/:paymentId')
  @RequireAccess('pos', 'operate')
  async updateVendorBillPaymentState(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { billId, paymentId }: VendorBillPaymentParamsDto,
    @Body() dto: UpdateVendorBillPaymentStateDto,
  ) {
    const bills = await this.expensesService.listVendorBills(orgId);
    const target = bills.find((b) => b.id === billId);
    if (target?.businessId) {
      assertEntityScope(user, 'pos', 'operate', {
        businessId: target.businessId,
      });
    }
    return this.expensesService.updateVendorBillPaymentState(
      orgId,
      billId,
      paymentId,
      dto,
      user?.userId,
    );
  }
}
