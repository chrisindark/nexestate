import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  assertEntityScope,
  assertOrgScope,
  getAllowedScopeIds,
} from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { AccessLevel, RentChargeStatus } from '../common/types.js';
import { AllocatePaymentDto } from './dto/allocate-payment.dto.js';
import { CreateAdjustmentDto } from './dto/create-adjustment.dto.js';
import { CreateChargeDto } from './dto/create-charge.dto.js';
import { GenerateChargesDto } from './dto/generate-charges.dto.js';
import { RecordPaymentDto } from './dto/record-payment.dto.js';
import { ReversePaymentDto } from './dto/reverse-payment.dto.js';
import { VoidChargeDto } from './dto/void-charge.dto.js';
import { BulkVoidChargesDto } from './dto/bulk-void-charges.dto.js';
import { RentService } from './rent.service.js';

@RequiresModule('tenancy')
@Controller('rent')
export class RentController {
  constructor(private readonly rentService: RentService) {}

  private assertPropertyIds(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    propertyIds: string[],
  ): void {
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', level);
    if (allowed === 'all') return;
    if (propertyIds.length === 0) {
      throw new ForbiddenException(
        'You do not have access to this tenancy record.',
      );
    }
    for (const propertyId of propertyIds) {
      assertEntityScope(user, 'tenancy', level, { propertyId });
    }
  }

  @Get('summary')
  @RequireAccess('tenancy', 'read')
  getSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('upcomingDays') upcomingDays?: string,
  ) {
    const parsedDays = upcomingDays ? Number.parseInt(upcomingDays, 10) : 7;
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
    return this.rentService.getSummary(
      orgId,
      Number.isFinite(parsedDays) ? parsedDays : 7,
      allowed === 'all' ? undefined : allowed,
    );
  }

  @Get('charges')
  @RequireAccess('tenancy', 'read')
  getCharges(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('leaseId') leaseId?: string,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: RentChargeStatus,
    @Query('overdueOnly') overdueOnly?: string,
    @Query('upcomingOnly') upcomingOnly?: string,
    @Query('includeVoid') includeVoid?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
    const filters = {
      leaseId,
      tenantId,
      status,
      overdueOnly: overdueOnly === 'true',
      upcomingOnly: upcomingOnly === 'true',
      includeVoid:
        includeVoid !== undefined ? includeVoid === 'true' : undefined,
      allowedPropertyIds: allowed === 'all' ? undefined : allowed,
    };
    if (page !== undefined || limit !== undefined) {
      const parsedPage = page ? Number.parseInt(page, 10) : 1;
      const parsedLimit = limit ? Number.parseInt(limit, 10) : 25;
      return this.rentService.getChargesPaginated(orgId, {
        ...filters,
        includeVoid: filters.includeVoid ?? false,
        page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
        limit:
          Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 25,
      });
    }
    return this.rentService.getCharges(orgId, filters);
  }

  @Get('charges/:id')
  @RequireAccess('tenancy', 'read')
  async getCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const propIds = await this.rentService.getPropertyIdsForCharge(orgId, id);
    if (propIds.length > 0) this.assertPropertyIds(user, 'read', propIds);
    return this.rentService.getChargeById(orgId, id);
  }

  @Post('charges/generate')
  @RequireAccess('tenancy', 'operate')
  async generateCharges(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: GenerateChargesDto,
  ) {
    if (dto.leaseId) {
      const propIds = await this.rentService.getPropertyIdsForLease(
        orgId,
        dto.leaseId,
      );
      if (propIds.length > 0) this.assertPropertyIds(user, 'operate', propIds);
    } else {
      assertOrgScope(user, 'tenancy', 'operate');
    }
    return this.rentService.generateRentCharges(orgId, dto);
  }

  @Post('charges')
  @RequireAccess('tenancy', 'manage')
  async createCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateChargeDto,
  ) {
    const propIds = await this.rentService.getPropertyIdsForLease(
      orgId,
      dto.leaseId,
    );
    if (propIds.length > 0) this.assertPropertyIds(user, 'manage', propIds);
    return this.rentService.createManualCharge(orgId, dto);
  }

  @Post('charges/:id/adjustments')
  @RequireAccess('tenancy', 'manage')
  async addAdjustment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: CreateAdjustmentDto,
  ) {
    const propIds = await this.rentService.getPropertyIdsForCharge(orgId, id);
    if (propIds.length > 0) this.assertPropertyIds(user, 'manage', propIds);
    return this.rentService.addAdjustment(orgId, id, dto, user?.userId);
  }

  @Post('charges/bulk-void')
  @RequireAccess('tenancy', 'manage')
  async bulkVoidCharges(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: BulkVoidChargesDto,
  ) {
    const uniqueIds = Array.from(new Set(dto.chargeIds));
    const propIds = await this.rentService.getPropertyIdsForCharges(
      orgId,
      uniqueIds,
    );
    if (propIds.length > 0) this.assertPropertyIds(user, 'manage', propIds);
    return this.rentService.bulkVoidCharges(orgId, {
      chargeIds: uniqueIds,
      reason: dto.reason,
    });
  }

  @Post('charges/:id/void')
  @RequireAccess('tenancy', 'manage')
  async voidCharge(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: VoidChargeDto,
  ) {
    const propIds = await this.rentService.getPropertyIdsForCharge(orgId, id);
    if (propIds.length > 0) this.assertPropertyIds(user, 'manage', propIds);
    return this.rentService.voidCharge(orgId, id, dto);
  }

  @Get('payments')
  @RequireAccess('tenancy', 'read')
  getPayments(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('leaseId') leaseId?: string,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: 'posted' | 'reversed',
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
    const filters = {
      leaseId,
      tenantId,
      status,
      allowedPropertyIds: allowed === 'all' ? undefined : allowed,
    };
    if (page !== undefined || limit !== undefined) {
      const parsedPage = page ? Number.parseInt(page, 10) : 1;
      const parsedLimit = limit ? Number.parseInt(limit, 10) : 25;
      return this.rentService.getPaymentsPaginated(orgId, {
        ...filters,
        page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
        limit:
          Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 25,
      });
    }
    return this.rentService.getPayments(orgId, filters);
  }

  @Get('payments/:id')
  @RequireAccess('tenancy', 'read')
  async getPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const payment = await this.rentService.getPaymentById(orgId, id);
    const propIds = await this.rentService.getPropertyIdsForPayment(orgId, id);
    if (propIds.length > 0) {
      this.assertPropertyIds(user, 'read', propIds);
    } else {
      assertOrgScope(user, 'tenancy', 'read');
    }
    return payment;
  }

  @Post('payments')
  @RequireAccess('tenancy', 'operate')
  async recordPayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: RecordPaymentDto,
  ) {
    if (dto.leaseId) {
      const propIds = await this.rentService.getPropertyIdsForLease(
        orgId,
        dto.leaseId,
      );
      if (propIds.length > 0) this.assertPropertyIds(user, 'operate', propIds);
    } else if (dto.allocations && dto.allocations.length > 0) {
      for (const alloc of dto.allocations) {
        const propIds = await this.rentService.getPropertyIdsForCharge(
          orgId,
          alloc.chargeId,
        );
        if (propIds.length > 0)
          this.assertPropertyIds(user, 'operate', propIds);
      }
    } else {
      assertOrgScope(user, 'tenancy', 'operate');
    }
    return this.rentService.recordPayment(orgId, dto, user?.userId);
  }

  @Post('payments/:id/allocate')
  @RequireAccess('tenancy', 'operate')
  async allocatePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: AllocatePaymentDto,
  ) {
    const paymentProps = await this.rentService.getPropertyIdsForPayment(
      orgId,
      id,
    );
    if (paymentProps.length > 0) {
      this.assertPropertyIds(user, 'operate', paymentProps);
    } else {
      assertOrgScope(user, 'tenancy', 'operate');
    }
    for (const alloc of dto.allocations ?? []) {
      const chargeProps = await this.rentService.getPropertyIdsForCharge(
        orgId,
        alloc.chargeId,
      );
      if (chargeProps.length > 0)
        this.assertPropertyIds(user, 'operate', chargeProps);
    }
    return this.rentService.allocatePayment(orgId, id, dto);
  }

  @Post('payments/:id/reverse')
  @RequireAccess('tenancy', 'manage')
  async reversePayment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: ReversePaymentDto,
  ) {
    const propIds = await this.rentService.getPropertyIdsForPayment(orgId, id);
    if (propIds.length > 0) {
      this.assertPropertyIds(user, 'manage', propIds);
    } else {
      assertOrgScope(user, 'tenancy', 'manage');
    }
    return this.rentService.reversePayment(orgId, id, dto, user?.userId);
  }
}
