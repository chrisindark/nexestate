import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { REQUIRE_AUTH_KEY } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PlatformAdminGuard } from '../platform-access/platform-admin.guard.js';
import { SupportController } from './support.controller.js';
import type { SupportService } from './support.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
};

describe('SupportController', () => {
  it('requires auth on all endpoints and PlatformAdminGuard on admin routes', () => {
    for (const method of [
      'create',
      'list',
      'listAdmin',
      'updateStatus',
    ] as const) {
      const handler = Object.getOwnPropertyDescriptor(
        SupportController.prototype,
        method,
      )?.value as object;
      expect(Reflect.getMetadata(REQUIRE_AUTH_KEY, handler)).toBe(true);
    }

    const getGuards = (method: string) =>
      Reflect.getMetadata(
        '__guards__',
        Object.getOwnPropertyDescriptor(SupportController.prototype, method)
          ?.value as object,
      ) as unknown[] | undefined;

    expect(getGuards('updateStatus')).toContain(PlatformAdminGuard);
    expect(getGuards('listAdmin')).toContain(PlatformAdminGuard);
    expect(getGuards('create')).toBeUndefined();
  });

  it('rejects unauthenticated create/list and delegates authenticated calls', async () => {
    const service = {
      create: vi.fn().mockResolvedValue({ id: 't-1' }),
      listForOrganization: vi.fn().mockResolvedValue([]),
      listAllForAdmin: vi.fn().mockResolvedValue([]),
      updateStatus: vi
        .fn()
        .mockResolvedValue({ id: 't-1', status: 'resolved' }),
    };
    const controller = new SupportController(
      service as unknown as SupportService,
    );

    expect(() =>
      controller.create(undefined, { subject: 'A', message: 'B' }),
    ).toThrow(UnauthorizedException);
    expect(() => controller.list(undefined)).toThrow(UnauthorizedException);

    await controller.create(user, { subject: 'Help', message: 'Details' });
    expect(service.create).toHaveBeenCalledWith(user, {
      subject: 'Help',
      message: 'Details',
    });

    await controller.list(user);
    expect(service.listForOrganization).toHaveBeenCalledWith('org-1');

    await controller.updateStatus({ id: 't-1' }, { status: 'resolved' }, user);
    expect(service.updateStatus).toHaveBeenCalledWith('t-1', 'resolved', user);
  });
});
