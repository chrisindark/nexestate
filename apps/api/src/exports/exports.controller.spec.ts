import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ExportsController } from './exports.controller.js';
import type { ExportsService } from './exports.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup(status: 'pending' | 'running' | 'completed' = 'completed') {
  const service = {
    requestExport: vi.fn(async () => ({ id: 'exp-1', status })),
    triggerExportProcessing: vi.fn(async () => ({ id: 'exp-1' })),
    listExports: vi.fn(async () => []),
    getExport: vi.fn(async () => ({ id: 'exp-1' })),
  };
  const controller = new ExportsController(
    service as unknown as ExportsService,
  );
  return { controller, service };
}

describe('ExportsController', () => {
  it('rejects unauthenticated requests on every route', async () => {
    const { controller } = setup();
    const res = { status: vi.fn() };
    await expect(controller.requestExport(undefined, {}, res)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(() => controller.processExport(undefined, { id: 'exp-1' })).toThrow(
      UnauthorizedException,
    );
    expect(() => controller.listExports(undefined)).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      controller.getExport(undefined, { id: 'exp-1' }, {} as never),
    ).toThrow(UnauthorizedException);
  });

  it('returns 202 for pending and running exports, 200 otherwise', async () => {
    const res = { status: vi.fn() };

    const pending = setup('pending');
    await pending.controller.requestExport(user, {} as never, res);
    expect(res.status).toHaveBeenLastCalledWith(202);

    const running = setup('running');
    await running.controller.requestExport(user, {} as never, res);
    expect(res.status).toHaveBeenLastCalledWith(202);

    const completed = setup('completed');
    await completed.controller.requestExport(user, undefined, res);
    expect(res.status).toHaveBeenLastCalledWith(200);
    expect(completed.service.requestExport).toHaveBeenCalledWith(
      user,
      undefined,
    );
  });

  it('delegates processing, listing, and fetching exports', async () => {
    const { controller, service } = setup();

    await controller.processExport(user, { id: 'exp-1' });
    await controller.listExports(user);
    await controller.getExport(user, { id: 'exp-1' }, {
      download: true,
    } as never);
    await controller.getExport(user, { id: 'exp-1' }, {} as never);

    expect(service.triggerExportProcessing).toHaveBeenCalledWith(user, 'exp-1');
    expect(service.listExports).toHaveBeenCalledWith(user);
    expect(service.getExport).toHaveBeenNthCalledWith(1, user, 'exp-1', {
      markDownloaded: true,
    });
    expect(service.getExport).toHaveBeenNthCalledWith(2, user, 'exp-1', {
      markDownloaded: false,
    });
  });
});
