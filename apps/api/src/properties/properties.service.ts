import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { QuotasService } from '../quotas/quotas.service.js';
import { executePaginatedQuery } from '../common/pagination.util.js';
import type {
  PaginatedResult,
  PropertiesSummary,
  Property,
} from '../common/types.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';

export type PropertySortBy =
  'newest' | 'name-asc' | 'spaces-desc' | 'occupancy-desc';

@Injectable()
export class PropertiesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
    private readonly funnel: FunnelService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private buildPropertiesWhere(
    orgId: string,
    filters?: {
      search?: string;
      status?: 'active' | 'inactive' | 'all';
      allowedPropertyIds?: string[];
    },
  ): { whereSql: string; params: unknown[] } {
    const where: string[] = ['p.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.status === 'active' || filters?.status === 'inactive') {
      where.push(`p.status = $${idx++}`);
      params.push(filters.status);
    } else if (filters?.status !== 'all') {
      where.push(`p.status != 'inactive'`);
    }

    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        `(p.name ILIKE $${idx} OR p.city ILIKE $${idx} OR p.state ILIKE $${idx} OR p.address_line1 ILIKE $${idx} OR p.pincode ILIKE $${idx})`,
      );
      params.push(q);
      idx += 1;
    }

    if (filters?.allowedPropertyIds) {
      where.push(`p.id = ANY($${idx}::text[])`);
      params.push(filters.allowedPropertyIds);
      idx += 1;
    }

    return { whereSql: where.join(' AND '), params };
  }

  async getAllProperties(orgId: string): Promise<Property[]> {
    return this.cached(orgId, 'all', () => this.loadAllProperties(orgId));
  }

  private async loadAllProperties(orgId: string): Promise<Property[]> {
    const res = await this.db.tenantQuery<Property>(
      orgId,
      `SELECT
        p.id,
        p.organization_id AS "organizationId",
        p.name,
        p.address_line1 AS "addressLine1",
        p.city,
        p.state,
        p.pincode,
        p.status,
        p.created_at AS "createdAt",
        p.updated_at AS "updatedAt",
        COUNT(DISTINCT b.id)::int AS "buildingCount",
        COUNT(DISTINCT s.id)::int AS "spaceCount",
        COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'occupied')::int AS "occupiedSpaceCount"
      FROM properties p
      LEFT JOIN buildings b ON b.property_id = p.id AND b.status != 'inactive'
      LEFT JOIN floors f ON f.building_id = b.id
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE p.organization_id = $1 AND p.status != 'inactive'
      GROUP BY p.id
      ORDER BY p.created_at DESC;`,
      [orgId],
    );
    return res.rows;
  }

  async getPropertiesSummary(
    orgId: string,
    allowedPropertyIds?: string[],
  ): Promise<PropertiesSummary> {
    if (allowedPropertyIds && allowedPropertyIds.length === 0) {
      return {
        totalProperties: 0,
        totalBuildings: 0,
        totalSpaces: 0,
        totalOccupied: 0,
      };
    }

    const scopeKey = hashCacheKey({
      allowedPropertyIds:
        allowedPropertyIds === undefined
          ? 'all'
          : [...new Set(allowedPropertyIds)].sort(),
    });
    return this.cached(orgId, `summary:${scopeKey}`, () =>
      this.loadPropertiesSummary(orgId, allowedPropertyIds),
    );
  }

  private async loadPropertiesSummary(
    orgId: string,
    allowedPropertyIds?: string[],
  ): Promise<PropertiesSummary> {
    const { whereSql, params } = this.buildPropertiesWhere(orgId, {
      allowedPropertyIds,
    });
    const res = await this.db.tenantQuery<PropertiesSummary>(
      orgId,
      `SELECT
        COUNT(DISTINCT p.id)::int AS "totalProperties",
        COUNT(DISTINCT b.id)::int AS "totalBuildings",
        COUNT(DISTINCT s.id)::int AS "totalSpaces",
        COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'occupied')::int AS "totalOccupied"
      FROM properties p
      LEFT JOIN buildings b ON b.property_id = p.id AND b.status != 'inactive'
      LEFT JOIN floors f ON f.building_id = b.id
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE ${whereSql};`,
      params,
    );

    return (
      res.rows[0] ?? {
        totalProperties: 0,
        totalBuildings: 0,
        totalSpaces: 0,
        totalOccupied: 0,
      }
    );
  }

  async getPropertiesPaginated(
    orgId: string,
    filters: {
      search?: string;
      status?: 'active' | 'inactive' | 'all';
      sortBy?: PropertySortBy;
      allowedPropertyIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<Property>> {
    const key = hashCacheKey({
      search: filters.search?.trim() || null,
      status: filters.status ?? null,
      sortBy: filters.sortBy ?? null,
      allowedPropertyIds:
        filters.allowedPropertyIds === undefined
          ? 'all'
          : [...new Set(filters.allowedPropertyIds)].sort(),
      page: filters.page,
      limit: filters.limit,
    });
    return this.cached(orgId, `page:${key}`, () =>
      this.loadPropertiesPaginated(orgId, filters),
    );
  }

  private async loadPropertiesPaginated(
    orgId: string,
    filters: {
      search?: string;
      status?: 'active' | 'inactive' | 'all';
      sortBy?: PropertySortBy;
      allowedPropertyIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<Property>> {
    const { whereSql, params } = this.buildPropertiesWhere(orgId, filters);

    let orderBySql = 'p.created_at DESC';
    if (filters.sortBy === 'name-asc') {
      orderBySql = 'p.name ASC, p.created_at DESC';
    } else if (filters.sortBy === 'spaces-desc') {
      orderBySql = '"spaceCount" DESC, p.created_at DESC';
    } else if (filters.sortBy === 'occupancy-desc') {
      orderBySql =
        "CASE WHEN COUNT(DISTINCT s.id) > 0 THEN COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'occupied')::float / COUNT(DISTINCT s.id) ELSE 0 END DESC, p.created_at DESC";
    }

    return executePaginatedQuery<Property>({
      db: this.db,
      orgId,
      page: filters.page,
      limit: filters.limit,
      params,
      allowedScopeIds: filters.allowedPropertyIds,
      countSql: `SELECT COUNT(*)::int AS total
       FROM properties p
       WHERE ${whereSql};`,
      buildItemsSql: (limitParam, offsetParam) => `SELECT
        p.id,
        p.organization_id AS "organizationId",
        p.name,
        p.address_line1 AS "addressLine1",
        p.city,
        p.state,
        p.pincode,
        p.status,
        p.created_at AS "createdAt",
        p.updated_at AS "updatedAt",
        COUNT(DISTINCT b.id)::int AS "buildingCount",
        COUNT(DISTINCT s.id)::int AS "spaceCount",
        COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'occupied')::int AS "occupiedSpaceCount"
      FROM properties p
      LEFT JOIN buildings b ON b.property_id = p.id AND b.status != 'inactive'
      LEFT JOIN floors f ON f.building_id = b.id
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE ${whereSql}
      GROUP BY p.id
      ORDER BY ${orderBySql}
      LIMIT ${limitParam} OFFSET ${offsetParam};`,
    });
  }

  async getPropertyById(orgId: string, id: string): Promise<Property> {
    return this.cached(orgId, `by-id:${id}`, () =>
      this.loadPropertyById(orgId, id),
    );
  }

  private async loadPropertyById(orgId: string, id: string): Promise<Property> {
    const res = await this.db.tenantQuery<Property>(
      orgId,
      `SELECT
        p.id,
        p.organization_id AS "organizationId",
        p.name,
        p.address_line1 AS "addressLine1",
        p.city,
        p.state,
        p.pincode,
        p.status,
        p.created_at AS "createdAt",
        p.updated_at AS "updatedAt",
        COUNT(DISTINCT b.id)::int AS "buildingCount",
        COUNT(DISTINCT s.id)::int AS "spaceCount",
        COUNT(DISTINCT s.id) FILTER (WHERE s.status = 'occupied')::int AS "occupiedSpaceCount"
      FROM properties p
      LEFT JOIN buildings b ON b.property_id = p.id AND b.status != 'inactive'
      LEFT JOIN floors f ON f.building_id = b.id
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE p.organization_id = $1 AND p.id = $2 AND p.status != 'inactive'
      GROUP BY p.id;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Property with ID '${id}' not found`);
    }
    return res.rows[0];
  }

  private cached<T>(
    orgId: string,
    key: string,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.PROPERTIES,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  async createProperty(
    orgId: string,
    dto: CreatePropertyDto,
  ): Promise<Property> {
    const id = `prop-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const status = dto.status ?? 'active';

    const created = await this.db.tenantTransaction(orgId, async (client) => {
      await this.quotas.lockQuotaSlot(client, orgId, 'properties');
      await this.quotas.assertCanCreate(orgId, 'properties', client);

      const res = await client.query<Property>(
        `INSERT INTO properties (id, organization_id, name, address_line1, city, state, pincode, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING
          id,
          organization_id AS "organizationId",
          name,
          address_line1 AS "addressLine1",
          city,
          state,
          pincode,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt";`,
        [
          id,
          orgId,
          dto.name,
          dto.addressLine1,
          dto.city,
          dto.state,
          dto.pincode,
          status,
        ],
      );

      return res.rows[0];
    });
    await this.funnel.recordMilestone(orgId, 'first_property_created', {
      metadata: { propertyId: created.id },
    });
    return created;
  }

  async updateProperty(
    orgId: string,
    id: string,
    dto: UpdatePropertyDto,
  ): Promise<Property> {
    await this.getPropertyById(orgId, id);

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(dto.name);
    }
    if (dto.addressLine1 !== undefined) {
      fields.push(`address_line1 = $${idx++}`);
      values.push(dto.addressLine1);
    }
    if (dto.city !== undefined) {
      fields.push(`city = $${idx++}`);
      values.push(dto.city);
    }
    if (dto.state !== undefined) {
      fields.push(`state = $${idx++}`);
      values.push(dto.state);
    }
    if (dto.pincode !== undefined) {
      fields.push(`pincode = $${idx++}`);
      values.push(dto.pincode);
    }
    if (dto.status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(dto.status);
    }

    if (fields.length === 0) {
      return this.getPropertyById(orgId, id);
    }

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(orgId, id);

    const res = await this.db.tenantQuery<Property>(
      orgId,
      `UPDATE properties
       SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND id = $${idx++}
       RETURNING
        id,
        organization_id AS "organizationId",
        name,
        address_line1 AS "addressLine1",
        city,
        state,
        pincode,
        status,
        created_at AS "createdAt",
        updated_at AS "updatedAt";`,
      values,
    );

    return res.rows[0];
  }

  async deleteProperty(orgId: string, id: string): Promise<void> {
    await this.getPropertyById(orgId, id);

    await this.db.tenantQuery(
      orgId,
      `UPDATE properties
       SET status = 'inactive', updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, id],
    );
  }
}
