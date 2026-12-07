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
} from '@nestjs/common';
import { assertEntityScope } from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { FloorsService } from './floors.service.js';
import { CreateFloorDto } from './dto/create-floor.dto.js';
import { UpdateFloorDto } from './dto/update-floor.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { BuildingIdParamDto, IdParamDto } from '../common/dto/params.dto.js';

@RequiresModule('properties')
@Controller()
export class FloorsController {
  constructor(private readonly floorsService: FloorsService) {}

  @Get('buildings/:buildingId/floors')
  @RequireAccess('properties', 'read')
  async getByBuilding(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { buildingId }: BuildingIdParamDto,
  ) {
    const propertyId = await this.floorsService.getPropertyIdForBuilding(
      orgId,
      buildingId,
    );
    if (propertyId) {
      assertEntityScope(user, 'properties', 'read', { propertyId });
    }
    return this.floorsService.getFloorsByBuilding(orgId, buildingId);
  }

  @Post('buildings/:buildingId/floors')
  @RequireAccess('properties', 'manage')
  async create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { buildingId }: BuildingIdParamDto,
    @Body() dto: CreateFloorDto,
  ) {
    const propertyId = await this.floorsService.getPropertyIdForBuilding(
      orgId,
      buildingId,
    );
    if (propertyId) {
      assertEntityScope(user, 'properties', 'manage', { propertyId });
    }
    return this.floorsService.createFloor(orgId, buildingId, dto);
  }

  @Get('floors/:id')
  @RequireAccess('properties', 'read')
  async getById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const propertyId = await this.floorsService.getPropertyIdForFloor(
      orgId,
      id,
    );
    if (propertyId) {
      assertEntityScope(user, 'properties', 'read', { propertyId });
    }
    return this.floorsService.getFloorById(orgId, id);
  }

  @Put('floors/:id')
  @RequireAccess('properties', 'manage')
  async update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateFloorDto,
  ) {
    const propertyId = await this.floorsService.getPropertyIdForFloor(
      orgId,
      id,
    );
    if (propertyId) {
      assertEntityScope(user, 'properties', 'manage', { propertyId });
    }
    return this.floorsService.updateFloor(orgId, id, dto);
  }

  @Delete('floors/:id')
  @RequireAccess('properties', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const propertyId = await this.floorsService.getPropertyIdForFloor(
      orgId,
      id,
    );
    if (propertyId) {
      assertEntityScope(user, 'properties', 'manage', { propertyId });
    }
    return this.floorsService.deleteFloor(orgId, id);
  }
}
