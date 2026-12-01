import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { assertEntityScope } from '../auth/access-control.util.js';
import { CurrentUser, RequireAccess, RequiresModule } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { CreateOtcItemDto, UpdateOtcItemDto } from './dto/otc-item.dto.js';
import { SetOtcRecipeDto } from './dto/recipe.dto.js';
import { VoidOrderDto } from './dto/void-order.dto.js';
import { PosService } from './pos.service.js';

@RequiresModule('pos')
@Controller('pos')
export class PosController {
  constructor(private readonly posService: PosService) {}

  @Get(':businessId/otc-items')
  @RequireAccess('pos', 'read')
  listOtcItems(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.posService.listOtcItems(
      orgId,
      businessId,
      includeInactive === 'true',
    );
  }

  @Post(':businessId/otc-items')
  @RequireAccess('pos', 'manage')
  createOtcItem(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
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
    @Param('businessId') businessId: string,
    @Param('itemId') itemId: string,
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
    @Param('businessId') businessId: string,
    @Param('itemId') itemId: string,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.posService.deleteOtcItem(orgId, businessId, itemId);
  }

  @Put(':businessId/otc-items/:itemId/recipe')
  @RequireAccess('pos', 'manage')
  setOtcItemRecipe(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Param('itemId') itemId: string,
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
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.posService.getDailySummary(orgId, businessId, date);
  }

  @Post(':businessId/checkout')
  @RequireAccess('pos', 'operate')
  checkout(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Body() dto: CheckoutDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.posService.checkout(orgId, businessId, dto, user?.userId);
  }

  @Get(':businessId/orders')
  @RequireAccess('pos', 'read')
  getOrders(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Query('limit') limit?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const parsedLimit = limit ? parseInt(limit, 10) : 50;
    const limitNum = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50;
    return this.posService.getOrders(orgId, businessId, limitNum);
  }

  @Get('order/:id')
  @RequireAccess('pos', 'read')
  async getOrderById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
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
    @Param('id') id: string,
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
    @Param('id') id: string,
    @Body() dto: VoidOrderDto,
  ) {
    const order = await this.posService.getOrderById(orgId, id);
    assertEntityScope(user, 'pos', 'manage', { businessId: order.businessId });
    return this.posService.voidOrder(orgId, id, dto, user?.userId);
  }
}
