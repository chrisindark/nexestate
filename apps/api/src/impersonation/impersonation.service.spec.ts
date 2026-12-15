import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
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

interface TicketMock {
  id: string;
  organization_id: string;
  user_id: string;
  status: string;
  consent_support_access: boolean;
}

function setup(
  overrides: {
    approval?: typeof approval | null;
    active?: boolean;
    adminTarget?: boolean;
    ticket?: TicketMock | null;
    memberInTicketOrg?: boolean;
  } = {},
) {
  const db = {
    userContextQuery: vi
      .fn()
      .mockImplementation(
        (_ctx: unknown, sql: string, params: unknown[] = []) => {
          if (sql.includes('FROM public.support_tickets')) {
            return Promise.resolve({
              rows: overrides.ticket ? [overrides.ticket] : [],
            });
          }
          if (sql.includes('FROM public.organization_members')) {
            return Promise.resolve({
              rows:
                overrides.memberInTicketOrg === false ? [] : [{ id: 'mem-1' }],
            });
          }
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
            const ticket = overrides.ticket;
            return Promise.resolve({
              rows: [
                {
                  id: 'imp-1',
                  actor_user_id: admin.userId,
                  subject_user_id: 'customer-1',
                  subject_email: approval.email,
                  subject_full_name: approval.full_name,
                  subject_organization_id:
                    ticket?.organization_id ??
                    approval.preferred_organization_id,
                  support_ticket_id: ticket?.id ?? null,
                  reason: 'Support call',
                  expires_at: new Date(Date.now() + 30 * 60_000),
                  revoked_at: null,
                  approval_status:
                    overrides.approval === undefined
                      ? 'approved'
                      : (overrides.approval?.status ?? null),
                  ticket_exists: ticket ? ticket.id : null,
                  ticket_consent: ticket ? ticket.consent_support_access : null,
                  ticket_status: ticket ? ticket.status : null,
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
                  subject_user_id: params[2],
                  subject_email: params[3],
                  support_ticket_id: params[6],
                  reason: params[7],
                  expires_at: new Date(Date.now() + 30 * 60_000),
                },
              ],
            });
          }
          if (
            sql.includes('UPDATE public.impersonation_sessions') &&
            sql.includes('RETURNING id')
          ) {
            return Promise.resolve({
              rows: [
                {
                  id: 'imp-1',
                  subject_user_id: 'customer-1',
                  subject_organization_id: 'org-customer',
                  support_ticket_id: overrides.ticket?.id ?? null,
                },
              ],
            });
          }
          return Promise.resolve({ rows: [] });
        },
      ),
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
  const platformAccess = {
    isPlatformAdmin: vi.fn().mockResolvedValue(Boolean(overrides.adminTarget)),
  };
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  };
  const service = new ImpersonationService(
    db as unknown as DatabaseService,
    platformAccess as unknown as PlatformAccessService,
    audit as unknown as AuditService,
  );
  return { service, db, platformAccess, audit };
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

  it('creates a short-lived audited session and records audit event', async () => {
    const { service, audit } = setup();
    const result = await service.create(admin, {
      subjectUserId: 'customer-1',
      reason: 'Support call',
    });
    expect(result).toMatchObject({
      id: 'imp-1',
      subjectUserId: 'customer-1',
      supportTicketId: null,
      reason: 'Support call',
    });
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'impersonation',
        action: 'impersonation.started',
        resourceId: 'imp-1',
        client: expect.anything(),
      }),
    );
  });

  it('enforces support-access consent when linking an impersonation session to a ticket', async () => {
    const missing = setup({ ticket: null });
    await expect(
      missing.service.create(admin, {
        supportTicketId: 'ticket-missing',
        reason: 'Help',
      }),
    ).rejects.toThrow('Support ticket not found');

    const unconsented = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'customer-1',
        status: 'open',
        consent_support_access: false,
      },
    });
    await expect(
      unconsented.service.create(admin, {
        supportTicketId: 'ticket-1',
        reason: 'Help',
      }),
    ).rejects.toThrow('not granted temporary support access consent');

    const closed = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'customer-1',
        status: 'resolved',
        consent_support_access: true,
      },
    });
    await expect(
      closed.service.create(admin, {
        supportTicketId: 'ticket-1',
        reason: 'Help',
      }),
    ).rejects.toThrow('open or in progress');

    const wrongOrg = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'ticket-author',
        status: 'open',
        consent_support_access: true,
      },
      memberInTicketOrg: false,
    });
    await expect(
      wrongOrg.service.create(admin, {
        subjectUserId: 'customer-1',
        supportTicketId: 'ticket-1',
        reason: 'Help',
      }),
    ).rejects.toThrow('does not belong to the support ticket workspace');

    const authorNotMember = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'customer-1',
        status: 'open',
        consent_support_access: true,
      },
      memberInTicketOrg: false,
    });
    await expect(
      authorNotMember.service.create(admin, {
        supportTicketId: 'ticket-1',
        reason: 'Help',
      }),
    ).rejects.toThrow('does not belong to the support ticket workspace');

    const valid = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'customer-1',
        status: 'in_progress',
        consent_support_access: true,
      },
    });
    const linked = await valid.service.create(admin, {
      supportTicketId: 'ticket-1',
      reason: 'Ticket #ticket-1 debug',
    });
    expect(linked).toMatchObject({
      id: 'imp-1',
      subjectUserId: 'customer-1',
      supportTicketId: 'ticket-1',
    });
    expect(valid.db.userContextQuery).toHaveBeenCalledWith(
      { platformAdmin: true },
      expect.stringContaining('INSERT INTO public.impersonation_sessions'),
      expect.arrayContaining(['org-ticket', 'ticket-1']),
    );
    expect(valid.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'impersonation',
        action: 'impersonation.started',
        organizationId: 'org-ticket',
        client: expect.anything(),
        metadata: expect.objectContaining({ supportTicketId: 'ticket-1' }),
      }),
    );
  });

  it('resolves an active session only for its actor, with approved subject and active ticket consent', async () => {
    const { service } = setup();
    const active = await service.resolveActive('imp-1', admin.userId);
    expect(active?.subject_user_id).toBe('customer-1');
    expect(await service.resolveActive('imp-1', 'other-admin')).toBeNull();

    const consented = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'customer-1',
        status: 'open',
        consent_support_access: true,
      },
    });
    expect(
      (await consented.service.resolveActive('imp-1', admin.userId))
        ?.support_ticket_id,
    ).toBe('ticket-1');

    const resolvedTicket = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'customer-1',
        status: 'resolved',
        consent_support_access: true,
      },
    });
    expect(
      await resolvedTicket.service.resolveActive('imp-1', admin.userId),
    ).toBeNull();

    const consentRemoved = setup({
      ticket: {
        id: 'ticket-1',
        organization_id: 'org-ticket',
        user_id: 'customer-1',
        status: 'open',
        consent_support_access: false,
      },
    });
    expect(
      await consentRemoved.service.resolveActive('imp-1', admin.userId),
    ).toBeNull();
  });

  it('does not resolve a session whose subject is no longer approved', async () => {
    const { service } = setup({ approval: { ...approval, status: 'revoked' } });
    expect(await service.resolveActive('imp-1', admin.userId)).toBeNull();
  });

  it('revokes an owned session and emits an audit event', async () => {
    const { service, audit } = setup();
    expect(await service.revoke('imp-1', admin)).toBe(true);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'impersonation',
        action: 'impersonation.revoked',
        resourceId: 'imp-1',
        client: expect.anything(),
      }),
    );
  });
});
