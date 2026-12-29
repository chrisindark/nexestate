import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module.js';
import { DormitoryController } from './dormitory.controller.js';
import { DormitoryService } from './dormitory.service.js';

@Module({
  imports: [JobsModule],
  controllers: [DormitoryController],
  providers: [DormitoryService],
  exports: [DormitoryService],
})
export class DormitoryModule {}
