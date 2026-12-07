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
import { BusinessesQueryDto } from './dto/businesses-query.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import {
  BusinessAssignmentParamsDto,
  IdParamDto,
} from '../common/dto/params.dto.js';

@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get()
  async getAll(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: BusinessesQueryDto,
  ) {
    assertCanReadBusinesses(user);
    const allowedIds = getAnyBusinessAllowedIds(user);
    if (query.page !== undefined || query.limit !== undefined) {
      return this.businessesService.getBusinessesPaginated(orgId, {
        search: query.search,
        businessType: query.businessType,
        status: query.status,
        allowedBusinessIds: allowedIds === 'all' ? undefined : allowedIds,
        page: query.page ?? 1,
        limit: query.limit ?? 25,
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
    @Param() { id }: IdParamDto,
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
    @Param() { id }: IdParamDto,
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
    @Param() { id }: IdParamDto,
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
    @Param() { id: businessId }: IdParamDto,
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
    @Param() { id: businessId, assignmentId }: BusinessAssignmentParamsDto,
  ) {
    assertEntityScope(user, 'businesses', 'manage', { businessId });
    return this.businessesService.terminateAssignment(
      orgId,
      businessId,
      assignmentId,
    );
  }
}
