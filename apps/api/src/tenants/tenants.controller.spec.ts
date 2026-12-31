import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { TenantsController } from './tenants.controller.js';
import type { TenantsService } from './tenants.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

const scopedMember: AuthenticatedUser = {
  ...owner,
  userId: 'user-2',
  memberRole: 'manager',
  scopes: [
    {
      id: 'msc-1',
      module: 'tenancy',
      scopeType: 'property',
      scopeId: 'prop-1',
      accessLevel: 'manage',
    },
  ],
};

const orgScopedMember: AuthenticatedUser = {
  ...owner,
  userId: 'user-3',
  memberRole: 'manager',
  scopes: [
    {
      id: 'msc-2',
      module: 'tenancy',
      scopeType: 'organization',
      accessLevel: 'read',
    },
  ],
};

function setup() {
  const service = {
    getTenantsPaginated: vi.fn(async () => ({ items: [], total: 0 })),
    getAllTenants: vi.fn(async () => [{ id: 'tenant-1' }]),
    getTenantById: vi.fn(async (_orgId: string, id: string) => ({ id })),
    getPropertyIdsForTenant: vi.fn(async () => ['prop-1']),
    revealTenantId: vi.fn(async () => ({ idNumber: 'masked' })),
    createTenant: vi.fn(async () => ({ id: 'tenant-new' })),
    updateTenant: vi.fn(async () => ({ id: 'tenant-1' })),
    deleteTenant: vi.fn(async () => undefined),
  };
  const controller = new TenantsController(
    service as unknown as TenantsService,
  );
  return { controller, service };
}

describe('TenantsController', () => {
  it('lists tenants with scope filters and supports pagination', async () => {
    const { controller, service } = setup();

    await controller.findAll('org-1', scopedMember, {
      status: 'active',
      search: 'Asha',
    } as never);

    expect(service.getAllTenants).toHaveBeenCalledWith('org-1', {
      status: 'active',
      tenantType: undefined,
      search: 'Asha',
      allowedPropertyIds: ['prop-1'],
    });

    await controller.findAll('org-1', owner, { limit: 5 } as never);
    expect(service.getTenantsPaginated).toHaveBeenCalledWith('org-1', {
      status: undefined,
      tenantType: undefined,
      search: undefined,
      allowedPropertyIds: undefined,
      page: 1,
      limit: 5,
    });
  });

  it('checks tenant scope on read for property-scoped members', async () => {
    const { controller, service } = setup();

    await expect(
      controller.findOne('org-1', owner, { id: 'tenant-1' }),
    ).resolves.toEqual({ id: 'tenant-1' });
    await expect(
      controller.findOne('org-1', scopedMember, { id: 'tenant-1' }),
    ).resolves.toEqual({ id: 'tenant-1' });
    expect(service.getTenantById).toHaveBeenCalledTimes(2);
  });

  it('rejects a tenant outside a member property scope', async () => {
    const { controller, service } = setup();
    service.getPropertyIdsForTenant.mockResolvedValueOnce(['prop-2']);

    await expect(
      controller.findOne('org-1', scopedMember, { id: 'tenant-1' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects unlinked tenant reads for non-org members', async () => {
    const { controller, service } = setup();
    service.getPropertyIdsForTenant.mockResolvedValueOnce([]);

    await expect(
      controller.findOne('org-1', scopedMember, { id: 'tenant-1' }),
    ).rejects.toThrow(/Organization-wide/);
  });

  it('allows org-scoped read members to see unlinked tenants', async () => {
    const { controller, service } = setup();
    service.getPropertyIdsForTenant.mockResolvedValueOnce([]);

    await expect(
      controller.findOne('org-1', orgScopedMember, { id: 'tenant-1' }),
    ).resolves.toEqual({ id: 'tenant-1' });
  });

  it('delegates create and reveal with manage scope enforcement', async () => {
    const { controller, service } = setup();

    await controller.create('org-1', { fullName: 'Asha' } as never);
    expect(service.createTenant).toHaveBeenCalledWith('org-1', {
      fullName: 'Asha',
    });

    await controller.revealId('org-1', scopedMember, { id: 'tenant-1' }, {
      reason: 'KYC',
    } as never);
    expect(service.revealTenantId).toHaveBeenCalledWith(
      'org-1',
      'tenant-1',
      'KYC',
      scopedMember,
    );

    service.getPropertyIdsForTenant.mockResolvedValueOnce(['prop-2']);
    await expect(
      controller.revealId('org-1', scopedMember, { id: 'tenant-1' }, {
        reason: 'KYC',
      } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('updates and deletes with scope checks', async () => {
    const { controller, service } = setup();

    await controller.update('org-1', scopedMember, { id: 'tenant-1' }, {
      status: 'inactive',
    } as never);
    await controller.remove('org-1', scopedMember, { id: 'tenant-1' });

    expect(service.updateTenant).toHaveBeenCalledWith('org-1', 'tenant-1', {
      status: 'inactive',
    });
    expect(service.deleteTenant).toHaveBeenCalledWith('org-1', 'tenant-1');

    service.getPropertyIdsForTenant.mockResolvedValueOnce(['prop-2']);
    await expect(
      controller.update('org-1', scopedMember, { id: 'tenant-1' }, {} as never),
    ).rejects.toThrow(ForbiddenException);
  });
});
