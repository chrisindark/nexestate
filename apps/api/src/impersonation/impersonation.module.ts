import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { PlatformAccessModule } from '../platform-access/platform-access.module.js';
import {
  ImpersonationController,
  ImpersonationStatusController,
} from './impersonation.controller.js';
import { ImpersonationService } from './impersonation.service.js';

@Module({
  imports: [DatabaseModule, PlatformAccessModule],
  controllers: [ImpersonationController, ImpersonationStatusController],
  providers: [ImpersonationService],
  exports: [ImpersonationService],
})
export class ImpersonationModule {}
