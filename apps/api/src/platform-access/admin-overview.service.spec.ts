import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { AdminOverviewService } from './admin-overview.service.js';

function orgRow(overrides: Record<string, unknown>) {
  return {
    id: 'org-x',
    name: 'Org',
    plan: 'free',
    billingExempt: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    lastActiveAt: null,
    propertyCount: 0,
    spaceCount: 0,
    seatCount: 1,
    posOrderCount: 0,
    ...overrides,
  };
}

function setup() {
  const calls: Array<{ ctx: Record<string, unknown>; sql: string }> = [];
  const db = {
    userContextQuery: vi.fn(
      async (ctx: Record<string, unknown>, sql: string) => {
        calls.push({ ctx, sql });
        if (
          sql.includes('FROM public.activation_funnel_events') &&
          sql.includes('FILTER')
        ) {
          return {
            rows: [
              {
                signupApproved: 5,
                onboardingCompleted: 4,
                demoSeeded: 2,
                firstPropertyOrBusiness: 3,
                firstCatalogOrLease: 2,
                firstRentOrSale: 1,
              },
            ],
          };
        }
        if (sql.includes('FROM public.organizations')) {
          return {
            rows: [
              {
                organizationId: 'org-free',
                organizationName: 'Free Org',
                onboardingPreset: 'rentals',
                demoSeededAt: '2026-12-14T10:00:00.000Z',
                createdAt: '2026-12-01T00:00:00.000Z',
              },
            ],
          };
        }
        if (sql.includes('FROM public.activation_funnel_events')) {
          return {
            rows: [
              {
                organizationId: 'org-free',
                eventName: 'signup_approved',
                occurredAt: '2026-12-01T01:00:00.000Z',
              },
            ],
          };
        }
        if (sql.includes('pg_database_size')) {
          return { rows: [{ bytes: '22509235' }] };
        }
        if (sql.includes('COUNT(DISTINCT organization_id)')) {
          return { rows: [{ rentals: 4, lodge: 2, dormitory: 1, pos: 3 }] };
        }
        if (sql.includes('GROUP BY status')) {
          return {
            rows: [
              { status: 'pending', cnt: 2 },
              { status: 'approved', cnt: 5 },
              { status: 'revoked', cnt: 1 },
            ],
          };
        }
        if (sql.includes('"propertyCount"')) {
          return {
            rows: [
              // free org at property limit (1/1) and seat limit (1/1)
              orgRow({ id: 'org-free', propertyCount: 1 }),
              // exempt org over free limits — must not count as at-risk
              orgRow({
                id: 'org-exempt',
                billingExempt: true,
                propertyCount: 9,
              }),
              // starter org comfortably under limits
              orgRow({
                id: 'org-starter',
                plan: 'starter',
                propertyCount: 2,
                spaceCount: 10,
                seatCount: 2,
                posOrderCount: 50,
              }),
            ],
          };
        }
        if (sql.includes('"activeSeats"')) {
          return {
            rows: [
              {
                properties: 7,
                spaces: 31,
                activeSeats: 11,
                posOrdersThisMonth: 75,
              },
            ],
          };
        }
        if (sql.includes('FILTER')) {
          return {
            rows: [
              {
                total: 89,
                createdLast30Days: 12,
                billingExempt: 89,
                free: 89,
                starter: 0,
                pro: 0,
              },
            ],
          };
        }
        return { rows: [] };
      },
    ),
  };
  const service = new AdminOverviewService(db as unknown as DatabaseService);
  return { service, calls };
}

describe('AdminOverviewService.getOverview', () => {
  it('aggregates organizations, funnel, totals, adoption, and quota risk', async () => {
    const { service, calls } = setup();
    const overview = await service.getOverview();

    expect(overview.organizations).toEqual({
      total: 89,
      byPlan: { free: 89, starter: 0, pro: 0 },
      billingExempt: 89,
      createdLast30Days: 12,
    });
    expect(overview.accounts).toEqual({
      pending: 2,
      approved: 5,
      revoked: 1,
    });
    expect(overview.platformTotals).toEqual({
      properties: 7,
      spaces: 31,
      activeSeats: 11,
      posOrdersThisMonth: 75,
      databaseSizeBytes: 22509235,
    });
    expect(overview.moduleAdoption).toEqual({
      rentals: 4,
      lodge: 2,
      dormitory: 1,
      pos: 3,
    });
    // Only the non-exempt free org at its limits counts.
    expect(overview.quotaRisk).toEqual({
      organizationsAtLimit: 1,
      byResource: { properties: 1, spaces: 0, seats: 1, posOrdersPerMonth: 0 },
    });
    expect(overview.activationFunnel).toEqual({
      signupApproved: 5,
      onboardingCompleted: 4,
      demoSeeded: 2,
      firstPropertyOrBusiness: 3,
      firstCatalogOrLease: 2,
      firstRentOrSale: 1,
    });
    expect(overview.generatedAt).toEqual(expect.any(String));
    expect(calls.every((c) => c.ctx.platformAdmin === true)).toBe(true);
  });
});

describe('AdminOverviewService.getFunnel', () => {
  it('returns aggregate funnel counts and per-org milestones', async () => {
    const { service, calls } = setup();
    const funnel = await service.getFunnel({ page: 1, limit: 25 });

    expect(funnel.summary).toEqual({
      signupApproved: 5,
      onboardingCompleted: 4,
      demoSeeded: 2,
      firstPropertyOrBusiness: 3,
      firstCatalogOrLease: 2,
      firstRentOrSale: 1,
    });
    expect(funnel.organizations.items).toEqual([
      {
        organizationId: 'org-free',
        organizationName: 'Free Org',
        onboardingPreset: 'rentals',
        demoSeededAt: '2026-12-14T10:00:00.000Z',
        createdAt: '2026-12-01T00:00:00.000Z',
        milestones: {
          signup_approved: '2026-12-01T01:00:00.000Z',
        },
      },
    ]);
    expect(calls.every((c) => c.ctx.platformAdmin === true)).toBe(true);
  });
});
