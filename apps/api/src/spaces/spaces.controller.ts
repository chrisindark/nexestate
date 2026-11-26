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
import { SpacesService } from './spaces.service.js';
import { CreateSpaceDto } from './dto/create-space.dto.js';
import { UpdateSpaceDto } from './dto/update-space.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { SpaceType, SpaceStatus } from '../common/types.js';

@Controller()
export class SpacesController {
  constructor(private readonly spacesService: SpacesService) {}

  @Get('spaces')
  getAll(
    @CurrentOrg() orgId: string,
    @Query('propertyId') propertyId?: string,
    @Query('buildingId') buildingId?: string,
    @Query('floorId') floorId?: string,
    @Query('spaceType') spaceType?: SpaceType,
    @Query('status') status?: SpaceStatus,
  ) {
    return this.spacesService.getAllSpaces(orgId, {
      propertyId,
      buildingId,
      floorId,
      spaceType,
      status,
    });
  }

  @Get('floors/:floorId/spaces')
  getByFloor(
    @CurrentOrg() orgId: string,
    @Param('floorId') floorId: string,
  ) {
    return this.spacesService.getSpacesByFloor(orgId, floorId);
  }

  @Post('floors/:floorId/spaces')
  create(
    @CurrentOrg() orgId: string,
    @Param('floorId') floorId: string,
    @Body() dto: CreateSpaceDto,
  ) {
    return this.spacesService.createSpace(orgId, floorId, dto);
  }

  @Get('spaces/:id')
  getById(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.spacesService.getSpaceById(orgId, id);
  }

  @Put('spaces/:id')
  update(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateSpaceDto,
  ) {
    return this.spacesService.updateSpace(orgId, id, dto);
  }

  @Delete('spaces/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.spacesService.deleteSpace(orgId, id);
  }
}
