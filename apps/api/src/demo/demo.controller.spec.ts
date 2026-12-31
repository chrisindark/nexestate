import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DemoController } from './demo.controller.js';
import type { DemoService } from './demo.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup() {
  const demo = {
    getStatus: vi.fn(async () => ({ seeded: true })),
    seed: vi.fn(async () => ({ seeded: true })),
    reset: vi.fn(async () => ({ reset: true })),
  };
  const controller = new DemoController(demo as unknown as DemoService);
  return { controller, demo };
}

describe('DemoController', () => {
  it('rejects unauthenticated calls', () => {
    const { controller, demo } = setup();

    expect(() => controller.getStatus(undefined)).toThrow(
      UnauthorizedException,
    );
    expect(() => controller.seed(undefined, {} as never)).toThrow(
      UnauthorizedException,
    );
    expect(() => controller.reset(undefined)).toThrow(UnauthorizedException);
    expect(demo.getStatus).not.toHaveBeenCalled();
  });

  it('delegates status, seed, and reset for authenticated users', async () => {
    const { controller, demo } = setup();

    await expect(controller.getStatus(user)).resolves.toEqual({ seeded: true });
    await controller.seed(user, { mode: 'minimal' } as never);
    await controller.seed(user, undefined);
    await controller.reset(user);

    expect(demo.getStatus).toHaveBeenCalledWith(user);
    expect(demo.seed).toHaveBeenNthCalledWith(1, user, 'minimal');
    expect(demo.seed).toHaveBeenNthCalledWith(2, user, undefined);
    expect(demo.reset).toHaveBeenCalledWith(user);
  });
});
