import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { getTodayKolkata } from '../common/date.util.js';
import { DatabaseService } from '../database/database.service.js';

export type JobStatus = 'running' | 'succeeded' | 'failed' | 'skipped';

export interface JobContext {
  jobId: string;
  payload: Record<string, unknown>;
}

export type JobHandler<T = Record<string, unknown> | void> = (
  ctx: JobContext,
) => Promise<T>;

export interface JobRunResult<T = Record<string, unknown> | void> {
  jobId?: string;
  jobName: string;
  idempotencyKey: string;
  status: 'succeeded' | 'failed' | 'skipped';
  reason?: 'disabled' | 'duplicate';
  existingStatus?: JobStatus;
  result?: T;
  error?: string;
}

export interface JobRow {
  id: string;
  jobName: string;
  status: JobStatus;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}

interface RawJobRow {
  id: string;
  jobName: string;
  status: JobStatus;
  startedAt: Date | string;
  finishedAt: Date | string | null;
  error: string | null;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}

const JOB_COLUMNS = `
  id,
  job_name AS "jobName",
  status,
  started_at AS "startedAt",
  finished_at AS "finishedAt",
  error,
  idempotency_key AS "idempotencyKey",
  payload`;

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

const STALE_RUNNING_THRESHOLD_MS = 10 * 60 * 1000;

export function jobDisableEnvVar(name: string): string {
  const normalized = name
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  return `JOB_${normalized}_DISABLED`;
}

export function isJobDisabled(name: string): boolean {
  const envName = jobDisableEnvVar(name);
  const raw = process.env[envName]?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

/**
 * Architectural choice (P1.6):
 * On Vercel free-tier serverless functions, there is no always-on worker
 * process and no managed Redis queue. Instead of adding BullMQ/Redis,
 * scheduled and async jobs execute inside the API via an authenticated
 * internal HTTP endpoint (`POST /internal/jobs/run` and Vercel Cron `GET`)
 * backed by this PostgreSQL-audited, idempotency-keyed `JobRunnerService`.
 */
@Injectable()
export class JobRunnerService {
  private readonly logger = new Logger(JobRunnerService.name);
  private readonly registry = new Map<string, JobHandler>();

  constructor(private readonly db: DatabaseService) {}

  registerJob(name: string, handler: JobHandler): void {
    this.registry.set(name, handler);
  }

  getRegisteredJobNames(): string[] {
    return Array.from(this.registry.keys()).sort();
  }

  async runRegisteredJob(
    name: string,
    options: {
      idempotencyKey?: string;
      payload?: Record<string, unknown>;
    } = {},
  ): Promise<JobRunResult> {
    const handler = this.registry.get(name);
    if (!handler) {
      return {
        jobName: name,
        idempotencyKey: options.idempotencyKey ?? `${name}:unregistered`,
        status: 'failed',
        error: `Unknown job "${name}".`,
      };
    }
    const dayKolkata = getTodayKolkata();
    const idempotencyKey =
      options.idempotencyKey?.trim() || `${name}:${dayKolkata}`;
    return this.runJob(name, idempotencyKey, handler, options.payload ?? {});
  }

  async runAllRegisteredJobs(
    options: {
      idempotencyKeyPrefix?: string;
      payload?: Record<string, unknown>;
    } = {},
  ): Promise<JobRunResult[]> {
    const dayKolkata = getTodayKolkata();
    const results: JobRunResult[] = [];
    for (const name of this.getRegisteredJobNames()) {
      const idempotencyKey = options.idempotencyKeyPrefix
        ? `${options.idempotencyKeyPrefix}:${name}`
        : `${name}:${dayKolkata}`;
      results.push(
        await this.runRegisteredJob(name, {
          idempotencyKey,
          payload: options.payload,
        }),
      );
    }
    return results;
  }

  async runJob<T = Record<string, unknown> | void>(
    name: string,
    idempotencyKey: string,
    handler: JobHandler<T>,
    payload: Record<string, unknown> = {},
  ): Promise<JobRunResult<T>> {
    if (isJobDisabled(name)) {
      this.logger.warn(
        `Job "${name}" skipped (${jobDisableEnvVar(name)} is enabled).`,
      );
      return {
        jobName: name,
        idempotencyKey,
        status: 'skipped',
        reason: 'disabled',
      };
    }

    const jobId = randomUUID();
    const insertRes = await this.db.userContextQuery<{ id: string }>(
      { platformAdmin: true },
      `INSERT INTO public.jobs (id, job_name, status, idempotency_key, payload)
       VALUES ($1, $2, 'running', $3, $4::jsonb)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id;`,
      [jobId, name, idempotencyKey, JSON.stringify(payload)],
    );

    if (insertRes.rows.length === 0) {
      const existing = await this.db.userContextQuery<{
        id: string;
        status: JobStatus;
        startedAt: Date | string;
      }>(
        { platformAdmin: true },
        `SELECT id, status, started_at AS "startedAt" FROM public.jobs WHERE idempotency_key = $1 LIMIT 1;`,
        [idempotencyKey],
      );
      const row = existing.rows[0];

      // A failed run, or a 'running' row abandoned by a killed invocation
      // (serverless timeout/OOM), must not burn the idempotency key for the
      // rest of the day: reclaim the row and execute again. Fresh 'running'
      // and 'succeeded' rows still de-dupe as duplicates.
      const startedMs = row ? new Date(row.startedAt).getTime() : Number.NaN;
      const isStaleRunning =
        row?.status === 'running' &&
        Number.isFinite(startedMs) &&
        Date.now() - startedMs > STALE_RUNNING_THRESHOLD_MS;
      if (row && (row.status === 'failed' || isStaleRunning)) {
        const reclaimed = await this.db.userContextQuery<{ id: string }>(
          { platformAdmin: true },
          `UPDATE public.jobs
           SET status = 'running',
               started_at = CURRENT_TIMESTAMP,
               finished_at = NULL,
               error = NULL,
               payload = $2::jsonb
           WHERE id = $1
             AND (status = 'failed'
                  OR (status = 'running'
                      AND started_at < CURRENT_TIMESTAMP - interval '10 minutes'))
           RETURNING id;`,
          [row.id, JSON.stringify(payload)],
        );
        if (reclaimed.rows.length > 0) {
          this.logger.warn(
            `Job "${name}" ${row.status === 'failed' ? 'retrying failed run' : 'reclaiming stale running row'} idempotency_key=${idempotencyKey}`,
          );
          return this.executeHandler(
            name,
            row.id,
            idempotencyKey,
            handler,
            payload,
          );
        }
        // Lost a reclaim race with a concurrent runner; report duplicate.
      }

      this.logger.log(
        `Job "${name}" skipped duplicate idempotency_key=${idempotencyKey}`,
      );
      return {
        jobId: row?.id,
        jobName: name,
        idempotencyKey,
        status: 'skipped',
        reason: 'duplicate',
        existingStatus: row?.status,
      };
    }

    return this.executeHandler(name, jobId, idempotencyKey, handler, payload);
  }

  private async executeHandler<T>(
    name: string,
    jobId: string,
    idempotencyKey: string,
    handler: JobHandler<T>,
    payload: Record<string, unknown>,
  ): Promise<JobRunResult<T>> {
    try {
      const result = await handler({ jobId, payload });
      const nextPayload =
        result !== undefined && result !== null
          ? { ...payload, result }
          : payload;

      await this.db.userContextQuery(
        { platformAdmin: true },
        `UPDATE public.jobs
         SET status = 'succeeded',
             finished_at = CURRENT_TIMESTAMP,
             payload = $2::jsonb
         WHERE id = $1;`,
        [jobId, JSON.stringify(nextPayload)],
      );

      this.logger.log(`Job "${name}" succeeded (jobId=${jobId})`);
      return {
        jobId,
        jobName: name,
        idempotencyKey,
        status: 'succeeded',
        result,
      };
    } catch (error) {
      const message = (
        error instanceof Error ? error.message : String(error)
      ).slice(0, 2000);
      await this.db.userContextQuery(
        { platformAdmin: true },
        `UPDATE public.jobs
         SET status = 'failed',
             finished_at = CURRENT_TIMESTAMP,
             error = $2
         WHERE id = $1;`,
        [jobId, message],
      );
      this.logger.error(`Job "${name}" failed (jobId=${jobId}): ${message}`);
      return {
        jobId,
        jobName: name,
        idempotencyKey,
        status: 'failed',
        error: message,
      };
    }
  }

  async listRecentRuns(limit = 50): Promise<JobRow[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = await this.db.userContextQuery<RawJobRow>(
      { platformAdmin: true },
      `SELECT ${JOB_COLUMNS}
       FROM public.jobs
       ORDER BY started_at DESC
       LIMIT $1;`,
      [safeLimit],
    );
    return res.rows.map((row) => ({
      ...row,
      startedAt: toIso(row.startedAt) ?? '',
      finishedAt: toIso(row.finishedAt),
    }));
  }
}
