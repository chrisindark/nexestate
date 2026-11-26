import { Controller, Get } from '@nestjs/common';
import { DashboardService } from './dashboard.service.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  getSummary(@CurrentOrg() orgId: string) {
    return this.dashboardService.getSummary(orgId);
  }
}
