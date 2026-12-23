import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { assertEntityScope } from '../auth/access-control.util.js';
import {
  CurrentUser,
  Public,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { BusinessIdParamDto } from '../common/dto/params.dto.js';
import { KOT_STATUSES, type KotStatus } from '../common/types.js';
import {
  BillSplitPreviewDto,
  BusinessOrderParamsDto,
  ChargeOrderToLodgeFolioDto,
  CloseShiftDenominationsDto,
  CorrectOrderPaymentDto,
  CreateDaypartDto,
  CreateServiceSlotDto,
  DaypartIdParamsDto,
  FireKitchenTicketDto,
  KitchenTicketParamsDto,
  RecordCashMovementDto,
  ServiceSlotParamsDto,
  ShiftCashMovementParamsDto,
  UpdateDaypartDto,
  UpdateKotStatusDto,
  UpdateMenuMetadataDto,
  UpdateMenuMetadataParamsDto,
  UpdatePosCounterSettingsDto,
  UpdateServiceSlotDto,
} from './dto/pos-cafe-ops.dto.js';
import { PosCafeOpsService } from './pos-cafe-ops.service.js';

@Controller('pos')
export class PosCafeOpsController {
  constructor(private readonly ops: PosCafeOpsService) {}

  @Public()
  @Get('public-menu/:businessId')
  getPublicMenu(@Param() { businessId }: BusinessIdParamDto) {
    return this.ops.getPublicMenu(businessId);
  }

  @RequiresModule('pos')
  @Get(':businessId/shifts/:shiftId/cash-movements')
  @RequireAccess('pos', 'read')
  listCashMovements(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, shiftId }: ShiftCashMovementParamsDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.ops.listCashMovements(orgId, businessId, shiftId);
  }

  @RequiresModule('pos')
  @Post(':businessId/shifts/:shiftId/cash-movements')
  @RequireAccess('pos', 'operate')
  recordCashMovement(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, shiftId }: ShiftCashMovementParamsDto,
    @Body() dto: RecordCashMovementDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ops.recordCashMovement(orgId, businessId, shiftId, dto, user);
  }

  @RequiresModule('pos')
  @Post(':businessId/shifts/:shiftId/close-denominations')
  @RequireAccess('pos', 'operate')
  closeWithDenominations(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, shiftId }: ShiftCashMovementParamsDto,
    @Body() dto: CloseShiftDenominationsDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ops.closeShiftWithDenominations(
      orgId,
      businessId,
      shiftId,
      dto,
      user,
    );
  }

  @RequiresModule('pos')
  @Get(':businessId/dayparts')
  @RequireAccess('pos', 'read')
  listDayparts(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    return this.ops.listDayparts(orgId, businessId);
  }

  @RequiresModule('pos')
  @Post(':businessId/dayparts')
  @RequireAccess('pos', 'manage')
  createDaypart(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateDaypartDto,
  ) {
    return this.ops.createDaypart(orgId, businessId, dto);
  }

  @RequiresModule('pos')
  @Patch(':businessId/dayparts/:daypartId')
  @RequireAccess('pos', 'manage')
  updateDaypart(
    @CurrentOrg() orgId: string,
    @Param() { businessId, daypartId }: DaypartIdParamsDto,
    @Body() dto: UpdateDaypartDto,
  ) {
    return this.ops.updateDaypart(orgId, businessId, daypartId, dto);
  }

  @RequiresModule('pos')
  @Delete(':businessId/dayparts/:daypartId')
  @RequireAccess('pos', 'manage')
  deleteDaypart(
    @CurrentOrg() orgId: string,
    @Param() { businessId, daypartId }: DaypartIdParamsDto,
  ) {
    return this.ops.deleteDaypart(orgId, businessId, daypartId);
  }

  @RequiresModule('pos')
  @Put(':businessId/menu-metadata/:itemType/:itemId')
  @RequireAccess('pos', 'manage')
  updateMenuMetadata(
    @CurrentOrg() orgId: string,
    @Param() { businessId, itemType, itemId }: UpdateMenuMetadataParamsDto,
    @Body() dto: UpdateMenuMetadataDto,
  ) {
    return this.ops.updateMenuMetadata(
      orgId,
      businessId,
      itemType,
      itemId,
      dto,
    );
  }

  @RequiresModule('pos')
  @Get(':businessId/service-slots')
  @RequireAccess('pos', 'read')
  listServiceSlots(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    return this.ops.listServiceSlots(orgId, businessId);
  }

  @RequiresModule('pos')
  @Post(':businessId/service-slots')
  @RequireAccess('pos', 'manage')
  createServiceSlot(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateServiceSlotDto,
  ) {
    return this.ops.createServiceSlot(orgId, businessId, dto);
  }

  @RequiresModule('pos')
  @Patch(':businessId/service-slots/:slotId')
  @RequireAccess('pos', 'operate')
  updateServiceSlot(
    @CurrentOrg() orgId: string,
    @Param() { businessId, slotId }: ServiceSlotParamsDto,
    @Body() dto: UpdateServiceSlotDto,
  ) {
    return this.ops.updateServiceSlot(orgId, businessId, slotId, dto);
  }

  @RequiresModule('pos')
  @Get(':businessId/kitchen-tickets')
  @RequireAccess('pos', 'read')
  listKitchenTickets(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
    @Query('status') statusCsv?: string,
  ) {
    const allowed = new Set<string>(KOT_STATUSES);
    const statuses = statusCsv
      ? (statusCsv
          .split(',')
          .map((s) => s.trim())
          .filter((s) => allowed.has(s)) as KotStatus[])
      : undefined;
    return this.ops.listKitchenTickets(orgId, businessId, statuses);
  }

  @RequiresModule('pos')
  @Post(':businessId/kitchen-tickets')
  @RequireAccess('pos', 'operate')
  fireKitchenTicket(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: FireKitchenTicketDto,
  ) {
    return this.ops.fireKitchenTicket(orgId, businessId, dto, user);
  }

  @RequiresModule('pos')
  @Patch(':businessId/kitchen-tickets/:ticketId/status')
  @RequireAccess('pos', 'operate')
  updateKotStatus(
    @CurrentOrg() orgId: string,
    @Param() { businessId, ticketId }: KitchenTicketParamsDto,
    @Body() dto: UpdateKotStatusDto,
  ) {
    return this.ops.updateKitchenTicketStatus(
      orgId,
      businessId,
      ticketId,
      dto.status,
    );
  }

  @RequiresModule('pos')
  @Post(':businessId/bill-split/preview')
  @RequireAccess('pos', 'read')
  previewBillSplit(@Body() dto: BillSplitPreviewDto) {
    return this.ops.previewBillSplit(dto);
  }

  @RequiresModule('pos')
  @Post(':businessId/orders/:orderId/charge-to-lodge-folio')
  @RequireAccess('pos', 'operate')
  chargeToLodgeFolio(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, orderId }: BusinessOrderParamsDto,
    @Body() dto: ChargeOrderToLodgeFolioDto,
  ) {
    return this.ops.chargeOrderToLodgeFolio(
      orgId,
      businessId,
      orderId,
      dto,
      user,
    );
  }

  @RequiresModule('pos')
  @Post(':businessId/orders/:orderId/correct-payment')
  @RequireAccess('pos', 'manage')
  correctOrderPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, orderId }: BusinessOrderParamsDto,
    @Body() dto: CorrectOrderPaymentDto,
  ) {
    return this.ops.correctOrderPayment(orgId, businessId, orderId, dto, user);
  }

  @RequiresModule('pos')
  @Get(':businessId/audit/invariants')
  @RequireAccess('pos', 'manage')
  checkInvariants(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    return this.ops.checkMoneyInvariants(orgId, businessId);
  }

  @RequiresModule('pos')
  @Get(':businessId/settings/counter')
  @RequireAccess('pos', 'read')
  getCounterSettings(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    return this.ops.getCounterSettings(orgId, businessId);
  }

  @RequiresModule('pos')
  @Put(':businessId/settings/counter')
  @RequireAccess('pos', 'manage')
  updateCounterSettings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: UpdatePosCounterSettingsDto,
  ) {
    return this.ops.updateCounterSettings(orgId, businessId, dto, user);
  }
}
