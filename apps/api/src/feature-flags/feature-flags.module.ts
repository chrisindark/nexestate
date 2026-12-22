import { Global, Module } from '@nestjs/common';
import { PlatformAccessModule } from '../platform-access/platform-access.module.js';
import { FeatureFlagGuard } from './feature-flag.guard.js';
import {
  AdminFeatureFlagsController,
  FeatureFlagsController,
} from './feature-flags.controller.js';
import { FeatureFlagsService } from './feature-flags.service.js';

@Global()
@Module({
  imports: [PlatformAccessModule],
  controllers: [FeatureFlagsController, AdminFeatureFlagsController],
  providers: [FeatureFlagsService, FeatureFlagGuard],
  exports: [FeatureFlagsService, FeatureFlagGuard],
})
export class FeatureFlagsModule {}
