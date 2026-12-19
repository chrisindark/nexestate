import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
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
import {
  BusinessIdParamDto,
  BusinessItemParamsDto,
  IdParamDto,
} from '../common/dto/params.dto.js';
import {
  BusinessCashierParamsDto,
  CreateCashierDto,
  UpdateCashierDto,
  UpdateCashierSettingsDto,
  VerifyCashierPinDto,
} from './dto/cashier.dto.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { CreateOtcItemDto, UpdateOtcItemDto } from './dto/otc-item.dto.js';
import {
  PosCustomersQueryDto,
  PosDailySummaryQueryDto,
  PosOrdersQueryDto,
  PosOtcItemsQueryDto,
} from './dto/pos-query.dto.js';
import { SetOtcRecipeDto } from './dto/recipe.dto.js';
import { VoidOrderDto } from './dto/void-order.dto.js';
import {
  BusinessCustomerParamsDto,
  BusinessCustomerPaymentParamsDto,
  BusinessHoldParamsDto,
  CreateHeldOrderDto,
  CreatePosCustomerDto,
  CreateSalesReturnDto,
  OrderPaymentParamsDto,
  RecordCustomerPaymentDto,
  UpdatePaymentStateDto,
  UpdatePosCustomerDto,
} from './dto/payments-redesign.dto.js';
import {
  BusinessShiftParamsDto,
  CloseShiftDto,
  KickCashDrawerDto,
  ListShiftsQueryDto,
  OpenShiftDto,
  RecordPrintDto,
} from './dto/shift.dto.js';
import {
  POS_CASHIER_TOKEN_HEADER,
  PosCashiersService,
} from './pos-cashiers.service.js';
import { PosLedgerService } from './pos-ledger.service.js';
import { PosShiftsService } from './pos-shifts.service.js';
import { PosService } from './pos.service.js';

@RequiresModule('pos')
@Controller('pos')
export class PosController {
  constructor(
    private readonly posService: PosService,
    private readonly cashiersService: PosCashiersService,
    private readonly ledgerService: PosLedgerService,
    private readonly shiftsService: PosShiftsService,
  ) {}

  @Get(':businessId/cashiers')
  @RequireAccess('pos', 'read')
  listCashiers(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.cashiersService.listCashiersAndSettings(orgId, businessId);
  }

  @Post(':businessId/cashiers')
  @RequireAccess('pos', 'manage')
  createCashier(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateCashierDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.cashiersService.createCashier(orgId, businessId, dto, user);
  }

  @Patch(':businessId/cashiers/settings')
  @RequireAccess('pos', 'manage')
  updateCashierSettings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: UpdateCashierSettingsDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.cashiersService.updateSettings(orgId, businessId, dto, user);
  }

  @Patch(':businessId/cashiers/:cashierId')
  @RequireAccess('pos', 'manage')
  updateCashier(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, cashierId }: BusinessCashierParamsDto,
    @Body() dto: UpdateCashierDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.cashiersService.updateCashier(
      orgId,
      businessId,
      cashierId,
      dto,
      user,
    );
  }

  @Post(':businessId/cashiers/verify-pin')
  @RequireAccess('pos', 'operate')
  verifyCashierPin(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: VerifyCashierPinDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.cashiersService.verifyPin(orgId, businessId, dto, user);
  }

  @Post(':businessId/cashiers/lock')
  @RequireAccess('pos', 'operate')
  lockCashierSession(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.cashiersService.lockCashierSession(
      orgId,
      businessId,
      cashierToken,
      user,
    );
  }

  @Get(':businessId/otc-items')
  @RequireAccess('pos', 'read')
  listOtcItems(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: PosOtcItemsQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.posService.listOtcItems(
      orgId,
      businessId,
      Boolean(query.includeInactive),
    );
  }

  @Post(':businessId/otc-items')
  @RequireAccess('pos', 'manage')
  createOtcItem(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateOtcItemDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.posService.createOtcItem(orgId, businessId, dto);
  }

  @Patch(':businessId/otc-items/:itemId')
  @RequireAccess('pos', 'manage')
  updateOtcItem(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, itemId }: BusinessItemParamsDto,
    @Body() dto: UpdateOtcItemDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.posService.updateOtcItem(orgId, businessId, itemId, dto);
  }

  @Delete(':businessId/otc-items/:itemId')
  @RequireAccess('pos', 'manage')
  deleteOtcItem(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, itemId }: BusinessItemParamsDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.posService.deleteOtcItem(orgId, businessId, itemId);
  }

  @Put(':businessId/otc-items/:itemId/recipe')
  @RequireAccess('pos', 'manage')
  setOtcItemRecipe(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, itemId }: BusinessItemParamsDto,
    @Body() dto: SetOtcRecipeDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.posService.setOtcItemRecipe(orgId, businessId, itemId, dto);
  }

  @Get(':businessId/daily-summary')
  @RequireAccess('pos', 'read')
  getDailySummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: PosDailySummaryQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.posService.getDailySummary(orgId, businessId, query.date);
  }

  @Post(':businessId/checkout')
  @RequireAccess('pos', 'operate')
  checkout(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CheckoutDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.posService.checkout(orgId, businessId, dto, user?.userId, {
      cashierToken,
      user,
    });
  }

  @Get(':businessId/orders')
  @RequireAccess('pos', 'read')
  getOrders(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: PosOrdersQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.posService.getOrders(orgId, businessId, query.limit ?? 50);
  }

  @Get('order/:id')
  @RequireAccess('pos', 'read')
  async getOrderById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const order = await this.posService.getOrderById(orgId, id);
    assertEntityScope(user, 'pos', 'read', { businessId: order.businessId });
    return order;
  }

  @Get('order/:id/receipt')
  @RequireAccess('pos', 'read')
  async getPrintableReceipt(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const order = await this.posService.getOrderById(orgId, id);
    assertEntityScope(user, 'pos', 'read', { businessId: order.businessId });
    return this.posService.getPrintableReceipt(orgId, id);
  }

  @Post('order/:id/print')
  @RequireAccess('pos', 'operate')
  async recordOrderPrint(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RecordPrintDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    const order = await this.posService.getOrderById(orgId, id);
    assertEntityScope(user, 'pos', 'operate', { businessId: order.businessId });
    return this.shiftsService.recordReceiptPrint(orgId, id, dto, user?.userId, {
      cashierToken,
      user,
    });
  }

  @Post('order/:id/void')
  @RequireAccess('pos', 'manage')
  async voidOrder(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: VoidOrderDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    const order = await this.posService.getOrderById(orgId, id);
    assertEntityScope(user, 'pos', 'manage', { businessId: order.businessId });
    return this.posService.voidOrder(orgId, id, dto, user?.userId, {
      cashierToken,
      user,
    });
  }

  @Patch('order/:orderId/payments/:paymentId')
  @RequireAccess('pos', 'operate')
  async updateOrderPaymentState(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { orderId, paymentId }: OrderPaymentParamsDto,
    @Body() dto: UpdatePaymentStateDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    const order = await this.posService.getOrderById(orgId, orderId);
    assertEntityScope(user, 'pos', 'operate', { businessId: order.businessId });
    return this.ledgerService.updateOrderPaymentState(
      orgId,
      orderId,
      paymentId,
      dto,
      user?.userId,
      { cashierToken, user },
    );
  }

  @Post('order/:id/returns')
  @RequireAccess('pos', 'manage')
  async createPartialReturn(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CreateSalesReturnDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    const order = await this.posService.getOrderById(orgId, id);
    assertEntityScope(user, 'pos', 'manage', { businessId: order.businessId });
    return this.ledgerService.createPartialReturn(
      orgId,
      id,
      dto,
      user?.userId,
      { cashierToken, user },
    );
  }

  // Held / Parked Orders
  @Get(':businessId/held-orders')
  @RequireAccess('pos', 'read')
  listHeldOrders(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.ledgerService.listHeldOrders(orgId, businessId);
  }

  @Post(':businessId/held-orders')
  @RequireAccess('pos', 'operate')
  createHeldOrder(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateHeldOrderDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ledgerService.createHeldOrder(
      orgId,
      businessId,
      dto,
      cashierToken,
      user,
    );
  }

  @Post(':businessId/held-orders/:holdId/resume')
  @RequireAccess('pos', 'operate')
  resumeHeldOrder(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, holdId }: BusinessHoldParamsDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ledgerService.resumeHeldOrder(orgId, businessId, holdId);
  }

  @Delete(':businessId/held-orders/:holdId')
  @RequireAccess('pos', 'operate')
  cancelHeldOrder(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, holdId }: BusinessHoldParamsDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ledgerService.cancelHeldOrder(orgId, businessId, holdId, user);
  }

  // Customers (Advances & Credit Ledger)
  @Get(':businessId/customers')
  @RequireAccess('pos', 'read')
  listCustomers(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() { search }: PosCustomersQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.ledgerService.listCustomers(orgId, businessId, search);
  }

  @Post(':businessId/customers')
  @RequireAccess('pos', 'operate')
  createCustomer(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreatePosCustomerDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ledgerService.createCustomer(orgId, businessId, dto, user);
  }

  @Patch(':businessId/customers/:customerId')
  @RequireAccess('pos', 'operate')
  updateCustomer(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, customerId }: BusinessCustomerParamsDto,
    @Body() dto: UpdatePosCustomerDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ledgerService.updateCustomer(
      orgId,
      businessId,
      customerId,
      dto,
      user,
    );
  }

  @Get(':businessId/customers/:customerId/ledger')
  @RequireAccess('pos', 'read')
  getCustomerLedger(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, customerId }: BusinessCustomerParamsDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.ledgerService.getCustomerLedger(orgId, businessId, customerId);
  }

  @Post(':businessId/customers/:customerId/payments')
  @RequireAccess('pos', 'operate')
  recordCustomerPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, customerId }: BusinessCustomerParamsDto,
    @Body() dto: RecordCustomerPaymentDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ledgerService.recordCustomerPayment(
      orgId,
      businessId,
      customerId,
      dto,
      user?.userId,
      { cashierToken, user },
    );
  }

  @Patch(':businessId/customers/:customerId/payments/:paymentId')
  @RequireAccess('pos', 'operate')
  updateCustomerPaymentState(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param()
    { businessId, customerId, paymentId }: BusinessCustomerPaymentParamsDto,
    @Body() dto: UpdatePaymentStateDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ledgerService.updateCustomerPaymentState(
      orgId,
      businessId,
      customerId,
      paymentId,
      dto,
      user?.userId,
      { cashierToken, user },
    );
  }

  @Get(':businessId/shifts')
  @RequireAccess('pos', 'read')
  listShifts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: ListShiftsQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.shiftsService.listShifts(orgId, businessId, query);
  }

  @Post(':businessId/shifts/open')
  @RequireAccess('pos', 'operate')
  openShift(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: OpenShiftDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.shiftsService.openShift(orgId, businessId, dto, user?.userId, {
      cashierToken,
      user,
    });
  }

  @Post(':businessId/shifts/:shiftId/close')
  @RequireAccess('pos', 'operate')
  closeShift(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, shiftId }: BusinessShiftParamsDto,
    @Body() dto: CloseShiftDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.shiftsService.closeShift(
      orgId,
      businessId,
      shiftId,
      dto,
      user?.userId,
      { cashierToken, user },
    );
  }

  @Post(':businessId/drawer/kick')
  @RequireAccess('pos', 'operate')
  kickCashDrawer(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: KickCashDrawerDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.shiftsService.kickCashDrawer(
      orgId,
      businessId,
      dto,
      user?.userId,
      { cashierToken, user },
    );
  }
}
