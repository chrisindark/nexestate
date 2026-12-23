import { Module } from '@nestjs/common';
import { PosModule } from '../pos/pos.module.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryOpsController } from './inventory-ops.controller.js';
import { InventoryOpsService } from './inventory-ops.service.js';
import { InventoryService } from './inventory.service.js';

@Module({
  imports: [PosModule],
  controllers: [InventoryController, InventoryOpsController],
  providers: [InventoryService, InventoryOpsService],
  exports: [InventoryService, InventoryOpsService],
})
export class InventoryModule {}
