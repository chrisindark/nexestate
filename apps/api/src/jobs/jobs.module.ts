import { Module } from '@nestjs/common';
import { PlatformAccessModule } from '../platform-access/platform-access.module.js';
import { BackupArtifactCheckJob } from './backup-artifact-check.job.js';
import { InternalJobGuard } from './internal-job.guard.js';
import { InternalJobsController } from './internal-jobs.controller.js';
import { JobRunnerService } from './job-runner.service.js';

@Module({
  imports: [PlatformAccessModule],
  controllers: [InternalJobsController],
  providers: [JobRunnerService, BackupArtifactCheckJob, InternalJobGuard],
  exports: [JobRunnerService],
})
export class JobsModule {}
