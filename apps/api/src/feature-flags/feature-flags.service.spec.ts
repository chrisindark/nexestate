import { describe, expect, it, vi } from 'vitest';
import {
  FeatureFlagsService,
  computeRolloutBucket,
  evaluateFeatureFlag,
} from './feature-flags.service.js';
import type { DatabaseService } from '../database/database.service.js';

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
