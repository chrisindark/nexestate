import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  assertEntityScope,
  assertOrgScope,
  getBusinessAndPropertyScope,
  hasScopeAccess,
} from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { AccessLevel } from '../common/types.js';
import {
  ExpenseIdParamDto,
  IdParamDto,
  OrderIdParamDto,
  PaymentIdParamDto,
} from '../common/dto/params.dto.js';
import { CorrectFinanceTransactionDto } from './dto/correct-transaction.dto.js';
import { CreateFinanceAccountDto } from './dto/create-account.dto.js';
import { CreateFinanceCategoryDto } from './dto/create-category.dto.js';
import { CreateFinanceTransactionDto } from './dto/create-transaction.dto.js';
import {
  FinanceCategoriesQueryDto,
  FinanceExportCsvQueryDto,
  FinanceSummaryQueryDto,
  FinanceTransactionsQueryDto,
} from './dto/finance-query.dto.js';
import { ReconcileSourceDto } from './dto/reconcile-source.dto.js';
import { RefundFinanceTransactionDto } from './dto/refund-transaction.dto.js';
import { ReverseFinanceTransactionDto } from './dto/reverse-transaction.dto.js';
import { FinanceService } from './finance.service.js';

@RequiresModule('finance')
@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  private assertTransactionAllocationAccess(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    refs: { propertyId?: string | null; businessId?: string | null },
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') return;
    if (
      refs.businessId &&
      hasScopeAccess(user, 'finance', level, { businessId: refs.businessId })
    ) {
      return;
    }
    if (
      refs.propertyId &&
      hasScopeAccess(user, 'finance', level, { propertyId: refs.propertyId })
    ) {
      return;
    }
    if (refs.businessId) {
      assertEntityScope(user, 'finance', level, {
        businessId: refs.businessId,
      });
      return;
    }
    if (refs.propertyId) {
      assertEntityScope(user, 'finance', level, {
        propertyId: refs.propertyId,
      });
      return;
    }
    assertOrgScope(user, 'finance', level);
  }

  private assertSourceReconcileAccess(
    user: AuthenticatedUser | undefined,
    refs: { businessIds: string[]; propertyIds: string[] },
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') return;
    if (
      refs.businessIds.some((id) =>
        hasScopeAccess(user, 'finance', 'operate', { businessId: id }),
      )
    ) {
      return;
    }
    if (
      refs.propertyIds.some((id) =>
        hasScopeAccess(user, 'finance', 'operate', { propertyId: id }),
      )
    ) {
      return;
    }
    if (refs.businessIds.length > 0) {
      assertEntityScope(user, 'finance', 'operate', {
        businessId: refs.businessIds[0],
      });
      return;
    }
    if (refs.propertyIds.length > 0) {
      assertEntityScope(user, 'finance', 'operate', {
        propertyId: refs.propertyIds[0],
      });
      return;
    }
    assertOrgScope(user, 'finance', 'operate');
  }

  @Get('accounts')
  @RequireAccess('finance', 'read')
  getAccounts(@CurrentOrg() orgId: string) {
    return this.financeService.getAccounts(orgId);
  }

  @Post('accounts')
  @RequireAccess('finance', 'manage')
  createAccount(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateFinanceAccountDto,
  ) {
    assertOrgScope(user, 'finance', 'manage');
    return this.financeService.createAccount(orgId, dto);
  }

  @Get('categories')
  @RequireAccess('finance', 'read')
  getCategories(
    @CurrentOrg() orgId: string,
    @Query() query: FinanceCategoriesQueryDto,
  ) {
    return this.financeService.getCategories(orgId, query.kind);
  }

  @Post('categories')
  @RequireAccess('finance', 'manage')
  createCategory(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateFinanceCategoryDto,
  ) {
    assertOrgScope(user, 'finance', 'manage');
    return this.financeService.createCategory(orgId, dto);
  }

  @Get('summary')
  @RequireAccess('finance', 'read')
  getSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: FinanceSummaryQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'finance', 'read', {
        propertyId: query.propertyId,
      });
    }
    const scope = getBusinessAndPropertyScope(user, 'finance');
    return this.financeService.getSummary(
      orgId,
      query.fromDate,
      query.toDate,
      scope,
      query.domain,
      query.propertyId,
    );
  }

  @Get('reconciliation')
  @RequireAccess('finance', 'read')
  getReconciliation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: FinanceSummaryQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'finance', 'read', {
        propertyId: query.propertyId,
      });
    } else {
      assertOrgScope(user, 'finance', 'read');
    }
    return this.financeService.getReconciliationReport(
      orgId,
      query.fromDate,
      query.toDate,
      query.domain,
      query.propertyId,
    );
  }

  @Post('reconcile/rent-payment/:paymentId')
  @RequireAccess('finance', 'operate')
  async reconcileRentPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { paymentId }: PaymentIdParamDto,
    @Body() dto: ReconcileSourceDto,
  ) {
    const scope = await this.financeService.getSourceScope(
      orgId,
      'rent_payment',
      paymentId,
    );
    this.assertSourceReconcileAccess(user, scope);
    return this.financeService.reconcileRentPayment(
      orgId,
      paymentId,
      dto,
      user?.userId,
    );
  }

  @Post('reconcile/pos-order/:orderId')
  @RequireAccess('finance', 'operate')
  async reconcilePosOrder(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { orderId }: OrderIdParamDto,
    @Body() dto: ReconcileSourceDto,
  ) {
    const scope = await this.financeService.getSourceScope(
      orgId,
      'pos_order',
      orderId,
    );
    this.assertSourceReconcileAccess(user, scope);
    return this.financeService.reconcilePosOrder(
      orgId,
      orderId,
      dto,
      user?.userId,
    );
  }

  @Post('reconcile/shop-expense/:expenseId')
  @RequireAccess('finance', 'operate')
  async reconcileShopExpense(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { expenseId }: ExpenseIdParamDto,
    @Body() dto: ReconcileSourceDto,
  ) {
    const scope = await this.financeService.getSourceScope(
      orgId,
      'shop_expense',
      expenseId,
    );
    this.assertSourceReconcileAccess(user, scope);
    return this.financeService.reconcileShopExpense(
      orgId,
      expenseId,
      dto,
      user?.userId,
    );
  }

  @Post('reconcile/lodge-payment/:paymentId')
  @RequireAccess('finance', 'operate')
  async reconcileLodgePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { paymentId }: PaymentIdParamDto,
    @Body() dto: ReconcileSourceDto,
  ) {
    const scope = await this.financeService.getSourceScope(
      orgId,
      'lodge_payment',
      paymentId,
    );
    this.assertSourceReconcileAccess(user, scope);
    return this.financeService.reconcileLodgePayment(
      orgId,
      paymentId,
      dto,
      user?.userId,
    );
  }

  @Post('reconcile/dorm-payment/:paymentId')
  @RequireAccess('finance', 'operate')
  async reconcileDormPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { paymentId }: PaymentIdParamDto,
    @Body() dto: ReconcileSourceDto,
  ) {
    const scope = await this.financeService.getSourceScope(
      orgId,
      'dorm_payment',
      paymentId,
    );
    this.assertSourceReconcileAccess(user, scope);
    return this.financeService.reconcileDormPayment(
      orgId,
      paymentId,
      dto,
      user?.userId,
    );
  }

  @Get('transactions')
  @RequireAccess('finance', 'read')
  getTransactions(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: FinanceTransactionsQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'finance', 'read', {
        propertyId: query.propertyId,
      });
    }
    if (query.businessId) {
      assertEntityScope(user, 'finance', 'read', {
        businessId: query.businessId,
      });
    }
    return this.financeService.getTransactions(orgId, {
      fromDate: query.fromDate,
      toDate: query.toDate,
      transactionType: query.transactionType,
      status: query.status,
      accountId: query.accountId,
      categoryId: query.categoryId,
      propertyId: query.propertyId,
      businessId: query.businessId,
      leaseId: query.leaseId,
      domain: query.domain,
      scope: getBusinessAndPropertyScope(user, 'finance'),
    });
  }

  @Get('export.csv')
  @RequireAccess('finance', 'read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="nexestate-finance-ledger.csv"',
  )
  exportCsv(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: FinanceExportCsvQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'finance', 'read', {
        propertyId: query.propertyId,
      });
    }
    if (query.businessId) {
      assertEntityScope(user, 'finance', 'read', {
        businessId: query.businessId,
      });
    }
    return this.financeService.exportTransactionsCsv(orgId, {
      fromDate: query.fromDate,
      toDate: query.toDate,
      transactionType: query.transactionType,
      status: query.status,
      propertyId: query.propertyId,
      businessId: query.businessId,
      domain: query.domain,
      scope: getBusinessAndPropertyScope(user, 'finance'),
    });
  }

  @Get('transactions/:id')
  @RequireAccess('finance', 'read')
  async getTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const tx = await this.financeService.getTransactionById(orgId, id);
    this.assertTransactionAllocationAccess(user, 'read', {
      propertyId: tx.propertyId,
      businessId: tx.businessId,
    });
    return tx;
  }

  @Post('transactions')
  @RequireAccess('finance', 'operate')
  createTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateFinanceTransactionDto,
  ) {
    this.assertTransactionAllocationAccess(user, 'operate', {
      propertyId: dto.propertyId,
      businessId: dto.businessId,
    });
    return this.financeService.createTransaction(orgId, dto, user?.userId);
  }

  @Post('transactions/:id/reverse')
  @RequireAccess('finance', 'manage')
  async reverseTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: ReverseFinanceTransactionDto,
  ) {
    const tx = await this.financeService.getTransactionById(orgId, id);
    this.assertTransactionAllocationAccess(user, 'manage', {
      propertyId: tx.propertyId,
      businessId: tx.businessId,
    });
    return this.financeService.reverseTransaction(orgId, id, dto, user?.userId);
  }

  @Post('transactions/:id/correct')
  @RequireAccess('finance', 'manage')
  async correctTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CorrectFinanceTransactionDto,
  ) {
    const tx = await this.financeService.getTransactionById(orgId, id);
    this.assertTransactionAllocationAccess(user, 'manage', {
      propertyId: tx.propertyId,
      businessId: tx.businessId,
    });
    return this.financeService.correctTransaction(orgId, id, dto, user?.userId);
  }

  @Post('transactions/:id/refund')
  @RequireAccess('finance', 'manage')
  async refundTransaction(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RefundFinanceTransactionDto,
  ) {
    const tx = await this.financeService.getTransactionById(orgId, id);
    this.assertTransactionAllocationAccess(user, 'manage', {
      propertyId: tx.propertyId,
      businessId: tx.businessId,
    });
    return this.financeService.refundTransaction(orgId, id, dto, user?.userId);
  }
}
