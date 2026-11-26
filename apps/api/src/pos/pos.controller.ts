import { Controller, Get, Post, Param, Body, Query } from '@nestjs/common';
import { PosService } from './pos.service.js';
import { CheckoutDto } from './dto/checkout.dto.js';

@Controller('pos')
export class PosController {
  constructor(private readonly posService: PosService) {}

  @Post(':businessId/checkout')
  checkout(
    @Param('businessId') businessId: string,
    @Body() dto: CheckoutDto,
  ) {
    return this.posService.checkout(businessId, dto);
  }

  @Get(':businessId/orders')
  getOrders(
    @Param('businessId') businessId: string,
    @Query('limit') limit?: string,
  ) {
    const limitNum = limit ? parseInt(limit, 10) : 50;
    return this.posService.getOrders(businessId, limitNum);
  }

  @Get('order/:id')
  getOrderById(@Param('id') id: string) {
    return this.posService.getOrderById(id);
  }

  @Get('order/:id/receipt')
  getPrintableReceipt(@Param('id') id: string) {
    return this.posService.getPrintableReceipt(id);
  }
}
