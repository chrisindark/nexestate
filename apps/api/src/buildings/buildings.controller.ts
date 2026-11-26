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
import { BuildingsService } from './buildings.service.js';
import { CreateBuildingDto } from './dto/create-building.dto.js';
import { UpdateBuildingDto } from './dto/update-building.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

@Controller()
export class BuildingsController {
  constructor(private readonly buildingsService: BuildingsService) {}

  @Get('properties/:propertyId/buildings')
  getByProperty(
    @CurrentOrg() orgId: string,
    @Param('propertyId') propertyId: string,
  ) {
    return this.buildingsService.getBuildingsByProperty(orgId, propertyId);
  }

  @Post('properties/:propertyId/buildings')
  create(
    @CurrentOrg() orgId: string,
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateBuildingDto,
  ) {
    return this.buildingsService.createBuilding(orgId, propertyId, dto);
  }

  @Get('buildings/:id')
  getById(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.buildingsService.getBuildingById(orgId, id);
  }

  @Put('buildings/:id')
  update(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateBuildingDto,
  ) {
    return this.buildingsService.updateBuilding(orgId, id, dto);
  }

  @Delete('buildings/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.buildingsService.deleteBuilding(orgId, id);
  }
}
