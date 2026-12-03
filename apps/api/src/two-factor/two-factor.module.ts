import { Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { TwoFactorController } from './two-factor.controller.js';
import { TwoFactorGuard } from './two-factor.guard.js';
import { TwoFactorService } from './two-factor.service.js';

@Module({
  imports: [AppConfigModule, DatabaseModule],
  controllers: [TwoFactorController],
  providers: [TwoFactorService, TwoFactorGuard],
  exports: [TwoFactorService, TwoFactorGuard],
})
export class TwoFactorModule {}
