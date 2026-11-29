import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { RentChargeStatus } from '../common/types.js';
import { AllocatePaymentDto } from './dto/allocate-payment.dto.js';
import { CreateAdjustmentDto } from './dto/create-adjustment.dto.js';
import { CreateChargeDto } from './dto/create-charge.dto.js';
import { GenerateChargesDto } from './dto/generate-charges.dto.js';
import { RecordPaymentDto } from './dto/record-payment.dto.js';
import { ReversePaymentDto } from './dto/reverse-payment.dto.js';
import { RentService } from './rent.service.js';

@Controller('rent')
export class RentController {
  constructor(private readonly rentService: RentService) {}

  @Get('summary')
  getSummary(
    @CurrentOrg() orgId: string,
    @Query('upcomingDays') upcomingDays?: string,
  ) {
    const parsedDays = upcomingDays ? Number.parseInt(upcomingDays, 10) : 7;
    return this.rentService.getSummary(orgId, Number.isFinite(parsedDays) ? parsedDays : 7);
  }

  @Get('charges')
  getCharges(
    @CurrentOrg() orgId: string,
    @Query('leaseId') leaseId?: string,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: RentChargeStatus,
    @Query('overdueOnly') overdueOnly?: string,
  ) {
    return this.rentService.getCharges(orgId, {
      leaseId,
      tenantId,
      status,
      overdueOnly: overdueOnly === 'true',
    });
  }

  @Get('charges/:id')
  getCharge(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.rentService.getChargeById(orgId, id);
  }

  @Post('charges/generate')
  generateCharges(@CurrentOrg() orgId: string, @Body() dto: GenerateChargesDto) {
    return this.rentService.generateRentCharges(orgId, dto);
  }

  @Post('charges')
  createCharge(@CurrentOrg() orgId: string, @Body() dto: CreateChargeDto) {
    return this.rentService.createManualCharge(orgId, dto);
  }

  @Post('charges/:id/adjustments')
  addAdjustment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CreateAdjustmentDto,
  ) {
    return this.rentService.addAdjustment(orgId, id, dto, user?.userId);
  }

  @Get('payments')
  getPayments(
    @CurrentOrg() orgId: string,
    @Query('leaseId') leaseId?: string,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: 'posted' | 'reversed',
  ) {
    return this.rentService.getPayments(orgId, { leaseId, tenantId, status });
  }

  @Get('payments/:id')
  getPayment(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.rentService.getPaymentById(orgId, id);
  }

  @Post('payments')
  recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: RecordPaymentDto,
  ) {
    return this.rentService.recordPayment(orgId, dto, user?.userId);
  }

  @Post('payments/:id/allocate')
  allocatePayment(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: AllocatePaymentDto,
  ) {
    return this.rentService.allocatePayment(orgId, id, dto);
  }

  @Post('payments/:id/reverse')
  reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: ReversePaymentDto,
  ) {
    return this.rentService.reversePayment(orgId, id, dto, user?.userId);
  }
}
