import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DigestsController } from './digests.controller.js';
import type { DigestsService } from './digests.service.js';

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
    getSettings: vi.fn(async () => ({ enabled: true })),
    updateSettings: vi.fn(async () => ({ enabled: false })),
    computeSummary: vi.fn(async () => ({ summary: { revenuePaise: 100 } })),
    listLogs: vi.fn(async () => []),
    sendDigestForOrg: vi.fn(async () => ({ sent: true })),
  };
  const controller = new DigestsController(
    service as unknown as DigestsService,
  );
  return { controller, service };
}

describe('DigestsController', () => {
  it('reads settings and logs', async () => {
    const { controller, service } = setup();
    await expect(controller.getSettings('org-1')).resolves.toEqual({
      enabled: true,
    });
    await expect(controller.logs('org-1')).resolves.toEqual([]);
    expect(service.getSettings).toHaveBeenCalledWith('org-1');
    expect(service.listLogs).toHaveBeenCalledWith('org-1');
  });

  it('guards settings updates to owners', async () => {
    const { controller, service } = setup();
    await expect(
      controller.updateSettings('org-1', manager, {} as never),
    ).rejects.toThrow(ForbiddenException);

    await controller.updateSettings('org-1', owner, {
      enabled: false,
    } as never);
    expect(service.updateSettings).toHaveBeenCalledWith(
      'org-1',
      { enabled: false },
      'user-1',
    );
  });

  it('previews using explicit or defaulted periods', async () => {
    const { controller, service } = setup();

    await expect(
      controller.preview('org-1', {
        periodStart: '2026-01-01',
        periodEnd: '2026-01-07',
      }),
    ).resolves.toEqual({ revenuePaise: 100 });
    expect(service.computeSummary).toHaveBeenCalledWith(
      'org-1',
      '2026-01-01',
      '2026-01-07',
    );

    await controller.preview('org-1', {});
    const lastCall = service.computeSummary.mock.calls.at(-1);
    expect(lastCall?.[0]).toBe('org-1');
    expect(String(lastCall?.[2])).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(String(lastCall?.[1])).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('guards send-now to owners and delegates the period', async () => {
    const { controller, service } = setup();

    await expect(
      controller.sendNow('org-1', manager, {
        periodStart: '2026-01-01',
        periodEnd: '2026-01-07',
      }),
    ).rejects.toThrow(ForbiddenException);

    await controller.sendNow('org-1', owner, {
      periodStart: '2026-01-01',
      periodEnd: '2026-01-07',
    });
    expect(service.sendDigestForOrg).toHaveBeenCalledWith(
      'org-1',
      'manual',
      '2026-01-01',
      '2026-01-07',
      'user-1',
    );
  });
});
