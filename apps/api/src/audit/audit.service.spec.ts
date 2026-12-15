import { describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { requestContextStorage } from '../common/request-context.js';
import type { DatabaseService } from '../database/database.service.js';
import { AuditService } from './audit.service.js';

function createService() {
  const db = {
    tenantQuery: vi.fn().mockResolvedValue({ rows: [] }),
    userContextQuery: vi.fn().mockResolvedValue({ rows: [] }),
  };
  return {
    service: new AuditService(db as unknown as DatabaseService),
    db,
  };
}

describe('AuditService', () => {
  it('writes tenant-scoped events with correlation ID, IP, and impersonation context', async () => {
    const { service, db } = createService();
    const user: AuthenticatedUser = {
      userId: 'cust-1',
      organizationId: 'org-1',
      email: 'cust@example.com',
      fullName: 'Customer',
      role: 'authenticated',
      impersonation: {
        id: 'imp-1',
        actorUserId: 'admin-1',
        subjectUserId: 'cust-1',
        supportTicketId: 't-1',
      },
    };

    await requestContextStorage.run(
      {
        correlationId: 'cid-audit-1',
        method: 'POST',
        path: '/api/v1/exports',
        ip: '203.0.113.5',
        startedAt: Date.now(),
      },
      () =>
        service.record({
          category: 'export',
          action: 'export.completed',
          user,
          resourceType: 'organization_export',
          resourceId: 'exp-1',
          metadata: { byteSize: 1024, secretToken: 'do-not-store' },
        }),
    );

    expect(db.tenantQuery).toHaveBeenCalledTimes(1);
    const [orgId, sql, params] = db.tenantQuery.mock.calls[0] as [
      string,
      string,
      unknown[],
    ];
    expect(orgId).toBe('org-1');
    expect(sql).toContain('INSERT INTO public.audit_logs');
    expect(params[1]).toBe('org-1');
    expect(params[2]).toBe('export');
    expect(params[3]).toBe('export.completed');
    expect(params[4]).toBe('cust-1');
    expect(params[5]).toBe('cust@example.com');
    expect(params[6]).toBe('admin-1');
    expect(params[7]).toBe('imp-1');
    expect(params[8]).toBe('organization_export');
    expect(params[9]).toBe('exp-1');
    expect(params[10]).toBe('cid-audit-1');
    expect(params[11]).toBe('203.0.113.5');
    expect(JSON.parse(params[12] as string)).toEqual({
      byteSize: 1024,
      secretToken: '[REDACTED]',
    });
  });

  it('uses platformAdmin userContextQuery for admin or org-less events', async () => {
    const { service, db } = createService();

    await service.record({
      category: 'admin',
      action: 'admin.organization.quota_updated',
      organizationId: 'org-2',
      actorUserId: 'admin-1',
      platformAdmin: true,
      metadata: { plan: 'pro' },
    });

    expect(db.userContextQuery).toHaveBeenCalledWith(
      { platformAdmin: true, organizationId: 'org-2' },
      expect.stringContaining('INSERT INTO public.audit_logs'),
      expect.arrayContaining([
        'org-2',
        'admin',
        'admin.organization.quota_updated',
        'admin-1',
      ]),
    );
    expect(db.tenantQuery).not.toHaveBeenCalled();
  });

  it('uses caller transaction client when provided and never throws on DB errors', async () => {
    const { service, db } = createService();
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const client = { query } as unknown as pg.PoolClient;

    await service.record({
      category: 'quota',
      action: 'quota.exceeded',
      organizationId: 'org-1',
      client,
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(db.tenantQuery).not.toHaveBeenCalled();

    db.tenantQuery.mockRejectedValueOnce(new Error('DB offline'));
    await expect(
      service.record({
        category: 'auth',
        action: 'auth.totp.enabled',
        organizationId: 'org-1',
      }),
    ).resolves.toBeUndefined();
  });

  it('propagates storage errors when recording inside a caller transaction client', async () => {
    const { service, db } = createService();
    const failingClient = {
      query: vi.fn().mockRejectedValue(new Error('tx insert failed')),
    } as unknown as pg.PoolClient;

    await expect(
      service.record({
        category: 'impersonation',
        action: 'impersonation.started',
        organizationId: 'org-1',
        client: failingClient,
      }),
    ).rejects.toThrow('tx insert failed');
    expect(db.tenantQuery).not.toHaveBeenCalled();
  });
});
