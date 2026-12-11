import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { AdminOrganizationsController } from './admin-organizations.controller.js';
import { AdminOrganizationsService } from './admin-organizations.service.js';
import { PlatformAccessController } from './platform-access.controller.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { PlatformAdminVerifier } from './platform-admin-verifier.service.js';
import { PlatformAccessService } from './platform-access.service.js';

@Module({
  imports: [OrganizationsModule],
  controllers: [PlatformAccessController, AdminOrganizationsController],
  providers: [
    PlatformAccessService,
    PlatformAdminVerifier,
    PlatformAdminGuard,
    AdminOrganizationsService,
  ],
  exports: [PlatformAccessService],
})
export class PlatformAccessModule {}
