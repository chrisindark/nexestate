import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { MemberScope } from '../common/types.js';
import { LeasesController } from './leases.controller.js';

function makeUser(scopes: MemberScope[]): AuthenticatedUser {
  return {
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'u@example.com',
    fullName: 'User',
    role: 'member',
    memberRole: 'member',
    scopes,
  };
}

function setup() {
  const service = {
    getAllLeases: vi.fn(async () => [
      { id: 'lse-1', spaces: [{ propertyId: 'prop-1' }] },
      { id: 'lse-2', spaces: [{ propertyId: 'prop-2' }] },
      { id: 'lse-3', spaces: [] },
    ]),
    getLeaseById: vi.fn(async () => ({
      id: 'lse-1',
      spaces: [{ propertyId: 'prop-1' }],
    })),
    getPropertyIdsForSpaceIds: vi.fn(async () => ['prop-1']),
    createLease: vi.fn(async () => ({ id: 'lse-1' })),
    getPropertyIdsForLease: vi.fn(async () => ['prop-1']),
    updateLease: vi.fn(async () => ({ id: 'lse-1' })),
    renewLease: vi.fn(async () => ({ id: 'lse-1' })),
    activateLease: vi.fn(async () => ({ id: 'lse-1' })),
    expireLease: vi.fn(async () => ({ id: 'lse-1' })),
    terminateLease: vi.fn(async () => ({ id: 'lse-1' })),
    voidLease: vi.fn(async () => ({ id: 'lse-1' })),
    recordDepositTransaction: vi.fn(async () => ({ id: 'dep-1' })),
  };
  const controller = new LeasesController(service as never);
  return { controller, service };
}

describe('LeasesController', () => {
  it('lists leases filtered by allowed property scope', async () => {
    const { controller, service } = setup();
    const all = await controller.findAll('org-1', undefined, {} as never);
    expect(all).toHaveLength(3);
    expect(service.getAllLeases).toHaveBeenCalledWith('org-1', {});

    const user = makeUser([
      {
        id: 's-1',
        module: 'tenancy',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'read',
      },
    ]);
    const filtered = await controller.findAll('org-1', user, {} as never);
    expect(filtered.map((l) => l.id)).toEqual(['lse-1']);
  });

  it('enforces lease detail and create scope', async () => {
    const { controller, service } = setup();
    const user = makeUser([
      {
        id: 's-1',
        module: 'tenancy',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'manage',
      },
    ]);
    await controller.findOne('org-1', undefined, { id: 'lse-1' });
    await controller.findOne('org-1', user, { id: 'lse-1' });

    service.getLeaseById.mockResolvedValueOnce({
      id: 'lse-2',
      spaces: [{ propertyId: 'prop-2' }],
    });
    await expect(
      controller.findOne('org-1', user, { id: 'lse-2' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await controller.create('org-1', user, {
      spaceIds: ['sp-1'],
    } as never);
    expect(service.createLease).toHaveBeenCalledWith(
      'org-1',
      { spaceIds: ['sp-1'] },
      user,
    );

    service.getPropertyIdsForSpaceIds.mockResolvedValueOnce([]);
    await expect(
      controller.create('org-1', user, { spaceIds: ['sp-2'] } as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('delegates lease lifecycle operations with scope checks', async () => {
    const { controller, service } = setup();
    const user = makeUser([
      {
        id: 's-1',
        module: 'tenancy',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'manage',
      },
    ]);
    await controller.update('org-1', user, { id: 'lse-1' }, {
      spaceIds: ['sp-1'],
      notes: 'n',
    } as never);
    expect(service.updateLease).toHaveBeenCalledWith(
      'org-1',
      'lse-1',
      { spaceIds: ['sp-1'], notes: 'n' },
      user,
    );

    // When the lease has no property links, lease scope check is skipped.
    service.getPropertyIdsForLease.mockResolvedValue([]);
    await controller.update('org-1', user, { id: 'lse-1' }, {} as never);

    await controller.renew('org-1', user, { id: 'lse-1' }, {} as never);
    await controller.activate('org-1', user, { id: 'lse-1' });
    await controller.expire('org-1', user, { id: 'lse-1' });
    await controller.terminate('org-1', user, { id: 'lse-1' }, {} as never);
    await controller.voidLease('org-1', user, { id: 'lse-1' }, {} as never);
    await controller.recordDeposit('org-1', user, { id: 'lse-1' }, {} as never);
    expect(service.renewLease).toHaveBeenCalledWith('org-1', 'lse-1', {}, user);
    expect(service.activateLease).toHaveBeenCalledWith('org-1', 'lse-1', user);
    expect(service.expireLease).toHaveBeenCalledWith('org-1', 'lse-1', user);
    expect(service.terminateLease).toHaveBeenCalledWith(
      'org-1',
      'lse-1',
      {},
      user,
    );
    expect(service.voidLease).toHaveBeenCalledWith('org-1', 'lse-1', {}, user);
    expect(service.recordDepositTransaction).toHaveBeenCalledWith(
      'org-1',
      'lse-1',
      {},
      user,
    );
  });
});
