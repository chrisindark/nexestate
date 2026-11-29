import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import crypto from 'node:crypto';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';

export interface EnsureOwnerMemberParams {
  organizationId: string;
  organizationName: string;
  userId: string;
  email?: string | null;
  fullName?: string | null;
}

export interface MembershipProfile {
  organizationName: string;
  memberRole: string | null;
}

/**
 * Owns organizations and organization_members. All SQL for these tables lives
 * here; DatabaseService only provides the tenant-aware connection.
 */
@Injectable()
export class OrganizationsService implements OnModuleInit {
  private readonly logger = new Logger(OrganizationsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Only auth-disabled local development needs a shared default org.
    const cfg = this.config.get('app', { infer: true });
    if (cfg.isProduction || this.config.get('auth.enabled', { infer: true })) return;

    try {
      await this.ensureOrganization('org-default', 'My Property Portfolio');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Could not seed the local default organization: ${message}`);
    }
  }

  async ensureOrganization(
    organizationId: string,
    organizationName = 'My Property Portfolio',
  ): Promise<void> {
    await this.db.tenantQuery(
      organizationId,
      `INSERT INTO organizations (id, name, default_currency, timezone)
       VALUES ($1, $2, 'INR', 'Asia/Kolkata')
       ON CONFLICT (id) DO NOTHING;`,
      [organizationId, organizationName],
    );
  }

  async ensureOwnerMember(params: EnsureOwnerMemberParams): Promise<void> {
    await this.db.tenantTransaction(params.organizationId, async (client) => {
      await client.query(
        `INSERT INTO organizations (id, name, default_currency, timezone)
         VALUES ($1, $2, 'INR', 'Asia/Kolkata')
         ON CONFLICT (id) DO NOTHING;`,
        [params.organizationId, params.organizationName],
      );

      await client.query(
        `INSERT INTO organization_members (
           id, organization_id, user_id, email, full_name, role, status
         )
         VALUES ($1, $2, $3, $4, $5, 'owner', 'active')
         ON CONFLICT (organization_id, user_id) DO UPDATE SET
           email = COALESCE(EXCLUDED.email, organization_members.email),
           full_name = COALESCE(EXCLUDED.full_name, organization_members.full_name),
           updated_at = CURRENT_TIMESTAMP;`,
        [
          crypto.randomUUID(),
          params.organizationId,
          params.userId,
          params.email ?? null,
          params.fullName ?? null,
        ],
      );
    });
  }

  async getMembershipProfile(
    organizationId: string,
    userId: string,
  ): Promise<MembershipProfile | undefined> {
    const res = await this.db.tenantQuery<MembershipProfile>(
      organizationId,
      `SELECT o.name AS "organizationName", m.role AS "memberRole"
       FROM organizations o
       LEFT JOIN organization_members m
         ON m.organization_id = o.id AND m.user_id = $2
       WHERE o.id = $1
       LIMIT 1;`,
      [organizationId, userId],
    );
    return res.rows[0];
  }
}
