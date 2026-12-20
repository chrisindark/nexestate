import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { RequiresFlag } from '../feature-flags/feature-flag.decorator.js';
import { FeatureFlagGuard } from '../feature-flags/feature-flag.guard.js';
import {
  BillUtilityReadingDto,
  CreateUtilityMeterDto,
  ListMetersQueryDto,
  ListReadingsQueryDto,
  RecordUtilityReadingDto,
  UpdateUtilityMeterDto,
  UtilityIdParamDto,
} from './dto/utilities.dto.js';
import { UtilitiesService } from './utilities.service.js';

@Controller('utilities')
@UseGuards(FeatureFlagGuard)
@RequiresFlag('utility_submetering')
export class UtilitiesController {
  constructor(private readonly service: UtilitiesService) {}

  @Get('meters')
  async listMeters(
    @CurrentOrg() orgId: string,
    @Query() query: ListMetersQueryDto,
  ) {
    return this.service.listMeters(orgId, query);
  }

  @Post('meters')
  async createMeter(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateUtilityMeterDto,
  ) {
    return this.service.createMeter(orgId, dto, user?.userId);
  }

  @Patch('meters/:id')
  async updateMeter(
    @CurrentOrg() orgId: string,
    @Param() params: UtilityIdParamDto,
    @Body() dto: UpdateUtilityMeterDto,
  ) {
    return this.service.updateMeter(orgId, params.id, dto);
  }

  @Get('readings')
  async listReadings(
    @CurrentOrg() orgId: string,
    @Query() query: ListReadingsQueryDto,
  ) {
    return this.service.listReadings(orgId, query);
  }

  @Post('readings')
  async recordReading(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: RecordUtilityReadingDto,
  ) {
    return this.service.recordReading(orgId, dto, user?.userId);
  }

  @Post('readings/:id/bill')
  async billReading(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: UtilityIdParamDto,
    @Body() dto: BillUtilityReadingDto,
  ) {
    return this.service.billReading(orgId, params.id, dto, user?.userId);
  }

  @Post('readings/:id/void')
  async voidReading(
    @CurrentOrg() orgId: string,
    @Param() params: UtilityIdParamDto,
  ) {
    return this.service.voidReading(orgId, params.id);
  }
}
