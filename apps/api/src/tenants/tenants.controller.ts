import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  assertAnyEntityScope,
  getAllowedScopeIds,
} from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { AccessLevel } from '../common/types.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import { RevealIdProofDto } from '../common/dto/pii.dto.js';
import { CreateTenantDto } from './dto/create-tenant.dto.js';
import { TenantsQueryDto } from './dto/tenants-query.dto.js';
import { UpdateTenantDto } from './dto/update-tenant.dto.js';
import { TenantsService } from './tenants.service.js';

@RequiresModule('tenancy')
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  private assertTenantScope(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    propertyIds: string[],
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') return;
    if (getAllowedScopeIds(user, 'tenancy', 'property', level) === 'all')
      return;
    assertAnyEntityScope(
      user,
      'tenancy',
      level,
      propertyIds.map((propertyId) => ({ propertyId })),
      'tenant',
    );
  }

  @Get()
  @RequireAccess('tenancy', 'read')
  async findAll(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: TenantsQueryDto,
  ) {
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
    const filters = {
      status: query.status,
      tenantType: query.tenantType,
      search: query.search,
      allowedPropertyIds: allowed === 'all' ? undefined : allowed,
    };
    if (query.page !== undefined || query.limit !== undefined) {
      return this.tenantsService.getTenantsPaginated(orgId, {
        ...filters,
        page: query.page ?? 1,
        limit: query.limit ?? 25,
      });
    }
    return this.tenantsService.getAllTenants(orgId, filters);
  }

  @Get(':id')
  @RequireAccess('tenancy', 'read')
  async findOne(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const tenant = await this.tenantsService.getTenantById(orgId, id);
    const propertyIds = await this.tenantsService.getPropertyIdsForTenant(
      orgId,
      id,
    );
    this.assertTenantScope(user, 'read', propertyIds);
    return tenant;
  }

  @Post()
  @RequireAccess('tenancy', 'manage')
  create(@CurrentOrg() orgId: string, @Body() dto: CreateTenantDto) {
    return this.tenantsService.createTenant(orgId, dto);
  }

  @Post(':id/reveal-id')
  @RequireAccess('tenancy', 'manage')
  async revealId(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: RevealIdProofDto,
  ) {
    const propertyIds = await this.tenantsService.getPropertyIdsForTenant(
      orgId,
      id,
    );
    this.assertTenantScope(user, 'manage', propertyIds);
    return this.tenantsService.revealTenantId(orgId, id, dto.reason, user);
  }

  @Put(':id')
  @RequireAccess('tenancy', 'manage')
  async update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateTenantDto,
  ) {
    const propertyIds = await this.tenantsService.getPropertyIdsForTenant(
      orgId,
      id,
    );
    this.assertTenantScope(user, 'manage', propertyIds);
    return this.tenantsService.updateTenant(orgId, id, dto);
  }

  @Delete(':id')
  @RequireAccess('tenancy', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const propertyIds = await this.tenantsService.getPropertyIdsForTenant(
      orgId,
      id,
    );
    this.assertTenantScope(user, 'manage', propertyIds);
    return this.tenantsService.deleteTenant(orgId, id);
  }
}
