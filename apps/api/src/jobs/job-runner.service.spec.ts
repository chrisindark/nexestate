import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { JobRunnerService } from './job-runner.service.js';

function createRunner() {
  const claimedKeys = new Set<string>();
  const rows = new Map<string, Record<string, unknown>>();

  const db = {
    userContextQuery: vi
      .fn()
      .mockImplementation(async (_ctx, sql: string, params: unknown[]) => {
        if (sql.includes('INSERT INTO public.jobs')) {
          const [id, jobName, idempotencyKey, payloadJson] = params as [
            string,
            string,
            string,
            string,
          ];
          if (claimedKeys.has(idempotencyKey)) {
            return { rows: [] };
          }
          claimedKeys.add(idempotencyKey);
          rows.set(id, {
            id,
            jobName,
            status: 'running',
            startedAt: new Date(),
            idempotencyKey,
            payload: JSON.parse(payloadJson),
          });
          return { rows: [{ id }] };
        }

        if (sql.includes('WHERE idempotency_key = $1')) {
          const key = params[0] as string;
          const found = Array.from(rows.values()).find(
            (r) => r.idempotencyKey === key,
          );
          return {
            rows: found
              ? [
                  {
                    id: found.id,
                    status: found.status,
                    startedAt: found.startedAt,
                  },
                ]
              : [],
          };
        }

        if (sql.includes("SET status = 'running'")) {
          const [id, payloadJson] = params as [string, string];
          const row = rows.get(id);
          if (!row) return { rows: [] };
          row.status = 'running';
          row.startedAt = new Date();
          row.payload = JSON.parse(payloadJson);
          row.error = null;
          return { rows: [{ id }] };
        }

        if (sql.includes("SET status = 'succeeded'")) {
          const [id, payloadJson] = params as [string, string];
          const row = rows.get(id);
          if (row) {
            row.status = 'succeeded';
            row.payload = JSON.parse(payloadJson);
          }
          return { rows: [] };
        }

        if (sql.includes("SET status = 'failed'")) {
          const [id, error] = params as [string, string];
          const row = rows.get(id);
          if (row) {
            row.status = 'failed';
            row.error = error;
          }
          return { rows: [] };
        }

        return { rows: [] };
      }),
  };

  const runner = new JobRunnerService(db as unknown as DatabaseService);
  return { runner, db, rows };
}

afterEach(() => {
  delete process.env.JOB_SAMPLE_DISABLED;
  delete process.env.JOB_BACKUP_ARTIFACT_CHECK_DISABLED;
});

describe('JobRunnerService', () => {
  it('executes handler once and skips duplicate runs with the same idempotency_key', async () => {
    const { runner, rows } = createRunner();
    const handler = vi.fn().mockResolvedValue({ checked: true });

    const first = await runner.runJob('sample', 'sample:2026-12-13', handler);
    const second = await runner.runJob('sample', 'sample:2026-12-13', handler);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({
      jobName: 'sample',
      idempotencyKey: 'sample:2026-12-13',
      status: 'succeeded',
      result: { checked: true },
    });
    expect(second).toMatchObject({
      jobName: 'sample',
      idempotencyKey: 'sample:2026-12-13',
      status: 'skipped',
      reason: 'duplicate',
      existingStatus: 'succeeded',
    });
    expect(rows.get(first.jobId!)?.status).toBe('succeeded');
  });

  it('catches handler errors and records failed status in public.jobs', async () => {
    const { runner, rows } = createRunner();
    const failing = vi
      .fn()
      .mockRejectedValue(new Error('backup artifact missing'));

    const res = await runner.runJob(
      'backup-artifact-check',
      'backup:1',
      failing,
    );

    expect(res).toMatchObject({
      jobName: 'backup-artifact-check',
      status: 'failed',
      error: 'backup artifact missing',
    });
    expect(rows.get(res.jobId!)).toMatchObject({
      status: 'failed',
      error: 'backup artifact missing',
    });
  });

  it('skips execution when JOB_<NAME>_DISABLED is set', async () => {
    process.env.JOB_SAMPLE_DISABLED = 'true';
    const { runner, db } = createRunner();
    const handler = vi.fn();

    const res = await runner.runJob('sample', 'sample:disabled', handler);

    expect(handler).not.toHaveBeenCalled();
    expect(db.userContextQuery).not.toHaveBeenCalled();
    expect(res).toEqual({
      jobName: 'sample',
      idempotencyKey: 'sample:disabled',
      status: 'skipped',
      reason: 'disabled',
    });
  });

  it('retries a failed run under the same idempotency key', async () => {
    const { runner, rows } = createRunner();
    let attempts = 0;
    const handler = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient failure');
      return { ok: true };
    });

    const first = await runner.runJob('sample', 'retry-key', handler);
    expect(first.status).toBe('failed');

    const second = await runner.runJob('sample', 'retry-key', handler);
    expect(second.status).toBe('succeeded');
    expect(second.jobId).toBe(first.jobId);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(rows.get(first.jobId!)).toMatchObject({ status: 'succeeded' });
  });

  it('reclaims a stale running row but leaves a fresh running row alone', async () => {
    const { runner, rows } = createRunner();
    await runner.runJob('sample', 'stale-key', async () => ({ ok: true }));
    const row = Array.from(rows.values())[0]!;

    row.status = 'running';
    row.startedAt = new Date(Date.now() - 11 * 60 * 1000);
    const reclaimHandler = vi.fn(async () => ({ ok: true }));
    const reclaimed = await runner.runJob(
      'sample',
      'stale-key',
      reclaimHandler,
    );
    expect(reclaimed.status).toBe('succeeded');
    expect(reclaimHandler).toHaveBeenCalledTimes(1);

    row.status = 'running';
    row.startedAt = new Date();
    const freshHandler = vi.fn(async () => ({ ok: true }));
    const fresh = await runner.runJob('sample', 'stale-key', freshHandler);
    expect(fresh).toMatchObject({
      status: 'skipped',
      reason: 'duplicate',
      existingStatus: 'running',
    });
    expect(freshHandler).not.toHaveBeenCalled();
  });

  it('reports unknown registered jobs as failed without touching the DB', async () => {
    const { runner, db } = createRunner();

    const res = await runner.runRegisteredJob('nope');

    expect(res).toMatchObject({ status: 'failed' });
    expect(res.error).toContain('Unknown job "nope"');
    expect(db.userContextQuery).not.toHaveBeenCalled();
  });
});
