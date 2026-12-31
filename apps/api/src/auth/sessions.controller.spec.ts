import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from './auth.types.js';
import { SessionsController } from './sessions.controller.js';
import type { SessionsService } from './sessions.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
};

function setup() {
  const service = {
    getSessions: vi.fn(async () => []),
    revokeOtherSessions: vi.fn(async () => ({ revoked: 2 })),
    revokeSession: vi.fn(async () => ({ revoked: true })),
  };
  const controller = new SessionsController(
    service as unknown as SessionsService,
  );
  return { controller, service };
}

describe('SessionsController', () => {
  it('requires an authenticated user on all routes', () => {
    const { controller } = setup();
    expect(() => controller.list(undefined)).toThrow(UnauthorizedException);
    expect(() => controller.revokeOthers(undefined, undefined)).toThrow(
      UnauthorizedException,
    );
    expect(() => controller.revokeOne(undefined, { id: 'sess-1' })).toThrow(
      UnauthorizedException,
    );
  });

  it('extracts a bearer token from the authorization header', async () => {
    const { controller, service } = setup();

    await controller.revokeOthers(user, 'Bearer abc.def');
    expect(service.revokeOtherSessions).toHaveBeenLastCalledWith(
      user,
      'abc.def',
    );

    await controller.revokeOthers(user, '  bearer   token-2  ');
    expect(service.revokeOtherSessions).toHaveBeenLastCalledWith(
      user,
      'token-2',
    );

    await controller.revokeOthers(user, 'Basic abc');
    expect(service.revokeOtherSessions).toHaveBeenLastCalledWith(
      user,
      undefined,
    );

    await controller.revokeOthers(user, undefined);
    expect(service.revokeOtherSessions).toHaveBeenLastCalledWith(
      user,
      undefined,
    );

    await controller.revokeOthers(user, 'Bearer');
    expect(service.revokeOtherSessions).toHaveBeenLastCalledWith(
      user,
      undefined,
    );
  });

  it('lists and revokes sessions', async () => {
    const { controller, service } = setup();
    await expect(controller.list(user)).resolves.toEqual([]);
    await controller.revokeOne(user, { id: 'sess-1' });

    expect(service.getSessions).toHaveBeenCalledWith(user);
    expect(service.revokeSession).toHaveBeenCalledWith(user, 'sess-1');
  });
});
