import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { SpacesController } from './spaces.controller.js';
import type { SpacesService } from './spaces.service.js';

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

function setup(options: { propertyId?: string | null } = {}) {
  const propertyId =
    options.propertyId === undefined ? 'prop-1' : options.propertyId;
  const service = {
    getAllSpaces: vi.fn(async () => [
      { id: 'space-1', propertyId: 'prop-1' },
      { id: 'space-2', propertyId: 'prop-2' },
      { id: 'space-3', propertyId: null },
    ]),
    getPropertyIdForFloor: vi.fn(async () => propertyId),
    getSpacesByFloor: vi.fn(async () => [{ id: 'space-1' }]),
    createSpace: vi.fn(async () => ({ id: 'space-new' })),
    getSpaceById: vi.fn(async () => ({ id: 'space-1', propertyId: 'prop-1' })),
    updateSpace: vi.fn(async () => ({ id: 'space-1' })),
    deleteSpace: vi.fn(async () => undefined),
  };
  const controller = new SpacesController(service as unknown as SpacesService);
  return { controller, service };
}

describe('SpacesController', () => {
  it('filters all spaces by allowed property scope and honors propertyId query', async () => {
    const { controller, service } = setup();

    await expect(
      controller.getAll('org-1', owner, {} as never),
    ).resolves.toHaveLength(3);
    await expect(
      controller.getAll('org-1', scoped, {} as never),
    ).resolves.toEqual([{ id: 'space-1', propertyId: 'prop-1' }]);
    expect(service.getAllSpaces).toHaveBeenCalledWith('org-1', {});
  });

  it('delegates floor-scoped listing and creation', async () => {
    const { controller, service } = setup();

    await controller.getByFloor('org-1', owner, { floorId: 'flr-1' });
    await controller.create('org-1', owner, { floorId: 'flr-1' }, {
      name: '101',
    } as never);

    expect(service.getSpacesByFloor).toHaveBeenCalledWith('org-1', 'flr-1');
    expect(service.createSpace).toHaveBeenCalledWith('org-1', 'flr-1', {
      name: '101',
    });
  });

  it('skips parent scope checks when floor has no property', async () => {
    const { controller, service } = setup({ propertyId: null });

    await controller.getByFloor('org-1', owner, { floorId: 'flr-1' });
    await controller.create('org-1', owner, { floorId: 'flr-1' }, {} as never);

    expect(service.getPropertyIdForFloor).toHaveBeenCalledTimes(2);
  });

  it('delegates space read, update, and delete after resolving scope', async () => {
    const { controller, service } = setup();

    await controller.getById('org-1', scoped, { id: 'space-1' });
    await controller.update('org-1', scoped, { id: 'space-1' }, {
      name: '101A',
    } as never);
    await controller.remove('org-1', scoped, { id: 'space-1' });

    expect(service.getSpaceById).toHaveBeenCalledTimes(3);
    expect(service.updateSpace).toHaveBeenCalledWith('org-1', 'space-1', {
      name: '101A',
    });
    expect(service.deleteSpace).toHaveBeenCalledWith('org-1', 'space-1');
  });
});
