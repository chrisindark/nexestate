import { Module } from '@nestjs/common';
import { LodgeController } from './lodge.controller.js';
import { LodgeService } from './lodge.service.js';

@Module({
  controllers: [LodgeController],
  providers: [LodgeService],
  exports: [LodgeService],
})
export class LodgeModule {}
