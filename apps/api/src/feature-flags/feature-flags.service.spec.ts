import { describe, expect, it, vi } from 'vitest';
import { CACHE_NAMESPACES } from '../cache/cache.constants.js';
import {
  FeatureFlagsService,
  computeRolloutBucket,
  evaluateFeatureFlag,
} from './feature-flags.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { makeCacheHarness } from '../../test/support/cache-test-doubles.js';

describe('evaluateFeatureFlag', () => {
  it('enforces kill switch over everything including org override', () => {
    const res = evaluateFeatureFlag(
      {
        key: 'payment_links',
        defaultEnabled: true,
        killSwitch: true,
        rolloutPercent: 100,
      },
      'org-1',
      true,
    );
    expect(res).toEqual({ enabled: false, source: 'kill_switch' });
  });

  it('respects explicit per-org override when kill switch is off', () => {
    expect(
      evaluateFeatureFlag(
        {
          key: 'payment_links',
          defaultEnabled: false,
          killSwitch: false,
          rolloutPercent: 0,
        },
        'org-1',
        true,
      ),
    ).toEqual({ enabled: true, source: 'org_override' });

    expect(
      evaluateFeatureFlag(
        {
          key: 'payment_links',
          defaultEnabled: true,
          killSwitch: false,
          rolloutPercent: 100,
        },
        'org-1',
        false,
      ),
    ).toEqual({ enabled: false, source: 'org_override' });
  });

  it('buckets deterministically for partial rollout percentages', () => {
    const bucket = computeRolloutBucket('owner_digests', 'org-alpha');
    expect(bucket).toBeGreaterThanOrEqual(0);
    expect(bucket).toBeLessThan(100);
    expect(computeRolloutBucket('owner_digests', 'org-alpha')).toBe(bucket);

    const enabledRes = evaluateFeatureFlag(
      {
        key: 'owner_digests',
        defaultEnabled: true,
        killSwitch: false,
        rolloutPercent: bucket + 1,
      },
      'org-alpha',
      undefined,
    );
    expect(enabledRes).toEqual({ enabled: true, source: 'rollout' });

    const disabledRes = evaluateFeatureFlag(
      {
        key: 'owner_digests',
        defaultEnabled: true,
        killSwitch: false,
        rolloutPercent: bucket,
      },
      'org-alpha',
      undefined,
    );
    expect(disabledRes).toEqual({ enabled: false, source: 'rollout' });
  });
});

describe('FeatureFlagsService', () => {
  it('resolves flags with per-org overrides', async () => {
    const tenantQuery = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            key: 'payment_links',
            name: 'Payment Links',
            description: null,
            defaultEnabled: true,
            killSwitch: false,
            rolloutPercent: 100,
            updatedBy: null,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            key: 'owner_digests',
            name: 'Owner Digests',
            description: null,
            defaultEnabled: true,
            killSwitch: true,
            rolloutPercent: 100,
            updatedBy: null,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            organizationId: 'org-1',
            flagKey: 'payment_links',
            enabled: false,
            reason: 'Paused',
            updatedBy: 'admin',
            updatedAt: '2026-01-02T00:00:00Z',
          },
        ],
      });

    const service = new FeatureFlagsService({
      tenantQuery,
    } as unknown as DatabaseService);

    const resolved = await service.resolveForOrganization('org-1');
    expect(resolved.flags).toEqual({
      payment_links: false,
      owner_digests: false,
    });
    expect(resolved.details[0].source).toBe('org_override');
    expect(resolved.details[1].source).toBe('kill_switch');
  });

  it('fails closed for unknown flag keys', async () => {
    const tenantQuery = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const service = new FeatureFlagsService({
      tenantQuery,
    } as unknown as DatabaseService);

    await expect(service.isEnabled('org-1', 'nonexistent_flag')).resolves.toBe(
      false,
    );
  });
});

describe('FeatureFlagsService caching', () => {
  const flagRow = {
    key: 'payment_links',
    name: 'Payment Links',
    description: null,
    defaultEnabled: true,
    killSwitch: false,
    rolloutPercent: 100,
    updatedBy: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  it('serves resolved flags and isEnabled from cache until invalidated', async () => {
    const { cache } = makeCacheHarness();
    const tenantQuery = vi.fn(async (_orgId: string, sql: string) =>
      sql.includes('organization_feature_flags')
        ? { rows: [] }
        : { rows: [flagRow] },
    );
    const service = new FeatureFlagsService(
      { tenantQuery } as unknown as DatabaseService,
      cache,
    );

    await expect(
      service.resolveForOrganization('org-1'),
    ).resolves.toMatchObject({ flags: { payment_links: true } });
    await service.resolveForOrganization('org-1');
    await expect(service.isEnabled('org-1', 'payment_links')).resolves.toBe(
      true,
    );
    expect(tenantQuery).toHaveBeenCalledTimes(2);

    await cache.invalidateGlobalNamespace(CACHE_NAMESPACES.FEATURE_FLAGS);
    await service.resolveForOrganization('org-1');
    expect(tenantQuery).toHaveBeenCalledTimes(4);
  });

  it('invalidates the global namespace when a flag definition changes', async () => {
    const { cache } = makeCacheHarness();
    const userContextQuery = vi.fn(async () => ({
      rows: [{ ...flagRow, killSwitch: true }],
    }));
    const service = new FeatureFlagsService(
      { userContextQuery } as unknown as DatabaseService,
      cache,
    );
    const globalInvalidation = vi.spyOn(cache, 'invalidateGlobalNamespace');

    await service.updateFlag('admin-1', 'payment_links', { killSwitch: true });

    expect(globalInvalidation).toHaveBeenCalledWith(
      CACHE_NAMESPACES.FEATURE_FLAGS,
    );
  });

  it('invalidates the target organization on override changes', async () => {
    const { cache } = makeCacheHarness();
    const userContextQuery = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ key: 'payment_links' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            organizationId: 'org-1',
            flagKey: 'payment_links',
            enabled: true,
            reason: null,
            updatedBy: 'admin-1',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const service = new FeatureFlagsService(
      { userContextQuery } as unknown as DatabaseService,
      cache,
    );
    const orgInvalidation = vi.spyOn(cache, 'invalidateOrg');

    await service.setOrgOverride(
      'admin-1',
      'payment_links',
      'org-1',
      true,
      null,
    );
    expect(orgInvalidation).toHaveBeenCalledWith('org-1');

    await service.removeOrgOverride('admin-1', 'payment_links', 'org-1');
    expect(orgInvalidation).toHaveBeenCalledTimes(2);
  });
});
