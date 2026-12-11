import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import type { PlatformAccessService } from '../platform-access/platform-access.service.js';
import { ImpersonationService } from './impersonation.service.js';

const admin: AuthenticatedUser = {
  userId: 'admin-1',
  organizationId: 'org-admin',
  email: 'admin@example.com',
  fullName: 'Admin',
  role: 'authenticated',
};

const approval = {
  user_id: 'customer-1',
  preferred_organization_id: 'org-customer',
  email: 'customer@example.com',
  full_name: 'Customer',
  status: 'approved',
};

function setup(
  overrides: {
    approval?: typeof approval | null;
    active?: boolean;
    adminTarget?: boolean;
  } = {},
) {
  const db = {
    userContextQuery: vi
      .fn()
      .mockImplementation(
        (_ctx: unknown, sql: string, params: unknown[] = []) => {
          if (sql.includes('SELECT user_id, preferred_organization_id')) {
            return Promise.resolve({
              rows:
                overrides.approval === undefined
                  ? [approval]
                  : overrides.approval
                    ? [overrides.approval]
                    : [],
            });
          }
          if (sql.includes('LEFT JOIN public.account_approvals')) {
            if (params[1] !== admin.userId)
              return Promise.resolve({ rows: [] });
            return Promise.resolve({
              rows: [
                {
                  id: 'imp-1',
                  actor_user_id: admin.userId,
                  subject_user_id: 'customer-1',
                  subject_email: approval.email,
                  subject_full_name: approval.full_name,
                  subject_organization_id: approval.preferred_organization_id,
                  reason: 'Support call',
                  expires_at: new Date(Date.now() + 30 * 60_000),
                  revoked_at: null,
                  approval_status:
                    overrides.approval === undefined
                      ? 'approved'
                      : (overrides.approval?.status ?? null),
                },
              ],
            });
          }
          if (sql.includes('SELECT id FROM public.impersonation_sessions')) {
            return Promise.resolve({
              rows: overrides.active ? [{ id: 'imp-existing' }] : [],
            });
          }
          if (sql.includes('INSERT INTO public.impersonation_sessions')) {
            return Promise.resolve({
              rows: [
                {
                  id: 'imp-1',
                  subject_user_id: 'customer-1',
                  subject_email: 'customer@example.com',
                  reason: 'Support call',
                  expires_at: new Date(Date.now() + 30 * 60_000),
                },
              ],
            });
          }
          if (
            sql.includes('UPDATE public.impersonation_sessions') &&
            sql.includes('RETURNING id')
          ) {
            return Promise.resolve({ rows: [{ id: 'imp-1' }] });
          }
          return Promise.resolve({ rows: [] });
        },
      ),
  };
  const platformAccess = {
    isPlatformAdmin: vi.fn().mockResolvedValue(Boolean(overrides.adminTarget)),
  };
  const service = new ImpersonationService(
    db as unknown as DatabaseService,
    platformAccess as unknown as PlatformAccessService,
  );
  return { service, db, platformAccess };
}

describe('ImpersonationService', () => {
  it('rejects self-impersonation', async () => {
    const { service } = setup();
    await expect(
      service.create(admin, { subjectUserId: admin.userId, reason: 'Test' }),
    ).rejects.toThrow('cannot impersonate yourself');
  });

  it('only allows approved customer accounts', async () => {
    const { service } = setup({ approval: { ...approval, status: 'pending' } });
    await expect(
      service.create(admin, { subjectUserId: 'customer-1', reason: 'Test' }),
    ).rejects.toThrow('approved customer account');
  });

  it('refuses to impersonate another platform admin', async () => {
    const { service } = setup({ adminTarget: true });
    await expect(
      service.create(admin, { subjectUserId: 'customer-1', reason: 'Test' }),
    ).rejects.toThrow('Platform administrators cannot be impersonated');
  });

  it('allows only one active session per admin', async () => {
    const { service } = setup({ active: true });
    await expect(
      service.create(admin, { subjectUserId: 'customer-1', reason: 'Test' }),
    ).rejects.toThrow('End the current impersonation session');
  });

  it('creates a short-lived audited session', async () => {
    const { service } = setup();
    const result = await service.create(admin, {
      subjectUserId: 'customer-1',
      reason: 'Support call',
    });
    expect(result).toMatchObject({
      id: 'imp-1',
      subjectUserId: 'customer-1',
      reason: 'Support call',
    });
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('resolves an active session only for its actor, with approved subject', async () => {
    const { service } = setup();
    const active = await service.resolveActive('imp-1', admin.userId);
    expect(active?.subject_user_id).toBe('customer-1');
    expect(await service.resolveActive('imp-1', 'other-admin')).toBeNull();
  });

  it('does not resolve a session whose subject is no longer approved', async () => {
    const { service } = setup({ approval: { ...approval, status: 'revoked' } });
    expect(await service.resolveActive('imp-1', admin.userId)).toBeNull();
  });

  it('revokes an owned session', async () => {
    const { service } = setup();
    expect(await service.revoke('imp-1', admin.userId)).toBe(true);
  });
});
