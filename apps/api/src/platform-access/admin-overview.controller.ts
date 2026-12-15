import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { RequireAuth } from '../auth/auth.decorators.js';
import { AdminOverviewService } from './admin-overview.service.js';
import { ListAdminFunnelQueryDto } from './dto/admin-organizations.dto.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';

@Controller('admin')
@RequireAuth()
@UseGuards(PlatformAdminGuard)
export class AdminOverviewController {
  constructor(private readonly overview: AdminOverviewService) {}

  @Get('overview')
  getOverview() {
    return this.overview.getOverview();
  }

  @Get('funnel')
  getFunnel(@Query() query: ListAdminFunnelQueryDto) {
    return this.overview.getFunnel({
      page: query.page,
      limit: query.limit,
    });
  }
}
