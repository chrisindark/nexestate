import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  AdminFeatureFlagsController,
  FeatureFlagsController,
} from './feature-flags.controller.js';
import type { FeatureFlagsService } from './feature-flags.service.js';

const admin: AuthenticatedUser = {
  userId: 'admin-1',
  organizationId: 'org-1',
  email: 'admin@example.com',
  fullName: 'Admin',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup() {
  const service = {
    resolveForOrganization: vi.fn(async () => ({ flags: {} })),
    listAllForAdmin: vi.fn(async () => []),
    updateFlag: vi.fn(async () => ({
      defaultEnabled: true,
      killSwitch: false,
      rolloutPercent: 100,
    })),
    setOrgOverride: vi.fn(async () => ({ enabled: true })),
    removeOrgOverride: vi.fn(async () => ({ removed: true })),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const controller = new FeatureFlagsController(
    service as unknown as FeatureFlagsService,
  );
  const adminController = new AdminFeatureFlagsController(
    service as unknown as FeatureFlagsService,
    audit as unknown as AuditService,
  );
  return { controller, adminController, service, audit };
}

describe('FeatureFlagsController', () => {
  it('resolves flags for the current organization', async () => {
    const { controller, service } = setup();
    await expect(controller.getCurrent('org-1')).resolves.toEqual({
      flags: {},
    });
    expect(service.resolveForOrganization).toHaveBeenCalledWith('org-1');
  });
});

describe('AdminFeatureFlagsController', () => {
  it('lists admin flags', async () => {
    const { adminController, service } = setup();
    await expect(adminController.list(admin)).resolves.toEqual([]);
    expect(service.listAllForAdmin).toHaveBeenCalledWith('admin-1');
  });

  it('updates a flag and records an audit event', async () => {
    const { adminController, service, audit } = setup();

    await adminController.update(admin, { key: 'owner_digests' }, {
      defaultEnabled: true,
    } as never);

    expect(service.updateFlag).toHaveBeenCalledWith(
      'admin-1',
      'owner_digests',
      {
        defaultEnabled: true,
      },
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'feature_flag.updated',
        resourceId: 'owner_digests',
      }),
    );
  });

  it('sets and removes organization overrides with audit events', async () => {
    const { adminController, service, audit } = setup();

    await adminController.setOverride(
      admin,
      { key: 'owner_digests', orgId: 'org-2' },
      { enabled: true, reason: 'pilot' } as never,
    );
    expect(service.setOrgOverride).toHaveBeenCalledWith(
      'admin-1',
      'owner_digests',
      'org-2',
      true,
      'pilot',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'feature_flag.override_set',
        organizationId: 'org-2',
      }),
    );

    await adminController.deleteOverride(admin, {
      key: 'owner_digests',
      orgId: 'org-2',
    });
    expect(service.removeOrgOverride).toHaveBeenCalledWith(
      'admin-1',
      'owner_digests',
      'org-2',
    );
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'feature_flag.override_removed' }),
    );
  });
});
