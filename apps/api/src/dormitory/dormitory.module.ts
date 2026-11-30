import { Module } from '@nestjs/common';
import { DormitoryController } from './dormitory.controller.js';
import { DormitoryService } from './dormitory.service.js';

@Module({
  controllers: [DormitoryController],
  providers: [DormitoryService],
  exports: [DormitoryService],
})
export class DormitoryModule {}
