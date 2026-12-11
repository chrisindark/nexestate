import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { QuotasModule } from '../quotas/quotas.module.js';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';

@Module({
  imports: [DatabaseModule, QuotasModule],
  controllers: [MembersController],
  providers: [MembersService],
  exports: [MembersService],
})
export class MembersModule {}
