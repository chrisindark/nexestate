import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import type { OrganizationsService } from '../organizations/organizations.service.js';
import {
  ACCOUNT_PENDING_APPROVAL,
  ACCOUNT_REVOKED,
  type AccountApprovalStatus,
} from './platform-access.constants.js';
import type { MailService } from '../mail/mail.service.js';
import { PlatformAdminVerifier } from './platform-admin-verifier.service.js';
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
    userContextTransaction: vi.fn(
      async (
        _ctx: unknown,
        fn: (client: {
          query: (sql: string, params?: unknown[]) => Promise<unknown>;
        }) => Promise<unknown>,
      ) =>
        fn({
          query: (sql: string, params?: unknown[]) =>
            db.userContextQuery({ platformAdmin: true }, sql, params),
        }),
    ),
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
  const verifier = {
    isConfirmedEmail: vi.fn().mockResolvedValue(true),
  };
  const mail = {
    sendTransactional: vi.fn().mockResolvedValue({ delivered: true }),
  };
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  };
  const funnel = {
    recordMilestone: vi.fn().mockResolvedValue(undefined),
  };
  const service = new PlatformAccessService(
    db as unknown as DatabaseService,
    config as unknown as AppConfigService,
    organizations as unknown as OrganizationsService,
    verifier as unknown as PlatformAdminVerifier,
    mail as unknown as MailService,
    audit as unknown as AuditService,
    funnel as unknown as FunnelService,
  );
  return { service, db, organizations, verifier, mail, audit, funnel };
}

describe('PlatformAccessService', () => {
  it('identifies admins from user IDs and confirmed allowlisted emails', async () => {
    const byId = setup(undefined, { adminUserIds: ['user-1'] });
    const byEmail = setup(undefined, { adminEmails: ['NEW@example.com'] });
    const stranger = setup();

    await expect(byId.service.isPlatformAdmin(user)).resolves.toBe(true);
    await expect(byEmail.service.isPlatformAdmin(user)).resolves.toBe(true);
    await expect(stranger.service.isPlatformAdmin(user)).resolves.toBe(false);
    expect(byEmail.verifier.isConfirmedEmail).toHaveBeenCalledWith(
      user.userId,
      'new@example.com',
    );
    expect(byId.verifier.isConfirmedEmail).not.toHaveBeenCalled();
  });

  it('does not trust an allowlisted email until Supabase confirms it', async () => {
    const { service, verifier } = setup(undefined, {
      adminEmails: ['new@example.com'],
    });
    verifier.isConfirmedEmail.mockResolvedValue(false);

    await expect(service.isPlatformAdmin(user)).resolves.toBe(false);
    expect(verifier.isConfirmedEmail).toHaveBeenCalledWith(
      user.userId,
      'new@example.com',
    );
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

  it('emails the user after approval and revocation', async () => {
    const admin: AuthenticatedUser = { ...user, userId: 'admin-1' };
    const approved = setup('pending');
    await approved.service.accept(user.userId, admin);
    expect(approved.mail.sendTransactional).toHaveBeenCalledWith(
      expect.objectContaining({
        to: user.email,
        subject: expect.stringContaining('approved'),
      }),
    );
    expect(approved.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'admin',
        action: 'admin.account.approved',
        resourceId: user.userId,
      }),
    );
    expect(approved.funnel.recordMilestone).toHaveBeenCalledWith(
      expect.any(String),
      'signup_approved',
      expect.objectContaining({ platformAdmin: true }),
    );

    const revoked = setup('approved');
    await revoked.service.revoke(user.userId, admin);
    expect(revoked.mail.sendTransactional).toHaveBeenCalledWith(
      expect.objectContaining({
        to: user.email,
        subject: expect.stringContaining('revoked'),
      }),
    );
    expect(revoked.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'admin',
        action: 'admin.account.revoked',
        resourceId: user.userId,
      }),
    );
  });

  it('does not attempt mail when the approval row has no email', async () => {
    const { service, db, mail } = setup('pending');
    const admin: AuthenticatedUser = { ...user, userId: 'admin-1' };
    db.userContextQuery.mockResolvedValue({
      rows: [{ userId: user.userId, status: 'pending', email: null }],
    });

    await service.accept(user.userId, admin);
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('rejects a non-admin allowlist miss', async () => {
    const { service } = setup();
    await expect(
      service.isPlatformAdmin({ ...user, email: 'other@example.com' }),
    ).resolves.toBe(false);
  });
});
