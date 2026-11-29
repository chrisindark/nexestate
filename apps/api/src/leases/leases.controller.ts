import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { LeaseStatus } from '../common/types.js';
import { CreateLeaseDto } from './dto/create-lease.dto.js';
import { RecordDepositDto } from './dto/record-deposit.dto.js';
import { RenewLeaseDto } from './dto/renew-lease.dto.js';
import { TerminateLeaseDto } from './dto/terminate-lease.dto.js';
import { UpdateLeaseDto } from './dto/update-lease.dto.js';
import { LeasesService } from './leases.service.js';

@Controller('leases')
export class LeasesController {
  constructor(private readonly leasesService: LeasesService) {}

  @Get()
  findAll(
    @CurrentOrg() orgId: string,
    @Query('status') status?: LeaseStatus,
    @Query('tenantId') tenantId?: string,
    @Query('spaceId') spaceId?: string,
    @Query('expiringWithinDays') expiringWithinDays?: string,
  ) {
    const days =
      expiringWithinDays !== undefined ? Number.parseInt(expiringWithinDays, 10) : undefined;
    return this.leasesService.getAllLeases(orgId, {
      status,
      tenantId,
      spaceId,
      expiringWithinDays: days,
    });
  }

  @Get(':id')
  findOne(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.leasesService.getLeaseById(orgId, id);
  }

  @Post()
  create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateLeaseDto,
  ) {
    return this.leasesService.createLease(orgId, dto, user?.userId);
  }

  @Put(':id')
  update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateLeaseDto,
  ) {
    return this.leasesService.updateLease(orgId, id, dto, user?.userId);
  }

  @Post(':id/renew')
  renew(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RenewLeaseDto,
  ) {
    return this.leasesService.renewLease(orgId, id, dto, user?.userId);
  }

  @Post(':id/activate')
  activate(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.leasesService.activateLease(orgId, id);
  }

  @Post(':id/expire')
  expire(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.leasesService.expireLease(orgId, id);
  }

  @Post(':id/terminate')
  terminate(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: TerminateLeaseDto,
  ) {
    return this.leasesService.terminateLease(orgId, id, dto);
  }

  @Post(':id/deposits')
  recordDeposit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordDepositDto,
  ) {
    return this.leasesService.recordDepositTransaction(orgId, id, dto, user?.userId);
  }
}
