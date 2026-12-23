import { Module } from '@nestjs/common';
import { QuotasModule } from '../quotas/quotas.module.js';
import { PosCafeOpsController } from './pos-cafe-ops.controller.js';
import { PosCafeOpsService } from './pos-cafe-ops.service.js';
import { PosCashiersService } from './pos-cashiers.service.js';
import { PosLedgerService } from './pos-ledger.service.js';
import { PosShiftsService } from './pos-shifts.service.js';
import { PosController } from './pos.controller.js';
import { PosService } from './pos.service.js';

@Module({
  imports: [QuotasModule],
  controllers: [PosController, PosCafeOpsController],
  providers: [
    PosService,
    PosCashiersService,
    PosLedgerService,
    PosShiftsService,
    PosCafeOpsService,
  ],
  exports: [
    PosService,
    PosCashiersService,
    PosLedgerService,
    PosShiftsService,
    PosCafeOpsService,
  ],
})
export class PosModule {}
