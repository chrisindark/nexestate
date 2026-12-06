import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  assertEntityScope,
  getAllowedScopeIds,
} from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { AccessLevel, LeaseStatus } from '../common/types.js';
import { CreateLeaseDto } from './dto/create-lease.dto.js';
import { RecordDepositDto } from './dto/record-deposit.dto.js';
import { RenewLeaseDto } from './dto/renew-lease.dto.js';
import { TerminateLeaseDto } from './dto/terminate-lease.dto.js';
import { UpdateLeaseDto } from './dto/update-lease.dto.js';
import { VoidLeaseDto } from './dto/void-lease.dto.js';
import { LeasesService } from './leases.service.js';

@RequiresModule('tenancy')
@Controller('leases')
export class LeasesController {
  constructor(private readonly leasesService: LeasesService) {}

  private assertPropertyIdsScope(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    propertyIds: string[],
  ): void {
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', level);
    if (allowed === 'all') return;
    if (propertyIds.length === 0) {
      throw new ForbiddenException('You do not have access to this lease.');
    }
    for (const propertyId of propertyIds) {
      assertEntityScope(user, 'tenancy', level, { propertyId });
    }
  }

  @Get()
  @RequireAccess('tenancy', 'read')
  async findAll(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('status') status?: LeaseStatus,
    @Query('tenantId') tenantId?: string,
    @Query('spaceId') spaceId?: string,
    @Query('expiringWithinDays') expiringWithinDays?: string,
    @Query('includeVoid') includeVoid?: string,
  ) {
    const days =
      expiringWithinDays !== undefined
        ? Number.parseInt(expiringWithinDays, 10)
        : undefined;
    const leases = await this.leasesService.getAllLeases(orgId, {
      status,
      tenantId,
      spaceId,
      expiringWithinDays: days,
      includeVoid: includeVoid === 'true',
    });
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
    if (allowed === 'all') return leases;
    const allowedSet = new Set(allowed);
    return leases.filter((lease) =>
      (lease.spaces ?? []).some((sp) =>
        Boolean(sp.propertyId && allowedSet.has(sp.propertyId)),
      ),
    );
  }

  @Get(':id')
  @RequireAccess('tenancy', 'read')
  async findOne(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const lease = await this.leasesService.getLeaseById(orgId, id);
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
    if (allowed !== 'all') {
      const allowedSet = new Set(allowed);
      const hasAny = (lease.spaces ?? []).some((sp) =>
        Boolean(sp.propertyId && allowedSet.has(sp.propertyId)),
      );
      if (!hasAny) {
        throw new ForbiddenException('You do not have access to this lease.');
      }
    }
    return lease;
  }

  @Post()
  @RequireAccess('tenancy', 'manage')
  async create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateLeaseDto,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForSpaceIds(
      orgId,
      dto.spaceIds,
    );
    this.assertPropertyIdsScope(user, 'manage', propIds);
    return this.leasesService.createLease(orgId, dto, user);
  }

  @Put(':id')
  @RequireAccess('tenancy', 'manage')
  async update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateLeaseDto,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForLease(orgId, id);
    if (propIds.length > 0)
      this.assertPropertyIdsScope(user, 'manage', propIds);
    if (dto.spaceIds && dto.spaceIds.length > 0) {
      const nextPropIds = await this.leasesService.getPropertyIdsForSpaceIds(
        orgId,
        dto.spaceIds,
      );
      this.assertPropertyIdsScope(user, 'manage', nextPropIds);
    }
    return this.leasesService.updateLease(orgId, id, dto, user);
  }

  @Post(':id/renew')
  @RequireAccess('tenancy', 'manage')
  async renew(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RenewLeaseDto,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForLease(orgId, id);
    if (propIds.length > 0)
      this.assertPropertyIdsScope(user, 'manage', propIds);
    return this.leasesService.renewLease(orgId, id, dto, user);
  }

  @Post(':id/activate')
  @RequireAccess('tenancy', 'manage')
  async activate(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForLease(orgId, id);
    if (propIds.length > 0)
      this.assertPropertyIdsScope(user, 'manage', propIds);
    return this.leasesService.activateLease(orgId, id, user);
  }

  @Post(':id/expire')
  @RequireAccess('tenancy', 'manage')
  async expire(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForLease(orgId, id);
    if (propIds.length > 0)
      this.assertPropertyIdsScope(user, 'manage', propIds);
    return this.leasesService.expireLease(orgId, id, user);
  }

  @Post(':id/terminate')
  @RequireAccess('tenancy', 'manage')
  async terminate(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: TerminateLeaseDto,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForLease(orgId, id);
    if (propIds.length > 0)
      this.assertPropertyIdsScope(user, 'manage', propIds);
    return this.leasesService.terminateLease(orgId, id, dto, user);
  }

  @Post(':id/void')
  @RequireAccess('tenancy', 'manage')
  async voidLease(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: VoidLeaseDto,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForLease(orgId, id);
    if (propIds.length > 0)
      this.assertPropertyIdsScope(user, 'manage', propIds);
    return this.leasesService.voidLease(orgId, id, dto, user);
  }

  @Post(':id/deposits')
  @RequireAccess('tenancy', 'manage')
  async recordDeposit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: RecordDepositDto,
  ) {
    const propIds = await this.leasesService.getPropertyIdsForLease(orgId, id);
    if (propIds.length > 0)
      this.assertPropertyIdsScope(user, 'manage', propIds);
    return this.leasesService.recordDepositTransaction(orgId, id, dto, user);
  }
}
