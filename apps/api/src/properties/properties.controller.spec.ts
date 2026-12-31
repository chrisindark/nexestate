import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PropertiesController } from './properties.controller.js';
import type { PropertiesService } from './properties.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

const scoped: AuthenticatedUser = {
  ...owner,
  userId: 'user-2',
  memberRole: 'manager',
  scopes: [
    {
      id: 'msc-1',
      module: 'properties',
      scopeType: 'property',
      scopeId: 'prop-1',
      accessLevel: 'manage',
    },
  ],
};

function setup() {
  const service = {
    getPropertiesPaginated: vi.fn(async () => ({ items: [], total: 0 })),
    getAllProperties: vi.fn(async () => [{ id: 'prop-1' }, { id: 'prop-2' }]),
    getPropertiesSummary: vi.fn(async () => ({})),
    createProperty: vi.fn(async () => ({ id: 'prop-new' })),
    getPropertyById: vi.fn(async (_orgId: string, id: string) => ({ id })),
    updateProperty: vi.fn(async () => ({ id: 'prop-1' })),
    deleteProperty: vi.fn(async () => undefined),
  };
  const controller = new PropertiesController(
    service as unknown as PropertiesService,
  );
  return { controller, service };
}

describe('PropertiesController', () => {
  it('filters non-paginated lists by allowed scopes', async () => {
    const { controller, service } = setup();

    await expect(
      controller.getAll('org-1', owner, {} as never),
    ).resolves.toHaveLength(2);
    await expect(
      controller.getAll('org-1', scoped, {} as never),
    ).resolves.toEqual([{ id: 'prop-1' }]);
    expect(service.getAllProperties).toHaveBeenCalledTimes(2);
  });

  it('delegates paginated queries with scope and default paging', async () => {
    const { controller, service } = setup();

    await controller.getAll('org-1', scoped, {
      page: 2,
      limit: 5,
      search: 'Lake',
      status: 'active',
      sortBy: 'name',
    } as never);

    expect(service.getPropertiesPaginated).toHaveBeenCalledWith('org-1', {
      search: 'Lake',
      status: 'active',
      sortBy: 'name',
      allowedPropertyIds: ['prop-1'],
      page: 2,
      limit: 5,
    });

    await controller.getAll('org-1', owner, { limit: 10 } as never);
    expect(service.getPropertiesPaginated).toHaveBeenLastCalledWith(
      'org-1',
      expect.objectContaining({
        page: 1,
        limit: 10,
        allowedPropertyIds: undefined,
      }),
    );
  });

  it('delegates summary with scoped or unrestricted ids', async () => {
    const { controller, service } = setup();
    await controller.getSummary('org-1', scoped);
    expect(service.getPropertiesSummary).toHaveBeenCalledWith('org-1', [
      'prop-1',
    ]);
    await controller.getSummary('org-1', owner);
    expect(service.getPropertiesSummary).toHaveBeenLastCalledWith(
      'org-1',
      undefined,
    );
  });

  it('requires organization-level manage scope for creating', async () => {
    const { controller, service } = setup();
    expect(() => controller.create('org-1', scoped, {} as never)).toThrow(
      ForbiddenException,
    );
    await controller.create('org-1', owner, { name: 'Lake View' } as never);
    expect(service.createProperty).toHaveBeenCalledWith('org-1', {
      name: 'Lake View',
    });
  });

  it('enforces entity scope and delegates single-property operations', async () => {
    const { controller, service } = setup();

    await controller.getById('org-1', scoped, { id: 'prop-1' });
    await controller.update('org-1', scoped, { id: 'prop-1' }, {
      name: 'Renamed',
    } as never);
    await controller.remove('org-1', scoped, { id: 'prop-1' });

    expect(service.getPropertyById).toHaveBeenCalledWith('org-1', 'prop-1');
    expect(service.updateProperty).toHaveBeenCalledWith('org-1', 'prop-1', {
      name: 'Renamed',
    });
    expect(service.deleteProperty).toHaveBeenCalledWith('org-1', 'prop-1');

    expect(() => controller.getById('org-1', scoped, { id: 'prop-2' })).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.update('org-1', scoped, { id: 'prop-2' }, {} as never),
    ).toThrow(ForbiddenException);
    expect(() => controller.remove('org-1', scoped, { id: 'prop-2' })).toThrow(
      ForbiddenException,
    );
  });
});
