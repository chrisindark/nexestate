import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import crypto from 'node:crypto';
import type {
  FeatureFlagAdminView,
  FeatureFlagDefinition,
  OrganizationFeatureFlagOverride,
  ResolvedFeatureFlags,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';

interface FlagRow {
  key: string;
  name: string;
  description: string | null;
  defaultEnabled: boolean;
  killSwitch: boolean;
  rolloutPercent: number;
  updatedBy: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

interface OverrideRow {
  organizationId: string;
  flagKey: string;
  enabled: boolean;
  reason: string | null;
  updatedBy: string | null;
  updatedAt: Date | string;
}

export type FlagResolutionSource =
  'kill_switch' | 'org_override' | 'rollout' | 'default';

export function computeRolloutBucket(flagKey: string, orgId: string): number {
  const digest = crypto
    .createHash('sha256')
    .update(`${flagKey}:${orgId}`)
    .digest();
  // Read unsigned 16-bit integer for uniform 0..99 bucketing
  return digest.readUInt16BE(0) % 100;
}

export function evaluateFeatureFlag(
  flag: {
    key: string;
    defaultEnabled: boolean;
    killSwitch: boolean;
    rolloutPercent: number;
  },
  orgId: string,
  overrideEnabled: boolean | undefined,
): { enabled: boolean; source: FlagResolutionSource } {
  if (flag.killSwitch) {
    return { enabled: false, source: 'kill_switch' };
  }
  if (overrideEnabled !== undefined) {
    return { enabled: overrideEnabled, source: 'org_override' };
  }
  if (flag.rolloutPercent <= 0) {
    return { enabled: false, source: 'rollout' };
  }
  if (flag.rolloutPercent >= 100) {
    return { enabled: flag.defaultEnabled, source: 'default' };
  }
  if (!flag.defaultEnabled) {
    return { enabled: false, source: 'default' };
  }
  const bucket = computeRolloutBucket(flag.key, orgId);
  return { enabled: bucket < flag.rolloutPercent, source: 'rollout' };
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

@Injectable()
export class FeatureFlagsService {
  private readonly logger = new Logger(FeatureFlagsService.name);

  constructor(private readonly db: DatabaseService) {}

  private mapFlag(row: FlagRow): FeatureFlagDefinition {
    return {
      key: row.key,
      name: row.name,
      description: row.description,
      defaultEnabled: Boolean(row.defaultEnabled),
      killSwitch: Boolean(row.killSwitch),
      rolloutPercent: Number(row.rolloutPercent),
      updatedBy: row.updatedBy,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  private mapOverride(row: OverrideRow): OrganizationFeatureFlagOverride {
    return {
      organizationId: row.organizationId,
      flagKey: row.flagKey,
      enabled: Boolean(row.enabled),
      reason: row.reason,
      updatedBy: row.updatedBy,
      updatedAt: toIso(row.updatedAt),
    };
  }

  async resolveForOrganization(orgId: string): Promise<ResolvedFeatureFlags> {
    const [flagRes, overrideRes] = await Promise.all([
      this.db.tenantQuery<FlagRow>(
        orgId,
        `SELECT
           key,
           name,
           description,
           default_enabled AS "defaultEnabled",
           kill_switch AS "killSwitch",
           rollout_percent AS "rolloutPercent",
           updated_by AS "updatedBy",
           created_at AS "createdAt",
           updated_at AS "updatedAt"
         FROM public.feature_flags
         ORDER BY key ASC;`,
      ),
      this.db.tenantQuery<OverrideRow>(
        orgId,
        `SELECT
           organization_id AS "organizationId",
           flag_key AS "flagKey",
           enabled,
           reason,
           updated_by AS "updatedBy",
           updated_at AS "updatedAt"
         FROM public.organization_feature_flags
         WHERE organization_id = $1;`,
        [orgId],
      ),
    ]);

    const overrides = new Map<string, boolean>();
    for (const ov of overrideRes.rows) {
      overrides.set(ov.flagKey, Boolean(ov.enabled));
    }

    const flags: Record<string, boolean> = {};
    const details: ResolvedFeatureFlags['details'] = [];

    for (const row of flagRes.rows) {
      const evaluated = evaluateFeatureFlag(row, orgId, overrides.get(row.key));
      flags[row.key] = evaluated.enabled;
      details.push({
        key: row.key,
        name: row.name,
        enabled: evaluated.enabled,
        source: evaluated.source,
      });
    }

    return { flags, details };
  }

  async isEnabled(orgId: string, flagKey: string): Promise<boolean> {
    const res = await this.db.tenantQuery<{
      key: string;
      defaultEnabled: boolean;
      killSwitch: boolean;
      rolloutPercent: number;
      overrideEnabled: boolean | null;
    }>(
      orgId,
      `SELECT
         f.key,
         f.default_enabled AS "defaultEnabled",
         f.kill_switch AS "killSwitch",
         f.rollout_percent AS "rolloutPercent",
         o.enabled AS "overrideEnabled"
       FROM public.feature_flags f
       LEFT JOIN public.organization_feature_flags o
         ON o.flag_key = f.key AND o.organization_id = $1
       WHERE f.key = $2
       LIMIT 1;`,
      [orgId, flagKey],
    );
    const row = res.rows[0];
    // Fail closed when a flag row hasn't been seeded yet. Migrations seed
    // flags (050) and releases run migrations first; an unknown key usually
    // means a typo'd decorator, which must not silently pass the guard.
    if (!row) {
      this.logger.warn(
        `Unknown feature flag '${flagKey}' for org ${orgId}; treating as disabled.`,
      );
      return false;
    }
    return evaluateFeatureFlag(
      row,
      orgId,
      row.overrideEnabled === null || row.overrideEnabled === undefined
        ? undefined
        : Boolean(row.overrideEnabled),
    ).enabled;
  }

  async listAllForAdmin(adminUserId: string): Promise<FeatureFlagAdminView[]> {
    const [flagRes, overrideRes] = await Promise.all([
      this.db.userContextQuery<FlagRow>(
        { userId: adminUserId, platformAdmin: true },
        `SELECT
           key,
           name,
           description,
           default_enabled AS "defaultEnabled",
           kill_switch AS "killSwitch",
           rollout_percent AS "rolloutPercent",
           updated_by AS "updatedBy",
           created_at AS "createdAt",
           updated_at AS "updatedAt"
         FROM public.feature_flags
         ORDER BY key ASC;`,
      ),
      this.db.userContextQuery<OverrideRow>(
        { userId: adminUserId, platformAdmin: true },
        `SELECT
           organization_id AS "organizationId",
           flag_key AS "flagKey",
           enabled,
           reason,
           updated_by AS "updatedBy",
           updated_at AS "updatedAt"
         FROM public.organization_feature_flags
         ORDER BY updated_at DESC;`,
      ),
    ]);

    const overridesByKey = new Map<string, OrganizationFeatureFlagOverride[]>();
    for (const ov of overrideRes.rows) {
      const list = overridesByKey.get(ov.flagKey) ?? [];
      list.push(this.mapOverride(ov));
      overridesByKey.set(ov.flagKey, list);
    }

    return flagRes.rows.map((row) => ({
      ...this.mapFlag(row),
      overrides: overridesByKey.get(row.key) ?? [],
    }));
  }

  async updateFlag(
    adminUserId: string,
    key: string,
    updates: {
      name?: string;
      description?: string | null;
      defaultEnabled?: boolean;
      killSwitch?: boolean;
      rolloutPercent?: number;
    },
  ): Promise<FeatureFlagDefinition> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (updates.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(updates.name.trim());
    }
    if (updates.description !== undefined) {
      fields.push(`description = $${idx++}`);
      values.push(updates.description?.trim() || null);
    }
    if (updates.defaultEnabled !== undefined) {
      fields.push(`default_enabled = $${idx++}`);
      values.push(updates.defaultEnabled);
    }
    if (updates.killSwitch !== undefined) {
      fields.push(`kill_switch = $${idx++}`);
      values.push(updates.killSwitch);
    }
    if (updates.rolloutPercent !== undefined) {
      fields.push(`rollout_percent = $${idx++}`);
      values.push(updates.rolloutPercent);
    }

    fields.push(`updated_by = $${idx++}`);
    values.push(adminUserId);
    fields.push('updated_at = CURRENT_TIMESTAMP');
    values.push(key);

    const res = await this.db.userContextQuery<FlagRow>(
      { userId: adminUserId, platformAdmin: true },
      `UPDATE public.feature_flags
       SET ${fields.join(', ')}
       WHERE key = $${idx}
       RETURNING
         key,
         name,
         description,
         default_enabled AS "defaultEnabled",
         kill_switch AS "killSwitch",
         rollout_percent AS "rolloutPercent",
         updated_by AS "updatedBy",
         created_at AS "createdAt",
         updated_at AS "updatedAt";`,
      values,
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`Feature flag '${key}' not found.`);
    }
    return this.mapFlag(row);
  }

  async setOrgOverride(
    adminUserId: string,
    key: string,
    orgId: string,
    enabled: boolean,
    reason?: string | null,
  ): Promise<OrganizationFeatureFlagOverride> {
    const check = await this.db.userContextQuery<{ key: string }>(
      { userId: adminUserId, platformAdmin: true },
      `SELECT key FROM public.feature_flags WHERE key = $1 LIMIT 1;`,
      [key],
    );
    if (!check.rows[0]) {
      throw new NotFoundException(`Feature flag '${key}' not found.`);
    }

    const res = await this.db.userContextQuery<OverrideRow>(
      { userId: adminUserId, platformAdmin: true, organizationId: orgId },
      `INSERT INTO public.organization_feature_flags (
         organization_id, flag_key, enabled, reason, updated_by, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
       ON CONFLICT (organization_id, flag_key) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         reason = EXCLUDED.reason,
         updated_by = EXCLUDED.updated_by,
         updated_at = CURRENT_TIMESTAMP
       RETURNING
         organization_id AS "organizationId",
         flag_key AS "flagKey",
         enabled,
         reason,
         updated_by AS "updatedBy",
         updated_at AS "updatedAt";`,
      [orgId, key, enabled, reason?.trim() || null, adminUserId],
    );

    return this.mapOverride(res.rows[0]);
  }

  async removeOrgOverride(
    adminUserId: string,
    key: string,
    orgId: string,
  ): Promise<{ deleted: boolean }> {
    const res = await this.db.userContextQuery(
      { userId: adminUserId, platformAdmin: true, organizationId: orgId },
      `DELETE FROM public.organization_feature_flags
       WHERE flag_key = $1 AND organization_id = $2;`,
      [key, orgId],
    );
    return { deleted: (res.rowCount ?? 0) > 0 };
  }
}
