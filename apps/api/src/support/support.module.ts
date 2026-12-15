import { Module } from '@nestjs/common';
import { PlatformAccessModule } from '../platform-access/platform-access.module.js';
import { PlatformAdminGuard } from '../platform-access/platform-admin.guard.js';
import { SupportController } from './support.controller.js';
import { SupportService } from './support.service.js';

@Module({
  imports: [PlatformAccessModule],
  controllers: [SupportController],
  // PlatformAdminGuard is registered here (not just referenced in
  // @UseGuards) so Nest resolves its PlatformAccessService dependency
  // through this module instead of failing at request time.
  providers: [SupportService, PlatformAdminGuard],
  exports: [SupportService],
})
export class SupportModule {}
