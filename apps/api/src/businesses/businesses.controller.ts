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
import { BusinessesService } from './businesses.service.js';
import { CreateBusinessDto } from './dto/create-business.dto.js';
import { UpdateBusinessDto } from './dto/update-business.dto.js';
import { AssignSpaceDto } from './dto/assign-space.dto.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get()
  getAll(@CurrentOrg() orgId: string) {
    return this.businessesService.getAllBusinesses(orgId);
  }

  @Post()
  create(@CurrentOrg() orgId: string, @Body() dto: CreateBusinessDto) {
    return this.businessesService.createBusiness(orgId, dto);
  }

  @Get(':id')
  getById(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.businessesService.getBusinessById(orgId, id);
  }

  @Put(':id')
  update(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateBusinessDto,
  ) {
    return this.businessesService.updateBusiness(orgId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.businessesService.deleteBusiness(orgId, id);
  }

  @Post(':id/assignments')
  assignSpace(
    @CurrentOrg() orgId: string,
    @Param('id') businessId: string,
    @Body() dto: AssignSpaceDto,
  ) {
    return this.businessesService.assignSpace(orgId, businessId, dto);
  }

  @Post(':id/assignments/:assignmentId/terminate')
  terminateAssignment(
    @CurrentOrg() orgId: string,
    @Param('id') businessId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.businessesService.terminateAssignment(orgId, businessId, assignmentId);
  }
}
