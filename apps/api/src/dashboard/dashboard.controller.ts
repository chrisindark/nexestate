import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DashboardService } from './dashboard.service.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import {
  DASHBOARD_SECTIONS,
  type DashboardSection,
} from '../common/types.js';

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
    @Query('sections') sections?: string,
  ) {
    const requested = sections
      ? [...new Set(sections.split(',').map((s) => s.trim()).filter(Boolean))]
      : [...DASHBOARD_SECTIONS];

    const invalid = requested.filter(
      (section) => !(DASHBOARD_SECTIONS as readonly string[]).includes(section),
    );
    if (invalid.length > 0) {
      throw new BadRequestException(
        `Unknown dashboard section(s): ${invalid.join(', ')}`,
      );
    }

    return this.dashboardService.getOverview(
      orgId,
      user,
      requested as DashboardSection[],
    );
  }
}
