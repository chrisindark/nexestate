import { describe, expect, it, vi } from 'vitest';
import { InternalJobsController } from './internal-jobs.controller.js';
import type { JobRunnerService } from './job-runner.service.js';

function setup() {
  const runner = {
    getRegisteredJobNames: vi.fn(() => ['digests', 'retention']),
    listRecentRuns: vi.fn(async () => [{ jobName: 'digests' }]),
    runRegisteredJob: vi.fn(async (name: string) => ({ jobName: name })),
    runAllRegisteredJobs: vi.fn(async () => [{ jobName: 'digests' }]),
  };
  const controller = new InternalJobsController(
    runner as unknown as JobRunnerService,
  );
  return { controller, runner };
}

describe('InternalJobsController', () => {
  it('lists registered jobs and recent runs', async () => {
    const { controller } = setup();
    await expect(controller.listRuns()).resolves.toEqual({
      registeredJobs: ['digests', 'retention'],
      runs: [{ jobName: 'digests' }],
    });
  });

  it('runs a single named job via POST', async () => {
    const { controller, runner } = setup();
    await expect(
      controller.runPost({
        jobName: 'digests',
        idempotencyKey: 'key-1',
        payload: { a: 1 },
      } as never),
    ).resolves.toEqual({ results: [{ jobName: 'digests' }] });

    expect(runner.runRegisteredJob).toHaveBeenCalledWith('digests', {
      idempotencyKey: 'key-1',
      payload: { a: 1 },
    });
  });

  it('runs all jobs when jobName is absent or all', async () => {
    const { controller, runner } = setup();
    await expect(
      controller.runPost({ idempotencyKey: 'prefix' } as never),
    ).resolves.toEqual({ results: [{ jobName: 'digests' }] });
    await controller.runPost({ jobName: 'all' } as never);

    expect(runner.runAllRegisteredJobs).toHaveBeenCalledTimes(2);
    expect(runner.runAllRegisteredJobs).toHaveBeenNthCalledWith(1, {
      idempotencyKeyPrefix: 'prefix',
      payload: undefined,
    });
  });

  it('clamps cron query parameters and treats blanks as absent', async () => {
    const { controller, runner } = setup();

    await controller.runGet(' digests ', ' key ');
    expect(runner.runRegisteredJob).toHaveBeenCalledWith('digests', {
      idempotencyKey: 'key',
      payload: undefined,
    });

    await controller.runGet(undefined, undefined);
    expect(runner.runAllRegisteredJobs).toHaveBeenLastCalledWith({
      idempotencyKeyPrefix: undefined,
      payload: undefined,
    });

    await controller.runGet('   ', '   ');
    expect(runner.runAllRegisteredJobs).toHaveBeenLastCalledWith({
      idempotencyKeyPrefix: undefined,
      payload: undefined,
    });
  });
});
