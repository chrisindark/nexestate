import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { CacheService } from '../cache/cache.service.js';
import { DatabaseService } from '../database/database.service.js';
import { Floor } from '../common/types.js';
import { CreateFloorDto } from './dto/create-floor.dto.js';
import { UpdateFloorDto } from './dto/update-floor.dto.js';

@Injectable()
export class FloorsService {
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
        namespace: CACHE_NAMESPACES.FLOORS,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  async getFloorsByBuilding(
    orgId: string,
    buildingId: string,
  ): Promise<Floor[]> {
    return this.cached(orgId, `by-building:${buildingId}`, () =>
      this.loadFloorsByBuilding(orgId, buildingId),
    );
  }

  private async loadFloorsByBuilding(
    orgId: string,
    buildingId: string,
  ): Promise<Floor[]> {
    const res = await this.db.tenantQuery<Floor>(
      orgId,
      `SELECT
        f.id,
        f.organization_id AS "organizationId",
        f.building_id AS "buildingId",
        f.floor_number AS "floorNumber",
        f.name,
        f.sort_order AS "sortOrder",
        f.created_at AS "createdAt",
        f.updated_at AS "updatedAt",
        COUNT(s.id)::int AS "spaceCount"
      FROM floors f
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE f.organization_id = $1 AND f.building_id = $2
      GROUP BY f.id
      ORDER BY f.sort_order ASC, f.floor_number ASC;`,
      [orgId, buildingId],
    );
    return res.rows;
  }

  async getFloorById(orgId: string, id: string): Promise<Floor> {
    return this.cached(orgId, `by-id:${id}`, () =>
      this.loadFloorById(orgId, id),
    );
  }

  private async loadFloorById(orgId: string, id: string): Promise<Floor> {
    const res = await this.db.tenantQuery<Floor>(
      orgId,
      `SELECT
        f.id,
        f.organization_id AS "organizationId",
        f.building_id AS "buildingId",
        f.floor_number AS "floorNumber",
        f.name,
        f.sort_order AS "sortOrder",
        f.created_at AS "createdAt",
        f.updated_at AS "updatedAt",
        COUNT(s.id)::int AS "spaceCount"
      FROM floors f
      LEFT JOIN spaces s ON s.floor_id = f.id AND s.status != 'inactive'
      WHERE f.organization_id = $1 AND f.id = $2
      GROUP BY f.id;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Floor with ID '${id}' not found`);
    }
    return res.rows[0];
  }

  async createFloor(
    orgId: string,
    buildingId: string,
    dto: CreateFloorDto,
  ): Promise<Floor> {
    // Verify parent building exists and belongs to this organization
    const bldCheck = await this.db.tenantQuery(
      orgId,
      `SELECT id FROM buildings WHERE organization_id = $1 AND id = $2 AND status != 'inactive';`,
      [orgId, buildingId],
    );
    if (bldCheck.rows.length === 0) {
      throw new NotFoundException(`Building with ID '${buildingId}' not found`);
    }

    const id = `flr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const sortOrder = dto.sortOrder ?? dto.floorNumber;

    const res = await this.db.tenantQuery<Floor>(
      orgId,
      `INSERT INTO floors (id, organization_id, building_id, floor_number, name, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING
        id,
        organization_id AS "organizationId",
        building_id AS "buildingId",
        floor_number AS "floorNumber",
        name,
        sort_order AS "sortOrder",
        created_at AS "createdAt",
        updated_at AS "updatedAt";`,
      [id, orgId, buildingId, dto.floorNumber, dto.name, sortOrder],
    );

    return res.rows[0];
  }

  async updateFloor(
    orgId: string,
    id: string,
    dto: UpdateFloorDto,
  ): Promise<Floor> {
    await this.getFloorById(orgId, id);

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (dto.floorNumber !== undefined) {
      fields.push(`floor_number = $${idx++}`);
      values.push(dto.floorNumber);
    }
    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(dto.name);
    }
    if (dto.sortOrder !== undefined) {
      fields.push(`sort_order = $${idx++}`);
      values.push(dto.sortOrder);
    }

    if (fields.length === 0) {
      return this.getFloorById(orgId, id);
    }

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(orgId, id);

    const res = await this.db.tenantQuery<Floor>(
      orgId,
      `UPDATE floors
       SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND id = $${idx++}
       RETURNING
        id,
        organization_id AS "organizationId",
        building_id AS "buildingId",
        floor_number AS "floorNumber",
        name,
        sort_order AS "sortOrder",
        created_at AS "createdAt",
        updated_at AS "updatedAt";`,
      values,
    );

    return res.rows[0];
  }

  async deleteFloor(orgId: string, id: string): Promise<void> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const floorRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name
         FROM floors
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      const floor = floorRes.rows[0];
      if (!floor) {
        throw new NotFoundException(`Floor with ID '${id}' not found`);
      }

      // Deleting a floor cascades to `spaces`. Refuse while any space is still
      // in use, and turn the RESTRICT foreign keys on historical lease/lodge/dorm
      // references into a clear conflict instead of a raw 500.
      const deps = await client.query<{
        hasActiveLeases: boolean;
        hasLeaseHistory: boolean;
        hasActiveAssignments: boolean;
        hasLodgeRooms: boolean;
        hasDormBeds: boolean;
        hasActiveSpaces: boolean;
      }>(
        `SELECT
           EXISTS (
             SELECT 1
             FROM lease_spaces ls
             JOIN leases l ON l.id = ls.lease_id
             JOIN spaces s ON s.id = ls.space_id
             WHERE ls.organization_id = $1 AND s.floor_id = $2
               AND ls.status = 'active' AND l.status = 'active'
           ) AS "hasActiveLeases",
           EXISTS (
             SELECT 1
             FROM lease_spaces ls
             JOIN spaces s ON s.id = ls.space_id
             WHERE ls.organization_id = $1 AND s.floor_id = $2
           ) AS "hasLeaseHistory",
           EXISTS (
             SELECT 1
             FROM business_space_assignments bsa
             JOIN spaces s ON s.id = bsa.space_id
             WHERE bsa.organization_id = $1 AND s.floor_id = $2
               AND bsa.status = 'active'
           ) AS "hasActiveAssignments",
           EXISTS (
             SELECT 1
             FROM lodge_rooms lr
             JOIN spaces s ON s.id = lr.space_id
             WHERE lr.organization_id = $1 AND s.floor_id = $2
           ) AS "hasLodgeRooms",
           EXISTS (
             SELECT 1
             FROM dorm_rooms dr
             JOIN spaces s ON s.id = dr.space_id
             WHERE dr.organization_id = $1 AND s.floor_id = $2
           ) AS "hasDormBeds",
           EXISTS (
             SELECT 1
             FROM spaces s
             WHERE s.organization_id = $1 AND s.floor_id = $2
               AND s.status <> 'inactive'
           ) AS "hasActiveSpaces";`,
        [orgId, id],
      );

      const dependencyRow = deps.rows[0];
      if (!dependencyRow) {
        throw new ConflictException(
          `Unable to verify whether floor '${floor.name}' can be deleted.`,
        );
      }
      const floorLabel = `floor '${floor.name}'`;
      if (dependencyRow.hasActiveLeases) {
        throw new ConflictException(
          `Cannot delete ${floorLabel}: its spaces are allocated to an active lease. End the lease first.`,
        );
      }
      if (dependencyRow.hasLeaseHistory) {
        throw new ConflictException(
          `Cannot delete ${floorLabel}: its spaces have lease records (including past leases) that must be preserved.`,
        );
      }
      if (dependencyRow.hasActiveAssignments) {
        throw new ConflictException(
          `Cannot delete ${floorLabel}: its spaces are assigned to a business. End the assignment first.`,
        );
      }
      if (dependencyRow.hasLodgeRooms) {
        throw new ConflictException(
          `Cannot delete ${floorLabel}: its spaces are used by lodge rooms. Remove those rooms first.`,
        );
      }
      if (dependencyRow.hasDormBeds) {
        throw new ConflictException(
          `Cannot delete ${floorLabel}: its spaces are used by dormitory rooms. Remove those rooms first.`,
        );
      }
      if (dependencyRow.hasActiveSpaces) {
        throw new ConflictException(
          `Cannot delete ${floorLabel}: it still has active spaces. Delete or deactivate them first.`,
        );
      }

      try {
        await client.query(
          `DELETE FROM floors WHERE organization_id = $1 AND id = $2;`,
          [orgId, id],
        );
      } catch (err: unknown) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: unknown }).code === '23503'
        ) {
          throw new ConflictException(
            `Cannot delete ${floorLabel}: one or more spaces are still referenced by historical records.`,
          );
        }
        throw err;
      }
    });
  }

  async getPropertyIdForBuilding(
    orgId: string,
    buildingId: string,
  ): Promise<string | null> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT property_id FROM buildings WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
      [orgId, buildingId],
    );
    return res.rows[0]?.property_id ?? null;
  }

  async getPropertyIdForFloor(
    orgId: string,
    floorId: string,
  ): Promise<string | null> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT b.property_id
       FROM floors f
       JOIN buildings b ON b.id = f.building_id
       WHERE f.organization_id = $1 AND f.id = $2
       LIMIT 1;`,
      [orgId, floorId],
    );
    return res.rows[0]?.property_id ?? null;
  }
}
