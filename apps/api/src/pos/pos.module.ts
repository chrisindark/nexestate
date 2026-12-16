import { Module } from '@nestjs/common';
import { QuotasModule } from '../quotas/quotas.module.js';
import { PosCashiersService } from './pos-cashiers.service.js';
import { PosLedgerService } from './pos-ledger.service.js';
import { PosShiftsService } from './pos-shifts.service.js';
import { PosController } from './pos.controller.js';
import { PosService } from './pos.service.js';

@Module({
  imports: [QuotasModule],
  controllers: [PosController],
  providers: [
    PosService,
    PosCashiersService,
    PosLedgerService,
    PosShiftsService,
  ],
  exports: [PosService, PosCashiersService, PosLedgerService, PosShiftsService],
})
export class PosModule {}
