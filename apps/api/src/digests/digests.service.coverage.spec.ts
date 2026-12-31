import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import { getTodayKolkata } from '../common/date.util.js';
import type { OwnerDigestSummary } from '../common/types.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import type { JobRunnerService } from '../jobs/job-runner.service.js';
import type { MailService } from '../mail/mail.service.js';
import {
  DigestsService,
  formatDigestMoney,
  OWNER_DIGEST_JOB,
  renderDigestHtml,
} from './digests.service.js';

const summary: OwnerDigestSummary = {
  periodStart: '2026-01-01',
  periodEnd: '2026-01-07',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  rentCollectedPaise: 100000,
  lodgeCollectedPaise: 50000,
  dormCollectedPaise: 25000,
  posRevenuePaise: 75000,
  totalCollectedPaise: 250000,
  pendingDuesPaise: 12000,
  occupancyPercent: 50,
  totalSpaces: 10,
  occupiedSpaces: 5,
  openMaintenanceTickets: 3,
  urgentMaintenanceTickets: 1,
  totalExpensesPaise: 40000,
  topExpenses: [{ category: 'Repairs', amountPaise: 20000 }],
};

interface State {
  settingsRows: Record<string, unknown>[];
  logListRows: Record<string, unknown>[];
  claimRows: Record<string, unknown>[];
  existingLogRows: Record<string, unknown>[];
  orgRows: Record<string, unknown>[];
  ownerMemberRows: Record<string, unknown>[];
  sweepRows: Record<string, unknown>[];
  expenseRows: Record<string, unknown>[];
  mailResult: { delivered: boolean; skipped?: boolean; error?: string };
  flagEnabled: boolean;
}

function makeState(): State {
  return {
    settingsRows: [
      {
        enabled: true,
        frequency: 'weekly',
        dayOfWeek: 1,
        dayOfMonth: 1,
        sendHourLocal: 8,
        recipientEmails: ['owner@example.com'],
        includePosRevenue: true,
        includeMaintenance: true,
        includeExpenses: true,
        lastSentAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
    logListRows: [],
    claimRows: [{ id: 'dig-1' }],
    existingLogRows: [],
    orgRows: [
      {
        name: 'Sunrise',
        default_currency: 'INR',
        timezone: 'Asia/Kolkata',
        locale: 'en-IN',
      },
    ],
    ownerMemberRows: [],
    sweepRows: [],
    expenseRows: [{ category: 'Repairs', amount: '20000' }],
    mailResult: { delivered: true },
    flagEnabled: true,
  };
}

function setup(state: State = makeState()) {
  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, _params: unknown[] = []) => {
      if (sql.includes('FROM public.owner_digest_settings')) {
        return { rows: state.settingsRows };
      }
      if (
        sql.includes('FROM public.owner_digest_logs') &&
        sql.includes('idempotency_key')
      ) {
        return { rows: state.existingLogRows };
      }
      if (sql.includes('FROM public.owner_digest_logs')) {
        return { rows: state.logListRows };
      }
      if (sql.includes('INSERT INTO public.owner_digest_logs')) {
        return { rows: state.claimRows };
      }
      if (sql.includes('FROM public.organization_members')) {
        return { rows: state.ownerMemberRows };
      }
      if (sql.includes('FROM public.organizations')) {
        return { rows: state.orgRows };
      }
      if (sql.includes('FROM public.rent_payments')) {
        return { rows: [{ total: '100000' }] };
      }
      if (sql.includes('FROM public.lodge_payments')) {
        return { rows: [{ total: '50000' }] };
      }
      if (sql.includes('FROM public.dorm_payments')) {
        return { rows: [{ total: '25000' }] };
      }
      if (sql.includes('FROM public.sales_orders')) {
        return { rows: [{ total: '75000' }] };
      }
      if (sql.includes('FROM public.rent_charges')) {
        return { rows: [{ total: '12000' }] };
      }
      if (sql.includes('FROM public.spaces')) {
        return { rows: [{ total: 10, occupied: 5 }] };
      }
      if (sql.includes('FROM public.maintenance_tickets')) {
        return { rows: [{ open_cnt: 3, urgent_cnt: 1 }] };
      }
      if (sql.includes('FROM public.shop_expenses')) {
        return { rows: state.expenseRows };
      }
      if (sql.includes('FROM public.finance_transactions')) {
        return { rows: [{ total: '20000' }] };
      }
      return { rows: [], rowCount: 1 };
    },
  );
  const userContextQuery = vi.fn(async () => ({ rows: state.sweepRows }));
  const db = { tenantQuery, userContextQuery };
  const mail = {
    sendTransactional: vi.fn(async () => state.mailResult),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const jobs = { registerJob: vi.fn() };
  const flags = {
    isEnabled: vi.fn(async () => state.flagEnabled),
  };
  const service = new DigestsService(
    db as unknown as DatabaseService,
    mail as unknown as MailService,
    audit as unknown as AuditService,
    jobs as unknown as JobRunnerService,
    flags as unknown as FeatureFlagsService,
  );
  return {
    service,
    db,
    tenantQuery,
    userContextQuery,
    mail,
    audit,
    jobs,
    flags,
    state,
  };
}

describe('digest rendering helpers', () => {
  it('formats money and falls back for invalid currency/locale', () => {
    expect(formatDigestMoney(12345, 'INR', 'en-IN')).toContain('123.45');
    expect(formatDigestMoney(0, '', '')).toContain('0.00');
    expect(formatDigestMoney(500, 'US', 'en-IN')).toBe('US 5.00');
  });

  it('renders digest text and html with optional sections off and on', () => {
    const off = renderDigestHtml('Sunrise', summary, 'en-IN', {
      includePosRevenue: false,
      includeMaintenance: false,
      includeExpenses: false,
    });
    expect(off.subject).toContain('Sunrise Owner Digest');
    expect(off.text).not.toContain('POS / Cafe Revenue');
    expect(off.text).not.toContain('Open Maintenance Tickets');
    expect(off.text).not.toContain('Total Expenses');
    expect(off.html).not.toContain('Top Expense Categories');

    const on = renderDigestHtml('Sunrise', summary, 'en-IN', {
      includePosRevenue: true,
      includeMaintenance: true,
      includeExpenses: true,
    });
    expect(on.text).toContain('POS / Cafe Revenue');
    expect(on.text).toContain('Open Maintenance Tickets');
    expect(on.text).toContain('Total Expenses');
    expect(on.text).toContain('Top Expense Categories:');
    expect(on.text).toContain('Repairs');
    expect(on.html).toContain('Top Expense Categories');
    expect(on.html).toContain('Repairs');

    const noTop = renderDigestHtml(
      'Sunrise',
      { ...summary, topExpenses: [] },
      'en-IN',
      {
        includePosRevenue: false,
        includeMaintenance: false,
        includeExpenses: true,
      },
    );
    expect(noTop.text).not.toContain('Top Expense Categories');
    expect(noTop.html).not.toContain('Top Expense Categories');
  });
});

describe('DigestsService settings and logs', () => {
  it('registers the scheduled job once', () => {
    const { service, jobs } = setup();
    service.onModuleInit();
    service.onModuleInit();
    expect(jobs.registerJob).toHaveBeenCalledTimes(1);
    expect(jobs.registerJob).toHaveBeenCalledWith(
      OWNER_DIGEST_JOB,
      expect.any(Function),
    );
  });

  it('returns defaults when settings are missing and normalizes updates', async () => {
    const state = makeState();
    state.settingsRows = [];
    const { service, tenantQuery } = setup(state);
    await expect(service.getSettings('org-1')).resolves.toEqual({
      organizationId: 'org-1',
      enabled: false,
      frequency: 'weekly',
      dayOfWeek: 1,
      dayOfMonth: 1,
      sendHourLocal: 8,
      recipientEmails: [],
      includePosRevenue: true,
      includeMaintenance: true,
      includeExpenses: true,
      lastSentAt: null,
    });

    state.settingsRows = [
      {
        enabled: false,
        frequency: 'monthly',
        dayOfWeek: 2,
        dayOfMonth: 5,
        sendHourLocal: 9,
        recipientEmails: 'not-array',
        includePosRevenue: false,
        includeMaintenance: false,
        includeExpenses: false,
        lastSentAt: '2026-01-01',
      },
    ];
    await expect(service.getSettings('org-1')).resolves.toMatchObject({
      frequency: 'monthly',
      recipientEmails: [],
      includePosRevenue: false,
      lastSentAt: '2026-01-01',
    });

    state.settingsRows = [
      {
        enabled: true,
        frequency: 'weekly',
        dayOfWeek: 1,
        dayOfMonth: 1,
        sendHourLocal: 8,
        recipientEmails: ['owner@example.com'],
        includePosRevenue: true,
        includeMaintenance: true,
        includeExpenses: true,
        lastSentAt: null,
      },
    ];
    await service.updateSettings(
      'org-1',
      {
        recipientEmails: [' A@B.C ', 'a@b.c', 'D@E.F'],
        enabled: false,
      } as never,
      'user-1',
    );
    const upsert = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('INSERT INTO public.owner_digest_settings'),
    );
    expect(upsert?.[2]).toEqual([
      'org-1',
      false,
      'weekly',
      1,
      1,
      8,
      ['a@b.c', 'd@e.f'],
      true,
      true,
      true,
      'user-1',
    ]);

    await service.updateSettings('org-1', {} as never);
    const defaults = tenantQuery.mock.calls
      .filter((c) =>
        String(c[1]).includes('INSERT INTO public.owner_digest_settings'),
      )
      .at(-1);
    expect(defaults?.[2]?.[10]).toBeNull();
  });

  it('lists digest logs and maps dates', async () => {
    const state = makeState();
    state.logListRows = [
      {
        id: 'log-1',
        organizationId: 'org-1',
        periodType: 'weekly',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-07',
        recipientEmails: ['a@b.c'],
        subject: 'Subject',
        summaryJson: {},
        status: 'sent',
        errorMessage: null,
        triggeredBy: null,
        sentAt: new Date('2026-01-08T00:00:00.000Z'),
        createdAt: new Date('2026-01-08T00:00:00.000Z'),
      },
      {
        id: 'log-2',
        organizationId: 'org-1',
        periodType: 'weekly',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-07',
        recipientEmails: [],
        subject: 'Subject',
        summaryJson: {},
        status: 'failed',
        errorMessage: 'err',
        triggeredBy: 'u-1',
        sentAt: null,
        createdAt: '2026-01-09T00:00:00.000Z',
      },
    ];
    const { service } = setup(state);
    const logs = await service.listLogs('org-1');
    expect(logs[0]).toMatchObject({
      sentAt: '2026-01-08T00:00:00.000Z',
      createdAt: '2026-01-08T00:00:00.000Z',
    });
    expect(logs[1]).toMatchObject({
      sentAt: null,
      createdAt: '2026-01-09T00:00:00.000Z',
    });
  });

  it('computes summary totals and falls back when data is missing', async () => {
    const { service } = setup();
    const full = await service.computeSummary(
      'org-1',
      '2026-01-01',
      '2026-01-07',
    );
    expect(full).toMatchObject({
      orgName: 'Sunrise',
      locale: 'en-IN',
    });
    expect(full.summary).toMatchObject({
      rentCollectedPaise: 100000,
      lodgeCollectedPaise: 50000,
      dormCollectedPaise: 25000,
      posRevenuePaise: 75000,
      totalCollectedPaise: 250000,
      pendingDuesPaise: 12000,
      occupancyPercent: 50,
      totalSpaces: 10,
      occupiedSpaces: 5,
      openMaintenanceTickets: 3,
      urgentMaintenanceTickets: 1,
      totalExpensesPaise: 40000,
      topExpenses: [{ category: 'Repairs', amountPaise: 20000 }],
    });

    const state = makeState();
    const empty = setup(state);
    empty.db.tenantQuery.mockImplementation(
      async (_orgId: string, sql: string) => {
        if (sql.includes('FROM public.shop_expenses')) return { rows: [] };
        return { rows: [] };
      },
    );
    const fallback = await empty.service.computeSummary(
      'org-1',
      '2026-01-01',
      '2026-01-07',
    );
    expect(fallback).toMatchObject({
      orgName: 'Workspace',
      locale: 'en-IN',
    });
    expect(fallback.summary).toMatchObject({
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      occupancyPercent: 0,
      totalSpaces: 0,
      occupiedSpaces: 0,
      topExpenses: [],
    });
  });
});

describe('DigestsService sendDigestForOrg', () => {
  it('sends a digest, updates last sent, and audits', async () => {
    const { service, tenantQuery, audit, state } = setup();
    const log = await service.sendDigestForOrg(
      'org-1',
      'weekly',
      '2026-01-01',
      '2026-01-07',
      'user-1',
      'weekly:key',
    );
    expect(log).toMatchObject({
      organizationId: 'org-1',
      periodType: 'weekly',
      status: 'sent',
      triggeredBy: 'user-1',
    });
    expect(log.errorMessage).toBeNull();
    expect(
      tenantQuery.mock.calls.some((c) =>
        String(c[1]).includes('SET last_sent_at'),
      ),
    ).toBe(true);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'owner_digest.sent' }),
    );
    expect(state.mailResult.delivered).toBe(true);
  });

  it('handles monthly defaults, manual keys, and empty recipient fallbacks', async () => {
    const monthly = setup();
    const log = await monthly.service.sendDigestForOrg('org-1', 'monthly');
    expect(log.status).toBe('sent');

    const manual = setup();
    const manualLog = await manual.service.sendDigestForOrg('org-1', 'manual');
    expect(manualLog.status).toBe('sent');
    const claim = manual.tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('INSERT INTO public.owner_digest_logs'),
    );
    expect(String(claim?.[2]?.[8])).toMatch(
      /^manual:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}:[0-9a-f]{8}$/,
    );

    const noRecipients = makeState();
    noRecipients.settingsRows = [
      {
        enabled: true,
        frequency: 'weekly',
        dayOfWeek: 1,
        dayOfMonth: 1,
        sendHourLocal: 8,
        recipientEmails: [],
        includePosRevenue: true,
        includeMaintenance: true,
        includeExpenses: true,
        lastSentAt: null,
      },
    ];
    noRecipients.ownerMemberRows = [
      { email: 'owner1@example.com' },
      { email: '' },
    ];
    const withOwner = setup(noRecipients);
    const ownerLog = await withOwner.service.sendDigestForOrg(
      'org-1',
      'weekly',
    );
    expect(ownerLog.recipientEmails).toEqual(['owner1@example.com']);

    const trulyEmpty = makeState();
    trulyEmpty.settingsRows = [
      {
        enabled: true,
        frequency: 'weekly',
        dayOfWeek: 1,
        dayOfMonth: 1,
        sendHourLocal: 8,
        recipientEmails: [],
        includePosRevenue: true,
        includeMaintenance: true,
        includeExpenses: true,
        lastSentAt: null,
      },
    ];
    const none = setup(trulyEmpty);
    const skipped = await none.service.sendDigestForOrg('org-1', 'weekly');
    expect(skipped).toMatchObject({
      status: 'skipped',
      errorMessage: 'No recipient emails configured.',
    });
  });

  it('handles mail failures, skipped mail, and missing error messages', async () => {
    const failed = makeState();
    failed.mailResult = { delivered: false, error: 'bounce' };
    const failedSvc = setup(failed);
    const failedLog = await failedSvc.service.sendDigestForOrg(
      'org-1',
      'weekly',
    );
    expect(failedLog).toMatchObject({
      status: 'failed',
      errorMessage: 'bounce',
    });

    const failedNoMsg = makeState();
    failedNoMsg.mailResult = { delivered: false };
    const noMsgSvc = setup(failedNoMsg);
    await expect(
      noMsgSvc.service.sendDigestForOrg('org-1', 'weekly'),
    ).resolves.toMatchObject({
      status: 'failed',
      errorMessage: 'Mail send failed.',
    });

    const skippedState = makeState();
    skippedState.mailResult = { delivered: false, skipped: true };
    const skippedSvc = setup(skippedState);
    await expect(
      skippedSvc.service.sendDigestForOrg('org-1', 'weekly'),
    ).resolves.toMatchObject({
      status: 'skipped',
      errorMessage: 'Email provider not configured.',
    });
  });

  it('returns the existing log when the idempotency claim conflicts', async () => {
    const state = makeState();
    state.claimRows = [];
    state.existingLogRows = [
      {
        id: 'dig-existing',
        periodType: 'weekly',
        periodStart: '2026-01-01T00:00:00.000Z',
        periodEnd: '2026-01-07T00:00:00.000Z',
        recipientEmails: ['a@b.c'],
        subject: 'Subject',
        summaryJson: { totalCollectedPaise: 1 },
        status: 'sent',
        errorMessage: null,
        triggeredBy: 'user-1',
        sentAt: '2026-01-08T00:00:00.000Z',
        createdAt: '2026-01-08T00:00:00.000Z',
      },
    ];
    const { service, mail } = setup(state);
    const existing = await service.sendDigestForOrg(
      'org-1',
      'weekly',
      '2026-01-01',
      '2026-01-07',
      'user-1',
      'weekly:key',
    );
    expect(existing.id).toBe('dig-existing');
    expect(mail.sendTransactional).not.toHaveBeenCalled();

    const state2 = makeState();
    state2.claimRows = [];
    state2.existingLogRows = [];
    const { service: svc2 } = setup(state2);
    await expect(
      svc2.sendDigestForOrg('org-1', 'weekly'),
    ).resolves.toMatchObject({ status: 'sent' });
  });
});

describe('DigestsService runScheduledSweep', () => {
  it('skips disabled/not-due orgs and counts sent, failed, and skipped results', async () => {
    const today = getTodayKolkata();
    const weekday = new Date(`${today}T00:00:00+05:30`).getUTCDay();
    const dayOfMonth = Number(today.slice(8, 10));
    const state = makeState();
    state.sweepRows = [
      {
        organization_id: 'org-disabled',
        frequency: 'weekly',
        day_of_week: weekday,
        day_of_month: dayOfMonth,
      },
      {
        organization_id: 'org-not-due-weekly',
        frequency: 'weekly',
        day_of_week: (weekday + 1) % 7,
        day_of_month: dayOfMonth,
      },
      {
        organization_id: 'org-not-due-monthly',
        frequency: 'monthly',
        day_of_week: weekday,
        day_of_month: dayOfMonth === 1 ? 2 : 1,
      },
      {
        organization_id: 'org-sent',
        frequency: 'weekly',
        day_of_week: weekday,
        day_of_month: dayOfMonth,
      },
      {
        organization_id: 'org-failed',
        frequency: 'monthly',
        day_of_week: weekday,
        day_of_month: dayOfMonth,
      },
      {
        organization_id: 'org-throws',
        frequency: 'weekly',
        day_of_week: weekday,
        day_of_month: dayOfMonth,
      },
      {
        organization_id: 'org-skipped',
        frequency: 'monthly',
        day_of_week: weekday,
        day_of_month: dayOfMonth,
      },
    ];
    const { service, flags } = setup(state);
    flags.isEnabled.mockImplementation(async (orgId: string) => {
      if (orgId === 'org-disabled') return false;
      return true;
    });
    const sendSpy = vi
      .spyOn(service, 'sendDigestForOrg')
      .mockImplementation(async (orgId: string) => {
        if (orgId === 'org-throws') throw new Error('boom');
        const status =
          orgId === 'org-failed'
            ? 'failed'
            : orgId === 'org-skipped'
              ? 'skipped'
              : 'sent';
        return { status } as never;
      });

    const result = await service.runScheduledSweep();
    expect(result).toEqual({
      scanned: 7,
      sent: 1,
      skipped: 4,
      failed: 2,
    });
    expect(sendSpy).toHaveBeenCalledWith(
      'org-sent',
      'weekly',
      undefined,
      today,
      'job:owner-digest',
      `weekly:${today}`,
    );
  });

  it('handles a sweep failure with a non-Error rejection', async () => {
    const today = getTodayKolkata();
    const weekday = new Date(`${today}T00:00:00+05:30`).getUTCDay();
    const dayOfMonth = Number(today.slice(8, 10));
    const state = makeState();
    state.sweepRows = [
      {
        organization_id: 'org-throws-string',
        frequency: 'weekly',
        day_of_week: weekday,
        day_of_month: dayOfMonth,
      },
    ];
    const { service } = setup(state);
    vi.spyOn(service, 'sendDigestForOrg').mockRejectedValue('string error');
    const result = await service.runScheduledSweep();
    expect(result).toEqual({ scanned: 1, sent: 0, skipped: 0, failed: 1 });
  });
});
