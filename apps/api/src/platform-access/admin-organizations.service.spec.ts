import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import type { TwoFactorService } from '../two-factor/two-factor.service.js';
import { AdminOrganizationsService } from './admin-organizations.service.js';

const adminUser: AuthenticatedUser = {
  userId: 'admin-1',
  organizationId: 'org-admin',
  email: 'admin@example.com',
  fullName: 'Admin',
  role: 'authenticated',
};

const sampleRow = {
  id: 'org-1',
  name: 'Alpha Portfolio',
  plan: 'starter',
  propertyPlan: 'starter',
  posPlan: 'starter',
  billingExempt: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  lastActiveAt: '2026-12-10T05:00:00.000Z',
  propertyCount: 2,
  spaceCount: 42,
  seatCount: 3,
  posOrderCount: 120,
};

function setup(options?: { updateFound?: boolean; row?: unknown }) {
  const calls: Array<{
    ctx: Record<string, unknown>;
    sql: string;
    params?: unknown[];
  }> = [];
  const db = {
    userContextQuery: vi.fn(
      async (ctx: Record<string, unknown>, sql: string, params?: unknown[]) => {
        calls.push({ ctx, sql, params });
        if (sql.startsWith('SELECT COUNT(*)')) {
          return { rows: [{ total: 1 }] };
        }
        if (sql.includes('SELECT plan, property_plan')) {
          return {
            rows:
              options?.updateFound === false
                ? []
                : [
                    {
                      plan: 'starter',
                      propertyPlan: 'starter',
                      posPlan: 'starter',
                      billingExempt: false,
                    },
                  ],
          };
        }
        if (sql.startsWith('UPDATE organizations')) {
          return {
            rows: options?.updateFound === false ? [] : [{ id: 'org-1' }],
          };
        }
        return { rows: [options?.row ?? sampleRow] };
      },
    ),
    userContextTransaction: vi.fn(
      async (
        _ctx: unknown,
        fn: (client: {
          query: (sql: string, params?: unknown[]) => Promise<unknown>;
        }) => Promise<unknown>,
      ) =>
        fn({
          query: (sql: string, params?: unknown[]) =>
            db.userContextQuery({ platformAdmin: true }, sql, params),
        }),
    ),
  };
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  };
  const twoFactor = {
    verifyStepUpCode: vi.fn().mockResolvedValue({ method: 'totp' }),
  };
  const service = new AdminOrganizationsService(
    db as unknown as DatabaseService,
    audit as unknown as AuditService,
    twoFactor as unknown as TwoFactorService,
  );
  return { service, calls, audit, twoFactor, db };
}

describe('AdminOrganizationsService.listOrganizations', () => {
  it('maps plan limits and usage counts under the platform-admin context', async () => {
    const { service, calls } = setup();
    const result = await service.listOrganizations({ page: 1, limit: 50 });

    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({
      id: 'org-1',
      plan: 'starter',
      propertyPlan: 'starter',
      posPlan: 'starter',
      billingExempt: false,
      limits: { properties: 3, spaces: 50, seats: 3 },
      usage: {
        properties: 2,
        spaces: 42,
        seats: 3,
        posOrdersPerMonth: 120,
      },
    });
    expect(calls[0].ctx).toEqual({ platformAdmin: true });
    // Pagination params are appended after any search param.
    expect(calls[1].params).toEqual([50, 0]);
  });

  it('billing-exempt organizations report unlimited limits', async () => {
    const { service } = setup({
      row: {
        ...sampleRow,
        plan: 'free',
        propertyPlan: 'free',
        posPlan: 'free',
        billingExempt: true,
      },
    });
    const result = await service.listOrganizations({});
    expect(result.items[0].limits).toEqual({
      properties: null,
      spaces: null,
      seats: null,
      posOrdersPerMonth: null,
      storageMb: null,
    });
  });
});

describe('AdminOrganizationsService.updateQuota', () => {
  it('updates both dual plans when legacy plan is passed and returns refreshed row', async () => {
    const { service, calls } = setup({
      row: { ...sampleRow, plan: 'pro', propertyPlan: 'pro', posPlan: 'pro' },
    });
    const updated = await service.updateQuota('org-1', { plan: 'pro' });

    expect(updated.plan).toBe('pro');
    expect(updated.propertyPlan).toBe('pro');
    expect(updated.posPlan).toBe('pro');
    const updateCall = calls.find((c) => c.sql.startsWith('UPDATE'));
    expect(updateCall?.sql).toContain('plan = $2');
    expect(updateCall?.sql).toContain('property_plan = $3');
    expect(updateCall?.sql).toContain('pos_plan = $4');
    expect(updateCall?.sql).not.toContain('billing_exempt =');
    expect(updateCall?.params).toEqual(['org-1', 'pro', 'pro', 'pro', 'org-1']);
  });

  it('updates posPlan independently without altering propertyPlan and records audit event', async () => {
    const { service, calls, audit } = setup({
      row: {
        ...sampleRow,
        plan: 'starter',
        propertyPlan: 'starter',
        posPlan: 'pro',
      },
    });
    const updated = await service.updateQuota(
      'org-1',
      { posPlan: 'pro' },
      adminUser,
    );

    expect(updated.propertyPlan).toBe('starter');
    expect(updated.posPlan).toBe('pro');
    expect(updated.limits.posOrdersPerMonth).toBeNull();
    expect(updated.limits.properties).toBe(3);
    const updateCall = calls.find((c) => c.sql.startsWith('UPDATE'));
    expect(updateCall?.sql).toContain('pos_plan = $2');
    expect(updateCall?.sql).not.toContain('property_plan =');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'admin',
        action: 'admin.organization.quota_updated',
        organizationId: 'org-1',
        user: adminUser,
        platformAdmin: true,
        resourceId: 'org-1',
        metadata: {
          before: {
            plan: 'starter',
            propertyPlan: 'starter',
            posPlan: 'starter',
            billingExempt: false,
          },
          after: {
            plan: 'starter',
            propertyPlan: 'starter',
            posPlan: 'pro',
            billingExempt: false,
          },
        },
      }),
    );
  });

  it('rejects an empty update', async () => {
    const { service, calls } = setup();
    await expect(service.updateQuota('org-1', {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(calls).toHaveLength(0);
  });

  it('404s when the organization does not exist', async () => {
    const { service } = setup({ updateFound: false });
    await expect(
      service.updateQuota('org-missing', { billingExempt: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates auditRetentionDays and returns resolved auditRetention policy', async () => {
    const { service, calls, audit } = setup({
      row: {
        ...sampleRow,
        auditRetentionDays: 60,
      },
    });

    const updated = await service.updateQuota(
      'org-1',
      { auditRetentionDays: 60 },
      adminUser,
    );

    expect(updated.auditRetention).toMatchObject({
      configuredDays: 60,
      effectiveDays: 60,
      planMaxDays: 90,
      globalMaxDays: 365,
    });
    const updateCall = calls.find((c) => c.sql.startsWith('UPDATE'));
    expect(updateCall?.sql).toContain('audit_retention_days = $2');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin.organization.quota_updated',
        metadata: expect.objectContaining({
          after: expect.objectContaining({
            auditRetentionDays: 60,
          }),
        }),
      }),
    );
  });
});

describe('AdminOrganizationsService.purgeWorkspace', () => {
  it('enforces self-org guard, billing-exempt confirmation, 2FA step-up, and purges atomically', async () => {
    const { service, db, twoFactor, audit } = setup();

    // Cannot purge the admin's current workspace
    await expect(
      service.purgeWorkspace(
        'org-admin',
        {
          confirmOrganizationId: 'org-admin',
          reason: 'test',
          totpCode: '123456',
        },
        adminUser,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    // Rejects mismatched confirmation ID
    await expect(
      service.purgeWorkspace(
        'org-target',
        {
          confirmOrganizationId: 'wrong-id',
          reason: 'test',
          totpCode: '123456',
        },
        adminUser,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Blocks billing-exempt org unless allowBillingExempt=true
    db.userContextQuery.mockResolvedValueOnce({
      rows: [{ id: 'org-target', name: 'Exempt Org', billingExempt: true }],
    });
    await expect(
      service.purgeWorkspace(
        'org-target',
        {
          confirmOrganizationId: 'org-target',
          reason: 'test',
          totpCode: '123456',
        },
        adminUser,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    // Blocks when 2FA step-up fails
    db.userContextQuery.mockResolvedValueOnce({
      rows: [{ id: 'org-target', name: 'Test Org', billingExempt: false }],
    });
    twoFactor.verifyStepUpCode.mockRejectedValueOnce(
      new ForbiddenException('2FA required'),
    );
    await expect(
      service.purgeWorkspace(
        'org-target',
        {
          confirmOrganizationId: 'org-target',
          reason: 'test',
          totpCode: '000000',
        },
        adminUser,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Successful purge calls SQL function and emits platform audit log
    db.userContextQuery.mockImplementation(
      async (_ctx: Record<string, unknown>, sql: string) => {
        if (sql.includes('billing_exempt AS "billingExempt"')) {
          return {
            rows: [
              { id: 'org-target', name: 'Test Org', billingExempt: false },
            ],
          };
        }
        if (sql.includes('purge_organization_workspace')) {
          return {
            rows: [
              {
                deleted_organization_id: 'org-target',
                deleted_organization_name: 'Test Org',
                orphan_user_ids: ['user-orphan-1'],
                storage_objects: [],
              },
            ],
          };
        }
        return { rows: [] };
      },
    );

    const res = await service.purgeWorkspace(
      'org-target',
      {
        confirmOrganizationId: 'org-target',
        reason: 'Beta test cleanup',
        totpCode: '654321',
      },
      adminUser,
    );

    expect(twoFactor.verifyStepUpCode).toHaveBeenCalledWith(
      adminUser,
      '654321',
      undefined,
    );
    expect(res).toMatchObject({
      purgedOrganizationId: 'org-target',
      purgedOrganizationName: 'Test Org',
      orphanUserIdsCount: 1,
      storageObjectsAttempted: 0,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'admin',
        action: 'admin.organization.purged',
        organizationId: null,
        platformAdmin: true,
        resourceId: 'org-target',
      }),
    );
  });
});
