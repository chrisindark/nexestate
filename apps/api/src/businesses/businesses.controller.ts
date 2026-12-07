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
  ForbiddenException,
} from '@nestjs/common';
import type { BusinessType } from '../common/types.js';
import {
  assertCanReadBusinesses,
  assertEntityScope,
  assertOrgScope,
  getAnyBusinessAllowedIds,
} from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { BusinessesService } from './businesses.service.js';
import { CreateBusinessDto } from './dto/create-business.dto.js';
import { UpdateBusinessDto } from './dto/update-business.dto.js';
import { AssignSpaceDto } from './dto/assign-space.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get()
  async getAll(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('search') search?: string,
    @Query('businessType') businessType?: BusinessType,
    @Query('status') status?: 'active' | 'inactive' | 'all',
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    assertCanReadBusinesses(user);
    const allowedIds = getAnyBusinessAllowedIds(user);
    if (page !== undefined || limit !== undefined) {
      const parsedPage = page ? Number.parseInt(page, 10) : 1;
      const parsedLimit = limit ? Number.parseInt(limit, 10) : 25;
      return this.businessesService.getBusinessesPaginated(orgId, {
        search,
        businessType,
        status,
        allowedBusinessIds: allowedIds === 'all' ? undefined : allowedIds,
        page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
        limit:
          Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 25,
      });
    }
    const businesses = await this.businessesService.getAllBusinesses(orgId);
    if (allowedIds === 'all') {
      return businesses;
    }
    const allowedSet = new Set(allowedIds);
    return businesses.filter((b) => allowedSet.has(b.id));
  }

  @Get('summary')
  getSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    assertCanReadBusinesses(user);
    const allowedIds = getAnyBusinessAllowedIds(user);
    return this.businessesService.getBusinessesSummary(
      orgId,
      allowedIds === 'all' ? undefined : allowedIds,
    );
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
    return this.businessesService.terminateAssignment(
      orgId,
      businessId,
      assignmentId,
    );
  }
}
