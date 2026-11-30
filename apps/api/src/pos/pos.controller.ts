import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { CreateOtcItemDto, UpdateOtcItemDto } from './dto/otc-item.dto.js';
import { SetOtcRecipeDto } from './dto/recipe.dto.js';
import { VoidOrderDto } from './dto/void-order.dto.js';
import { PosService } from './pos.service.js';

@Controller('pos')
export class PosController {
  constructor(private readonly posService: PosService) {}

  @Get(':businessId/otc-items')
  listOtcItems(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.posService.listOtcItems(
      orgId,
      businessId,
      includeInactive === 'true',
    );
  }

  @Post(':businessId/otc-items')
  createOtcItem(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Body() dto: CreateOtcItemDto,
  ) {
    return this.posService.createOtcItem(orgId, businessId, dto);
  }

  @Patch(':businessId/otc-items/:itemId')
  updateOtcItem(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateOtcItemDto,
  ) {
    return this.posService.updateOtcItem(orgId, businessId, itemId, dto);
  }

  @Delete(':businessId/otc-items/:itemId')
  deleteOtcItem(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Param('itemId') itemId: string,
  ) {
    return this.posService.deleteOtcItem(orgId, businessId, itemId);
  }

  @Put(':businessId/otc-items/:itemId/recipe')
  setOtcItemRecipe(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Param('itemId') itemId: string,
    @Body() dto: SetOtcRecipeDto,
  ) {
    return this.posService.setOtcItemRecipe(orgId, businessId, itemId, dto);
  }

  @Get(':businessId/daily-summary')
  getDailySummary(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Query('date') date?: string,
  ) {
    return this.posService.getDailySummary(orgId, businessId, date);
  }

  @Post(':businessId/checkout')
  checkout(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('businessId') businessId: string,
    @Body() dto: CheckoutDto,
  ) {
    return this.posService.checkout(orgId, businessId, dto, user?.userId);
  }

  @Get(':businessId/orders')
  getOrders(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? parseInt(limit, 10) : 50;
    const limitNum = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50;
    return this.posService.getOrders(orgId, businessId, limitNum);
  }

  @Get('order/:id')
  getOrderById(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.posService.getOrderById(orgId, id);
  }

  @Get('order/:id/receipt')
  getPrintableReceipt(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.posService.getPrintableReceipt(orgId, id);
  }

  @Post('order/:id/void')
  voidOrder(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: VoidOrderDto,
  ) {
    return this.posService.voidOrder(orgId, id, dto, user?.userId);
  }
}
