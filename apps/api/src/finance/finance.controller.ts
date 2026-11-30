import { Body, Controller, Get, Header, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { FinanceCategoryKind, FinanceTransactionType } from '../common/types.js';
import { CorrectFinanceTransactionDto } from './dto/correct-transaction.dto.js';
import { CreateFinanceAccountDto } from './dto/create-account.dto.js';
import { CreateFinanceCategoryDto } from './dto/create-category.dto.js';
import { CreateFinanceTransactionDto } from './dto/create-transaction.dto.js';
import { ReconcileSourceDto } from './dto/reconcile-source.dto.js';
import { RefundFinanceTransactionDto } from './dto/refund-transaction.dto.js';
import { ReverseFinanceTransactionDto } from './dto/reverse-transaction.dto.js';
import { FinanceService } from './finance.service.js';

@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get('accounts')
  getAccounts(@CurrentOrg() orgId: string) {
    return this.financeService.getAccounts(orgId);
  }

  @Post('accounts')
  createAccount(@CurrentOrg() orgId: string, @Body() dto: CreateFinanceAccountDto) {
    return this.financeService.createAccount(orgId, dto);
  }

  @Get('categories')
  getCategories(
    @CurrentOrg() orgId: string,
    @Query('kind') kind?: FinanceCategoryKind,
  ) {
    return this.financeService.getCategories(orgId, kind);
  }

  @Post('categories')
  createCategory(@CurrentOrg() orgId: string, @Body() dto: CreateFinanceCategoryDto) {
    return this.financeService.createCategory(orgId, dto);
  }

  @Get('summary')
  getSummary(
    @CurrentOrg() orgId: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.financeService.getSummary(orgId, fromDate, toDate);
  }

  @Get('reconciliation')
  getReconciliation(
    @CurrentOrg() orgId: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.financeService.getReconciliationReport(orgId, fromDate, toDate);
  }

  @Post('reconcile/rent-payment/:paymentId')
  reconcileRentPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('paymentId') paymentId: string,
    @Body() dto: ReconcileSourceDto,
  ) {
    return this.financeService.reconcileRentPayment(orgId, paymentId, dto, user?.userId);
  }

  @Post('reconcile/pos-order/:orderId')
  reconcilePosOrder(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('orderId') orderId: string,
    @Body() dto: ReconcileSourceDto,
  ) {
    return this.financeService.reconcilePosOrder(orgId, orderId, dto, user?.userId);
  }

  @Post('reconcile/shop-expense/:expenseId')
  reconcileShopExpense(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('expenseId') expenseId: string,
    @Body() dto: ReconcileSourceDto,
  ) {
    return this.financeService.reconcileShopExpense(orgId, expenseId, dto, user?.userId);
  }

  @Post('reconcile/lodge-payment/:paymentId')
  reconcileLodgePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('paymentId') paymentId: string,
    @Body() dto: ReconcileSourceDto,
  ) {
    return this.financeService.reconcileLodgePayment(orgId, paymentId, dto, user?.userId);
  }

  @Post('reconcile/dorm-payment/:paymentId')
  reconcileDormPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('paymentId') paymentId: string,
    @Body() dto: ReconcileSourceDto,
  ) {
    return this.financeService.reconcileDormPayment(orgId, paymentId, dto, user?.userId);
  }

  @Get('transactions')
  getTransactions(
    @CurrentOrg() orgId: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('transactionType') transactionType?: FinanceTransactionType,
    @Query('status') status?: 'posted' | 'reversed',
    @Query('accountId') accountId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('propertyId') propertyId?: string,
    @Query('businessId') businessId?: string,
    @Query('leaseId') leaseId?: string,
  ) {
    return this.financeService.getTransactions(orgId, {
      fromDate,
      toDate,
      transactionType,
      status,
      accountId,
      categoryId,
      propertyId,
      businessId,
      leaseId,
    });
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="nexestate-finance-ledger.csv"')
  exportCsv(
    @CurrentOrg() orgId: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('transactionType') transactionType?: FinanceTransactionType,
    @Query('status') status?: 'posted' | 'reversed',
    @Query('propertyId') propertyId?: string,
    @Query('businessId') businessId?: string,
  ) {
    return this.financeService.exportTransactionsCsv(orgId, {
      fromDate,
      toDate,
      transactionType,
      status,
      propertyId,
      businessId,
    });
  }

  @Get('transactions/:id')
  getTransaction(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.financeService.getTransactionById(orgId, id);
  }

  @Post('transactions')
  createTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateFinanceTransactionDto,
  ) {
    return this.financeService.createTransaction(orgId, dto, user?.userId);
  }

  @Post('transactions/:id/reverse')
  reverseTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: ReverseFinanceTransactionDto,
  ) {
    return this.financeService.reverseTransaction(orgId, id, dto, user?.userId);
  }

  @Post('transactions/:id/correct')
  correctTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CorrectFinanceTransactionDto,
  ) {
    return this.financeService.correctTransaction(orgId, id, dto, user?.userId);
  }

  @Post('transactions/:id/refund')
  refundTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RefundFinanceTransactionDto,
  ) {
    return this.financeService.refundTransaction(orgId, id, dto, user?.userId);
  }
}
