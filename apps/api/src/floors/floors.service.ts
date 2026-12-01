import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { Floor } from '../common/types.js';
import { CreateFloorDto } from './dto/create-floor.dto.js';
import { UpdateFloorDto } from './dto/update-floor.dto.js';

@Injectable()
export class FloorsService {
  constructor(private readonly db: DatabaseService) {}

  async getFloorsByBuilding(orgId: string, buildingId: string): Promise<Floor[]> {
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

  async createFloor(orgId: string, buildingId: string, dto: CreateFloorDto): Promise<Floor> {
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

  async updateFloor(orgId: string, id: string, dto: UpdateFloorDto): Promise<Floor> {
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
    await this.getFloorById(orgId, id);

    await this.db.tenantQuery(
      orgId,
      `DELETE FROM floors WHERE organization_id = $1 AND id = $2;`,
      [orgId, id],
    );
  }

  async getPropertyIdForBuilding(orgId: string, buildingId: string): Promise<string | null> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT property_id FROM buildings WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
      [orgId, buildingId],
    );
    return res.rows[0]?.property_id ?? null;
  }

  async getPropertyIdForFloor(orgId: string, floorId: string): Promise<string | null> {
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
