import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DashboardController } from './dashboard.controller.js';
import type { DashboardService } from './dashboard.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

describe('DashboardController', () => {
  it('delegates summary and overview with explicit sections', async () => {
    const service = {
      getSummary: vi.fn(async () => ({ summary: true })),
      getOverview: vi.fn(async () => ({ overview: true })),
    };
    const controller = new DashboardController(
      service as unknown as DashboardService,
    );

    await expect(controller.getSummary('org-1', user)).resolves.toEqual({
      summary: true,
    });
    await controller.getOverview('org-1', user, {
      sections: ['finance'],
    } as never);
    expect(service.getSummary).toHaveBeenCalledWith('org-1', user);
    expect(service.getOverview).toHaveBeenCalledWith('org-1', user, [
      'finance',
    ]);
  });

  it('defaults overview sections when omitted', async () => {
    const service = {
      getSummary: vi.fn(async () => ({})),
      getOverview: vi.fn(async () => ({})),
    };
    const controller = new DashboardController(
      service as unknown as DashboardService,
    );

    await controller.getOverview('org-1', undefined, {} as never);
    expect(service.getOverview).toHaveBeenCalledWith(
      'org-1',
      undefined,
      expect.arrayContaining(['finance']),
    );
  });
});
