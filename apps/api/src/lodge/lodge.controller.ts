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
  ReservationGuestParamsDto,
} from '../common/dto/params.dto.js';
import { RevealIdProofDto } from '../common/dto/pii.dto.js';
import type { AccessLevel } from '../common/types.js';
import {
  CreateLodgeChargeDto,
  RecordLodgePaymentDto,
  ReverseLodgePaymentDto,
  VoidLodgeChargeDto,
} from './dto/folio.dto.js';
import { CreateLodgeGuestDto, UpdateLodgeGuestDto } from './dto/guest.dto.js';
import {
  AvailableLodgeRoomsQueryDto,
  LodgeFloorAvailabilityQueryDto,
  LodgeGuestsQueryDto,
  LodgeReservationsQueryDto,
  LodgeRoomsQueryDto,
} from './dto/lodge-query.dto.js';
import {
  AddLodgeReservationGuestDto,
  CancelReservationDto,
  CheckInReservationDto,
  CheckOutReservationDto,
  CreateLodgeReservationDto,
  ExtendLodgeReservationDto,
  RemoveLodgeReservationGuestQueryDto,
  RevertCheckInReservationDto,
  UpdateLodgeReservationDto,
} from './dto/reservation.dto.js';
import { ConfigureLodgeRoomDto, UpdateLodgeRoomDto } from './dto/room.dto.js';
import { LodgeService } from './lodge.service.js';

@RequiresModule('lodge')
@Controller('lodge')
export class LodgeController {
  constructor(private readonly lodgeService: LodgeService) {}

  private assertTargetScope(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    target: { businessId?: string | null; propertyId?: string | null },
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') return;
    if (
      target.businessId &&
      hasScopeAccess(user, 'lodge', level, { businessId: target.businessId })
    ) {
      return;
    }
    if (
      target.propertyId &&
      hasScopeAccess(user, 'lodge', level, { propertyId: target.propertyId })
    ) {
      return;
    }
    if (target.businessId) {
      assertEntityScope(user, 'lodge', level, {
        businessId: target.businessId,
      });
      return;
    }
    if (target.propertyId) {
      assertEntityScope(user, 'lodge', level, {
        propertyId: target.propertyId,
      });
      return;
    }
    assertOrgScope(user, 'lodge', level);
  }

  private filterRoomsByScope<
    T extends { businessId?: string | null; propertyId: string | null },
  >(user: AuthenticatedUser | undefined, rooms: T[]): T[] {
    if (!user?.memberRole || user.memberRole === 'owner') return rooms;
    const { businessIds, propertyIds } = getBusinessAndPropertyScope(
      user,
      'lodge',
    );
    if (businessIds === 'all' && propertyIds === 'all') return rooms;
    const bizSet = businessIds === 'all' ? null : new Set(businessIds);
    const propSet = propertyIds === 'all' ? null : new Set(propertyIds);
    return rooms.filter(
      (r) =>
        (r.businessId && (bizSet === null || bizSet.has(r.businessId))) ||
        (r.propertyId && (propSet === null || propSet.has(r.propertyId))),
    );
  }

  @Get('summary')
  @RequireAccess('lodge', 'read')
  getSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.lodgeService.getSummary(
      orgId,
      getBusinessAndPropertyScope(user, 'lodge'),
    );
  }

  @Get('rooms/unconfigured')
  @RequireAccess('lodge', 'read')
  async getUnconfiguredSpaces(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    const spaces = await this.lodgeService.getUnconfiguredSpaces(orgId);
    const allowedProps = getAllowedScopeIds(user, 'lodge', 'property', 'read');
    if (allowedProps === 'all') return spaces;
    const propSet = new Set(allowedProps);
    return spaces.filter((s) =>
      Boolean(s.propertyId && propSet.has(s.propertyId)),
    );
  }

  @Get('availability/floors')
  @RequireAccess('lodge', 'read')
  async getFloorAvailability(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: LodgeFloorAvailabilityQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'lodge', 'read', {
        propertyId: query.propertyId,
      });
    }
    const rows = await this.lodgeService.getFloorAvailability(orgId, query);
    if (!user?.memberRole || user.memberRole === 'owner') return rows;
    const { businessIds, propertyIds } = getBusinessAndPropertyScope(
      user,
      'lodge',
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

  @Get('rooms/available')
  @RequireAccess('lodge', 'read')
  async getAvailableRooms(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: AvailableLodgeRoomsQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'lodge', 'read', {
        propertyId: query.propertyId,
      });
    }
    const rooms = await this.lodgeService.getAvailableRooms(
      orgId,
      query.checkInDate,
      query.checkOutDate,
      query,
    );
    return this.filterRoomsByScope(user, rooms);
  }

  @Get('rooms')
  @RequireAccess('lodge', 'read')
  async getRooms(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: LodgeRoomsQueryDto,
  ) {
    if (query.propertyId) {
      assertEntityScope(user, 'lodge', 'read', {
        propertyId: query.propertyId,
      });
    }
    if (query.businessId) {
      assertEntityScope(user, 'lodge', 'read', {
        businessId: query.businessId,
      });
    }
    const rooms = await this.lodgeService.getRooms(orgId, query);
    return this.filterRoomsByScope(user, rooms);
  }

  @Post('rooms')
  @RequireAccess('lodge', 'manage')
  async configureRoom(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: ConfigureLodgeRoomDto,
  ) {
    const propertyId = dto.spaceId
      ? await this.lodgeService.getSpacePropertyId(orgId, dto.spaceId)
      : null;
    this.assertTargetScope(user, 'manage', {
      businessId: dto.businessId ?? null,
      propertyId,
    });
    return this.lodgeService.configureRoom(orgId, dto);
  }

  @Patch('rooms/:id')
  @RequireAccess('lodge', 'manage')
  async updateRoom(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateLodgeRoomDto,
  ) {
    const scope = await this.lodgeService.getRoomScope(orgId, id);
    const nextBusinessId =
      dto.businessId === undefined
        ? (scope.businessId ?? null)
        : dto.businessId;
    const nextPropertyId =
      dto.spaceId === undefined
        ? (scope.propertyId ?? null)
        : dto.spaceId
          ? await this.lodgeService.getSpacePropertyId(orgId, dto.spaceId)
          : null;
    if (nextBusinessId || nextPropertyId) {
      this.assertTargetScope(user, 'manage', {
        businessId: nextBusinessId,
        propertyId: nextPropertyId,
      });
    } else {
      assertOrgScope(user, 'lodge', 'manage');
    }
    return this.lodgeService.updateRoom(orgId, id, dto);
  }

  @Delete('rooms/:id')
  @RequireAccess('lodge', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRoom(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const scope = await this.lodgeService.getRoomScope(orgId, id);
    if (scope.businessId || scope.propertyId) {
      this.assertTargetScope(user, 'manage', scope);
    } else {
      assertOrgScope(user, 'lodge', 'manage');
    }
    await this.lodgeService.deleteRoom(orgId, id);
  }

  @Get('guests')
  @RequireAccess('lodge', 'read')
  getGuests(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: LodgeGuestsQueryDto,
  ) {
    return this.lodgeService.getGuests(
      orgId,
      query.search,
      getBusinessAndPropertyScope(user, 'lodge'),
      query.updatedSince,
    );
  }

  @Post('guests/:id/reveal-id')
  @RequireAccess('lodge', 'manage')
  async revealGuestId(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RevealIdProofDto,
  ) {
    const targets = await this.lodgeService.getGuestScope(orgId, id);
    if (targets.length > 0) {
      assertAnyEntityScope(user, 'lodge', 'manage', targets, 'guest');
    } else {
      assertOrgScope(user, 'lodge', 'manage');
    }
    return this.lodgeService.revealGuestId(orgId, id, dto.reason, user);
  }

  @Post('guests')
  @RequireAccess('lodge', 'operate')
  createGuest(@CurrentOrg() orgId: string, @Body() dto: CreateLodgeGuestDto) {
    return this.lodgeService.createGuest(orgId, dto);
  }

  @Patch('guests/:id')
  @RequireAccess('lodge', 'operate')
  async updateGuest(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateLodgeGuestDto,
  ) {
    const targets = await this.lodgeService.getGuestScope(orgId, id);
    assertAnyEntityScope(user, 'lodge', 'operate', targets, 'guest');
    return this.lodgeService.updateGuest(orgId, id, dto);
  }

  @Get('reservations')
  @RequireAccess('lodge', 'read')
  getReservations(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: LodgeReservationsQueryDto,
  ) {
    return this.lodgeService.getReservations(orgId, {
      status: query.status,
      roomId: query.roomId,
      guestId: query.guestId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      view: query.view,
      updatedSince: query.updatedSince,
      scope: getBusinessAndPropertyScope(user, 'lodge'),
    });
  }

  @Get('reservations/:id')
  @RequireAccess('lodge', 'read')
  async getReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const reservation = await this.lodgeService.getReservationById(orgId, id);
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'read', scope);
    return reservation;
  }

  @Post('reservations')
  @RequireAccess('lodge', 'operate')
  async createReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateLodgeReservationDto,
  ) {
    const scope = await this.lodgeService.getRoomScope(orgId, dto.roomId);
    this.assertTargetScope(user, 'operate', scope);
    // A guest already staying somewhere else may only be re-booked by someone
    // who can access that stay. Brand-new/unassigned guests can be assigned here.
    const allGuestIds = Array.from(
      new Set([dto.guestId, ...(dto.additionalGuestIds ?? [])]),
    );
    for (const gid of allGuestIds) {
      const guestTargets = await this.lodgeService.getGuestScope(orgId, gid);
      if (guestTargets.length > 0) {
        assertAnyEntityScope(user, 'lodge', 'operate', guestTargets, 'guest');
      }
    }
    return this.lodgeService.createReservation(orgId, dto, user);
  }

  @Patch('reservations/:id')
  @RequireAccess('lodge', 'operate')
  async updateReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateLodgeReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    if (dto.roomId) {
      const targetRoomScope = await this.lodgeService.getRoomScope(
        orgId,
        dto.roomId,
      );
      this.assertTargetScope(user, 'manage', targetRoomScope);
    }
    const canManage =
      !user?.memberRole ||
      user.memberRole === 'owner' ||
      Boolean(
        scope.businessId &&
        hasScopeAccess(user, 'lodge', 'manage', {
          businessId: scope.businessId,
        }),
      ) ||
      Boolean(
        scope.propertyId &&
        hasScopeAccess(user, 'lodge', 'manage', {
          propertyId: scope.propertyId,
        }),
      ) ||
      (!scope.businessId &&
        !scope.propertyId &&
        hasScopeAccess(user, 'lodge', 'manage'));
    return this.lodgeService.updateReservation(orgId, id, dto, user, {
      canManage,
    });
  }

  @Post('reservations/:id/check-in')
  @RequireAccess('lodge', 'operate')
  async checkInReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CheckInReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.checkInReservation(orgId, id, dto, user);
  }

  @Post('reservations/:id/revert-check-in')
  @RequireAccess('lodge', 'manage')
  async revertCheckInReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RevertCheckInReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.revertCheckInReservation(orgId, id, dto, user);
  }

  @Post('reservations/:id/guests')
  @RequireAccess('lodge', 'operate')
  async addReservationGuest(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: AddLodgeReservationGuestDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    const guestTargets = await this.lodgeService.getGuestScope(
      orgId,
      dto.guestId,
    );
    if (guestTargets.length > 0) {
      assertAnyEntityScope(user, 'lodge', 'operate', guestTargets, 'guest');
    }
    return this.lodgeService.addReservationGuest(orgId, id, dto, user);
  }

  @Delete('reservations/:id/guests/:guestId')
  @RequireAccess('lodge', 'operate')
  async removeReservationGuest(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id, guestId }: ReservationGuestParamsDto,
    @Query() query: RemoveLodgeReservationGuestQueryDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.removeReservationGuest(
      orgId,
      id,
      guestId,
      query.reason,
      user,
    );
  }

  @Get('reservations/:id/settlement')
  @RequireAccess('lodge', 'operate')
  async getReservationSettlementPreview(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Query('asOfDate') asOfDate?: string,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.getReservationSettlementPreview(
      orgId,
      id,
      asOfDate || undefined,
    );
  }

  @Post('reservations/:id/extend')
  @RequireAccess('lodge', 'operate')
  async extendReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: ExtendLodgeReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.extendReservation(orgId, id, dto, user);
  }

  @Post('reservations/:id/check-out')
  @RequireAccess('lodge', 'operate')
  async checkOutReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CheckOutReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.checkOutReservation(orgId, id, dto, user);
  }

  @Post('reservations/:id/cancel')
  @RequireAccess('lodge', 'manage')
  async cancelReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CancelReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.cancelReservation(orgId, id, dto, user);
  }

  @Post('reservations/:id/no-show')
  @RequireAccess('lodge', 'manage')
  async markNoShow(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CancelReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.markNoShowReservation(orgId, id, dto, user);
  }

  @Post('reservations/:id/charges')
  @RequireAccess('lodge', 'operate')
  async addFolioCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: CreateLodgeChargeDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.addFolioCharge(orgId, id, dto, user);
  }

  @Post('charges/:chargeId/void')
  @RequireAccess('lodge', 'manage')
  async voidFolioCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { chargeId }: ChargeIdParamDto,
    @Body() dto: VoidLodgeChargeDto,
  ) {
    const scope = await this.lodgeService.getChargeScope(orgId, chargeId);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.voidFolioCharge(orgId, chargeId, dto, user);
  }

  @Post('reservations/:id/payments')
  @RequireAccess('lodge', 'operate')
  async recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RecordLodgePaymentDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.recordPayment(orgId, id, dto, user);
  }

  @Post('payments/:paymentId/reverse')
  @RequireAccess('lodge', 'manage')
  async reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { paymentId }: PaymentIdParamDto,
    @Body() dto: ReverseLodgePaymentDto,
  ) {
    const scope = await this.lodgeService.getPaymentScope(orgId, paymentId);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.reversePayment(orgId, paymentId, dto, user);
  }
}
