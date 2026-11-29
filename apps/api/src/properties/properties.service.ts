import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { Property } from '../common/types.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';

@Injectable()
export class PropertiesService {
  constructor(private readonly db: DatabaseService) {}

  async getAllProperties(orgId: string): Promise<Property[]> {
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
        COUNT(DISTINCT s.id)::int AS "spaceCount"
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

  async getPropertyById(orgId: string, id: string): Promise<Property> {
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
        COUNT(DISTINCT s.id)::int AS "spaceCount"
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

  async createProperty(orgId: string, dto: CreatePropertyDto): Promise<Property> {
    const id = `prop-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const status = dto.status ?? 'active';

    const res = await this.db.tenantQuery<Property>(
      orgId,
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
      [id, orgId, dto.name, dto.addressLine1, dto.city, dto.state, dto.pincode, status],
    );

    return res.rows[0];
  }

  async updateProperty(orgId: string, id: string, dto: UpdatePropertyDto): Promise<Property> {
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
