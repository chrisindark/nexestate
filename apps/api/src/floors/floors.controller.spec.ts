import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { FloorsController } from './floors.controller.js';
import type { FloorsService } from './floors.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup(options: { propertyId?: string | null } = {}) {
  const propertyId =
    options.propertyId === undefined ? 'prop-1' : options.propertyId;
  const service = {
    getPropertyIdForBuilding: vi.fn(async () => propertyId),
    getPropertyIdForFloor: vi.fn(async () => propertyId),
    getFloorsByBuilding: vi.fn(async () => [{ id: 'flr-1' }]),
    createFloor: vi.fn(async () => ({ id: 'flr-new' })),
    getFloorById: vi.fn(async () => ({ id: 'flr-1' })),
    updateFloor: vi.fn(async () => ({ id: 'flr-1' })),
    deleteFloor: vi.fn(async () => undefined),
  };
  const controller = new FloorsController(service as unknown as FloorsService);
  return { controller, service };
}

describe('FloorsController', () => {
  it('lists and creates floors for a building', async () => {
    const { controller, service } = setup();

    await expect(
      controller.getByBuilding('org-1', owner, { buildingId: 'bld-1' }),
    ).resolves.toEqual([{ id: 'flr-1' }]);
    await controller.create('org-1', owner, { buildingId: 'bld-1' }, {
      name: 'Ground',
    } as never);

    expect(service.getFloorsByBuilding).toHaveBeenCalledWith('org-1', 'bld-1');
    expect(service.createFloor).toHaveBeenCalledWith('org-1', 'bld-1', {
      name: 'Ground',
    });
  });

  it('skips scope assertion when the parent property is not found', async () => {
    const { controller, service } = setup({ propertyId: null });

    await controller.getByBuilding('org-1', owner, { buildingId: 'bld-1' });
    await controller.create(
      'org-1',
      owner,
      { buildingId: 'bld-1' },
      {} as never,
    );
    await controller.getById('org-1', owner, { id: 'flr-1' });
    await controller.update('org-1', owner, { id: 'flr-1' }, {} as never);
    await controller.remove('org-1', owner, { id: 'flr-1' });

    expect(service.getFloorsByBuilding).toHaveBeenCalledTimes(1);
    expect(service.getFloorById).toHaveBeenCalledWith('org-1', 'flr-1');
    expect(service.updateFloor).toHaveBeenCalledWith('org-1', 'flr-1', {});
    expect(service.deleteFloor).toHaveBeenCalledWith('org-1', 'flr-1');
  });

  it('delegates single-floor operations when scope resolution succeeds', async () => {
    const { controller, service } = setup();

    await controller.getById('org-1', owner, { id: 'flr-1' });
    await controller.update('org-1', owner, { id: 'flr-1' }, {
      name: 'First',
    } as never);
    await controller.remove('org-1', owner, { id: 'flr-1' });

    expect(service.getPropertyIdForFloor).toHaveBeenCalledTimes(3);
    expect(service.updateFloor).toHaveBeenCalledWith('org-1', 'flr-1', {
      name: 'First',
    });
    expect(service.deleteFloor).toHaveBeenCalledWith('org-1', 'flr-1');
  });
});
