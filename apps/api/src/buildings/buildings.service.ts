import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { CacheService } from '../cache/cache.service.js';
import { DatabaseService } from '../database/database.service.js';
import { Building } from '../common/types.js';
import { CreateBuildingDto } from './dto/create-building.dto.js';
import { UpdateBuildingDto } from './dto/update-building.dto.js';

@Injectable()
export class BuildingsService {
  constructor(
    private readonly db: DatabaseService,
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
        namespace: CACHE_NAMESPACES.BUILDINGS,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  async getBuildingsByProperty(
    orgId: string,
    propertyId: string,
  ): Promise<Building[]> {
    return this.cached(orgId, `by-property:${propertyId}`, () =>
      this.loadBuildingsByProperty(orgId, propertyId),
    );
  }

  private async loadBuildingsByProperty(
    orgId: string,
    propertyId: string,
  ): Promise<Building[]> {
    const res = await this.db.tenantQuery<Building>(
      orgId,
      `SELECT
        b.id,
        b.organization_id AS "organizationId",
        b.property_id AS "propertyId",
        b.name,
        b.status,
        b.created_at AS "createdAt",
        b.updated_at AS "updatedAt",
        COUNT(DISTINCT f.id)::int AS "floorCount",
        COUNT(DISTINCT s.id)::int AS "spaceCount"
      FROM buildings b
      LEFT JOIN floors f ON f.building_id = b.id
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE b.organization_id = $1 AND b.property_id = $2 AND b.status != 'inactive'
      GROUP BY b.id
      ORDER BY b.created_at DESC;`,
      [orgId, propertyId],
    );
    return res.rows;
  }

  async getBuildingById(orgId: string, id: string): Promise<Building> {
    return this.cached(orgId, `by-id:${id}`, () =>
      this.loadBuildingById(orgId, id),
    );
  }

  private async loadBuildingById(orgId: string, id: string): Promise<Building> {
    const res = await this.db.tenantQuery<Building>(
      orgId,
      `SELECT
        b.id,
        b.organization_id AS "organizationId",
        b.property_id AS "propertyId",
        b.name,
        b.status,
        b.created_at AS "createdAt",
        b.updated_at AS "updatedAt",
        COUNT(DISTINCT f.id)::int AS "floorCount",
        COUNT(DISTINCT s.id)::int AS "spaceCount"
      FROM buildings b
      LEFT JOIN floors f ON f.building_id = b.id
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE b.organization_id = $1 AND b.id = $2 AND b.status != 'inactive'
      GROUP BY b.id;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Building with ID '${id}' not found`);
    }
    return res.rows[0];
  }

  async createBuilding(
    orgId: string,
    propertyId: string,
    dto: CreateBuildingDto,
  ): Promise<Building> {
    // Verify parent property exists and belongs to this organization
    const propCheck = await this.db.tenantQuery(
      orgId,
      `SELECT id FROM properties WHERE organization_id = $1 AND id = $2 AND status != 'inactive';`,
      [orgId, propertyId],
    );
    if (propCheck.rows.length === 0) {
      throw new NotFoundException(`Property with ID '${propertyId}' not found`);
    }

    const id = `bld-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const status = dto.status ?? 'active';

    const res = await this.db.tenantQuery<Building>(
      orgId,
      `INSERT INTO buildings (id, organization_id, property_id, name, status)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING
        id,
        organization_id AS "organizationId",
        property_id AS "propertyId",
        name,
        status,
        created_at AS "createdAt",
        updated_at AS "updatedAt";`,
      [id, orgId, propertyId, dto.name, status],
    );

    return res.rows[0];
  }

  async updateBuilding(
    orgId: string,
    id: string,
    dto: UpdateBuildingDto,
  ): Promise<Building> {
    await this.getBuildingById(orgId, id);

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(dto.name);
    }
    if (dto.status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(dto.status);
    }

    if (fields.length === 0) {
      return this.getBuildingById(orgId, id);
    }

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(orgId, id);

    const res = await this.db.tenantQuery<Building>(
      orgId,
      `UPDATE buildings
       SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND id = $${idx++}
       RETURNING
        id,
        organization_id AS "organizationId",
        property_id AS "propertyId",
        name,
        status,
        created_at AS "createdAt",
        updated_at AS "updatedAt";`,
      values,
    );

    return res.rows[0];
  }

  async deleteBuilding(orgId: string, id: string): Promise<void> {
    await this.getBuildingById(orgId, id);

    await this.db.tenantQuery(
      orgId,
      `UPDATE buildings
       SET status = 'inactive', updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, id],
    );
  }
}
