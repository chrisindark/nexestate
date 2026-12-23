import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import { escapeIlikePattern, SearchService } from './search.service.js';

describe('SearchService', () => {
  it('escapes ILIKE wildcards', () => {
    expect(escapeIlikePattern('100%_off\\deal')).toBe('100\\%\\_off\\\\deal');
  });

  it('returns empty results without querying DB for queries shorter than 2 chars', async () => {
    const tenantQuery = vi.fn();
    const svc = new SearchService({
      tenantQuery,
    } as unknown as DatabaseService);
    const res = await svc.search('org-1', undefined, 'a');
    expect(res).toEqual({ query: 'a', results: [] });
    expect(tenantQuery).not.toHaveBeenCalled();
  });

  it('restricts searches strictly to enabled modules and read scopes', async () => {
    const queriedTables: string[] = [];
    const tenantQuery = vi.fn(async (_orgId: string, sql: string) => {
      queriedTables.push(sql);
      if (sql.includes('FROM public.products')) {
        return {
          rows: [
            {
              id: 'prod-1',
              business_id: 'biz-1',
              name: 'Masala Chai',
              sku: 'CHAI-1',
              barcode: '8901',
              business_name: 'Cafe',
            },
          ],
        };
      }
      return { rows: [] };
    });

    const svc = new SearchService({
      tenantQuery,
    } as unknown as DatabaseService);
    const posOnlyStaff: AuthenticatedUser = {
      userId: 'u-1',
      organizationId: 'org-1',
      email: 'cashier@shop.in',
      fullName: 'Cashier',
      role: 'staff',
      memberRole: 'staff',
      enabledModules: ['pos'],
      scopes: [
        {
          id: 'sc-1',
          module: 'pos',
          scopeType: 'business',
          scopeId: 'biz-1',
          accessLevel: 'operate',
        },
      ],
    };

    const res = await svc.search('org-1', posOnlyStaff, 'chai', 5);
    expect(res.results.some((r) => r.category === 'product')).toBe(true);
    // Must not touch properties, tenants, lodge, dorm, or maintenance
    expect(queriedTables.some((q) => q.includes('public.properties'))).toBe(
      false,
    );
    expect(queriedTables.some((q) => q.includes('public.tenants'))).toBe(false);
    expect(queriedTables.some((q) => q.includes('public.lodge_guests'))).toBe(
      false,
    );
    expect(queriedTables.some((q) => q.includes('public.dorm_residents'))).toBe(
      false,
    );
    expect(
      queriedTables.some((q) => q.includes('public.maintenance_tickets')),
    ).toBe(false);
    // Scoped business filter must be present
    expect(
      queriedTables
        .filter((q) => q.includes('public.products'))
        .every((q) => q.includes('ANY($4::varchar[])')),
    ).toBe(true);
  });

  it('scopes business search to enabled-module business scopes instead of any org scope', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const tenantQuery = vi.fn(
      async (_orgId: string, sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        return { rows: [] };
      },
    );
    const svc = new SearchService({
      tenantQuery,
    } as unknown as DatabaseService);
    const staff: AuthenticatedUser = {
      userId: 'u-2',
      organizationId: 'org-1',
      email: 'staff@shop.in',
      fullName: 'Staff',
      role: 'staff',
      memberRole: 'staff',
      enabledModules: ['pos'],
      scopes: [
        {
          id: 'sc-pos',
          module: 'pos',
          scopeType: 'business',
          scopeId: 'biz-1',
          accessLevel: 'read',
        },
        {
          id: 'sc-lodge',
          module: 'lodge',
          scopeType: 'organization',
          scopeId: 'org-1',
          accessLevel: 'operate',
        },
      ],
    };

    await svc.search('org-1', staff, 'cafe', 5);
    const bizCall = calls.find((c) => c.sql.includes('FROM public.businesses'));
    expect(bizCall).toBeDefined();
    expect(bizCall?.sql).toContain('id = ANY($4::varchar[])');
    expect(bizCall?.params[3]).toEqual(['biz-1']);
  });
});
