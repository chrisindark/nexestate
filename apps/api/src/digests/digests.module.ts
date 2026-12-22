import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module.js';
import { DigestsController } from './digests.controller.js';
import { DigestsService } from './digests.service.js';

@Module({
  imports: [JobsModule],
  controllers: [DigestsController],
  providers: [DigestsService],
  exports: [DigestsService],
})
export class DigestsModule {}
