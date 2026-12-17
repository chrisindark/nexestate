import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import {
  AUDIT_RETENTION_JOB,
  AuditRetentionJob,
} from './audit-retention.job.js';
import type { JobRunnerService } from './job-runner.service.js';

describe('AuditRetentionJob', () => {
  it('registers the daily audit-log-retention job and delegates to AuditService', async () => {
    const registerJob = vi.fn();
    const runner = {
      registerJob,
    } as unknown as JobRunnerService;
    const expected = {
      totalDeleted: 12,
      orgRowsDeleted: 10,
      systemRowsDeleted: 2,
      batches: 1,
      globalMaxDays: 365,
      systemDays: 90,
    };
    const pruneExpiredLogs = vi.fn().mockResolvedValue(expected);
    const audit = {
      pruneExpiredLogs,
    } as unknown as AuditService;

    const job = new AuditRetentionJob(runner, audit);
    job.onModuleInit();

    expect(registerJob).toHaveBeenCalledWith(
      AUDIT_RETENTION_JOB,
      expect.any(Function),
    );
    const registeredFn = registerJob.mock.calls[0][1] as () => Promise<unknown>;
    await expect(registeredFn()).resolves.toEqual(expected);
    expect(pruneExpiredLogs).toHaveBeenCalledTimes(1);
  });
});
