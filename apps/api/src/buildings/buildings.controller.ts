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
import { CurrentUser, RequireAccess, RequiresModule } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { BuildingsService } from './buildings.service.js';
import { CreateBuildingDto } from './dto/create-building.dto.js';
import { UpdateBuildingDto } from './dto/update-building.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

@RequiresModule('properties')
@Controller()
export class BuildingsController {
  constructor(private readonly buildingsService: BuildingsService) {}

  @Get('properties/:propertyId/buildings')
  @RequireAccess('properties', 'read')
  getByProperty(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('propertyId') propertyId: string,
  ) {
    assertEntityScope(user, 'properties', 'read', { propertyId });
    return this.buildingsService.getBuildingsByProperty(orgId, propertyId);
  }

  @Post('properties/:propertyId/buildings')
  @RequireAccess('properties', 'manage')
  create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateBuildingDto,
  ) {
    assertEntityScope(user, 'properties', 'manage', { propertyId });
    return this.buildingsService.createBuilding(orgId, propertyId, dto);
  }

  @Get('buildings/:id')
  @RequireAccess('properties', 'read')
  async getById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const building = await this.buildingsService.getBuildingById(orgId, id);
    assertEntityScope(user, 'properties', 'read', { propertyId: building.propertyId });
    return building;
  }

  @Put('buildings/:id')
  @RequireAccess('properties', 'manage')
  async update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateBuildingDto,
  ) {
    const building = await this.buildingsService.getBuildingById(orgId, id);
    assertEntityScope(user, 'properties', 'manage', { propertyId: building.propertyId });
    return this.buildingsService.updateBuilding(orgId, id, dto);
  }

  @Delete('buildings/:id')
  @RequireAccess('properties', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id') id: string,
  ) {
    const building = await this.buildingsService.getBuildingById(orgId, id);
    assertEntityScope(user, 'properties', 'manage', { propertyId: building.propertyId });
    return this.buildingsService.deleteBuilding(orgId, id);
  }
}
