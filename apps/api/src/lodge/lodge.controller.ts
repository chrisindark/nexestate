import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type {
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

@Controller('lodge')
export class LodgeController {
  constructor(private readonly lodgeService: LodgeService) {}

  @Get('summary')
  getSummary(@CurrentOrg() orgId: string) {
    return this.lodgeService.getSummary(orgId);
  }

  @Get('rooms/unconfigured')
  getUnconfiguredSpaces(@CurrentOrg() orgId: string) {
    return this.lodgeService.getUnconfiguredSpaces(orgId);
  }

  @Get('rooms/available')
  getAvailableRooms(
    @CurrentOrg() orgId: string,
    @Query('checkInDate') checkInDate: string,
    @Query('checkOutDate') checkOutDate: string,
  ) {
    return this.lodgeService.getAvailableRooms(orgId, checkInDate, checkOutDate);
  }

  @Get('rooms')
  getRooms(
    @CurrentOrg() orgId: string,
    @Query('propertyId') propertyId?: string,
    @Query('operationalStatus') operationalStatus?: LodgeOperationalStatus,
    @Query('housekeepingStatus') housekeepingStatus?: LodgeHousekeepingStatus,
  ) {
    return this.lodgeService.getRooms(orgId, {
      propertyId,
      operationalStatus,
      housekeepingStatus,
    });
  }

  @Post('rooms')
  configureRoom(@CurrentOrg() orgId: string, @Body() dto: ConfigureLodgeRoomDto) {
    return this.lodgeService.configureRoom(orgId, dto);
  }

  @Patch('rooms/:id')
  updateRoom(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateLodgeRoomDto,
  ) {
    return this.lodgeService.updateRoom(orgId, id, dto);
  }

  @Get('guests')
  getGuests(@CurrentOrg() orgId: string, @Query('search') search?: string) {
    return this.lodgeService.getGuests(orgId, search);
  }

  @Post('guests')
  createGuest(@CurrentOrg() orgId: string, @Body() dto: CreateLodgeGuestDto) {
    return this.lodgeService.createGuest(orgId, dto);
  }

  @Patch('guests/:id')
  updateGuest(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateLodgeGuestDto,
  ) {
    return this.lodgeService.updateGuest(orgId, id, dto);
  }

  @Get('reservations')
  getReservations(
    @CurrentOrg() orgId: string,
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
    });
  }

  @Get('reservations/:id')
  getReservation(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.lodgeService.getReservationById(orgId, id);
  }

  @Post('reservations')
  createReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateLodgeReservationDto,
  ) {
    return this.lodgeService.createReservation(orgId, dto, user?.userId);
  }

  @Post('reservations/:id/check-in')
  checkInReservation(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CheckInReservationDto,
  ) {
    return this.lodgeService.checkInReservation(orgId, id, dto, user?.userId);
  }

  @Post('reservations/:id/check-out')
  checkOutReservation(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: CheckOutReservationDto,
  ) {
    return this.lodgeService.checkOutReservation(orgId, id, dto);
  }

  @Post('reservations/:id/cancel')
  cancelReservation(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: CancelReservationDto,
  ) {
    return this.lodgeService.cancelReservation(orgId, id, dto);
  }

  @Post('reservations/:id/no-show')
  markNoShow(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: CancelReservationDto,
  ) {
    return this.lodgeService.markNoShowReservation(orgId, id, dto);
  }

  @Post('reservations/:id/charges')
  addFolioCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CreateLodgeChargeDto,
  ) {
    return this.lodgeService.addFolioCharge(orgId, id, dto, user?.userId);
  }

  @Post('charges/:chargeId/void')
  voidFolioCharge(
    @CurrentOrg() orgId: string,
    @Param('chargeId') chargeId: string,
    @Body() dto: VoidLodgeChargeDto,
  ) {
    return this.lodgeService.voidFolioCharge(orgId, chargeId, dto);
  }

  @Post('reservations/:id/payments')
  recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordLodgePaymentDto,
  ) {
    return this.lodgeService.recordPayment(orgId, id, dto, user?.userId);
  }

  @Post('payments/:paymentId/reverse')
  reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('paymentId') paymentId: string,
    @Body() dto: ReverseLodgePaymentDto,
  ) {
    return this.lodgeService.reversePayment(orgId, paymentId, dto, user?.userId);
  }
}
