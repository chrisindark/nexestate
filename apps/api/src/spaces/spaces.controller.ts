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
import { assertEntityScope, getAllowedScopeIds } from '../auth/access-control.util.js';
import { CurrentUser, RequireAccess, RequiresModule } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { SpacesService } from './spaces.service.js';
import { CreateSpaceDto } from './dto/create-space.dto.js';
import { UpdateSpaceDto } from './dto/update-space.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { SpaceType, SpaceStatus } from '../common/types.js';

@RequiresModule('properties')
@Controller()
export class SpacesController {
  constructor(private readonly spacesService: SpacesService) {}

  @Get('spaces')
  @RequireAccess('properties', 'read')
  async getAll(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('propertyId') propertyId?: string,
    @Query('buildingId') buildingId?: string,
    @Query('floorId') floorId?: string,
    @Query('spaceType') spaceType?: SpaceType,
    @Query('status') status?: SpaceStatus,
  ) {
    if (propertyId) {
      assertEntityScope(user, 'properties', 'read', { propertyId });
    }
    const spaces = await this.spacesService.getAllSpaces(orgId, {
      propertyId,
      buildingId,
      floorId,
      spaceType,
      status,
    });
    const allowedIds = getAllowedScopeIds(user, 'properties', 'property', 'read');
    if (allowedIds === 'all') {
      return spaces;
    }
    const allowedSet = new Set(allowedIds);
    return spaces.filter((s) => Boolean(s.propertyId && allowedSet.has(s.propertyId)));
  }

  @Get('floors/:floorId/spaces')
  @RequireAccess('properties', 'read')
  async getByFloor(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('floorId') floorId: string,
  ) {
    const propertyId = await this.spacesService.getPropertyIdForFloor(orgId, floorId);
    if (propertyId) {
      assertEntityScope(user, 'properties', 'read', { propertyId });
    }
    return this.spacesService.getSpacesByFloor(orgId, floorId);
  }

  @Post('floors/:floorId/spaces')
  @RequireAccess('properties', 'manage')
  async create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('floorId') floorId: string,
    @Body() dto: CreateSpaceDto,
  ) {
    const propertyId = await this.spacesService.getPropertyIdForFloor(orgId, floorId);
    if (propertyId) {
      assertEntityScope(user, 'properties', 'manage', { propertyId });
    }
    return this.spacesService.createSpace(orgId, floorId, dto);
  }

  @Get('spaces/:id')
  @RequireAccess('properties', 'read')
  async getById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const space = await this.spacesService.getSpaceById(orgId, id);
    assertEntityScope(user, 'properties', 'read', { propertyId: space.propertyId });
    return space;
  }

  @Put('spaces/:id')
  @RequireAccess('properties', 'manage')
  async update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateSpaceDto,
  ) {
    const space = await this.spacesService.getSpaceById(orgId, id);
    assertEntityScope(user, 'properties', 'manage', { propertyId: space.propertyId });
    return this.spacesService.updateSpace(orgId, id, dto);
  }

  @Delete('spaces/:id')
  @RequireAccess('properties', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const space = await this.spacesService.getSpaceById(orgId, id);
    assertEntityScope(user, 'properties', 'manage', { propertyId: space.propertyId });
    return this.spacesService.deleteSpace(orgId, id);
  }
}
