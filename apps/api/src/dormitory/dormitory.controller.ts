import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  assertAnyEntityScope,
  assertEntityScope,
  assertOrgScope,
  getAllowedScopeIds,
  hasScopeAccess,
} from '../auth/access-control.util.js';
import { CurrentUser, RequireAccess, RequiresModule } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type {
  AccessLevel,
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

@RequiresModule('dormitory')
@Controller('dormitory')
export class DormitoryController {
  constructor(private readonly dormitoryService: DormitoryService) {}

  private getScopeFilter(user: AuthenticatedUser | undefined) {
    return {
      businessIds: getAllowedScopeIds(user, 'dormitory', 'business', 'read'),
      propertyIds: getAllowedScopeIds(user, 'dormitory', 'property', 'read'),
    };
  }

  private assertTargetScope(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    target: { businessId?: string | null; propertyId?: string | null },
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') return;
    if (
      target.businessId &&
      hasScopeAccess(user, 'dormitory', level, { businessId: target.businessId })
    ) {
      return;
    }
    if (
      target.propertyId &&
      hasScopeAccess(user, 'dormitory', level, { propertyId: target.propertyId })
    ) {
      return;
    }
    if (target.businessId) {
      assertEntityScope(user, 'dormitory', level, { businessId: target.businessId });
      return;
    }
    if (target.propertyId) {
      assertEntityScope(user, 'dormitory', level, { propertyId: target.propertyId });
      return;
    }
    assertOrgScope(user, 'dormitory', level);
  }

  private filterBedsByScope<T extends { businessId?: string | null; propertyId: string | null }>(
    user: AuthenticatedUser | undefined,
    beds: T[],
  ): T[] {
    if (!user?.memberRole || user.memberRole === 'owner') return beds;
    const { businessIds, propertyIds } = this.getScopeFilter(user);
    if (businessIds === 'all' && propertyIds === 'all') return beds;
    const bizSet = businessIds === 'all' ? null : new Set(businessIds);
    const propSet = propertyIds === 'all' ? null : new Set(propertyIds);
    return beds.filter(
      (b) =>
        (b.businessId && (bizSet === null || bizSet.has(b.businessId))) ||
        (b.propertyId && (propSet === null || propSet.has(b.propertyId))),
    );
  }

  @Get('summary')
  @RequireAccess('dormitory', 'read')
  getSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.dormitoryService.getSummary(orgId, this.getScopeFilter(user));
  }

  @Get('beds/unconfigured')
  @RequireAccess('dormitory', 'read')
  async getUnconfiguredSpaces(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    const spaces = await this.dormitoryService.getUnconfiguredSpaces(orgId);
    const allowedProps = getAllowedScopeIds(user, 'dormitory', 'property', 'read');
    if (allowedProps === 'all') return spaces;
    const propSet = new Set(allowedProps);
    return spaces.filter((s) => Boolean(s.propertyId && propSet.has(s.propertyId)));
  }

  @Get('beds/available')
  @RequireAccess('dormitory', 'read')
  async getAvailableBeds(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate?: string,
  ) {
    const beds = await this.dormitoryService.getAvailableBeds(orgId, startDate, endDate);
    return this.filterBedsByScope(user, beds);
  }

  @Get('beds')
  @RequireAccess('dormitory', 'read')
  async getBeds(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('propertyId') propertyId?: string,
    @Query('businessId') businessId?: string,
    @Query('operationalStatus') operationalStatus?: DormOperationalStatus,
    @Query('housekeepingStatus') housekeepingStatus?: DormHousekeepingStatus,
    @Query('genderPolicy') genderPolicy?: DormGenderPolicy,
  ) {
    if (propertyId) assertEntityScope(user, 'dormitory', 'read', { propertyId });
    if (businessId) assertEntityScope(user, 'dormitory', 'read', { businessId });
    const beds = await this.dormitoryService.getBeds(orgId, {
      propertyId,
      businessId,
      operationalStatus,
      housekeepingStatus,
      genderPolicy,
    });
    return this.filterBedsByScope(user, beds);
  }

  @Post('beds')
  @RequireAccess('dormitory', 'manage')
  async configureBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: ConfigureDormBedDto,
  ) {
    const propertyId = dto.spaceId
      ? await this.dormitoryService.getSpacePropertyId(orgId, dto.spaceId)
      : null;
    this.assertTargetScope(user, 'manage', {
      businessId: dto.businessId ?? null,
      propertyId,
    });
    return this.dormitoryService.configureBed(orgId, dto);
  }

  @Patch('beds/:id')
  @RequireAccess('dormitory', 'manage')
  async updateBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateDormBedDto,
  ) {
    const scope = await this.dormitoryService.getBedScope(orgId, id);
    if (scope.businessId || scope.propertyId) {
      this.assertTargetScope(user, 'manage', scope);
    } else {
      assertOrgScope(user, 'dormitory', 'manage');
    }
    return this.dormitoryService.updateBed(orgId, id, dto);
  }

  @Get('residents')
  @RequireAccess('dormitory', 'read')
  getResidents(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('search') search?: string,
  ) {
    return this.dormitoryService.getResidents(orgId, search, this.getScopeFilter(user));
  }

  @Post('residents')
  @RequireAccess('dormitory', 'operate')
  createResident(@CurrentOrg() orgId: string, @Body() dto: CreateDormResidentDto) {
    return this.dormitoryService.createResident(orgId, dto);
  }

  @Patch('residents/:id')
  @RequireAccess('dormitory', 'operate')
  async updateResident(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateDormResidentDto,
  ) {
    const targets = await this.dormitoryService.getResidentScope(orgId, id);
    assertAnyEntityScope(user, 'dormitory', 'operate', targets, 'resident');
    return this.dormitoryService.updateResident(orgId, id, dto);
  }

  @Get('allocations')
  @RequireAccess('dormitory', 'read')
  getAllocations(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('status') status?: DormAllocationStatus,
    @Query('bedId') bedId?: string,
    @Query('residentId') residentId?: string,
  ) {
    return this.dormitoryService.getAllocations(orgId, {
      status,
      bedId,
      residentId,
      scope: this.getScopeFilter(user),
    });
  }

  @Get('allocations/:id')
  @RequireAccess('dormitory', 'read')
  async getAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const allocation = await this.dormitoryService.getAllocationById(orgId, id);
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'read', scope);
    return allocation;
  }

  @Post('allocations')
  @RequireAccess('dormitory', 'operate')
  async createAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getBedScope(orgId, dto.bedId);
    this.assertTargetScope(user, 'operate', scope);
    // A resident already allocated elsewhere may only be re-allocated by someone
    // who can access that allocation. Brand-new/unassigned residents can be placed here.
    const residentTargets = await this.dormitoryService.getResidentScope(orgId, dto.residentId);
    if (residentTargets.length > 0) {
      assertAnyEntityScope(user, 'dormitory', 'operate', residentTargets, 'resident');
    }
    return this.dormitoryService.createAllocation(orgId, dto, user?.userId);
  }

  @Post('allocations/:id/move-in')
  @RequireAccess('dormitory', 'operate')
  async moveInAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.moveInAllocation(orgId, id);
  }

  @Post('allocations/:id/move-out')
  @RequireAccess('dormitory', 'operate')
  async moveOutAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: MoveOutDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.moveOutAllocation(orgId, id, dto);
  }

  @Post('allocations/:id/transfer')
  @RequireAccess('dormitory', 'manage')
  async transferBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: TransferDormBedDto,
  ) {
    const fromScope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', fromScope);
    const targetScope = await this.dormitoryService.getBedScope(orgId, dto.targetBedId);
    this.assertTargetScope(user, 'manage', targetScope);
    return this.dormitoryService.transferBed(orgId, id, dto, user?.userId);
  }

  @Post('allocations/:id/cancel')
  @RequireAccess('dormitory', 'manage')
  async cancelAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CancelDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.cancelAllocation(orgId, id, dto);
  }

  @Post('allocations/:id/charges')
  @RequireAccess('dormitory', 'manage')
  async addFeeCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CreateDormFeeChargeDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.addFeeCharge(orgId, id, dto, user?.userId);
  }

  @Post('allocations/:id/payments')
  @RequireAccess('dormitory', 'operate')
  async recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordDormPaymentDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.recordPayment(orgId, id, dto, user?.userId);
  }

  @Post('payments/:paymentId/reverse')
  @RequireAccess('dormitory', 'manage')
  async reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('paymentId') paymentId: string,
    @Body() dto: ReverseDormPaymentDto,
  ) {
    const scope = await this.dormitoryService.getPaymentScope(orgId, paymentId);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.reversePayment(orgId, paymentId, dto, user?.userId);
  }

  @Post('allocations/:id/deposits')
  @RequireAccess('dormitory', 'manage')
  async recordDeposit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordDormDepositDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.recordDeposit(orgId, id, dto, user?.userId);
  }
}
