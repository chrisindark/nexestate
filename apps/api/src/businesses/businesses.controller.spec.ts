import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { BusinessesController } from './businesses.controller.js';
import type { BusinessesService } from './businesses.service.js';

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
  enabledModules: ['businesses'],
  scopes: [
    {
      id: 'msc-1',
      module: 'businesses',
      scopeType: 'business',
      scopeId: 'biz-1',
      accessLevel: 'manage',
    },
  ],
};

const noBusinessModule: AuthenticatedUser = {
  ...owner,
  memberRole: 'manager',
  enabledModules: ['properties'],
};

function setup() {
  const service = {
    getBusinessesPaginated: vi.fn(async () => ({ items: [], total: 0 })),
    getAllBusinesses: vi.fn(async () => [{ id: 'biz-1' }, { id: 'biz-2' }]),
    getBusinessesSummary: vi.fn(async () => ({})),
    getBusinessById: vi.fn(async (_orgId: string, id: string) => ({ id })),
    createBusiness: vi.fn(async () => ({ id: 'biz-new' })),
    updateBusiness: vi.fn(async () => ({ id: 'biz-1' })),
    deleteBusiness: vi.fn(async () => undefined),
    assignSpace: vi.fn(async () => ({ id: 'assign-1' })),
    terminateAssignment: vi.fn(async () => ({ id: 'assign-1' })),
  };
  const controller = new BusinessesController(
    service as unknown as BusinessesService,
  );
  return { controller, service };
}

describe('BusinessesController', () => {
  it('lists all businesses for owners and filters for scoped members', async () => {
    const { controller, service } = setup();

    await expect(
      controller.getAll('org-1', owner, {} as never),
    ).resolves.toHaveLength(2);
    await expect(
      controller.getAll('org-1', scopedMember, {} as never),
    ).resolves.toEqual([{ id: 'biz-1' }]);
    expect(service.getAllBusinesses).toHaveBeenCalledTimes(2);
  });

  it('delegates paginated queries and applies default paging values', async () => {
    const { controller, service } = setup();

    await controller.getAll('org-1', owner, {
      page: 2,
      limit: 10,
      search: 'cafe',
    } as never);

    expect(service.getBusinessesPaginated).toHaveBeenCalledWith('org-1', {
      search: 'cafe',
      businessType: undefined,
      status: undefined,
      allowedBusinessIds: undefined,
      page: 2,
      limit: 10,
    });

    await controller.getAll('org-1', owner, { page: 1 } as never);
    expect(service.getBusinessesPaginated).toHaveBeenLastCalledWith(
      'org-1',
      expect.objectContaining({ page: 1, limit: 25 }),
    );
  });

  it('delegates summary and scopes to allowed business ids', async () => {
    const { controller, service } = setup();
    await controller.getSummary('org-1', scopedMember);
    expect(service.getBusinessesSummary).toHaveBeenCalledWith('org-1', [
      'biz-1',
    ]);

    await controller.getSummary('org-1', owner);
    expect(service.getBusinessesSummary).toHaveBeenLastCalledWith(
      'org-1',
      undefined,
    );
  });

  it('rejects reads when no business-facing module is enabled', async () => {
    const { controller } = setup();
    await expect(
      controller.getAll('org-1', noBusinessModule, {} as never),
    ).rejects.toThrow(ForbiddenException);
    expect(() => controller.getSummary('org-1', noBusinessModule)).toThrow(
      ForbiddenException,
    );
  });

  it('guards getById by allowed business scope', async () => {
    const { controller, service } = setup();

    await expect(
      controller.getById('org-1', scopedMember, { id: 'biz-1' }),
    ).resolves.toEqual({ id: 'biz-1' });
    expect(() =>
      controller.getById('org-1', scopedMember, { id: 'biz-2' }),
    ).toThrow(ForbiddenException);
    expect(service.getBusinessById).toHaveBeenCalledTimes(1);
  });

  it('creates, updates, and deletes for managers with org manage scope', async () => {
    const { controller, service } = setup();
    const orgManager: AuthenticatedUser = {
      ...scopedMember,
      scopes: [
        {
          id: 'msc-2',
          module: 'businesses',
          scopeType: 'organization',
          accessLevel: 'manage',
        },
      ],
    };

    await controller.create('org-1', orgManager, { name: 'Cafe' } as never);
    await controller.update('org-1', orgManager, { id: 'biz-1' }, {
      name: 'Cafe 2',
    } as never);
    await controller.remove('org-1', orgManager, { id: 'biz-1' });

    expect(service.createBusiness).toHaveBeenCalledWith('org-1', {
      name: 'Cafe',
    });
    expect(service.updateBusiness).toHaveBeenCalledWith('org-1', 'biz-1', {
      name: 'Cafe 2',
    });
    expect(service.deleteBusiness).toHaveBeenCalledWith('org-1', 'biz-1');
  });

  it('rejects manage operations outside the allowed business scope', () => {
    const { controller } = setup();
    const restricted: AuthenticatedUser = {
      ...scopedMember,
      scopes: [
        {
          id: 'msc-3',
          module: 'businesses',
          scopeType: 'business',
          scopeId: 'biz-1',
          accessLevel: 'manage',
        },
      ],
    };

    expect(() => controller.create('org-1', restricted, {} as never)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.update('org-1', restricted, { id: 'biz-2' }, {} as never),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.remove('org-1', restricted, { id: 'biz-2' }),
    ).toThrow(ForbiddenException);
  });

  it('delegates space assignment endpoints', async () => {
    const { controller, service } = setup();

    await controller.assignSpace('org-1', owner, { id: 'biz-1' }, {
      spaceId: 'space-1',
    } as never);
    await controller.terminateAssignment('org-1', owner, {
      id: 'biz-1',
      assignmentId: 'assign-1',
    });

    expect(service.assignSpace).toHaveBeenCalledWith('org-1', 'biz-1', {
      spaceId: 'space-1',
    });
    expect(service.terminateAssignment).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'assign-1',
    );
  });
});
