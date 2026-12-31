import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { TWO_FACTOR_GRANT_HEADER } from './two-factor.constants.js';
import { TwoFactorController } from './two-factor.controller.js';
import type { TwoFactorService } from './two-factor.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
};

function setup() {
  const twoFactor = {
    isGrantValid: vi.fn(() => true),
    getState: vi.fn(async (_userId: string, verified: boolean) => ({
      verified,
    })),
    startSetup: vi.fn(async () => ({ secret: 'ABC' })),
    confirmSetup: vi.fn(async () => ({ enabled: true })),
    verifyChallenge: vi.fn(async () => ({ verified: true })),
    skipSetup: vi.fn(async () => ({ skipped: true })),
    disable: vi.fn(async () => ({ enabled: false })),
  };
  const controller = new TwoFactorController(
    twoFactor as unknown as TwoFactorService,
  );
  return { controller, twoFactor };
}

describe('TwoFactorController', () => {
  it('derives verification state from a string or array grant header', async () => {
    const { controller, twoFactor } = setup();

    await expect(
      controller.status(user, {
        headers: { [TWO_FACTOR_GRANT_HEADER]: 'grant-1' },
      }),
    ).resolves.toEqual({ verified: true });
    expect(twoFactor.isGrantValid).toHaveBeenCalledWith('grant-1', 'user-1');

    await controller.status(user, {
      headers: { [TWO_FACTOR_GRANT_HEADER]: ['grant-2', 'grant-3'] },
    });
    expect(twoFactor.isGrantValid).toHaveBeenLastCalledWith(
      'grant-2',
      'user-1',
    );
  });

  it('reports unverified when no grant header is present', async () => {
    const { controller, twoFactor } = setup();
    await expect(controller.status(user, { headers: {} })).resolves.toEqual({
      verified: false,
    });
    expect(twoFactor.isGrantValid).not.toHaveBeenCalled();
  });

  it('delegates setup, confirm, skip, and disable', async () => {
    const { controller, twoFactor } = setup();

    await controller.setup(user);
    await controller.confirm(user, { code: '123456' });
    await controller.skip(user);
    await controller.disable(user, { code: '123456' });

    expect(twoFactor.startSetup).toHaveBeenCalledWith(user);
    expect(twoFactor.confirmSetup).toHaveBeenCalledWith(user, '123456');
    expect(twoFactor.skipSetup).toHaveBeenCalledWith(user);
    expect(twoFactor.disable).toHaveBeenCalledWith(user, '123456');
  });

  it('requires a code or recovery code when verifying', async () => {
    const { controller, twoFactor } = setup();

    await expect(controller.verify(user, {} as never)).rejects.toThrow(
      BadRequestException,
    );
    await controller.verify(user, { code: '123456' } as never);
    await controller.verify(user, { recoveryCode: 'ABCD-EFGH' } as never);

    expect(twoFactor.verifyChallenge).toHaveBeenNthCalledWith(
      1,
      user,
      '123456',
      undefined,
    );
    expect(twoFactor.verifyChallenge).toHaveBeenNthCalledWith(
      2,
      user,
      '',
      'ABCD-EFGH',
    );
  });
});
