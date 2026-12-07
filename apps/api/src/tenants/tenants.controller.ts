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
import type { AccessLevel, TenantStatus, TenantType } from '../common/types.js';
import { CreateTenantDto } from './dto/create-tenant.dto.js';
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
    @Query('status') status?: TenantStatus | 'all',
    @Query('tenantType') tenantType?: TenantType,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
    const filters = {
      status,
      tenantType,
      search,
      allowedPropertyIds: allowed === 'all' ? undefined : allowed,
    };
    if (page !== undefined || limit !== undefined) {
      const parsedPage = page ? Number.parseInt(page, 10) : 1;
      const parsedLimit = limit ? Number.parseInt(limit, 10) : 25;
      return this.tenantsService.getTenantsPaginated(orgId, {
        ...filters,
        page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
        limit:
          Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 25,
      });
    }
    return this.tenantsService.getAllTenants(orgId, filters);
  }

  @Get(':id')
  @RequireAccess('tenancy', 'read')
  async findOne(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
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

  @Put(':id')
  @RequireAccess('tenancy', 'manage')
  async update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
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
    @Param('id') id: string,
  ) {
    const propertyIds = await this.tenantsService.getPropertyIdsForTenant(
      orgId,
      id,
    );
    this.assertTenantScope(user, 'manage', propertyIds);
    return this.tenantsService.deleteTenant(orgId, id);
  }
}
