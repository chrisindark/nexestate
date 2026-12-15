import { describe, expect, it, vi } from 'vitest';
import { requestContextStorage } from '../common/request-context.js';
import type { DatabaseService } from '../database/database.service.js';
import { FunnelService } from './funnel.service.js';

describe('FunnelService', () => {
  it('records tenant-scoped milestone idempotently with request actor', async () => {
    const db = {
      tenantQuery: vi.fn().mockResolvedValue({ rows: [] }),
      userContextQuery: vi.fn().mockResolvedValue({ rows: [] }),
    };
    const service = new FunnelService(db as unknown as DatabaseService);

    await requestContextStorage.run(
      {
        correlationId: 'cid-1',
        method: 'POST',
        path: '/api/v1/properties',
        userId: 'user-1',
        startedAt: Date.now(),
      },
      () =>
        service.recordMilestone('org-1', 'first_property_created', {
          metadata: { propertyId: 'prop-1' },
        }),
    );

    expect(db.tenantQuery).toHaveBeenCalledTimes(1);
    const [orgId, sql, params] = db.tenantQuery.mock.calls[0] as [
      string,
      string,
      unknown[],
    ];
    expect(orgId).toBe('org-1');
    expect(sql).toContain(
      'ON CONFLICT (organization_id, event_name) DO NOTHING',
    );
    expect(params[1]).toBe('org-1');
    expect(params[2]).toBe('first_property_created');
    expect(params[3]).toBe('user-1');
    expect(JSON.parse(params[4] as string)).toEqual({ propertyId: 'prop-1' });
  });

  it('uses platformAdmin context when requested and swallows DB errors', async () => {
    const db = {
      tenantQuery: vi.fn().mockRejectedValue(new Error('DB offline')),
      userContextQuery: vi.fn().mockResolvedValue({ rows: [] }),
    };
    const service = new FunnelService(db as unknown as DatabaseService);

    await service.recordMilestone('org-2', 'signup_approved', {
      actorUserId: 'admin-1',
      platformAdmin: true,
    });
    expect(db.userContextQuery).toHaveBeenCalledWith(
      { platformAdmin: true, organizationId: 'org-2' },
      expect.stringContaining('INSERT INTO public.activation_funnel_events'),
      expect.arrayContaining(['org-2', 'signup_approved', 'admin-1']),
    );

    await expect(
      service.recordMilestone('org-2', 'first_business_created'),
    ).resolves.toBeUndefined();
  });
});
