import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DashboardService } from './dashboard.service.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { DASHBOARD_SECTIONS } from '../common/types.js';
import { DashboardOverviewQueryDto } from './dto/dashboard-query.dto.js';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  getSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.dashboardService.getSummary(orgId, user);
  }

  @Get('overview')
  getOverview(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: DashboardOverviewQueryDto,
  ) {
    return this.dashboardService.getOverview(
      orgId,
      user,
      query.sections ?? [...DASHBOARD_SECTIONS],
    );
  }
}
