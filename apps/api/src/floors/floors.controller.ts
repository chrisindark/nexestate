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
import { FloorsService } from './floors.service.js';
import { CreateFloorDto } from './dto/create-floor.dto.js';
import { UpdateFloorDto } from './dto/update-floor.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

@Controller()
export class FloorsController {
  constructor(private readonly floorsService: FloorsService) {}

  @Get('buildings/:buildingId/floors')
  getByBuilding(
    @CurrentOrg() orgId: string,
    @Param('buildingId') buildingId: string,
  ) {
    return this.floorsService.getFloorsByBuilding(orgId, buildingId);
  }

  @Post('buildings/:buildingId/floors')
  create(
    @CurrentOrg() orgId: string,
    @Param('buildingId') buildingId: string,
    @Body() dto: CreateFloorDto,
  ) {
    return this.floorsService.createFloor(orgId, buildingId, dto);
  }

  @Get('floors/:id')
  getById(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.floorsService.getFloorById(orgId, id);
  }

  @Put('floors/:id')
  update(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateFloorDto,
  ) {
    return this.floorsService.updateFloor(orgId, id, dto);
  }

  @Delete('floors/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.floorsService.deleteFloor(orgId, id);
  }
}
