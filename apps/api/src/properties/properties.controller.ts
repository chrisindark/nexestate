import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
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
import { PropertiesService } from './properties.service.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { PropertiesQueryDto } from './dto/properties-query.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { IdParamDto } from '../common/dto/params.dto.js';

@RequiresModule('properties')
@Controller('properties')
export class PropertiesController {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Get()
  @RequireAccess('properties', 'read')
  async getAll(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: PropertiesQueryDto,
  ) {
    const allowedIds = getAllowedScopeIds(
      user,
      'properties',
      'property',
      'read',
    );
    if (query.page !== undefined || query.limit !== undefined) {
      return this.propertiesService.getPropertiesPaginated(orgId, {
        search: query.search,
        status: query.status,
        sortBy: query.sortBy,
        allowedPropertyIds: allowedIds === 'all' ? undefined : allowedIds,
        page: query.page ?? 1,
        limit: query.limit ?? 25,
      });
    }
    const properties = await this.propertiesService.getAllProperties(orgId);
    if (allowedIds === 'all') {
      return properties;
    }
    const allowedSet = new Set(allowedIds);
    return properties.filter((p) => allowedSet.has(p.id));
  }

  @Get('summary')
  @RequireAccess('properties', 'read')
  getSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    const allowedIds = getAllowedScopeIds(
      user,
      'properties',
      'property',
      'read',
    );
    return this.propertiesService.getPropertiesSummary(
      orgId,
      allowedIds === 'all' ? undefined : allowedIds,
    );
  }

  @Post()
  @RequireAccess('properties', 'manage')
  create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreatePropertyDto,
  ) {
    assertOrgScope(user, 'properties', 'manage');
    return this.propertiesService.createProperty(orgId, dto);
  }

  @Get(':id')
  @RequireAccess('properties', 'read')
  getById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    assertEntityScope(user, 'properties', 'read', { propertyId: id });
    return this.propertiesService.getPropertyById(orgId, id);
  }

  @Put(':id')
  @RequireAccess('properties', 'manage')
  update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdatePropertyDto,
  ) {
    assertEntityScope(user, 'properties', 'manage', { propertyId: id });
    return this.propertiesService.updateProperty(orgId, id, dto);
  }

  @Delete(':id')
  @RequireAccess('properties', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    assertEntityScope(user, 'properties', 'manage', { propertyId: id });
    return this.propertiesService.deleteProperty(orgId, id);
  }
}
