import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  assertAnyEntityScope,
  assertEntityScope,
  assertOrgScope,
  getAllowedScopeIds,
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
import {
  ChargeIdParamDto,
  IdParamDto,
  PaymentIdParamDto,
} from '../common/dto/params.dto.js';
import { RevealIdProofDto } from '../common/dto/pii.dto.js';
import type { AccessLevel } from '../common/types.js';
import {
  CancelDormAllocationDto,
  CreateDormAllocationDto,
  ExtendDormAllocationDto,
  MoveOutDormAllocationDto,
  RevertMoveInDormAllocationDto,
  TransferDormBedDto,
  UpdateDormAllocationDto,
} from './dto/allocation.dto.js';
import { ConfigureDormBedDto, UpdateDormBedDto } from './dto/bed.dto.js';
import {
  AvailableDormBedsQueryDto,
  DormAllocationsQueryDto,
  DormBedsQueryDto,
  DormFloorAvailabilityQueryDto,
  DormResidentsQueryDto,
  DormRoomsQueryDto,
} from './dto/dormitory-query.dto.js';
import { ConfigureDormRoomDto, UpdateDormRoomDto } from './dto/room.dto.js';
import {
  CreateDormFeeChargeDto,
  RecordDormDepositDto,
  RecordDormPaymentDto,
  ReverseDormPaymentDto,
  VoidDormFeeChargeDto,
} from './dto/fee.dto.js';
import {
  CreateDormResidentDto,
  UpdateDormResidentDto,
} from './dto/resident.dto.js';
import { DormitoryService } from './dormitory.service.js';

@RequiresModule('dormitory')
@Controller('dormitory')
export class DormitoryController {
  constructor(private readonly dormitoryService: DormitoryService) {}

  private assertTargetScope(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    target: { businessId?: string | null; propertyId?: string | null },
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') return;
    if (
      target.businessId &&
      hasScopeAccess(user, 'dormitory', level, {
        businessId: target.businessId,
      })
    ) {
      return;
    }
    if (
      target.propertyId &&
      hasScopeAccess(user, 'dormitory', level, {
        propertyId: target.propertyId,
      })
    ) {
      return;
    }
    if (target.businessId) {
      assertEntityScope(user, 'dormitory', level, {
        businessId: target.businessId,
      });
      return;
    }
    if (target.propertyId) {
      assertEntityScope(user, 'dormitory', level, {
        propertyId: target.propertyId,
      });
      return;
    }
    assertOrgScope(user, 'dormitory', level);
  }

  private filterBedsByScope<
    T extends { businessId?: string | null; propertyId: string | null },
  >(user: AuthenticatedUser | undefined, beds: T[]): T[] {
    if (!user?.memberRole || user.memberRole === 'owner') return beds;
    const { businessIds, propertyIds } = getBusinessAndPropertyScope(
      user,
      'dormitory',
    );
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
    return this.dormitoryService.getSummary(
      orgId,
      getBusinessAndPropertyScope(user, 'dormitory'),
    );
  }

  @Get('rooms/unconfigured')
  @RequireAccess('dormitory', 'read')
  async getUnconfiguredSpaces(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    const spaces = await this.dormitoryService.getUnconfiguredSpaces(orgId);
    const allowedProps = getAllowedScopeIds(
      user,
      'dormitory',
      'property',
      'read',
    );
    if (allowedProps === 'all') return spaces;
    const propSet = new Set(allowedProps);
    return spaces.filter((s) =>
      Boolean(s.propertyId && propSet.has(s.propertyId)),
    );
  }

  @Get('rooms')
  @RequireAccess('dormitory', 'read')
  async getRooms(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: DormRoomsQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'dormitory', 'read', {
        propertyId: query.propertyId,
      });
    }
    if (query.businessId) {
      assertEntityScope(user, 'dormitory', 'read', {
        businessId: query.businessId,
      });
    }
    const rooms = await this.dormitoryService.getRooms(orgId, query);
    return this.filterBedsByScope(user, rooms);
  }

  @Post('rooms')
  @RequireAccess('dormitory', 'manage')
  async configureRoom(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: ConfigureDormRoomDto,
  ) {
    const propertyId = dto.spaceId
      ? await this.dormitoryService.getSpacePropertyId(orgId, dto.spaceId)
      : null;
    this.assertTargetScope(user, 'manage', {
      businessId: dto.businessId ?? null,
      propertyId,
    });
    return this.dormitoryService.configureRoom(orgId, dto);
  }

  @Patch('rooms/:id')
  @RequireAccess('dormitory', 'manage')
  async updateRoom(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateDormRoomDto,
  ) {
    const scope = await this.dormitoryService.getRoomScope(orgId, id);
    const nextBusinessId =
      dto.businessId === undefined
        ? (scope.businessId ?? null)
        : dto.businessId;
    const nextPropertyId =
      dto.spaceId === undefined
        ? (scope.propertyId ?? null)
        : dto.spaceId
          ? await this.dormitoryService.getSpacePropertyId(orgId, dto.spaceId)
          : null;
    if (nextBusinessId || nextPropertyId) {
      this.assertTargetScope(user, 'manage', {
        businessId: nextBusinessId,
        propertyId: nextPropertyId,
      });
    } else {
      assertOrgScope(user, 'dormitory', 'manage');
    }
    return this.dormitoryService.updateRoom(orgId, id, dto);
  }

  @Delete('rooms/:id')
  @RequireAccess('dormitory', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRoom(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const scope = await this.dormitoryService.getRoomScope(orgId, id);
    if (scope.businessId || scope.propertyId) {
      this.assertTargetScope(user, 'manage', scope);
    } else {
      assertOrgScope(user, 'dormitory', 'manage');
    }
    await this.dormitoryService.deleteRoom(orgId, id);
  }

  @Get('availability/floors')
  @RequireAccess('dormitory', 'read')
  async getFloorAvailability(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: DormFloorAvailabilityQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'dormitory', 'read', {
        propertyId: query.propertyId,
      });
    }
    const rows = await this.dormitoryService.getFloorAvailability(orgId, query);
    if (!user?.memberRole || user.memberRole === 'owner') return rows;
    const { businessIds, propertyIds } = getBusinessAndPropertyScope(
      user,
      'dormitory',
    );
    if (businessIds === 'all' && propertyIds === 'all') return rows;
    const bizSet = businessIds === 'all' ? null : new Set(businessIds);
    const propSet = propertyIds === 'all' ? null : new Set(propertyIds);
    return rows.filter(
      (r) =>
        (r.businessId && (bizSet === null || bizSet.has(r.businessId))) ||
        (r.propertyId && (propSet === null || propSet.has(r.propertyId))),
    );
  }

  @Get('beds/available')
  @RequireAccess('dormitory', 'read')
  async getAvailableBeds(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: AvailableDormBedsQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'dormitory', 'read', {
        propertyId: query.propertyId,
      });
    }
    const beds = await this.dormitoryService.getAvailableBeds(
      orgId,
      query.startDate,
      query.endDate,
      query,
    );
    return this.filterBedsByScope(user, beds);
  }

  @Get('beds')
  @RequireAccess('dormitory', 'read')
  async getBeds(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: DormBedsQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'dormitory', 'read', {
        propertyId: query.propertyId,
      });
    }
    if (query.businessId) {
      assertEntityScope(user, 'dormitory', 'read', {
        businessId: query.businessId,
      });
    }
    const beds = await this.dormitoryService.getBeds(orgId, query);
    return this.filterBedsByScope(user, beds);
  }

  @Post('beds')
  @RequireAccess('dormitory', 'manage')
  async configureBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: ConfigureDormBedDto,
  ) {
    const scope = await this.dormitoryService.getRoomScope(
      orgId,
      dto.dormRoomId,
    );
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.configureBed(orgId, dto);
  }

  @Patch('beds/:id')
  @RequireAccess('dormitory', 'manage')
  async updateBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateDormBedDto,
  ) {
    const scope = await this.dormitoryService.getBedScope(orgId, id);
    if (scope.businessId || scope.propertyId) {
      this.assertTargetScope(user, 'manage', scope);
    } else {
      assertOrgScope(user, 'dormitory', 'manage');
    }
    if (dto.dormRoomId) {
      const targetScope = await this.dormitoryService.getRoomScope(
        orgId,
        dto.dormRoomId,
      );
      this.assertTargetScope(user, 'manage', targetScope);
    }
    return this.dormitoryService.updateBed(orgId, id, dto);
  }

  @Delete('beds/:id')
  @RequireAccess('dormitory', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const scope = await this.dormitoryService.getBedScope(orgId, id);
    if (scope.businessId || scope.propertyId) {
      this.assertTargetScope(user, 'manage', scope);
    } else {
      assertOrgScope(user, 'dormitory', 'manage');
    }
    await this.dormitoryService.deleteBed(orgId, id);
  }

  @Get('residents')
  @RequireAccess('dormitory', 'read')
  getResidents(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: DormResidentsQueryDto,
  ) {
    return this.dormitoryService.getResidents(
      orgId,
      query.search,
      getBusinessAndPropertyScope(user, 'dormitory'),
      query.updatedSince,
    );
  }

  @Post('residents/:id/reveal-id')
  @RequireAccess('dormitory', 'manage')
  async revealResidentId(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RevealIdProofDto,
  ) {
    const targets = await this.dormitoryService.getResidentScope(orgId, id);
    if (targets.length > 0) {
      assertAnyEntityScope(user, 'dormitory', 'manage', targets, 'resident');
    } else {
      assertOrgScope(user, 'dormitory', 'manage');
    }
    return this.dormitoryService.revealResidentId(orgId, id, dto.reason, user);
  }

  @Post('residents')
  @RequireAccess('dormitory', 'operate')
  createResident(
    @CurrentOrg() orgId: string,
    @Body() dto: CreateDormResidentDto,
  ) {
    return this.dormitoryService.createResident(orgId, dto);
  }

  @Patch('residents/:id')
  @RequireAccess('dormitory', 'operate')
  async updateResident(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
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
    @Query() query: DormAllocationsQueryDto,
  ) {
    return this.dormitoryService.getAllocations(orgId, {
      status: query.status,
      bedId: query.bedId,
      residentId: query.residentId,
      updatedSince: query.updatedSince,
      scope: getBusinessAndPropertyScope(user, 'dormitory'),
    });
  }

  @Get('allocations/:id')
  @RequireAccess('dormitory', 'read')
  async getAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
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
    const residentTargets = await this.dormitoryService.getResidentScope(
      orgId,
      dto.residentId,
    );
    if (residentTargets.length > 0) {
      assertAnyEntityScope(
        user,
        'dormitory',
        'operate',
        residentTargets,
        'resident',
      );
    }
    return this.dormitoryService.createAllocation(orgId, dto, user);
  }

  @Patch('allocations/:id')
  @RequireAccess('dormitory', 'operate')
  async updateAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    if (dto.bedId) {
      const targetBedScope = await this.dormitoryService.getBedScope(
        orgId,
        dto.bedId,
      );
      this.assertTargetScope(user, 'manage', targetBedScope);
    }
    const canManage =
      !user?.memberRole ||
      user.memberRole === 'owner' ||
      Boolean(
        scope.businessId &&
        hasScopeAccess(user, 'dormitory', 'manage', {
          businessId: scope.businessId,
        }),
      ) ||
      Boolean(
        scope.propertyId &&
        hasScopeAccess(user, 'dormitory', 'manage', {
          propertyId: scope.propertyId,
        }),
      ) ||
      (!scope.businessId &&
        !scope.propertyId &&
        hasScopeAccess(user, 'dormitory', 'manage'));
    return this.dormitoryService.updateAllocation(orgId, id, dto, user, {
      canManage,
    });
  }

  @Post('allocations/:id/move-in')
  @RequireAccess('dormitory', 'operate')
  async moveInAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.moveInAllocation(orgId, id, user);
  }

  @Post('allocations/:id/revert-move-in')
  @RequireAccess('dormitory', 'manage')
  async revertMoveInAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RevertMoveInDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.revertMoveInAllocation(orgId, id, dto, user);
  }

  @Get('allocations/:id/settlement')
  @RequireAccess('dormitory', 'operate')
  async getAllocationSettlementPreview(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Query('moveOutDate') moveOutDate?: string,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.getAllocationSettlementPreview(
      orgId,
      id,
      moveOutDate || undefined,
    );
  }

  @Post('allocations/:id/extend')
  @RequireAccess('dormitory', 'operate')
  async extendAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: ExtendDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.extendAllocation(orgId, id, dto, user);
  }

  @Post('allocations/:id/move-out')
  @RequireAccess('dormitory', 'operate')
  async moveOutAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: MoveOutDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.moveOutAllocation(orgId, id, dto, user);
  }

  @Post('allocations/:id/transfer')
  @RequireAccess('dormitory', 'manage')
  async transferBed(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: TransferDormBedDto,
  ) {
    const fromScope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', fromScope);
    const targetScope = await this.dormitoryService.getBedScope(
      orgId,
      dto.targetBedId,
    );
    this.assertTargetScope(user, 'manage', targetScope);
    return this.dormitoryService.transferBed(orgId, id, dto, user);
  }

  @Post('allocations/:id/cancel')
  @RequireAccess('dormitory', 'manage')
  async cancelAllocation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CancelDormAllocationDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.cancelAllocation(orgId, id, dto, user);
  }

  @Post('allocations/:id/charges')
  @RequireAccess('dormitory', 'manage')
  async addFeeCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CreateDormFeeChargeDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.addFeeCharge(orgId, id, dto, user);
  }

  @Post('charges/:chargeId/void')
  @RequireAccess('dormitory', 'manage')
  async voidFeeCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { chargeId }: ChargeIdParamDto,
    @Body() dto: VoidDormFeeChargeDto,
  ) {
    const scope = await this.dormitoryService.getChargeScope(orgId, chargeId);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.voidFeeCharge(orgId, chargeId, dto, user);
  }

  @Post('allocations/:id/payments')
  @RequireAccess('dormitory', 'operate')
  async recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RecordDormPaymentDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.dormitoryService.recordPayment(orgId, id, dto, user);
  }

  @Post('payments/:paymentId/reverse')
  @RequireAccess('dormitory', 'manage')
  async reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { paymentId }: PaymentIdParamDto,
    @Body() dto: ReverseDormPaymentDto,
  ) {
    const scope = await this.dormitoryService.getPaymentScope(orgId, paymentId);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.reversePayment(orgId, paymentId, dto, user);
  }

  @Post('allocations/:id/deposits')
  @RequireAccess('dormitory', 'manage')
  async recordDeposit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RecordDormDepositDto,
  ) {
    const scope = await this.dormitoryService.getAllocationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.dormitoryService.recordDeposit(orgId, id, dto, user);
  }
}
