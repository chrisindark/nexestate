import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import {
  assertEntityScope,
  assertOrgScope,
  getAnyBusinessAllowedIds,
  isModuleEnabledForUser,
} from '../auth/access-control.util.js';
import { CurrentUser, RequireAccess, RequiresModule } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { BusinessesService } from './businesses.service.js';
import { CreateBusinessDto } from './dto/create-business.dto.js';
import { UpdateBusinessDto } from './dto/update-business.dto.js';
import { AssignSpaceDto } from './dto/assign-space.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { AppModuleKey } from '../common/types.js';

const BUSINESS_CONSUMER_MODULES: AppModuleKey[] = [
  'businesses',
  'pos',
  'lodge',
  'dormitory',
  'finance',
];

function assertCanReadBusinesses(user: AuthenticatedUser | undefined): void {
  if (!user?.memberRole) return;
  const hasAny = BUSINESS_CONSUMER_MODULES.some((mod) => isModuleEnabledForUser(user, mod));
  if (!hasAny) {
    throw new ForbiddenException('Businesses access requires an active business-facing module.');
  }
}

@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get()
  async getAll(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    assertCanReadBusinesses(user);
    const businesses = await this.businessesService.getAllBusinesses(orgId);
    const allowedIds = getAnyBusinessAllowedIds(user);
    if (allowedIds === 'all') {
      return businesses;
    }
    const allowedSet = new Set(allowedIds);
    return businesses.filter((b) => allowedSet.has(b.id));
  }

  @Post()
  @RequiresModule('businesses')
  @RequireAccess('businesses', 'manage')
  create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateBusinessDto,
  ) {
    assertOrgScope(user, 'businesses', 'manage');
    return this.businessesService.createBusiness(orgId, dto);
  }

  @Get(':id')
  getById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    assertCanReadBusinesses(user);
    const allowedIds = getAnyBusinessAllowedIds(user);
    if (allowedIds !== 'all' && !allowedIds.includes(id)) {
      throw new ForbiddenException('You do not have access to this business.');
    }
    return this.businessesService.getBusinessById(orgId, id);
  }

  @Put(':id')
  @RequiresModule('businesses')
  @RequireAccess('businesses', 'manage')
  update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateBusinessDto,
  ) {
    assertEntityScope(user, 'businesses', 'manage', { businessId: id });
    return this.businessesService.updateBusiness(orgId, id, dto);
  }

  @Delete(':id')
  @RequiresModule('businesses')
  @RequireAccess('businesses', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    assertEntityScope(user, 'businesses', 'manage', { businessId: id });
    return this.businessesService.deleteBusiness(orgId, id);
  }

  @Post(':id/assignments')
  @RequiresModule('businesses')
  @RequireAccess('businesses', 'manage')
  assignSpace(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') businessId: string,
    @Body() dto: AssignSpaceDto,
  ) {
    assertEntityScope(user, 'businesses', 'manage', { businessId });
    return this.businessesService.assignSpace(orgId, businessId, dto);
  }

  @Post(':id/assignments/:assignmentId/terminate')
  @RequiresModule('businesses')
  @RequireAccess('businesses', 'manage')
  terminateAssignment(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') businessId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    assertEntityScope(user, 'businesses', 'manage', { businessId });
    return this.businessesService.terminateAssignment(orgId, businessId, assignmentId);
  }
}
