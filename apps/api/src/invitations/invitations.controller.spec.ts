import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { InvitationsController } from './invitations.controller.js';
import type { InvitationsService } from './invitations.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

const partner: AuthenticatedUser = {
  ...owner,
  userId: 'user-2',
  memberRole: 'partner',
};

const manager: AuthenticatedUser = {
  ...owner,
  userId: 'user-3',
  memberRole: 'manager',
};

function setup() {
  const service = {
    previewInvitation: vi.fn(async () => ({ valid: true })),
    listPendingForUser: vi.fn(async () => []),
    acceptInvitation: vi.fn(async () => ({ organizationId: 'org-1' })),
    listInvitations: vi.fn(async () => []),
    createInvitation: vi.fn(async () => ({ id: 'inv-1' })),
    revokeInvitation: vi.fn(async () => undefined),
  };
  const controller = new InvitationsController(
    service as unknown as InvitationsService,
  );
  return { controller, service };
}

describe('InvitationsController', () => {
  it('handles public preview and authenticated accept/pending routes', async () => {
    const { controller, service } = setup();

    await expect(
      controller.preview({ token: 'tok-1' } as never),
    ).resolves.toEqual({ valid: true });
    await expect(controller.listPendingForMe(owner)).resolves.toEqual([]);
    await controller.accept(owner, { token: 'tok-1' } as never);

    expect(service.previewInvitation).toHaveBeenCalledWith('tok-1');
    expect(service.listPendingForUser).toHaveBeenCalledWith(owner);
    expect(service.acceptInvitation).toHaveBeenCalledWith(owner, {
      token: 'tok-1',
    });
  });

  it('allows owners and partners to list invitations', async () => {
    const { controller, service } = setup();

    await controller.listOrgInvitations('org-1', owner);
    await controller.listOrgInvitations('org-1', partner);

    expect(service.listInvitations).toHaveBeenCalledTimes(2);

    expect(() => controller.listOrgInvitations('org-1', manager)).toThrow(
      ForbiddenException,
    );
  });

  it('delegates invitation creation with origin header', async () => {
    const { controller, service } = setup();

    await controller.create(
      'org-1',
      owner,
      { email: 'new@example.com' } as never,
      { headers: { origin: 'https://app.example.com' } },
    );

    expect(service.createInvitation).toHaveBeenCalledWith(
      'org-1',
      owner,
      { email: 'new@example.com' },
      'https://app.example.com',
    );

    await controller.create('org-1', owner, {} as never, { headers: {} });
    expect(service.createInvitation).toHaveBeenLastCalledWith(
      'org-1',
      owner,
      {},
      undefined,
    );
  });

  it('guards invitation revocation to owners', async () => {
    const { controller, service } = setup();

    expect(() => controller.revoke('org-1', manager, { id: 'inv-1' })).toThrow(
      ForbiddenException,
    );

    await controller.revoke('org-1', owner, { id: 'inv-1' });
    expect(service.revokeInvitation).toHaveBeenCalledWith(
      'org-1',
      'inv-1',
      'user-1',
    );
  });
});
