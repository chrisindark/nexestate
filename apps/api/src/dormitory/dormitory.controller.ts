import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type {
  DormAllocationStatus,
  DormGenderPolicy,
  DormHousekeepingStatus,
  DormOperationalStatus,
} from '../common/types.js';
import {
  CancelDormAllocationDto,
  CreateDormAllocationDto,
  MoveOutDormAllocationDto,
  TransferDormBedDto,
} from './dto/allocation.dto.js';
import { ConfigureDormBedDto, UpdateDormBedDto } from './dto/bed.dto.js';
import {
  CreateDormFeeChargeDto,
  RecordDormDepositDto,
  RecordDormPaymentDto,
  ReverseDormPaymentDto,
} from './dto/fee.dto.js';
import { CreateDormResidentDto, UpdateDormResidentDto } from './dto/resident.dto.js';
import { DormitoryService } from './dormitory.service.js';

@Controller('dormitory')
export class DormitoryController {
  constructor(private readonly dormitoryService: DormitoryService) {}

  @Get('summary')
  getSummary(@CurrentOrg() orgId: string) {
    return this.dormitoryService.getSummary(orgId);
  }

  @Get('beds/unconfigured')
  getUnconfiguredSpaces(@CurrentOrg() orgId: string) {
    return this.dormitoryService.getUnconfiguredSpaces(orgId);
  }

  @Get('beds/available')
  getAvailableBeds(
    @CurrentOrg() orgId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.dormitoryService.getAvailableBeds(orgId, startDate, endDate);
  }

  @Get('beds')
  getBeds(
    @CurrentOrg() orgId: string,
    @Query('propertyId') propertyId?: string,
    @Query('operationalStatus') operationalStatus?: DormOperationalStatus,
    @Query('housekeepingStatus') housekeepingStatus?: DormHousekeepingStatus,
    @Query('genderPolicy') genderPolicy?: DormGenderPolicy,
  ) {
    return this.dormitoryService.getBeds(orgId, {
      propertyId,
      operationalStatus,
      housekeepingStatus,
      genderPolicy,
    });
  }

  @Post('beds')
  configureBed(@CurrentOrg() orgId: string, @Body() dto: ConfigureDormBedDto) {
    return this.dormitoryService.configureBed(orgId, dto);
  }

  @Patch('beds/:id')
  updateBed(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateDormBedDto,
  ) {
    return this.dormitoryService.updateBed(orgId, id, dto);
  }

  @Get('residents')
  getResidents(@CurrentOrg() orgId: string, @Query('search') search?: string) {
    return this.dormitoryService.getResidents(orgId, search);
  }

  @Post('residents')
  createResident(@CurrentOrg() orgId: string, @Body() dto: CreateDormResidentDto) {
    return this.dormitoryService.createResident(orgId, dto);
  }

  @Patch('residents/:id')
  updateResident(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateDormResidentDto,
  ) {
    return this.dormitoryService.updateResident(orgId, id, dto);
  }

  @Get('allocations')
  getAllocations(
    @CurrentOrg() orgId: string,
    @Query('status') status?: DormAllocationStatus,
    @Query('bedId') bedId?: string,
    @Query('residentId') residentId?: string,
  ) {
    return this.dormitoryService.getAllocations(orgId, {
      status,
      bedId,
      residentId,
    });
  }

  @Get('allocations/:id')
  getAllocation(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.dormitoryService.getAllocationById(orgId, id);
  }

  @Post('allocations')
  createAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateDormAllocationDto,
  ) {
    return this.dormitoryService.createAllocation(orgId, dto, user?.userId);
  }

  @Post('allocations/:id/move-in')
  moveInAllocation(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.dormitoryService.moveInAllocation(orgId, id);
  }

  @Post('allocations/:id/move-out')
  moveOutAllocation(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: MoveOutDormAllocationDto,
  ) {
    return this.dormitoryService.moveOutAllocation(orgId, id, dto);
  }

  @Post('allocations/:id/transfer')
  transferBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: TransferDormBedDto,
  ) {
    return this.dormitoryService.transferBed(orgId, id, dto, user?.userId);
  }

  @Post('allocations/:id/cancel')
  cancelAllocation(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: CancelDormAllocationDto,
  ) {
    return this.dormitoryService.cancelAllocation(orgId, id, dto);
  }

  @Post('allocations/:id/charges')
  addFeeCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CreateDormFeeChargeDto,
  ) {
    return this.dormitoryService.addFeeCharge(orgId, id, dto, user?.userId);
  }

  @Post('allocations/:id/payments')
  recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordDormPaymentDto,
  ) {
    return this.dormitoryService.recordPayment(orgId, id, dto, user?.userId);
  }

  @Post('payments/:paymentId/reverse')
  reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('paymentId') paymentId: string,
    @Body() dto: ReverseDormPaymentDto,
  ) {
    return this.dormitoryService.reversePayment(orgId, paymentId, dto, user?.userId);
  }

  @Post('allocations/:id/deposits')
  recordDeposit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordDormDepositDto,
  ) {
    return this.dormitoryService.recordDeposit(orgId, id, dto, user?.userId);
  }
}
