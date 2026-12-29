import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { CacheService } from '../cache/cache.service.js';
import type {
  AccessLevel,
  AppModuleKey,
  MemberRole,
  MemberScope,
  ScopeType,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { QuotasService } from '../quotas/quotas.service.js';
import type { UpdateMemberDto } from './dto/update-member.dto.js';

export interface OrganizationMemberDetail {
  id: string;
  organizationId: string;
  userId: string;
  email: string | null;
  fullName: string | null;
  role: MemberRole;
  isPrimaryOwner: boolean;
  status: 'active' | 'invited' | 'suspended';
  hideCostProfit: boolean;
  scopes: MemberScope[];
  createdAt: string;
  updatedAt: string;
}

interface MemberRow {
  id: string;
  organizationId: string;
  userId: string;
  email: string | null;
  fullName: string | null;
  role: MemberRole;
  isPrimaryOwner: boolean;
  status: 'active' | 'invited' | 'suspended';
  hideCostProfit?: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
}

interface ScopeRow {
  id: string;
  memberId: string;
  module: AppModuleKey;
  scopeType: ScopeType;
  scopeId: string | null;
  accessLevel: AccessLevel;
}

@Injectable()
export class MembersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
    private readonly audit: AuditService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  async listMembers(orgId: string): Promise<OrganizationMemberDetail[]> {
    if (!this.cache) return this.loadMembers(orgId);
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.MEMBERS,
        key: 'list',
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      () => this.loadMembers(orgId),
    );
  }

  private async loadMembers(
    orgId: string,
  ): Promise<OrganizationMemberDetail[]> {
    const [membersRes, scopesRes] = await Promise.all([
      this.db.tenantQuery<MemberRow>(
        orgId,
        `SELECT
          id,
          organization_id AS "organizationId",
          user_id AS "userId",
          email,
          full_name AS "fullName",
          role,
          is_primary_owner AS "isPrimaryOwner",
          status,
          hide_cost_profit AS "hideCostProfit",
          created_at AS "createdAt",
          updated_at AS "updatedAt"
         FROM organization_members
         WHERE organization_id = $1
         ORDER BY is_primary_owner DESC, created_at DESC;`,
        [orgId],
      ),
      this.db.tenantQuery<ScopeRow>(
        orgId,
        `SELECT
          id,
          member_id AS "memberId",
          module,
          scope_type AS "scopeType",
          scope_id AS "scopeId",
          access_level AS "accessLevel"
         FROM member_scopes
         WHERE organization_id = $1
         ORDER BY created_at ASC;`,
        [orgId],
      ),
    ]);

    const byMember = new Map<string, MemberScope[]>();
    for (const s of scopesRes.rows) {
      const list = byMember.get(s.memberId) ?? [];
      list.push({
        id: s.id,
        module: s.module,
        scopeType: s.scopeType,
        scopeId: s.scopeId,
        accessLevel: s.accessLevel,
      });
      byMember.set(s.memberId, list);
    }

    return membersRes.rows.map((m) => ({
      id: m.id,
      organizationId: m.organizationId,
      userId: m.userId,
      email: m.email,
      fullName: m.fullName,
      role: m.role,
      isPrimaryOwner: Boolean(m.isPrimaryOwner),
      status: m.status,
      hideCostProfit: m.role === 'owner' ? false : Boolean(m.hideCostProfit),
      scopes: byMember.get(m.id) ?? [],
      createdAt:
        m.createdAt instanceof Date
          ? m.createdAt.toISOString()
          : String(m.createdAt),
      updatedAt:
        m.updatedAt instanceof Date
          ? m.updatedAt.toISOString()
          : String(m.updatedAt),
    }));
  }

  async updateMember(
    orgId: string,
    memberId: string,
    dto: UpdateMemberDto,
    actorUserId?: string,
  ): Promise<OrganizationMemberDetail> {
    if (dto.scopes) {
      for (const s of dto.scopes) {
        if (s.scopeType === 'organization' && s.scopeId) {
          throw new BadRequestException(
            'organization scopeType must not specify scopeId.',
          );
        }
        if (s.scopeType !== 'organization' && !s.scopeId) {
          throw new BadRequestException(
            `${s.scopeType} scopeType requires a scopeId.`,
          );
        }
      }
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      const targetRes = await client.query<{
        id: string;
        role: MemberRole;
        is_primary_owner: boolean;
        status: string;
        hide_cost_profit?: boolean;
      }>(
        `SELECT id, role, is_primary_owner, status, hide_cost_profit
         FROM organization_members
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, memberId],
      );

      if (targetRes.rows.length === 0) {
        throw new NotFoundException(`Member '${memberId}' not found.`);
      }
      const target = targetRes.rows[0];

      if (target.is_primary_owner) {
        if (dto.role && dto.role !== 'owner') {
          throw new ForbiddenException('The primary owner cannot be demoted.');
        }
        if (dto.status && dto.status !== 'active') {
          throw new ForbiddenException(
            'The primary owner cannot be suspended.',
          );
        }
      }

      if (
        target.role === 'owner' &&
        ((dto.role && dto.role !== 'owner') ||
          (dto.status && dto.status !== 'active'))
      ) {
        const ownerCountRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM organization_members
           WHERE organization_id = $1 AND role = 'owner' AND status = 'active';`,
          [orgId],
        );
        if ((ownerCountRes.rows[0]?.cnt ?? 0) <= 1) {
          throw new ConflictException(
            'Workspace must retain at least one active owner.',
          );
        }
      }

      const nextRole = dto.role ?? target.role;
      const nextStatus = dto.status ?? target.status;
      const nextHideCostProfit =
        nextRole === 'owner'
          ? false
          : (dto.hideCostProfit ?? Boolean(target.hide_cost_profit));

      // Reactivating a suspended/invited member consumes a seat again.
      if (nextStatus === 'active' && target.status !== 'active') {
        await this.quotas.lockQuotaSlot(client, orgId, 'seats');
        await this.quotas.assertCanCreate(orgId, 'seats', client);
      }

      await client.query(
        `UPDATE organization_members
         SET role = $1, status = $2, hide_cost_profit = $3, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $4 AND id = $5;`,
        [nextRole, nextStatus, nextHideCostProfit, orgId, memberId],
      );

      if (dto.scopes !== undefined) {
        await client.query(
          `DELETE FROM member_scopes WHERE organization_id = $1 AND member_id = $2;`,
          [orgId, memberId],
        );

        if (nextRole !== 'owner') {
          for (const s of dto.scopes) {
            await client.query(
              `INSERT INTO member_scopes (
                id, organization_id, member_id, module, scope_type, scope_id, access_level
              ) VALUES ($1, $2, $3, $4, $5, $6, $7);`,
              [
                `msc-${crypto.randomUUID().slice(0, 12)}`,
                orgId,
                memberId,
                s.module,
                s.scopeType,
                s.scopeType === 'organization' ? null : (s.scopeId ?? null),
                s.accessLevel,
              ],
            );
          }
        }
      }

      await this.audit.record({
        client,
        category: 'member',
        action: 'member.updated',
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        resourceType: 'organization_member',
        resourceId: memberId,
        metadata: {
          before: {
            role: target.role,
            status: target.status,
            hideCostProfit: Boolean(target.hide_cost_profit),
          },
          after: {
            role: nextRole,
            status: nextStatus,
            hideCostProfit: nextHideCostProfit,
            scopesUpdated: dto.scopes !== undefined,
            scopesCount:
              dto.scopes !== undefined
                ? nextRole === 'owner'
                  ? 0
                  : dto.scopes.length
                : undefined,
          },
        },
      });
    });

    const members = await this.listMembers(orgId);
    const updated = members.find((m) => m.id === memberId);
    if (!updated) {
      throw new NotFoundException(`Member '${memberId}' not found.`);
    }
    return updated;
  }

  async removeMember(
    orgId: string,
    memberId: string,
    actorUserId?: string,
  ): Promise<void> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const targetRes = await client.query<{
        id: string;
        user_id: string;
        role: MemberRole;
        is_primary_owner: boolean;
      }>(
        `SELECT id, user_id, role, is_primary_owner
         FROM organization_members
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, memberId],
      );

      if (targetRes.rows.length === 0) {
        throw new NotFoundException(`Member '${memberId}' not found.`);
      }
      const target = targetRes.rows[0];

      if (target.is_primary_owner) {
        throw new ForbiddenException('The primary owner cannot be removed.');
      }
      if (actorUserId && target.user_id === actorUserId) {
        throw new ConflictException(
          'Use another owner account to remove your own membership.',
        );
      }

      if (target.role === 'owner') {
        const ownerCountRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM organization_members
           WHERE organization_id = $1 AND role = 'owner' AND status = 'active';`,
          [orgId],
        );
        if ((ownerCountRes.rows[0]?.cnt ?? 0) <= 1) {
          throw new ConflictException(
            'Workspace must retain at least one active owner.',
          );
        }
      }

      await client.query(
        `DELETE FROM organization_members WHERE organization_id = $1 AND id = $2;`,
        [orgId, memberId],
      );

      await this.audit.record({
        client,
        category: 'member',
        action: 'member.removed',
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        resourceType: 'organization_member',
        resourceId: memberId,
        metadata: {
          removedUserId: target.user_id,
          removedRole: target.role,
        },
      });
    });
  }
}
