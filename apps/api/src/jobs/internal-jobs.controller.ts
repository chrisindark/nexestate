import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Public } from '../auth/auth.decorators.js';
import { RunJobDto } from './dto/run-job.dto.js';
import { InternalJobGuard } from './internal-job.guard.js';
import { JobRunnerService } from './job-runner.service.js';

/**
 * Internal job execution endpoint (`POST /internal/jobs/run` + `GET /internal/jobs/run`
 * for Vercel Cron). Marked `@Public()` so SupabaseAuthGuard / TwoFactorGuard
 * do not treat CRON_SECRET as a Supabase JWT; `InternalJobGuard` enforces
 * CRON_SECRET or platform-admin JWT auth on every route.
 */
@Controller('internal/jobs')
@Public()
@UseGuards(InternalJobGuard)
export class InternalJobsController {
  constructor(private readonly runner: JobRunnerService) {}

  @Get()
  async listRuns() {
    return {
      registeredJobs: this.runner.getRegisteredJobNames(),
      runs: await this.runner.listRecentRuns(),
    };
  }

  @Post('run')
  @HttpCode(HttpStatus.OK)
  async runPost(@Body() dto: RunJobDto) {
    return this.dispatch(dto);
  }

  @Get('run')
  async runGet(
    @Query('jobName') jobName?: string,
    @Query('idempotencyKey') idempotencyKey?: string,
  ) {
    // Vercel Cron passes query params outside DTO validation; clamp them to
    // the same limits RunJobDto enforces on the POST path.
    return this.dispatch({
      jobName: jobName?.trim().slice(0, 100) || undefined,
      idempotencyKey: idempotencyKey?.trim().slice(0, 255) || undefined,
    });
  }

  private async dispatch(dto: RunJobDto) {
    // Note: with no jobName (or 'all'), dto.idempotencyKey is a PREFIX —
    // each job runs under `{prefix}:{jobName}`; without one, the default
    // key is `{jobName}:{Asia/Kolkata date}`.
    if (dto.jobName && dto.jobName !== 'all') {
      const result = await this.runner.runRegisteredJob(dto.jobName, {
        idempotencyKey: dto.idempotencyKey,
        payload: dto.payload,
      });
      return { results: [result] };
    }
    const results = await this.runner.runAllRegisteredJobs({
      idempotencyKeyPrefix: dto.idempotencyKey,
      payload: dto.payload,
    });
    return { results };
  }
}
