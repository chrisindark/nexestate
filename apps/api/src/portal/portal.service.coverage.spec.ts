import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import type { MailService } from '../mail/mail.service.js';
import type { MaintenanceService } from '../maintenance/maintenance.service.js';
import { PortalService } from './portal.service.js';

function tokenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ptok-1',
    organizationId: 'org-1',
    tokenPrefix: 'toktok12',
    subjectType: 'tenant',
    subjectId: 'tenant-1',
    subjectName: 'Asha',
    subjectEmail: 'asha@example.com',
    subjectPhone: '9999999999',
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    lastAccessedAt: null,
    revokedAt: null,
    createdBy: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function resolvedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ptok-1',
    organizationId: 'org-1',
    organizationName: 'Org One',
    defaultCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    locale: 'en-IN',
    subjectType: 'tenant',
    subjectId: 'tenant-1',
    subjectName: 'Asha',
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    revokedAt: null,
    ...overrides,
  };
}

interface Options {
  resolved?: Record<string, unknown> | null;
  subjectRow?: Record<string, unknown> | null;
  orgName?: string | null;
  flagEnabled?: boolean;
  mailDelivered?: boolean;
  tokenRow?: Record<string, unknown>;
  tenantQuery?: (sql: string, params: unknown[]) => unknown;
  userContextQuery?: (sql: string, params: unknown[]) => unknown;
  rowsFor?: (sql: string) => unknown[];
}

function setup(options: Options = {}) {
  const subject =
    options.subjectRow === undefined
      ? { name: 'Asha', email: 'asha@example.com', phone: '999' }
      : options.subjectRow;
  const resolved =
    options.resolved === undefined ? resolvedRow() : options.resolved;
  const inserted: unknown[][] = [];

  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, params: unknown[] = []) => {
      if (options.tenantQuery) {
        const override = options.tenantQuery(sql, params);
        if (override !== undefined) return override;
      }
      if (sql.includes('INSERT INTO public.portal_access_tokens')) {
        inserted.push(params);
        return { rows: [], rowCount: 1 };
      }
      if (
        sql.includes('UPDATE public.portal_access_tokens') &&
        sql.includes('SET revoked_at')
      ) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE public.portal_access_tokens')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM public.portal_access_tokens')) {
        return { rows: [tokenRow(options.tokenRow)] };
      }
      if (
        sql.includes('FROM public.tenants') ||
        sql.includes('FROM public.lodge_guests') ||
        sql.includes('FROM public.dorm_residents')
      ) {
        return { rows: subject ? [subject] : [] };
      }
      if (sql.includes('FROM public.organizations')) {
        return {
          rows:
            options.orgName === null
              ? []
              : [{ name: options.orgName ?? 'Org One' }],
        };
      }
      if (options.rowsFor) {
        const rows = options.rowsFor(sql);
        if (rows.length > 0) return { rows };
      }
      return { rows: [], rowCount: 1 };
    },
  );

  const userContextQuery = vi.fn(
    async (_ctx: unknown, sql: string, params: unknown[] = []) => {
      if (options.userContextQuery) {
        const override = options.userContextQuery(sql, params);
        if (override !== undefined) return override;
      }
      if (sql.includes('resolve_portal_token')) {
        return { rows: resolved ? [resolved] : [] };
      }
      return { rows: [] };
    },
  );

  const db = { tenantQuery, userContextQuery };
  const config = { get: vi.fn(() => 'https://app.example/') };
  const mail = {
    sendTransactional: vi.fn(async () => ({
      delivered: options.mailDelivered ?? true,
    })),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const maintenance = {
    createTicket: vi.fn(async () => ({ id: 'mnt-1' })),
  };
  const featureFlags = {
    isEnabled: vi.fn().mockResolvedValue(options.flagEnabled ?? true),
  };

  const service = new PortalService(
    db as unknown as DatabaseService,
    config as unknown as AppConfigService,
    mail as unknown as MailService,
    audit as unknown as AuditService,
    maintenance as unknown as MaintenanceService,
    featureFlags as unknown as FeatureFlagsService,
  );
  return {
    service,
    db,
    config,
    mail,
    audit,
    maintenance,
    featureFlags,
    tenantQuery,
    inserted,
  };
}

describe('PortalService token listing and issuing', () => {
  it('lists tokens with optional subject filters and maps dates', async () => {
    const { service, tenantQuery } = setup({
      tokenRow: {
        lastAccessedAt: new Date('2026-01-02T00:00:00.000Z'),
        revokedAt: new Date('2026-01-03T00:00:00.000Z'),
      },
    });

    const filtered = await service.listTokens('org-1', {
      subjectType: 'tenant',
      subjectId: 'tenant-1',
    } as never);
    expect(filtered[0]).toMatchObject({
      id: 'ptok-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      lastAccessedAt: '2026-01-02T00:00:00.000Z',
      revokedAt: '2026-01-03T00:00:00.000Z',
    });
    const call = tenantQuery.mock.calls.at(-1);
    expect(call?.[1]).toContain('subject_type = $2');
    expect(call?.[1]).toContain('subject_id = $3');
    expect(call?.[2]).toEqual(['org-1', 'tenant', 'tenant-1']);

    await service.listTokens('org-1', {} as never);
    expect(tenantQuery.mock.calls.at(-1)?.[2]).toEqual(['org-1']);
  });

  it('issues tokens for tenant, lodge guest, and dorm resident subjects', async () => {
    for (const subjectType of [
      'tenant',
      'lodge_guest',
      'dorm_resident',
    ] as const) {
      const { service, tenantQuery, inserted, audit } = setup({
        subjectRow: {
          name: 'Asha',
          email: 'asha@example.com',
          phone: '9876543210',
        },
      });
      const res = await service.issueToken(
        'org-1',
        { subjectType, subjectId: 'sub-1' } as never,
        'user-1',
      );
      expect(res.portalUrl).toMatch(/^https:\/\/app\.example\/portal\//);
      expect(res.whatsappUrl).toContain('wa.me');
      expect(res.emailDelivered).toBe(false);
      expect(inserted[0]).toEqual(
        expect.arrayContaining(['org-1', subjectType, 'sub-1', 'Asha']),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'portal.token_issued' }),
      );
      const table =
        subjectType === 'tenant'
          ? 'public.tenants'
          : subjectType === 'lodge_guest'
            ? 'public.lodge_guests'
            : 'public.dorm_residents';
      expect(
        tenantQuery.mock.calls.some((call) => String(call[1]).includes(table)),
      ).toBe(true);
    }
  });

  it('rejects missing subjects for each subject type', async () => {
    for (const subjectType of [
      'tenant',
      'lodge_guest',
      'dorm_resident',
    ] as const) {
      const { service, tenantQuery } = setup({ subjectRow: null });
      await expect(
        service.issueToken('org-1', {
          subjectType,
          subjectId: 'missing',
        } as never),
      ).rejects.toThrow(NotFoundException);
      expect(
        tenantQuery.mock.calls.some((call) =>
          String(call[1]).includes('INSERT INTO public.portal_access_tokens'),
        ),
      ).toBe(false);
    }
  });

  it('sends portal email when requested and marks delivery', async () => {
    const { service, mail } = setup({ mailDelivered: true });
    const res = await service.issueToken('org-1', {
      subjectType: 'tenant',
      subjectId: 'tenant-1',
      sendEmail: true,
      expiryDays: 7,
    } as never);
    expect(res.emailDelivered).toBe(true);
    expect(mail.sendTransactional).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'asha@example.com',
        tags: ['portal_magic_link'],
      }),
    );
  });

  it('skips email when subject has no email and handles missing org name', async () => {
    const { service, mail } = setup({
      subjectRow: { name: 'Asha', email: null, phone: null },
      orgName: null,
    });
    const res = await service.issueToken('org-1', {
      subjectType: 'tenant',
      subjectId: 'tenant-1',
      sendEmail: true,
    } as never);
    expect(res.emailDelivered).toBe(false);
    expect(res.whatsappUrl).toBeNull();
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('revokes tokens and rejects already-revoked or missing tokens', async () => {
    const { service, audit } = setup();
    await expect(
      service.revokeToken('org-1', 'ptok-1', 'user-1'),
    ).resolves.toEqual({ revoked: true });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'portal.token_revoked' }),
    );

    const missing = setup({
      tenantQuery: (sql) =>
        sql.includes('UPDATE public.portal_access_tokens')
          ? { rows: [], rowCount: 0 }
          : undefined,
    });
    await expect(
      missing.service.revokeToken('org-1', 'ptok-404'),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('PortalService token validation', () => {
  it('rejects invalid, revoked, and expired tokens', async () => {
    const invalid = setup({ resolved: null });
    await expect(invalid.service.getPublicPortalSummary('raw')).rejects.toThrow(
      UnauthorizedException,
    );

    const revoked = setup({
      resolved: resolvedRow({
        revokedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    });
    await expect(revoked.service.getPublicPortalSummary('raw')).rejects.toThrow(
      /revoked/,
    );

    const expired = setup({
      resolved: resolvedRow({
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    });
    await expect(expired.service.getPublicPortalSummary('raw')).rejects.toThrow(
      /expired/,
    );
  });

  it('rejects when the self-service portal flag is disabled', async () => {
    const { service, featureFlags } = setup({ flagEnabled: false });
    await expect(service.getPublicPortalSummary('raw')).rejects.toThrow(
      ForbiddenException,
    );
    expect(featureFlags.isEnabled).toHaveBeenCalledWith(
      'org-1',
      'self_service_portal',
    );
  });
});

describe('PortalService public summary', () => {
  const linksAndTickets = (sql: string): unknown[] => {
    if (sql.includes('FROM public.payment_links')) {
      return [
        {
          linkCode: 'PL-1',
          title: 'Rent',
          amountPaise: '50000',
          currency: 'INR',
          status: 'active',
          expiresAt: new Date('2027-01-01T00:00:00.000Z'),
        },
      ];
    }
    if (sql.includes('FROM public.maintenance_tickets')) {
      return [
        {
          id: 'mnt-1',
          ticketNumber: 'MNT-1',
          title: 'Leak',
          status: 'open',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          resolvedAt: null,
        },
        {
          id: 'mnt-2',
          ticketNumber: 'MNT-2',
          title: 'Fan',
          status: 'resolved',
          createdAt: '2026-01-02T00:00:00.000Z',
          resolvedAt: '2026-01-03T00:00:00.000Z',
        },
      ];
    }
    return [];
  };

  it('returns tenant agreements, charges, payments, links and tickets', async () => {
    const { service } = setup({
      resolved: resolvedRow({ subjectType: 'tenant' }),
      rowsFor: (sql) => {
        if (sql.includes('FROM public.leases')) {
          return [{ id: 'lease-1', reference: 'L-1' }];
        }
        if (sql.includes('FROM public.rent_charges')) {
          return [{ id: 'chg-1', amountPaise: '50000', paidPaise: '20000' }];
        }
        if (sql.includes('FROM public.rent_payments')) {
          return [{ id: 'pay-1', amountPaise: '20000' }];
        }
        return linksAndTickets(sql);
      },
    });

    const summary = await service.getPublicPortalSummary('raw');
    expect(summary).toMatchObject({
      organizationName: 'Org One',
      defaultCurrency: 'INR',
      subjectType: 'tenant',
      subjectName: 'Asha',
    });
    expect(summary.agreements).toEqual([{ id: 'lease-1', reference: 'L-1' }]);
    expect(summary.charges).toEqual([
      { id: 'chg-1', amountPaise: 50000, paidPaise: 20000 },
    ]);
    expect(summary.payments).toEqual([{ id: 'pay-1', amountPaise: 20000 }]);
    expect(summary.activePaymentLinks).toEqual([
      expect.objectContaining({ linkCode: 'PL-1', amountPaise: 50000 }),
    ]);
    expect(summary.tickets).toEqual([
      expect.objectContaining({
        id: 'mnt-1',
        createdAt: '2026-01-01T00:00:00.000Z',
        resolvedAt: null,
      }),
      expect.objectContaining({
        id: 'mnt-2',
        resolvedAt: '2026-01-03T00:00:00.000Z',
      }),
    ]);
  });

  it('allocates lodge payments FIFO across charges and slices to 25', async () => {
    const charges = Array.from({ length: 30 }, (_, i) => ({
      id: `chg-${i + 1}`,
      amountPaise: String((i + 1) * 100),
      paidPaise: '0',
    }));
    const { service } = setup({
      resolved: resolvedRow({ subjectType: 'lodge_guest' }),
      rowsFor: (sql) => {
        if (sql.includes('FROM public.lodge_reservations')) {
          return [{ id: 'rsv-1', reference: 'R-1' }];
        }
        if (sql.includes('FROM public.lodge_charges')) {
          return charges;
        }
        if (sql.includes('COALESCE(SUM(amount_paise)')) {
          return [{ total: '500' }];
        }
        if (sql.includes('FROM public.lodge_payments')) {
          return [{ id: 'lpay-1', amountPaise: '500' }];
        }
        return linksAndTickets(sql);
      },
    });

    const summary = await service.getPublicPortalSummary('raw');
    // Only the last 25 charges (indices 5..29) are returned, newest first.
    expect(summary.charges).toHaveLength(25);
    expect(summary.charges[0].id).toBe('chg-30');
    expect(summary.charges.at(-1)?.id).toBe('chg-6');
    // Payments were consumed by chg-1 (100) + chg-2 (200) + part of chg-3 (200 of 300).
    expect(summary.charges.find((c) => c.id === 'chg-6')?.paidPaise).toBe(0);
    expect(summary.payments).toEqual([{ id: 'lpay-1', amountPaise: 500 }]);
    expect(summary.agreements).toEqual([{ id: 'rsv-1', reference: 'R-1' }]);

    const noTotal = setup({
      resolved: resolvedRow({ subjectType: 'lodge_guest' }),
      rowsFor: (sql) => {
        if (sql.includes('FROM public.lodge_charges')) {
          return [{ id: 'chg-1', amountPaise: '1000', paidPaise: '0' }];
        }
        return linksAndTickets(sql);
      },
    });
    const noTotalSummary = await noTotal.service.getPublicPortalSummary('raw');
    expect(noTotalSummary.charges[0]).toMatchObject({
      paidPaise: 0,
      amountPaise: 1000,
    });
  });

  it('returns dormitory allocations, charges, and payments', async () => {
    const { service } = setup({
      resolved: resolvedRow({ subjectType: 'dorm_resident' }),
      rowsFor: (sql) => {
        if (sql.includes('FROM public.dorm_allocations')) {
          return [{ id: 'alloc-1', reference: 'A-1' }];
        }
        if (sql.includes('FROM public.dorm_fee_charges')) {
          return [{ id: 'dchg-1', amountPaise: '80000', paidPaise: '30000' }];
        }
        if (sql.includes('FROM public.dorm_payments')) {
          return [{ id: 'dpay-1', amountPaise: '30000' }];
        }
        return linksAndTickets(sql);
      },
    });

    const summary = await service.getPublicPortalSummary('raw');
    expect(summary.agreements).toEqual([{ id: 'alloc-1', reference: 'A-1' }]);
    expect(summary.charges).toEqual([
      { id: 'dchg-1', amountPaise: 80000, paidPaise: 30000 },
    ]);
    expect(summary.payments).toEqual([{ id: 'dpay-1', amountPaise: 30000 }]);
  });
});

describe('PortalService.createTicketFromPortal', () => {
  it('delegates ticket creation to MaintenanceService with portal reporter', async () => {
    const { service, maintenance } = setup({
      resolved: resolvedRow({
        subjectType: 'tenant',
        subjectId: 'tenant-1',
        subjectName: 'Asha',
        id: 'ptok-9',
      }),
    });

    const result = await service.createTicketFromPortal('raw', {
      title: 'Leak',
      description: 'Kitchen',
      category: 'plumbing',
      priority: 'high',
    } as never);

    expect(result).toEqual({ id: 'mnt-1' });
    expect(maintenance.createTicket).toHaveBeenCalledWith(
      'org-1',
      {
        title: 'Leak',
        description: 'Kitchen',
        category: 'plumbing',
        priority: 'high',
      },
      'portal:ptok-9',
      { type: 'tenant', id: 'tenant-1', name: 'Asha' },
    );
  });
});
