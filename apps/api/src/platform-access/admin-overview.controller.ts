import { Controller, Get, UseGuards } from '@nestjs/common';
import { RequireAuth } from '../auth/auth.decorators.js';
import { AdminOverviewService } from './admin-overview.service.js';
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
}
