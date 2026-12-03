import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { OrganizationsService } from '../organizations/organizations.service.js';
import {
  ACCOUNT_PENDING_APPROVAL,
  ACCOUNT_REVOKED,
  type AccountApprovalStatus,
} from './platform-access.constants.js';
import { PlatformAccessService } from './platform-access.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-from-jwt',
  email: 'new@example.com',
  fullName: 'New User',
  role: 'authenticated',
};

function setup(
  status?: AccountApprovalStatus,
  overrides: {
    mode?: 'approval_required' | 'invite_only' | 'open_with_paywall';
    adminUserIds?: string[];
    adminEmails?: string[];
  } = {},
) {
  const db = {
    userContextQuery: vi.fn().mockResolvedValue({
      rows: status ? [{ userId: user.userId, status, email: user.email }] : [],
    }),
  };
  const config = {
    get: vi.fn((key: string) => {
      if (key === 'platform') {
        return {
          signupGateMode: overrides.mode ?? 'approval_required',
          adminUserIds: overrides.adminUserIds ?? [],
          adminEmails: overrides.adminEmails ?? [],
        };
      }
      if (key === 'platform.signupGateMode') {
        return overrides.mode ?? 'approval_required';
      }
      return undefined;
    }),
  };
  const organizations = {
    ensureOwnerMember: vi.fn().mockResolvedValue(undefined),
  };
  const service = new PlatformAccessService(
    db as unknown as DatabaseService,
    config as unknown as AppConfigService,
    organizations as unknown as OrganizationsService,
  );
  return { service, db, organizations };
}

describe('PlatformAccessService', () => {
  it('identifies admins only from the server-side allowlist', () => {
    const byId = setup(undefined, { adminUserIds: ['user-1'] });
    const byEmail = setup(undefined, { adminEmails: ['NEW@example.com'] });
    const stranger = setup();

    expect(byId.service.isPlatformAdmin(user)).toBe(true);
    expect(byEmail.service.isPlatformAdmin(user)).toBe(true);
    expect(stranger.service.isPlatformAdmin(user)).toBe(false);
  });

  it('blocks unknown users and records a pending request without provisioning', async () => {
    const { service, db } = setup();

    await expect(service.enforce(user, false)).rejects.toThrow(
      ACCOUNT_PENDING_APPROVAL,
    );
    expect(db.userContextQuery).toHaveBeenCalledWith(
      expect.objectContaining({ userId: user.userId }),
      expect.stringContaining('INSERT INTO public.account_approvals'),
      expect.arrayContaining([user.userId]),
    );
  });

  it('lets pending users through invitation-only routes', async () => {
    const { service } = setup();

    await expect(service.enforce(user, true)).resolves.toBeUndefined();
  });

  it('allows approved users and blocks revoked users on every request', async () => {
    const approved = setup('approved');
    const revoked = setup('revoked');

    await expect(
      approved.service.enforce(user, false),
    ).resolves.toBeUndefined();
    await expect(revoked.service.enforce(user, false)).rejects.toThrow(
      ACCOUNT_REVOKED,
    );
  });

  it('does not gate signup in open_with_paywall mode but still blocks revoked users', async () => {
    const open = setup(undefined, { mode: 'open_with_paywall' });
    const revoked = setup('revoked', { mode: 'open_with_paywall' });

    await expect(open.service.enforce(user, false)).resolves.toBeUndefined();
    await expect(revoked.service.enforce(user, false)).rejects.toThrow(
      ACCOUNT_REVOKED,
    );
  });

  it('provisions the owner workspace before approving an account', async () => {
    const { service, organizations, db } = setup('pending');
    const admin: AuthenticatedUser = { ...user, userId: 'admin-1' };

    await expect(service.accept(user.userId, admin)).resolves.toBeDefined();
    expect(organizations.ensureOwnerMember).toHaveBeenCalledWith(
      expect.objectContaining({ userId: user.userId }),
    );
    expect(db.userContextQuery).toHaveBeenCalledWith(
      expect.objectContaining({ platformAdmin: true }),
      expect.stringContaining("status = 'approved'"),
      expect.arrayContaining([user.userId, admin.userId]),
    );
  });

  it('rejects a non-admin allowlist miss', () => {
    const { service } = setup();
    expect(
      service.isPlatformAdmin({ ...user, email: 'other@example.com' }),
    ).toBe(false);
  });
});
