import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditController } from './audit.controller.js';
import type { AuditService } from './audit.service.js';

const ownerUser: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-1',
  email: 'owner@example.in',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

const managerUser: AuthenticatedUser = {
  userId: 'user-mgr',
  organizationId: 'org-1',
  email: 'manager@example.in',
  fullName: 'Manager',
  role: 'authenticated',
  memberRole: 'manager',
};

describe('AuditController', () => {
  it('allows workspace owners to read logs, retention, update retention, and export CSV', async () => {
    const listOrgLogs = vi.fn().mockResolvedValue({ items: [], total: 0 });
    const getRetentionSummary = vi
      .fn()
      .mockResolvedValue({ effectiveDays: 30 });
    const updateOrgRetention = vi.fn().mockResolvedValue({ effectiveDays: 14 });
    const exportOrgLogsCsv = vi
      .fn()
      .mockResolvedValue({ csv: 'createdAt\r\n', rowCount: 0 });

    const auditService = {
      listOrgLogs,
      getRetentionSummary,
      updateOrgRetention,
      exportOrgLogsCsv,
    } as unknown as AuditService;

    const controller = new AuditController(auditService);

    await controller.list('org-1', ownerUser, {});
    expect(listOrgLogs).toHaveBeenCalledWith('org-1', {});

    await controller.getRetention('org-1', ownerUser);
    expect(getRetentionSummary).toHaveBeenCalledWith('org-1');

    await controller.updateRetention('org-1', ownerUser, { retentionDays: 14 });
    expect(updateOrgRetention).toHaveBeenCalledWith('org-1', 14, ownerUser);

    const header = vi.fn();
    const file = await controller.exportCsv(
      'org-1',
      ownerUser,
      {},
      {
        header,
      },
    );
    expect(file.getStream()).toBeDefined();
    expect(header).toHaveBeenCalledWith(
      'Content-Disposition',
      expect.stringContaining('audit-logs-'),
    );
  });

  it('rejects non-owner members from viewing audit logs or altering retention', async () => {
    const auditService = {
      listOrgLogs: vi.fn(),
      getRetentionSummary: vi.fn(),
      updateOrgRetention: vi.fn(),
      exportOrgLogsCsv: vi.fn(),
    } as unknown as AuditService;

    const controller = new AuditController(auditService);

    expect(() => controller.list('org-1', managerUser, {})).toThrow(
      ForbiddenException,
    );
    expect(() => controller.getRetention('org-1', managerUser)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.updateRetention('org-1', managerUser, { retentionDays: 14 }),
    ).toThrow(ForbiddenException);
    await expect(
      controller.exportCsv('org-1', managerUser, {}, { header: vi.fn() }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
