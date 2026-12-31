import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { CacheService } from '../cache/cache.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import { MembersService } from './members.service.js';

const memberRow = {
  id: 'mem-1',
  organizationId: 'org-1',
  userId: 'user-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'owner',
  isPrimaryOwner: true,
  status: 'active',
  hideCostProfit: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: '2026-01-02T00:00:00.000Z',
};

const scopeRow = {
  id: 'msc-1',
  memberId: 'mem-1',
  module: 'properties',
  scopeType: 'property',
  scopeId: 'prop-1',
  accessLevel: 'read',
};

interface SetupOptions {
  members?: unknown[];
  scopes?: unknown[];
  target?: Record<string, unknown> | null;
  removeTarget?: Record<string, unknown> | null;
  ownerCount?: number;
  cache?: boolean;
  quotasFail?: boolean;
}

function setup(options: SetupOptions = {}) {
  const members = options.members ?? [memberRow];
  const target =
    options.target === null
      ? []
      : [
          options.target ?? {
            id: 'mem-2',
            role: 'manager',
            is_primary_owner: false,
            status: 'active',
            hide_cost_profit: true,
          },
        ];
  const removeTarget =
    options.removeTarget === null
      ? []
      : [
          options.removeTarget ?? {
            id: 'mem-2',
            user_id: 'user-2',
            role: 'manager',
            is_primary_owner: false,
          },
        ];
  const client = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)')) {
        return { rows: [{ cnt: options.ownerCount ?? 2 }] };
      }
      if (sql.includes('SELECT id, user_id, role, is_primary_owner')) {
        return { rows: removeTarget };
      }
      if (sql.includes('FOR UPDATE')) {
        return { rows: target };
      }
      return { rows: [] };
    }),
  };
  const db = {
    tenantQuery: vi.fn(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM member_scopes')) {
        return { rows: options.scopes ?? [scopeRow] };
      }
      return { rows: members };
    }),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: pg.PoolClient) => Promise<unknown>) =>
        fn(client as unknown as pg.PoolClient),
    ),
  };
  const quotas = {
    lockQuotaSlot: vi.fn(async () => undefined),
    assertCanCreate: vi.fn(async () => {
      if (options.quotasFail) throw new ConflictException('quota full');
    }),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const cache = options.cache
    ? {
        remember: vi.fn(async (_key: unknown, loader: () => Promise<unknown>) =>
          loader(),
        ),
      }
    : undefined;
  const service = new MembersService(
    db as unknown as DatabaseService,
    quotas as unknown as QuotasService,
    audit as unknown as AuditService,
    cache as unknown as CacheService | undefined,
  );
  return { service, client, db, quotas, audit, cache };
}

describe('MembersService.listMembers', () => {
  it('maps members and their scopes with owner cost visibility enforced', async () => {
    const { service } = setup({
      members: [
        memberRow,
        { ...memberRow, id: 'mem-2', role: 'manager', isPrimaryOwner: false },
      ],
    });

    const result = await service.listMembers('org-1');

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: 'mem-1',
      hideCostProfit: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      scopes: [
        {
          id: 'msc-1',
          module: 'properties',
          scopeType: 'property',
          scopeId: 'prop-1',
          accessLevel: 'read',
        },
      ],
    });
    expect(result[1].scopes).toEqual([]);
  });

  it('loads through the cache when configured', async () => {
    const { service, cache } = setup({ cache: true });
    await service.listMembers('org-1');
    expect(cache?.remember).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: 'org-1', key: 'list' }),
      expect.any(Function),
    );
  });
});

describe('MembersService.updateMember', () => {
  it('rejects invalid scope targets before starting a transaction', async () => {
    const { service, db } = setup();

    await expect(
      service.updateMember('org-1', 'mem-2', {
        scopes: [
          {
            module: 'properties',
            scopeType: 'organization',
            scopeId: 'prop-1',
            accessLevel: 'read',
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateMember('org-1', 'mem-2', {
        scopes: [
          {
            module: 'properties',
            scopeType: 'property',
            accessLevel: 'read',
          },
        ],
      }),
    ).rejects.toThrow(/requires a scopeId/);

    expect(db.tenantTransaction).not.toHaveBeenCalled();
  });

  it('rejects a missing member', async () => {
    const { service } = setup({ target: null });
    await expect(
      service.updateMember('org-1', 'missing', { role: 'manager' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('protects the primary owner from demotion or suspension', async () => {
    const { service } = setup({
      target: {
        id: 'mem-1',
        role: 'owner',
        is_primary_owner: true,
        status: 'active',
      },
    });

    await expect(
      service.updateMember('org-1', 'mem-1', { role: 'manager' }),
    ).rejects.toThrow('primary owner cannot be demoted');
    await expect(
      service.updateMember('org-1', 'mem-1', { status: 'suspended' }),
    ).rejects.toThrow('primary owner cannot be suspended');
  });

  it('prevents demoting the last active owner', async () => {
    const { service } = setup({
      target: {
        id: 'mem-1',
        role: 'owner',
        is_primary_owner: false,
        status: 'active',
      },
      ownerCount: 1,
    });

    await expect(
      service.updateMember('org-1', 'mem-1', { role: 'manager' }),
    ).rejects.toThrow(ConflictException);
  });

  it('allows demoting an owner when another active owner remains', async () => {
    const { service, client, audit } = setup({
      target: {
        id: 'mem-2',
        role: 'owner',
        is_primary_owner: false,
        status: 'active',
      },
      ownerCount: 2,
      members: [{ ...memberRow, id: 'mem-2', role: 'manager' }],
    });

    const result = await service.updateMember('org-1', 'mem-2', {
      role: 'manager',
      hideCostProfit: true,
    });

    expect(result.role).toBe('manager');
    expect(
      client.query.mock.calls.some((call) =>
        String(call[0]).includes('UPDATE organization_members'),
      ),
    ).toBe(true);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('consumes a seat when reactivating a non-active member', async () => {
    const { service, quotas } = setup({
      target: {
        id: 'mem-2',
        role: 'manager',
        is_primary_owner: false,
        status: 'suspended',
      },
      members: [{ ...memberRow, id: 'mem-2', role: 'manager' }],
    });

    await service.updateMember('org-1', 'mem-2', { status: 'active' });

    expect(quotas.lockQuotaSlot).toHaveBeenCalledWith(
      expect.anything(),
      'org-1',
      'seats',
    );
    expect(quotas.assertCanCreate).toHaveBeenCalledWith(
      'org-1',
      'seats',
      expect.anything(),
    );
  });

  it('skips seat accounting when the member was already active', async () => {
    const { service, quotas } = setup({
      members: [{ ...memberRow, id: 'mem-2', role: 'manager' }],
    });

    await service.updateMember('org-1', 'mem-2', { status: 'active' });

    expect(quotas.lockQuotaSlot).not.toHaveBeenCalled();
  });

  it('propagates quota rejection when reactivating exceeds seats', async () => {
    const { service } = setup({
      quotasFail: true,
      target: {
        id: 'mem-2',
        role: 'manager',
        is_primary_owner: false,
        status: 'invited',
      },
    });

    await expect(
      service.updateMember('org-1', 'mem-2', { status: 'active' }),
    ).rejects.toThrow(ConflictException);
  });

  it('replaces scopes for non-owner members and clears them for owners', async () => {
    const { service, client } = setup({
      members: [{ ...memberRow, id: 'mem-2', role: 'manager' }],
      target: {
        id: 'mem-2',
        role: 'manager',
        is_primary_owner: false,
        status: 'active',
      },
    });

    await service.updateMember('org-1', 'mem-2', {
      scopes: [
        {
          module: 'properties',
          scopeType: 'property',
          scopeId: 'prop-1',
          accessLevel: 'read',
        },
        {
          module: 'pos',
          scopeType: 'organization',
          accessLevel: 'operate',
        },
      ],
    });

    expect(
      client.query.mock.calls.some((call) =>
        String(call[0]).includes('DELETE FROM member_scopes'),
      ),
    ).toBe(true);
    const insertCalls = client.query.mock.calls.filter((call) =>
      String(call[0]).includes('INSERT INTO member_scopes'),
    );
    expect(insertCalls).toHaveLength(2);
    expect(insertCalls[1][1]).toContain(null);
  });

  it('does not insert scopes when the resulting role is owner', async () => {
    const { service, client } = setup({
      members: [{ ...memberRow, id: 'mem-2' }],
      target: {
        id: 'mem-2',
        role: 'manager',
        is_primary_owner: false,
        status: 'active',
      },
    });

    await service.updateMember('org-1', 'mem-2', {
      role: 'owner',
      scopes: [
        {
          module: 'properties',
          scopeType: 'property',
          scopeId: 'prop-1',
          accessLevel: 'read',
        },
      ],
    });

    expect(
      client.query.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO member_scopes'),
      ),
    ).toBe(false);
  });

  it('throws when the updated member disappears from the directory', async () => {
    const { service } = setup({ members: [] });
    await expect(
      service.updateMember('org-1', 'mem-2', { role: 'manager' }),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('MembersService.removeMember', () => {
  it('rejects a missing member', async () => {
    const { service } = setup({ removeTarget: null });
    await expect(service.removeMember('org-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects primary owner, self-removal, and last-owner removal', async () => {
    const primary = setup({
      removeTarget: {
        id: 'mem-1',
        user_id: 'user-1',
        role: 'owner',
        is_primary_owner: true,
      },
    });
    await expect(
      primary.service.removeMember('org-1', 'mem-1'),
    ).rejects.toThrow('primary owner cannot be removed');

    const self = setup({
      removeTarget: {
        id: 'mem-2',
        user_id: 'user-2',
        role: 'manager',
        is_primary_owner: false,
      },
    });
    await expect(
      self.service.removeMember('org-1', 'mem-2', 'user-2'),
    ).rejects.toThrow(ConflictException);

    const lastOwner = setup({
      removeTarget: {
        id: 'mem-3',
        user_id: 'user-3',
        role: 'owner',
        is_primary_owner: false,
      },
      ownerCount: 1,
    });
    await expect(
      lastOwner.service.removeMember('org-1', 'mem-3'),
    ).rejects.toThrow('retain at least one active owner');
  });

  it('deletes a removable member and records an audit entry', async () => {
    const { service, client, audit } = setup();

    await service.removeMember('org-1', 'mem-2', 'actor-1');

    expect(
      client.query.mock.calls.some((call) =>
        String(call[0]).includes('DELETE FROM organization_members'),
      ),
    ).toBe(true);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'member.removed',
        actorUserId: 'actor-1',
        resourceId: 'mem-2',
      }),
    );
  });
});
