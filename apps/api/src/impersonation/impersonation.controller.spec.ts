import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  ImpersonationController,
  ImpersonationStatusController,
} from './impersonation.controller.js';
import type { ImpersonationService } from './impersonation.service.js';

const admin: AuthenticatedUser = {
  userId: 'admin-1',
  organizationId: 'org-1',
  email: 'admin@example.com',
  fullName: 'Admin',
  role: 'authenticated',
};

const impersonation = {
  id: 'imp-1',
  actorUserId: 'admin-1',
  subjectUserId: 'user-2',
};

function setup(revoked = true) {
  const service = {
    create: vi.fn(async () => impersonation),
    revoke: vi.fn(async () => revoked),
  };
  const controller = new ImpersonationController(
    service as unknown as ImpersonationService,
  );
  return { controller, service };
}

describe('ImpersonationController', () => {
  it('delegates creation to the service', async () => {
    const { controller, service } = setup();
    await expect(
      controller.create(admin, { subjectUserId: 'user-2' } as never),
    ).resolves.toEqual(impersonation);
    expect(service.create).toHaveBeenCalledWith(admin, {
      subjectUserId: 'user-2',
    });
  });

  it('reports revoke outcomes', async () => {
    const revoked = setup(true);
    await expect(
      revoked.controller.revoke(admin, { id: 'imp-1' }),
    ).resolves.toEqual({ revoked: true });
    expect(revoked.service.revoke).toHaveBeenCalledWith('imp-1', admin);

    const missing = setup(false);
    await expect(
      missing.controller.revoke(admin, { id: 'imp-404' }),
    ).resolves.toEqual({ revoked: false });
  });
});

describe('ImpersonationStatusController', () => {
  it('returns the active impersonation or null', () => {
    const controller = new ImpersonationStatusController();
    expect(controller.get({ ...admin, impersonation })).toEqual(impersonation);
    expect(controller.get(admin)).toBeNull();
  });
});
