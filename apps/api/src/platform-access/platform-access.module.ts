import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { TwoFactorModule } from '../two-factor/two-factor.module.js';
import { AdminOrganizationsController } from './admin-organizations.controller.js';
import { AdminOrganizationsService } from './admin-organizations.service.js';
import { AdminOverviewController } from './admin-overview.controller.js';
import { AdminOverviewService } from './admin-overview.service.js';
import { PlatformAccessController } from './platform-access.controller.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { PlatformAdminVerifier } from './platform-admin-verifier.service.js';
import { PlatformAccessService } from './platform-access.service.js';

@Module({
  imports: [OrganizationsModule, TwoFactorModule],
  controllers: [
    PlatformAccessController,
    AdminOrganizationsController,
    AdminOverviewController,
  ],
  providers: [
    PlatformAccessService,
    PlatformAdminVerifier,
    PlatformAdminGuard,
    AdminOrganizationsService,
    AdminOverviewService,
  ],
  exports: [PlatformAccessService, PlatformAdminGuard],
})
export class PlatformAccessModule {}
