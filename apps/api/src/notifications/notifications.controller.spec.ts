import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { NotificationsController } from './notifications.controller.js';
import type { NotificationsService } from './notifications.service.js';

const ownerUser: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-1',
  email: 'owner@example.in',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

const staffUser: AuthenticatedUser = {
  userId: 'user-staff',
  organizationId: 'org-1',
  email: 'staff@example.in',
  fullName: 'Staff',
  role: 'authenticated',
  memberRole: 'staff',
};

describe('NotificationsController', () => {
  it('restricts notification settings and logs to workspace owners', async () => {
    const getSettings = vi.fn().mockResolvedValue({ emailEnabled: true });
    const updateSettings = vi.fn().mockResolvedValue({ emailEnabled: false });
    const listLogs = vi.fn().mockResolvedValue({ items: [], total: 0 });
    const sendManualNotification = vi
      .fn()
      .mockResolvedValue({ whatsappUrl: 'https://wa.me/919876543210' });

    const service = {
      getSettings,
      updateSettings,
      listLogs,
      sendManualNotification,
    } as unknown as NotificationsService;

    const controller = new NotificationsController(service);

    await controller.getSettings('org-1', ownerUser);
    expect(getSettings).toHaveBeenCalledWith('org-1');

    await controller.updateSettings('org-1', ownerUser, {
      emailEnabled: false,
    });
    expect(updateSettings).toHaveBeenCalledWith(
      'org-1',
      { emailEnabled: false },
      ownerUser,
    );

    await controller.listLogs('org-1', ownerUser, {});
    expect(listLogs).toHaveBeenCalledWith('org-1', {});

    await controller.send('org-1', staffUser, {
      triggerType: 'rent_due',
      channel: 'whatsapp_link',
      entityId: 'chg-1',
    });
    expect(sendManualNotification).toHaveBeenCalled();

    expect(() => controller.getSettings('org-1', staffUser)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.updateSettings('org-1', staffUser, { emailEnabled: true }),
    ).toThrow(ForbiddenException);
    expect(() => controller.listLogs('org-1', staffUser, {})).toThrow(
      ForbiddenException,
    );
  });
});
