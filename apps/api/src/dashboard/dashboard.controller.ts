import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DashboardService } from './dashboard.service.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';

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
}
