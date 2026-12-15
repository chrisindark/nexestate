import { Module } from '@nestjs/common';
import { QuotasModule } from '../quotas/quotas.module.js';
import { PosCashiersService } from './pos-cashiers.service.js';
import { PosController } from './pos.controller.js';
import { PosService } from './pos.service.js';

@Module({
  imports: [QuotasModule],
  controllers: [PosController],
  providers: [PosService, PosCashiersService],
  exports: [PosService, PosCashiersService],
})
export class PosModule {}
