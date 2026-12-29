import {
  Injectable,
  NotFoundException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import type pg from 'pg';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { executePaginatedQuery } from '../common/pagination.util.js';
import type {
  Business,
  BusinessesSummary,
  BusinessType,
  PaginatedResult,
} from '../common/types.js';
import { CreateBusinessDto } from './dto/create-business.dto.js';
import { UpdateBusinessDto } from './dto/update-business.dto.js';
import { AssignSpaceDto } from './dto/assign-space.dto.js';

@Injectable()
export class BusinessesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly funnel: FunnelService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private cached<T>(
    orgId: string,
    key: string,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.BUSINESSES,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  private buildBusinessesWhere(
    orgId: string,
    filters?: {
      search?: string;
      businessType?: BusinessType;
      status?: 'active' | 'inactive' | 'all';
      allowedBusinessIds?: string[];
    },
  ): { whereSql: string; params: unknown[] } {
    const where: string[] = ['b.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.status === 'active' || filters?.status === 'inactive') {
      where.push(`b.status = $${idx++}`);
      params.push(filters.status);
    } else if (filters?.status !== 'all') {
      where.push(`b.status != 'inactive'`);
    }

    if (filters?.businessType) {
      where.push(`b.business_type = $${idx++}`);
      params.push(filters.businessType);
    }

    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(`(
        b.name ILIKE $${idx}
        OR COALESCE(b.contact_name, '') ILIKE $${idx}
        OR COALESCE(b.contact_phone, '') ILIKE $${idx}
        OR EXISTS (
          SELECT 1
          FROM business_space_assignments bsa2
          JOIN spaces s2 ON s2.id = bsa2.space_id
          WHERE bsa2.business_id = b.id
            AND bsa2.status = 'active'
            AND s2.status != 'inactive'
            AND (s2.identifier ILIKE $${idx} OR s2.display_name ILIKE $${idx})
        )
      )`);
      params.push(q);
      idx += 1;
    }

    if (filters?.allowedBusinessIds) {
      where.push(`b.id = ANY($${idx}::text[])`);
      params.push(filters.allowedBusinessIds);
      idx += 1;
    }

    return { whereSql: where.join(' AND '), params };
  }

  async getAllBusinesses(orgId: string): Promise<Business[]> {
    return this.cached(orgId, 'all', () => this.loadAllBusinesses(orgId));
  }

  private async loadAllBusinesses(orgId: string): Promise<Business[]> {
    const res = await this.db.tenantQuery<any>(
      orgId,
      `SELECT
        b.id,
        b.organization_id AS "organizationId",
        b.name,
        b.business_type AS "businessType",
        b.contact_name AS "contactName",
        b.contact_phone AS "contactPhone",
        b.gstin AS "gstin",
        b.address AS "address",
        b.state_name AS "stateName",
        b.status,
        b.created_at AS "createdAt",
        b.updated_at AS "updatedAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', s.id,
              'assignmentId', bsa.id,
              'identifier', s.identifier,
              'displayName', s.display_name,
              'spaceType', s.space_type,
              'startDate', bsa.start_date,
              'endDate', bsa.end_date,
              'status', bsa.status
            )
          ) FILTER (WHERE s.id IS NOT NULL),
          '[]'::json
        ) AS "assignedSpaces"
      FROM businesses b
      LEFT JOIN business_space_assignments bsa
        ON bsa.business_id = b.id AND bsa.status = 'active'
      LEFT JOIN spaces s
        ON s.id = bsa.space_id AND s.status != 'inactive'
      WHERE b.organization_id = $1 AND b.status != 'inactive'
      GROUP BY b.id
      ORDER BY b.created_at DESC;`,
      [orgId],
    );

    return res.rows.map((r) => ({
      ...r,
      assignedSpaces: r.assignedSpaces || [],
    }));
  }

  async getBusinessesSummary(
    orgId: string,
    allowedBusinessIds?: string[],
  ): Promise<BusinessesSummary> {
    if (allowedBusinessIds && allowedBusinessIds.length === 0) {
      return {
        totalBusinesses: 0,
        activeCount: 0,
        assignedCount: 0,
        assignmentPairs: [],
      };
    }

    const scopeKey = hashCacheKey({
      allowedBusinessIds:
        allowedBusinessIds === undefined
          ? 'all'
          : [...new Set(allowedBusinessIds)].sort(),
    });
    return this.cached(orgId, `summary:${scopeKey}`, () =>
      this.loadBusinessesSummary(orgId, allowedBusinessIds),
    );
  }

  private async loadBusinessesSummary(
    orgId: string,
    allowedBusinessIds?: string[],
  ): Promise<BusinessesSummary> {
    const { whereSql, params } = this.buildBusinessesWhere(orgId, {
      allowedBusinessIds,
    });
    const [countsRes, pairsRes] = await Promise.all([
      this.db.tenantQuery<{
        totalBusinesses: number;
        activeCount: number;
        assignedCount: number;
      }>(
        orgId,
        `SELECT
          COUNT(DISTINCT b.id)::int AS "totalBusinesses",
          COUNT(DISTINCT b.id) FILTER (WHERE b.status = 'active')::int AS "activeCount",
          COUNT(DISTINCT CASE WHEN s.id IS NOT NULL THEN bsa.id END)::int AS "assignedCount"
        FROM businesses b
        LEFT JOIN business_space_assignments bsa
          ON bsa.business_id = b.id AND bsa.status = 'active'
        LEFT JOIN spaces s
          ON s.id = bsa.space_id AND s.status != 'inactive'
        WHERE ${whereSql};`,
        params,
      ),
      this.db.tenantQuery<{ businessName: string; identifier: string }>(
        orgId,
        `SELECT
          b.name AS "businessName",
          s.identifier
        FROM businesses b
        JOIN business_space_assignments bsa
          ON bsa.business_id = b.id AND bsa.status = 'active'
        JOIN spaces s
          ON s.id = bsa.space_id AND s.status != 'inactive'
        WHERE ${whereSql}
        ORDER BY b.created_at DESC, s.identifier ASC;`,
        params,
      ),
    ]);

    const counts = countsRes.rows[0] ?? {
      totalBusinesses: 0,
      activeCount: 0,
      assignedCount: 0,
    };

    return {
      totalBusinesses: Number(counts.totalBusinesses ?? 0),
      activeCount: Number(counts.activeCount ?? 0),
      assignedCount: Number(counts.assignedCount ?? 0),
      assignmentPairs: pairsRes.rows,
    };
  }

  async getBusinessesPaginated(
    orgId: string,
    filters: {
      search?: string;
      businessType?: BusinessType;
      status?: 'active' | 'inactive' | 'all';
      allowedBusinessIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<Business>> {
    const key = hashCacheKey({
      search: filters.search?.trim() || null,
      businessType: filters.businessType ?? null,
      status: filters.status ?? null,
      allowedBusinessIds:
        filters.allowedBusinessIds === undefined
          ? 'all'
          : [...new Set(filters.allowedBusinessIds)].sort(),
      page: filters.page,
      limit: filters.limit,
    });
    return this.cached(orgId, `page:${key}`, () =>
      this.loadBusinessesPaginated(orgId, filters),
    );
  }

  private async loadBusinessesPaginated(
    orgId: string,
    filters: {
      search?: string;
      businessType?: BusinessType;
      status?: 'active' | 'inactive' | 'all';
      allowedBusinessIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<Business>> {
    const { whereSql, params } = this.buildBusinessesWhere(orgId, filters);
    return executePaginatedQuery<Record<string, unknown>, Business>({
      db: this.db,
      orgId,
      page: filters.page,
      limit: filters.limit,
      params,
      allowedScopeIds: filters.allowedBusinessIds,
      countSql: `SELECT COUNT(*)::int AS total
       FROM businesses b
       WHERE ${whereSql};`,
      buildItemsSql: (limitParam, offsetParam) => `SELECT
        b.id,
        b.organization_id AS "organizationId",
        b.name,
        b.business_type AS "businessType",
        b.contact_name AS "contactName",
        b.contact_phone AS "contactPhone",
        b.gstin AS "gstin",
        b.address AS "address",
        b.state_name AS "stateName",
        b.status,
        b.created_at AS "createdAt",
        b.updated_at AS "updatedAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', s.id,
              'assignmentId', bsa.id,
              'identifier', s.identifier,
              'displayName', s.display_name,
              'spaceType', s.space_type,
              'startDate', bsa.start_date,
              'endDate', bsa.end_date,
              'status', bsa.status
            )
          ) FILTER (WHERE s.id IS NOT NULL),
          '[]'::json
        ) AS "assignedSpaces"
      FROM businesses b
      LEFT JOIN business_space_assignments bsa
        ON bsa.business_id = b.id AND bsa.status = 'active'
      LEFT JOIN spaces s
        ON s.id = bsa.space_id AND s.status != 'inactive'
      WHERE ${whereSql}
      GROUP BY b.id
      ORDER BY b.created_at DESC
      LIMIT ${limitParam} OFFSET ${offsetParam};`,
      mapRow: (r) => ({
        ...(r as unknown as Business),
        assignedSpaces: (r.assignedSpaces as Business['assignedSpaces']) || [],
      }),
    });
  }

  async getBusinessById(orgId: string, id: string): Promise<Business> {
    return this.cached(orgId, `by-id:${id}`, () =>
      this.loadBusinessById(orgId, id),
    );
  }

  private async loadBusinessById(orgId: string, id: string): Promise<Business> {
    const res = await this.db.tenantQuery<any>(
      orgId,
      `SELECT
        b.id,
        b.organization_id AS "organizationId",
        b.name,
        b.business_type AS "businessType",
        b.contact_name AS "contactName",
        b.contact_phone AS "contactPhone",
        b.gstin AS "gstin",
        b.address AS "address",
        b.state_name AS "stateName",
        b.status,
        b.created_at AS "createdAt",
        b.updated_at AS "updatedAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', s.id,
              'assignmentId', bsa.id,
              'identifier', s.identifier,
              'displayName', s.display_name,
              'spaceType', s.space_type,
              'startDate', bsa.start_date,
              'endDate', bsa.end_date,
              'status', bsa.status
            )
          ) FILTER (WHERE s.id IS NOT NULL),
          '[]'::json
        ) AS "assignedSpaces"
      FROM businesses b
      LEFT JOIN business_space_assignments bsa
        ON bsa.business_id = b.id AND bsa.status = 'active'
      LEFT JOIN spaces s
        ON s.id = bsa.space_id AND s.status != 'inactive'
      WHERE b.organization_id = $1 AND b.id = $2
      GROUP BY b.id;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Business with ID '${id}' not found`);
    }

    const r = res.rows[0];
    return {
      ...r,
      assignedSpaces: r.assignedSpaces || [],
    };
  }

  async createBusiness(
    orgId: string,
    dto: CreateBusinessDto,
  ): Promise<Business> {
    const id = `biz-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const status = dto.status ?? 'active';
    const contactName = dto.contactName ?? null;
    const contactPhone = dto.contactPhone ?? null;
    const gstin = dto.gstin?.trim().toUpperCase() || null;
    const address = dto.address?.trim() || null;
    const stateName = dto.stateName?.trim() || null;

    await this.db.tenantQuery(
      orgId,
      `INSERT INTO businesses (id, organization_id, name, business_type, contact_name, contact_phone, gstin, address, state_name, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
      [
        id,
        orgId,
        dto.name,
        dto.businessType,
        contactName,
        contactPhone,
        gstin,
        address,
        stateName,
        status,
      ],
    );

    await this.funnel.recordMilestone(orgId, 'first_business_created', {
      metadata: { businessId: id },
    });

    return this.getBusinessById(orgId, id);
  }

  async updateBusiness(
    orgId: string,
    id: string,
    dto: UpdateBusinessDto,
  ): Promise<Business> {
    await this.getBusinessById(orgId, id);

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(dto.name);
    }
    if (dto.businessType !== undefined) {
      fields.push(`business_type = $${idx++}`);
      values.push(dto.businessType);
    }
    if (dto.contactName !== undefined) {
      fields.push(`contact_name = $${idx++}`);
      values.push(dto.contactName);
    }
    if (dto.contactPhone !== undefined) {
      fields.push(`contact_phone = $${idx++}`);
      values.push(dto.contactPhone);
    }
    if (dto.gstin !== undefined) {
      fields.push(`gstin = $${idx++}`);
      values.push(dto.gstin.trim().toUpperCase() || null);
    }
    if (dto.address !== undefined) {
      fields.push(`address = $${idx++}`);
      values.push(dto.address.trim() || null);
    }
    if (dto.stateName !== undefined) {
      fields.push(`state_name = $${idx++}`);
      values.push(dto.stateName.trim() || null);
    }
    if (dto.status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(dto.status);
    }

    if (fields.length === 0) {
      return this.getBusinessById(orgId, id);
    }

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(orgId, id);

    await this.db.tenantQuery(
      orgId,
      `UPDATE businesses
       SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND id = $${idx++};`,
      values,
    );

    return this.getBusinessById(orgId, id);
  }

  private async releaseSpaceIfUnoccupiedInTx(
    client: pg.PoolClient,
    orgId: string,
    spaceIds: string[],
  ): Promise<void> {
    for (const spaceId of spaceIds) {
      const stillOccupied = await client.query(
        `SELECT 1 FROM business_space_assignments
         WHERE organization_id = $1 AND space_id = $2 AND status = 'active'
         UNION ALL
         SELECT 1 FROM lease_spaces ls
         JOIN leases l ON l.id = ls.lease_id
         WHERE ls.organization_id = $1 AND ls.space_id = $2 AND ls.status = 'active' AND l.status = 'active'
         LIMIT 1;`,
        [orgId, spaceId],
      );
      if (stillOccupied.rows.length === 0) {
        await client.query(
          `UPDATE spaces SET status = 'available', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2 AND status = 'occupied';`,
          [orgId, spaceId],
        );
      }
    }
  }

  async deleteBusiness(orgId: string, id: string): Promise<void> {
    await this.getBusinessById(orgId, id);

    await this.db.tenantTransaction(orgId, async (client) => {
      // Terminate any active space assignments
      const assignments = await client.query<{ space_id: string }>(
        `SELECT space_id FROM business_space_assignments
         WHERE organization_id = $1 AND business_id = $2 AND status = 'active';`,
        [orgId, id],
      );

      await client.query(
        `UPDATE business_space_assignments
         SET status = 'terminated', end_date = CURRENT_DATE, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND business_id = $2 AND status = 'active';`,
        [orgId, id],
      );

      // Return assigned spaces to 'available' only if no active lease remains
      await this.releaseSpaceIfUnoccupiedInTx(
        client,
        orgId,
        assignments.rows.map((r) => r.space_id),
      );

      // Soft delete business
      await client.query(
        `UPDATE businesses
         SET status = 'inactive', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );
    });
  }

  async assignSpace(
    orgId: string,
    businessId: string,
    dto: AssignSpaceDto,
  ): Promise<Business> {
    const business = await this.getBusinessById(orgId, businessId);
    if (business.status === 'inactive') {
      throw new ConflictException(
        'Cannot assign a space to an inactive business.',
      );
    }

    // Verify space exists and is not inactive/maintenance
    const spaceCheck = await this.db.tenantQuery<{
      id: string;
      identifier: string;
      status: string;
      space_type: string;
    }>(
      orgId,
      `SELECT id, identifier, status, space_type FROM spaces WHERE organization_id = $1 AND id = $2 AND status != 'inactive';`,
      [orgId, dto.spaceId],
    );
    if (spaceCheck.rows.length === 0) {
      throw new NotFoundException(`Space with ID '${dto.spaceId}' not found`);
    }
    if (spaceCheck.rows[0].status === 'maintenance') {
      throw new ConflictException(
        `Space is currently under maintenance and cannot be assigned.`,
      );
    }

    // Still block assigning a second active business to the same space
    const overlapCheck = await this.db.tenantQuery(
      orgId,
      `SELECT id FROM business_space_assignments
       WHERE organization_id = $1 AND space_id = $2 AND status = 'active';`,
      [orgId, dto.spaceId],
    );
    if (overlapCheck.rows.length > 0) {
      throw new ConflictException(
        `Space is already actively assigned to another business`,
      );
    }

    // Accommodation spaces are operated through Lodge/Dormitory rooms, never
    // through business space assignments (avoids conflicting business links).
    const accommodationCheck = await this.db.tenantQuery(
      orgId,
      `SELECT 1
       FROM spaces sp
       WHERE sp.organization_id = $1 AND sp.id = $2
         AND (
           sp.space_type IN ('accommodation', 'lodge_room', 'dorm_bed')
           OR EXISTS (
             SELECT 1 FROM lodge_rooms lr
             WHERE lr.organization_id = sp.organization_id AND lr.space_id = sp.id
           )
           OR EXISTS (
             SELECT 1 FROM dorm_rooms dr
             WHERE dr.organization_id = sp.organization_id AND dr.space_id = sp.id
           )
         )
       LIMIT 1;`,
      [orgId, dto.spaceId],
    );
    if (accommodationCheck.rows.length > 0) {
      throw new ConflictException(
        `Space '${spaceCheck.rows[0].identifier}' is an accommodation space managed through Lodge/Dormitory rooms and cannot be assigned to a business.`,
      );
    }

    const assignmentId = `bsa-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const assignmentType = dto.assignmentType ?? 'lease';
    const endDate = dto.endDate ?? null;

    await this.db.tenantTransaction(orgId, async (client) => {
      await client.query(
        `INSERT INTO business_space_assignments
         (id, organization_id, business_id, space_id, assignment_type, start_date, end_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active');`,
        [
          assignmentId,
          orgId,
          businessId,
          dto.spaceId,
          assignmentType,
          dto.startDate,
          endDate,
        ],
      );

      await client.query(
        `UPDATE spaces SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, dto.spaceId],
      );
    });

    return this.getBusinessById(orgId, businessId);
  }

  async terminateAssignment(
    orgId: string,
    businessId: string,
    assignmentId: string,
  ): Promise<Business> {
    const assignCheck = await this.db.tenantQuery(
      orgId,
      `SELECT space_id FROM business_space_assignments
       WHERE organization_id = $1 AND business_id = $2 AND id = $3 AND status = 'active';`,
      [orgId, businessId, assignmentId],
    );
    if (assignCheck.rows.length === 0) {
      throw new NotFoundException(
        `Active assignment with ID '${assignmentId}' not found for this business`,
      );
    }
    const spaceId = assignCheck.rows[0].space_id;

    await this.db.tenantTransaction(orgId, async (client) => {
      await client.query(
        `UPDATE business_space_assignments
         SET status = 'terminated', end_date = CURRENT_DATE, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, assignmentId],
      );

      // Return space to 'available' only if no other active business or active lease holds it
      await this.releaseSpaceIfUnoccupiedInTx(client, orgId, [spaceId]);
    });

    return this.getBusinessById(orgId, businessId);
  }
}
