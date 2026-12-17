import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { requestContextStorage } from '../common/request-context.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import { AuditService } from './audit.service.js';

function createService(auditCfg?: {
  globalMaxRetentionDays?: number;
  systemRetentionDays?: number;
  retentionBatchSize?: number;
}) {
  const client = {
    query: vi.fn().mockResolvedValue({ rows: [] }),
  };
  const db = {
    tenantQuery: vi.fn().mockResolvedValue({ rows: [] }),
    userContextQuery: vi.fn().mockResolvedValue({ rows: [] }),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const config = {
    get: vi.fn((key: string) =>
      key === 'audit'
        ? {
            globalMaxRetentionDays: auditCfg?.globalMaxRetentionDays ?? 365,
            systemRetentionDays: auditCfg?.systemRetentionDays ?? 90,
            retentionBatchSize: auditCfg?.retentionBatchSize ?? 5000,
          }
        : undefined,
    ),
  } as unknown as AppConfigService;
  return {
    service: new AuditService(db as unknown as DatabaseService, config),
    db,
    client,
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

  it('lists filtered org audit logs with effective retention metadata', async () => {
    const { service, db } = createService({ globalMaxRetentionDays: 365 });
    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes('COUNT(*)::int AS total')) {
        return { rows: [{ total: 1 }] };
      }
      if (sql.includes('FROM public.organizations')) {
        return {
          rows: [
            {
              plan: 'free',
              propertyPlan: 'free',
              posPlan: 'starter',
              billingExempt: false,
              auditRetentionDays: 45,
            },
          ],
        };
      }
      if (sql.includes('pg_catalog.pg_column_size')) {
        return {
          rows: [
            {
              totalRows: 12,
              estimatedBytes: 4096,
              oldestEntryAt: '2026-12-01T00:00:00.000Z',
            },
          ],
        };
      }
      return {
        rows: [
          {
            id: 'aud-1',
            organizationId: 'org-1',
            category: 'tenancy',
            action: 'rent.payment_reversed',
            actorUserId: 'user-1',
            actorEmail: 'owner@example.in',
            impersonatorUserId: null,
            impersonationId: null,
            resourceType: 'rent_payment',
            resourceId: 'pay-1',
            correlationId: 'cid-1',
            ipAddress: '127.0.0.1',
            metadata: { receiptNumber: 'RCP-1' },
            createdAt: '2026-12-17T09:00:00.000Z',
          },
        ],
      };
    });

    const result = await service.listOrgLogs('org-1', {
      category: 'tenancy',
      from: '2026-12-01',
      to: '2026-12-17',
      page: 1,
      limit: 25,
    });

    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({
      id: 'aud-1',
      category: 'tenancy',
      action: 'rent.payment_reversed',
    });
    expect(result.retention).toMatchObject({
      configuredDays: 45,
      effectiveDays: 45,
      planMaxDays: 90,
      globalMaxDays: 365,
      totalRows: 12,
      estimatedBytes: 4096,
    });
  });

  it('rejects tenant retention override above the plan or global ceiling', async () => {
    const { service, client } = createService({ globalMaxRetentionDays: 180 });
    client.query.mockResolvedValueOnce({
      rows: [
        {
          plan: 'free',
          propertyPlan: 'free',
          posPlan: 'free',
          billingExempt: false,
          auditRetentionDays: null,
        },
      ],
    });

    await expect(
      service.updateOrgRetention('org-1', 60),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('updates tenant retention within plan ceiling and records audit event', async () => {
    const { service, db, client } = createService({
      globalMaxRetentionDays: 365,
    });
    client.query
      .mockResolvedValueOnce({
        rows: [
          {
            plan: 'starter',
            propertyPlan: 'starter',
            posPlan: 'starter',
            billingExempt: false,
            auditRetentionDays: null,
          },
        ],
      })
      .mockResolvedValue({ rows: [] });
    db.tenantQuery
      .mockResolvedValueOnce({
        rows: [
          {
            plan: 'starter',
            propertyPlan: 'starter',
            posPlan: 'starter',
            billingExempt: false,
            auditRetentionDays: 60,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ totalRows: 4, estimatedBytes: 1024, oldestEntryAt: null }],
      });

    const summary = await service.updateOrgRetention('org-1', 60);
    expect(summary.configuredDays).toBe(60);
    expect(summary.effectiveDays).toBe(60);
    expect(summary.planMaxDays).toBe(90);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE public.organizations'),
      [60, 'org-1'],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO public.audit_logs'),
      expect.arrayContaining(['organization', 'audit.retention_updated']),
    );
  });

  it('exports filtered audit logs as formula-safe CSV and records audit.exported', async () => {
    const { service, db } = createService();
    db.tenantQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'aud-1',
            organizationId: 'org-1',
            category: 'pos',
            action: 'pos.order.voided',
            actorUserId: 'u-1',
            actorEmail: '=CMD()',
            impersonatorUserId: null,
            impersonationId: null,
            resourceType: 'sales_order',
            resourceId: 'ord-1',
            correlationId: 'cid-9',
            ipAddress: '10.0.0.1',
            metadata: { reason: 'Mistake' },
            createdAt: '2026-12-17T10:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const exported = await service.exportOrgLogsCsv('org-1', {});
    expect(exported.rowCount).toBe(1);
    expect(exported.csv).toContain("'=CMD()");
    expect(db.tenantQuery).toHaveBeenNthCalledWith(
      2,
      'org-1',
      expect.stringContaining('INSERT INTO public.audit_logs'),
      expect.arrayContaining(['export', 'audit.exported']),
    );
  });

  it('prunes expired audit logs in bounded batches and records system summary', async () => {
    const { service, db } = createService({
      globalMaxRetentionDays: 365,
      systemRetentionDays: 90,
      retentionBatchSize: 2,
    });
    db.userContextQuery
      .mockResolvedValueOnce({
        rows: [
          {
            deleted_count: 2,
            org_rows_deleted: 1,
            system_rows_deleted: 1,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            deleted_count: 1,
            org_rows_deleted: 1,
            system_rows_deleted: 0,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const res = await service.pruneExpiredLogs();
    expect(res).toEqual({
      totalDeleted: 3,
      orgRowsDeleted: 2,
      systemRowsDeleted: 1,
      batches: 2,
      globalMaxDays: 365,
      systemDays: 90,
    });
    expect(db.userContextQuery).toHaveBeenLastCalledWith(
      { platformAdmin: true, organizationId: null },
      expect.stringContaining('INSERT INTO public.audit_logs'),
      expect.arrayContaining(['system', 'audit.retention_pruned']),
    );
  });
});
