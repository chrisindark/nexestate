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
  PosDailySummaryQueryDto,
  PosOrdersQueryDto,
  PosOtcItemsQueryDto,
} from './dto/pos-query.dto.js';
import { SetOtcRecipeDto } from './dto/recipe.dto.js';
import { VoidOrderDto } from './dto/void-order.dto.js';
import {
  POS_CASHIER_TOKEN_HEADER,
  PosCashiersService,
} from './pos-cashiers.service.js';
import { PosService } from './pos.service.js';

@RequiresModule('pos')
@Controller('pos')
export class PosController {
  constructor(
    private readonly posService: PosService,
    private readonly cashiersService: PosCashiersService,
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
}
