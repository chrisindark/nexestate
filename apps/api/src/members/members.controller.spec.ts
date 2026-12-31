import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { MembersController } from './members.controller.js';
import type { MembersService } from './members.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

const manager: AuthenticatedUser = {
  ...owner,
  userId: 'user-2',
  memberRole: 'manager',
};

function setup() {
  const service = {
    listMembers: vi.fn(async () => []),
    updateMember: vi.fn(async () => ({ id: 'mem-2' })),
    removeMember: vi.fn(async () => undefined),
  };
  const controller = new MembersController(
    service as unknown as MembersService,
  );
  return { controller, service };
}

describe('MembersController', () => {
  it('allows owners to list members', async () => {
    const { controller, service } = setup();
    await expect(controller.listMembers('org-1', owner)).resolves.toEqual([]);
    expect(service.listMembers).toHaveBeenCalledWith('org-1');
  });

  it('forbids non-owners from member operations', () => {
    const { controller } = setup();
    expect(() => controller.listMembers('org-1', manager)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.updateMember('org-1', manager, { id: 'mem-2' }, {} as never),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.removeMember('org-1', manager, { id: 'mem-2' }),
    ).toThrow(ForbiddenException);
  });

  it('delegates updates and removals with the actor id', async () => {
    const { controller, service } = setup();

    await controller.updateMember('org-1', owner, { id: 'mem-2' }, {
      role: 'manager',
    } as never);
    await controller.removeMember('org-1', owner, { id: 'mem-2' });

    expect(service.updateMember).toHaveBeenCalledWith(
      'org-1',
      'mem-2',
      { role: 'manager' },
      'user-1',
    );
    expect(service.removeMember).toHaveBeenCalledWith(
      'org-1',
      'mem-2',
      'user-1',
    );
  });
});
