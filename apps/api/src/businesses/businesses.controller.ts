import { Controller, Get, Param } from '@nestjs/common';
import { BusinessesService } from './businesses.service.js';

@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get()
  getAllBusinesses() {
    return this.businessesService.getAllBusinesses();
  }

  @Get('spaces')
  getAllSpaces() {
    return this.businessesService.getAllSpaces();
  }

  @Get(':id')
  getBusinessById(@Param('id') id: string) {
    return this.businessesService.getBusinessById(id);
  }
}
