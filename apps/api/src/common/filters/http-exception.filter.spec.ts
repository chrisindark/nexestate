import { BadRequestException } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEventInput } from '../../audit/audit.types.js';
import { QuotaExceededException } from '../../quotas/quota-exceeded.exception.js';
import { HttpExceptionFilter } from './http-exception.filter.js';

function setup(recordAudit?: (input: AuditEventInput) => Promise<void>) {
  const reply = vi.fn();
  const httpAdapterHost = {
    httpAdapter: {
      reply,
      getRequestUrl: () => '/api/v1/properties',
    },
  } as unknown as HttpAdapterHost;
  const filter = new HttpExceptionFilter(httpAdapterHost, recordAudit);
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'POST',
        url: '/api/v1/properties',
        headers: {},
      }),
      getResponse: () => ({}),
    }),
  } as never;
  return { filter, host, reply };
}

describe('HttpExceptionFilter quota audit', () => {
  it('emits quota.exceeded after rollback, before replying', async () => {
    const recordAudit = vi.fn().mockResolvedValue(undefined);
    const { filter, host, reply } = setup(recordAudit);

    await filter.catch(
      new QuotaExceededException({
        organizationId: 'org-1',
        resource: 'properties',
        limit: 1,
        used: 1,
        plan: 'free',
      }),
      host,
    );

    expect(recordAudit).toHaveBeenCalledWith({
      category: 'quota',
      action: 'quota.exceeded',
      organizationId: 'org-1',
      resourceType: 'quota',
      resourceId: 'properties',
      metadata: { resource: 'properties', limit: 1, used: 1, plan: 'free' },
    });
    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ code: 'QUOTA_EXCEEDED', statusCode: 403 }),
      403,
    );
  });

  it('does not emit audit events for other HTTP exceptions', async () => {
    const recordAudit = vi.fn().mockResolvedValue(undefined);
    const { filter, host, reply } = setup(recordAudit);

    await filter.catch(new BadRequestException('nope'), host);

    expect(recordAudit).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalled();
  });

  it('still replies when no recorder is wired', async () => {
    const { filter, host, reply } = setup();

    await filter.catch(
      new QuotaExceededException({
        organizationId: 'org-1',
        resource: 'seats',
        limit: 1,
        used: 1,
        plan: 'free',
      }),
      host,
    );

    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ code: 'QUOTA_EXCEEDED' }),
      403,
    );
  });
});
