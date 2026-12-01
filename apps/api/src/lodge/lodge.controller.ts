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
  LodgeHousekeepingStatus,
  LodgeOperationalStatus,
  LodgeReservationStatus,
} from '../common/types.js';
import {
  CreateLodgeChargeDto,
  RecordLodgePaymentDto,
  ReverseLodgePaymentDto,
  VoidLodgeChargeDto,
} from './dto/folio.dto.js';
import { CreateLodgeGuestDto, UpdateLodgeGuestDto } from './dto/guest.dto.js';
import {
  CancelReservationDto,
  CheckInReservationDto,
  CheckOutReservationDto,
  CreateLodgeReservationDto,
} from './dto/reservation.dto.js';
import { ConfigureLodgeRoomDto, UpdateLodgeRoomDto } from './dto/room.dto.js';
import { LodgeService } from './lodge.service.js';

@RequiresModule('lodge')
@Controller('lodge')
export class LodgeController {
  constructor(private readonly lodgeService: LodgeService) {}

  private getScopeFilter(user: AuthenticatedUser | undefined) {
    return {
      businessIds: getAllowedScopeIds(user, 'lodge', 'business', 'read'),
      propertyIds: getAllowedScopeIds(user, 'lodge', 'property', 'read'),
    };
  }

  private assertTargetScope(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    target: { businessId?: string | null; propertyId?: string | null },
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') return;
    if (target.businessId && hasScopeAccess(user, 'lodge', level, { businessId: target.businessId })) {
      return;
    }
    if (target.propertyId && hasScopeAccess(user, 'lodge', level, { propertyId: target.propertyId })) {
      return;
    }
    if (target.businessId) {
      assertEntityScope(user, 'lodge', level, { businessId: target.businessId });
      return;
    }
    if (target.propertyId) {
      assertEntityScope(user, 'lodge', level, { propertyId: target.propertyId });
      return;
    }
    assertOrgScope(user, 'lodge', level);
  }

  private filterRoomsByScope<T extends { businessId?: string | null; propertyId: string | null }>(
    user: AuthenticatedUser | undefined,
    rooms: T[],
  ): T[] {
    if (!user?.memberRole || user.memberRole === 'owner') return rooms;
    const { businessIds, propertyIds } = this.getScopeFilter(user);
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
    return this.lodgeService.getSummary(orgId, this.getScopeFilter(user));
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
    return spaces.filter((s) => Boolean(s.propertyId && propSet.has(s.propertyId)));
  }

  @Get('rooms/available')
  @RequireAccess('lodge', 'read')
  async getAvailableRooms(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('checkInDate') checkInDate: string,
    @Query('checkOutDate') checkOutDate: string,
  ) {
    const rooms = await this.lodgeService.getAvailableRooms(orgId, checkInDate, checkOutDate);
    return this.filterRoomsByScope(user, rooms);
  }

  @Get('rooms')
  @RequireAccess('lodge', 'read')
  async getRooms(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('propertyId') propertyId?: string,
    @Query('businessId') businessId?: string,
    @Query('operationalStatus') operationalStatus?: LodgeOperationalStatus,
    @Query('housekeepingStatus') housekeepingStatus?: LodgeHousekeepingStatus,
  ) {
    if (propertyId) assertEntityScope(user, 'lodge', 'read', { propertyId });
    if (businessId) assertEntityScope(user, 'lodge', 'read', { businessId });
    const rooms = await this.lodgeService.getRooms(orgId, {
      propertyId,
      businessId,
      operationalStatus,
      housekeepingStatus,
    });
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
    @Param('id') id: string,
    @Body() dto: UpdateLodgeRoomDto,
  ) {
    const scope = await this.lodgeService.getRoomScope(orgId, id);
    if (scope.businessId || scope.propertyId) {
      this.assertTargetScope(user, 'manage', scope);
    } else {
      assertOrgScope(user, 'lodge', 'manage');
    }
    return this.lodgeService.updateRoom(orgId, id, dto);
  }

  @Get('guests')
  @RequireAccess('lodge', 'read')
  getGuests(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('search') search?: string,
  ) {
    return this.lodgeService.getGuests(orgId, search, this.getScopeFilter(user));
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
    @Param('id') id: string,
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
    @Query('status') status?: LodgeReservationStatus,
    @Query('roomId') roomId?: string,
    @Query('guestId') guestId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('view') view?: 'arrivals' | 'departures' | 'in_house',
  ) {
    return this.lodgeService.getReservations(orgId, {
      status,
      roomId,
      guestId,
      fromDate,
      toDate,
      view,
      scope: this.getScopeFilter(user),
    });
  }

  @Get('reservations/:id')
  @RequireAccess('lodge', 'read')
  async getReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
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
    const guestTargets = await this.lodgeService.getGuestScope(orgId, dto.guestId);
    if (guestTargets.length > 0) {
      assertAnyEntityScope(user, 'lodge', 'operate', guestTargets, 'guest');
    }
    return this.lodgeService.createReservation(orgId, dto, user?.userId);
  }

  @Post('reservations/:id/check-in')
  @RequireAccess('lodge', 'operate')
  async checkInReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CheckInReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.checkInReservation(orgId, id, dto, user?.userId);
  }

  @Post('reservations/:id/check-out')
  @RequireAccess('lodge', 'operate')
  async checkOutReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CheckOutReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.checkOutReservation(orgId, id, dto);
  }

  @Post('reservations/:id/cancel')
  @RequireAccess('lodge', 'manage')
  async cancelReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CancelReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.cancelReservation(orgId, id, dto);
  }

  @Post('reservations/:id/no-show')
  @RequireAccess('lodge', 'manage')
  async markNoShow(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CancelReservationDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.markNoShowReservation(orgId, id, dto);
  }

  @Post('reservations/:id/charges')
  @RequireAccess('lodge', 'operate')
  async addFolioCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CreateLodgeChargeDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.addFolioCharge(orgId, id, dto, user?.userId);
  }

  @Post('charges/:chargeId/void')
  @RequireAccess('lodge', 'manage')
  async voidFolioCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('chargeId') chargeId: string,
    @Body() dto: VoidLodgeChargeDto,
  ) {
    const scope = await this.lodgeService.getChargeScope(orgId, chargeId);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.voidFolioCharge(orgId, chargeId, dto);
  }

  @Post('reservations/:id/payments')
  @RequireAccess('lodge', 'operate')
  async recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordLodgePaymentDto,
  ) {
    const scope = await this.lodgeService.getReservationScope(orgId, id);
    this.assertTargetScope(user, 'operate', scope);
    return this.lodgeService.recordPayment(orgId, id, dto, user?.userId);
  }

  @Post('payments/:paymentId/reverse')
  @RequireAccess('lodge', 'manage')
  async reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('paymentId') paymentId: string,
    @Body() dto: ReverseLodgePaymentDto,
  ) {
    const scope = await this.lodgeService.getPaymentScope(orgId, paymentId);
    this.assertTargetScope(user, 'manage', scope);
    return this.lodgeService.reversePayment(orgId, paymentId, dto, user?.userId);
  }
}
