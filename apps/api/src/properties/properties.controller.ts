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
import { PropertiesService } from './properties.service.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

@Controller('properties')
export class PropertiesController {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Get()
  getAll(@CurrentOrg() orgId: string) {
    return this.propertiesService.getAllProperties(orgId);
  }

  @Post()
  create(@CurrentOrg() orgId: string, @Body() dto: CreatePropertyDto) {
    return this.propertiesService.createProperty(orgId, dto);
  }

  @Get(':id')
  getById(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.propertiesService.getPropertyById(orgId, id);
  }

  @Put(':id')
  update(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    return this.propertiesService.updateProperty(orgId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.propertiesService.deleteProperty(orgId, id);
  }
}
