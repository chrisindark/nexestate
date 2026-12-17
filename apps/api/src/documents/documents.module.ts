import { Module } from '@nestjs/common';
import { PlatformAccessModule } from '../platform-access/platform-access.module.js';
import { QuotasModule } from '../quotas/quotas.module.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

@Module({
  imports: [QuotasModule, PlatformAccessModule],
  controllers: [DocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
