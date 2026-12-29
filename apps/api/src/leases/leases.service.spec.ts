import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { makeCacheHarness } from '../../test/support/cache-test-doubles.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { CacheService } from '../cache/cache.service.js';
import type { Lease } from '../common/types.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { LeasesService } from './leases.service.js';

const managerUser: AuthenticatedUser = {
  userId: 'user-mgr-1',
  organizationId: 'org-1',
  email: 'manager@example.in',
  fullName: 'Priya Sharma',
  role: 'manager',
  memberRole: 'manager',
};

function makeLease(overrides: Partial<Lease> = {}): Lease {
  return {
    id: 'lse-1',
    organizationId: 'org-1',
    tenantId: 'ten-1',
    tenantName: 'Arjun Menon',
    leaseNumber: 'LSE-2026-0001-ABCD',
    leaseType: 'residential',
    startDate: '2026-11-01',
    endDate: '2027-10-31',
    monthlyRentPaise: 2_500_000,
    securityDepositPaise: 5_000_000,
    depositPaidPaise: 0,
    billingFrequency: 'monthly',
    dueDay: 5,
    billingTiming: 'prepaid',
    gracePeriodDays: 0,
    escalationPercentBps: 0,
    status: 'draft',
    canEditIdentity: true,
    canVoid: true,
    spaces: [
      {
        id: 'lsp-1',
        leaseId: 'lse-1',
        spaceId: 'spc-1',
        identifier: 'Flat 101',
        displayName: '2BHK East',
        spaceType: 'residential',
        startDate: '2026-11-01',
        endDate: '2027-10-31',
        status: 'active',
      },
    ],
    termHistory: [],
    depositTransactions: [],
    auditLogs: [],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function setup(cache?: CacheService) {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [] as Record<string, unknown>[] };
    }),
  };
  const db = {
    tenantQuery: vi.fn(),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const funnel = {
    recordMilestone: vi.fn().mockResolvedValue(undefined),
  } as unknown as FunnelService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;
  const service = new LeasesService(db as never, funnel, audit, cache);
  return { service, db, client, queries, funnel, audit };
}

describe('LeasesService edit, void, and audit ledger', () => {
  it('blocks identity/space changes when financial activity exists while still logging non-term edits', async () => {
    const { service, client, queries } = setup();
    const activeLease = makeLease({
      status: 'active',
      canEditIdentity: false,
      canVoid: false,
    });
    vi.spyOn(service, 'getLeaseById').mockResolvedValue(activeLease);

    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM rent_charges')) {
        return { rows: [{ '?column?': 1 }] };
      }
      return { rows: [] };
    });

    await expect(
      service.updateLease('org-1', 'lse-1', { tenantId: 'ten-2' }, managerUser),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(
      service.updateLease(
        'org-1',
        'lse-1',
        { spaceIds: ['spc-2'] },
        managerUser,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    queries.length = 0;
    await service.updateLease(
      'org-1',
      'lse-1',
      {
        notes: 'Updated notice clause',
        changeReason: 'Clarified notice period',
      },
      managerUser,
    );

    const auditInsert = queries.find((q) =>
      q.sql.includes('INSERT INTO lease_audit_logs'),
    );
    expect(auditInsert).toBeDefined();
    expect(auditInsert?.params?.[3]).toBe('updated');
    expect(auditInsert?.params?.[4]).toBe('user-mgr-1');
    expect(auditInsert?.params?.[5]).toBe('Priya Sharma');
    expect(JSON.parse(String(auditInsert?.params?.[8]))).toEqual({
      notes: { from: null, to: 'Updated notice clause' },
    });
  });

  it('updates draft lease identity, terms, and records full audit diff', async () => {
    const { service, client, queries } = setup();
    const draftLease = makeLease({
      status: 'draft',
      canEditIdentity: true,
      canVoid: true,
    });
    vi.spyOn(service, 'getLeaseById').mockResolvedValue(draftLease);

    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM tenants')) {
        return { rows: [{ id: 'ten-2', status: 'active' }] };
      }
      if (sql.includes('FROM spaces')) {
        return {
          rows: [{ id: 'spc-2', identifier: 'Flat 102', status: 'available' }],
        };
      }
      if (sql.includes('FROM lease_term_history')) {
        return { rows: [{ id: 'lth-1' }] };
      }
      return { rows: [] };
    });

    await service.updateLease(
      'org-1',
      'lse-1',
      {
        tenantId: 'ten-2',
        startDate: '2026-12-01',
        endDate: '2027-11-30',
        spaceIds: ['spc-2'],
        monthlyRentPaise: 2_800_000,
        changeReason: 'Corrected tenant and unit before activation',
      },
      managerUser,
    );

    const termUpdate = queries.find((q) =>
      q.sql.includes('UPDATE lease_term_history'),
    );
    expect(termUpdate).toBeDefined();

    const auditInsert = queries.find((q) =>
      q.sql.includes('INSERT INTO lease_audit_logs'),
    );
    expect(auditInsert).toBeDefined();
    const diff = JSON.parse(String(auditInsert?.params?.[8]));
    expect(diff.tenantId).toEqual({ from: 'ten-1', to: 'ten-2' });
    expect(diff.startDate).toEqual({ from: '2026-11-01', to: '2026-12-01' });
    expect(diff.spaceIds).toEqual({ from: ['spc-1'], to: ['spc-2'] });
    expect(diff.monthlyRentPaise).toEqual({ from: 2_500_000, to: 2_800_000 });
  });

  it('voids an unbilled lease, releases spaces, and blocks voiding when financial activity exists', async () => {
    const { service, client, queries } = setup();
    const activeUnbilled = makeLease({
      status: 'active',
      canEditIdentity: true,
      canVoid: true,
    });
    vi.spyOn(service, 'getLeaseById').mockResolvedValue(activeUnbilled);

    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('UPDATE lease_spaces')) {
        return { rows: [{ space_id: 'spc-1' }] };
      }
      return { rows: [] };
    });

    await service.voidLease(
      'org-1',
      'lse-1',
      { reason: 'Entered twice by mistake' },
      managerUser,
    );

    const voidUpdate = queries.find((q) => q.sql.includes("status = 'void'"));
    expect(voidUpdate).toBeDefined();
    expect(voidUpdate?.params).toEqual([
      'user-mgr-1',
      'Entered twice by mistake',
      'org-1',
      'lse-1',
    ]);

    const spaceRelease = queries.find((q) =>
      q.sql.includes("SET status = 'available'"),
    );
    expect(spaceRelease).toBeDefined();

    const auditInsert = queries.find((q) =>
      q.sql.includes('INSERT INTO lease_audit_logs'),
    );
    expect(auditInsert?.params?.[3]).toBe('voided');

    // Now simulate existing financial activity -> void must fail
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM rent_charges')) {
        return { rows: [{ '?column?': 1 }] };
      }
      return { rows: [] };
    });

    await expect(
      service.voidLease(
        'org-1',
        'lse-1',
        { reason: 'Should fail' },
        managerUser,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('LeasesService caching', () => {
  it('caches lease lists per filter and reloads after invalidation', async () => {
    const { cache } = makeCacheHarness();
    const { service, db } = setup(cache);
    db.tenantQuery.mockResolvedValue({ rows: [] });

    await service.getAllLeases('org-1', { status: 'active' });
    await service.getAllLeases('org-1', { status: 'active' });
    expect(db.tenantQuery).toHaveBeenCalledTimes(1);

    await service.getAllLeases('org-1', { status: 'draft' });
    expect(db.tenantQuery).toHaveBeenCalledTimes(2);

    await cache.invalidateOrg('org-1');
    await service.getAllLeases('org-1', { status: 'active' });
    expect(db.tenantQuery).toHaveBeenCalledTimes(3);
  });
});
