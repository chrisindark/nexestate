import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PlatformAccessController } from './platform-access.controller.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { PlatformAdminVerifier } from './platform-admin-verifier.service.js';
import { PlatformAccessService } from './platform-access.service.js';

@Module({
  imports: [OrganizationsModule],
  controllers: [PlatformAccessController],
  providers: [PlatformAccessService, PlatformAdminVerifier, PlatformAdminGuard],
  exports: [PlatformAccessService],
})
export class PlatformAccessModule {}
