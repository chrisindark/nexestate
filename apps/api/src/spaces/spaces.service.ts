import {
  Injectable,
  NotFoundException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { DatabaseService } from '../database/database.service.js';
import { QuotasService } from '../quotas/quotas.service.js';
import { Space, SpaceType, SpaceStatus } from '../common/types.js';
import { CreateSpaceDto } from './dto/create-space.dto.js';
import { UpdateSpaceDto } from './dto/update-space.dto.js';

@Injectable()
export class SpacesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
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
        namespace: CACHE_NAMESPACES.SPACES,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  async getAllSpaces(
    orgId: string,
    filters?: {
      propertyId?: string;
      buildingId?: string;
      floorId?: string;
      spaceType?: SpaceType;
      status?: SpaceStatus;
    },
  ): Promise<Space[]> {
    const key = hashCacheKey({
      propertyId: filters?.propertyId ?? null,
      buildingId: filters?.buildingId ?? null,
      floorId: filters?.floorId ?? null,
      spaceType: filters?.spaceType ?? null,
      status: filters?.status ?? null,
    });
    return this.cached(orgId, `list:${key}`, () =>
      this.loadAllSpaces(orgId, filters),
    );
  }

  private async loadAllSpaces(
    orgId: string,
    filters?: {
      propertyId?: string;
      buildingId?: string;
      floorId?: string;
      spaceType?: SpaceType;
      status?: SpaceStatus;
    },
  ): Promise<Space[]> {
    const where: string[] = [
      's.organization_id = $1',
      "s.status != 'inactive'",
    ];
    const params: any[] = [orgId];
    let idx = 2;

    if (filters?.propertyId) {
      where.push(`b.property_id = $${idx++}`);
      params.push(filters.propertyId);
    }
    if (filters?.buildingId) {
      where.push(`f.building_id = $${idx++}`);
      params.push(filters.buildingId);
    }
    if (filters?.floorId) {
      where.push(`s.floor_id = $${idx++}`);
      params.push(filters.floorId);
    }
    if (filters?.spaceType) {
      where.push(`s.space_type = $${idx++}`);
      params.push(filters.spaceType);
    }
    if (filters?.status) {
      where.push(`s.status = $${idx++}`);
      params.push(filters.status);
    }

    const res = await this.db.tenantQuery<any>(
      orgId,
      `SELECT
        s.id,
        s.organization_id AS "organizationId",
        s.floor_id AS "floorId",
        s.identifier,
        s.display_name AS "displayName",
        s.space_type AS "spaceType",
        s.status,
        s.area_sqft AS "areaSqFt",
        s.notes,
        s.created_at AS "createdAt",
        s.updated_at AS "updatedAt",
        f.name AS "floorName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        ab.id AS "bizId",
        ab.name AS "bizName",
        ab.start_date AS "bizStartDate",
        ab.assignment_type AS "bizAssignmentType",
        al.id AS "leaseId",
        al.lease_number AS "leaseNumber",
        al.tenant_name AS "leaseTenantName",
        al.start_date AS "leaseStartDate",
        lrm.id AS "lodgeRoomId",
        COALESCE(lrm.room_name, lrm.room_number) AS "lodgeRoomLabel",
        drm.id AS "dormRoomId",
        COALESCE(drm.room_name, drm.room_number) AS "dormRoomLabel"
      FROM spaces s
      JOIN floors f ON f.id = s.floor_id
      JOIN buildings b ON b.id = f.building_id
      JOIN properties p ON p.id = b.property_id
      LEFT JOIN LATERAL (
        SELECT biz.id, biz.name, bsa.start_date, bsa.assignment_type
        FROM business_space_assignments bsa
        JOIN businesses biz ON biz.id = bsa.business_id AND biz.status != 'inactive'
        WHERE bsa.organization_id = s.organization_id
          AND bsa.space_id = s.id
          AND bsa.status = 'active'
        ORDER BY bsa.created_at DESC
        LIMIT 1
      ) ab ON TRUE
      LEFT JOIN LATERAL (
        SELECT l.id, l.lease_number, t.name AS tenant_name, l.start_date
        FROM lease_spaces ls
        JOIN leases l ON l.id = ls.lease_id
        JOIN tenants t ON t.id = l.tenant_id
        WHERE ls.organization_id = s.organization_id
          AND ls.space_id = s.id
          AND ls.status = 'active'
          AND l.status = 'active'
        ORDER BY l.created_at DESC
        LIMIT 1
      ) al ON TRUE
      LEFT JOIN lodge_rooms lrm
        ON lrm.organization_id = s.organization_id AND lrm.space_id = s.id
      LEFT JOIN dorm_rooms drm
        ON drm.organization_id = s.organization_id AND drm.space_id = s.id
      WHERE ${where.join(' AND ')}
      ORDER BY p.name ASC, b.name ASC, f.sort_order ASC, s.identifier ASC;`,
      params,
    );

    return res.rows.map((r) => ({
      id: r.id,
      organizationId: r.organizationId,
      floorId: r.floorId,
      identifier: r.identifier,
      displayName: r.displayName,
      spaceType: r.spaceType,
      status: r.status,
      areaSqFt: r.areaSqFt,
      notes: r.notes,
      floorName: r.floorName,
      buildingId: r.buildingId,
      buildingName: r.buildingName,
      propertyId: r.propertyId,
      propertyName: r.propertyName,
      assignedBusiness: r.bizId
        ? {
            id: r.bizId,
            name: r.bizName,
            startDate: r.bizStartDate,
            assignmentType: r.bizAssignmentType,
          }
        : null,
      activeLease: r.leaseId
        ? {
            id: r.leaseId,
            leaseNumber: r.leaseNumber,
            tenantName: r.leaseTenantName,
            startDate: r.leaseStartDate,
          }
        : null,
      accommodationLink: r.lodgeRoomId
        ? {
            kind: 'lodge_room',
            id: r.lodgeRoomId,
            label: r.lodgeRoomLabel || r.identifier,
          }
        : r.dormRoomId
          ? {
              kind: 'dorm_room',
              id: r.dormRoomId,
              label: r.dormRoomLabel || r.identifier,
            }
          : null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  async getSpacesByFloor(orgId: string, floorId: string): Promise<Space[]> {
    return this.getAllSpaces(orgId, { floorId });
  }

  async getSpaceById(orgId: string, id: string): Promise<Space> {
    return this.cached(orgId, `by-id:${id}`, () =>
      this.loadSpaceById(orgId, id),
    );
  }

  private async loadSpaceById(orgId: string, id: string): Promise<Space> {
    const res = await this.db.tenantQuery<any>(
      orgId,
      `SELECT
        s.id,
        s.organization_id AS "organizationId",
        s.floor_id AS "floorId",
        s.identifier,
        s.display_name AS "displayName",
        s.space_type AS "spaceType",
        s.status,
        s.area_sqft AS "areaSqFt",
        s.notes,
        s.created_at AS "createdAt",
        s.updated_at AS "updatedAt",
        f.name AS "floorName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        ab.id AS "bizId",
        ab.name AS "bizName",
        ab.start_date AS "bizStartDate",
        ab.assignment_type AS "bizAssignmentType",
        al.id AS "leaseId",
        al.lease_number AS "leaseNumber",
        al.tenant_name AS "leaseTenantName",
        al.start_date AS "leaseStartDate",
        lrm.id AS "lodgeRoomId",
        COALESCE(lrm.room_name, lrm.room_number) AS "lodgeRoomLabel",
        drm.id AS "dormRoomId",
        COALESCE(drm.room_name, drm.room_number) AS "dormRoomLabel"
      FROM spaces s
      JOIN floors f ON f.id = s.floor_id
      JOIN buildings b ON b.id = f.building_id
      JOIN properties p ON p.id = b.property_id
      LEFT JOIN LATERAL (
        SELECT biz.id, biz.name, bsa.start_date, bsa.assignment_type
        FROM business_space_assignments bsa
        JOIN businesses biz ON biz.id = bsa.business_id AND biz.status != 'inactive'
        WHERE bsa.organization_id = s.organization_id
          AND bsa.space_id = s.id
          AND bsa.status = 'active'
        ORDER BY bsa.created_at DESC
        LIMIT 1
      ) ab ON TRUE
      LEFT JOIN LATERAL (
        SELECT l.id, l.lease_number, t.name AS tenant_name, l.start_date
        FROM lease_spaces ls
        JOIN leases l ON l.id = ls.lease_id
        JOIN tenants t ON t.id = l.tenant_id
        WHERE ls.organization_id = s.organization_id
          AND ls.space_id = s.id
          AND ls.status = 'active'
          AND l.status = 'active'
        ORDER BY l.created_at DESC
        LIMIT 1
      ) al ON TRUE
      LEFT JOIN lodge_rooms lrm
        ON lrm.organization_id = s.organization_id AND lrm.space_id = s.id
      LEFT JOIN dorm_rooms drm
        ON drm.organization_id = s.organization_id AND drm.space_id = s.id
      WHERE s.organization_id = $1 AND s.id = $2 AND s.status != 'inactive';`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Space with ID '${id}' not found`);
    }

    const r = res.rows[0];
    return {
      id: r.id,
      organizationId: r.organizationId,
      floorId: r.floorId,
      identifier: r.identifier,
      displayName: r.displayName,
      spaceType: r.spaceType,
      status: r.status,
      areaSqFt: r.areaSqFt,
      notes: r.notes,
      floorName: r.floorName,
      buildingId: r.buildingId,
      buildingName: r.buildingName,
      propertyId: r.propertyId,
      propertyName: r.propertyName,
      assignedBusiness: r.bizId
        ? {
            id: r.bizId,
            name: r.bizName,
            startDate: r.bizStartDate,
            assignmentType: r.bizAssignmentType,
          }
        : null,
      activeLease: r.leaseId
        ? {
            id: r.leaseId,
            leaseNumber: r.leaseNumber,
            tenantName: r.leaseTenantName,
            startDate: r.leaseStartDate,
          }
        : null,
      accommodationLink: r.lodgeRoomId
        ? {
            kind: 'lodge_room',
            id: r.lodgeRoomId,
            label: r.lodgeRoomLabel || r.identifier,
          }
        : r.dormRoomId
          ? {
              kind: 'dorm_room',
              id: r.dormRoomId,
              label: r.dormRoomLabel || r.identifier,
            }
          : null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  async createSpace(
    orgId: string,
    floorId: string,
    dto: CreateSpaceDto,
  ): Promise<Space> {
    const id = `spc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const status = dto.status ?? 'available';
    const areaSqFt = dto.areaSqFt ?? null;
    const notes = dto.notes ?? null;
    const spaceType = dto.spaceType;

    await this.db.tenantTransaction(orgId, async (client) => {
      // Verify parent floor exists and belongs to this organization
      const flrCheck = await client.query(
        `SELECT id FROM floors WHERE organization_id = $1 AND id = $2;`,
        [orgId, floorId],
      );
      if (flrCheck.rows.length === 0) {
        throw new NotFoundException(`Floor with ID '${floorId}' not found`);
      }

      // Check unique identifier within floor
      const dupCheck = await client.query(
        `SELECT id FROM spaces WHERE organization_id = $1 AND floor_id = $2 AND identifier = $3 AND status != 'inactive';`,
        [orgId, floorId, dto.identifier],
      );
      if (dupCheck.rows.length > 0) {
        throw new ConflictException(
          `Space with identifier '${dto.identifier}' already exists on this floor`,
        );
      }

      await this.quotas.lockQuotaSlot(client, orgId, 'spaces');
      await this.quotas.assertCanCreate(orgId, 'spaces', client);

      await client.query(
        `INSERT INTO spaces (id, organization_id, floor_id, identifier, display_name, space_type, status, area_sqft, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
        [
          id,
          orgId,
          floorId,
          dto.identifier,
          dto.displayName,
          spaceType,
          status,
          areaSqFt,
          notes,
        ],
      );
    });

    return this.getSpaceById(orgId, id);
  }

  async updateSpace(
    orgId: string,
    id: string,
    dto: UpdateSpaceDto,
  ): Promise<Space> {
    const existing = await this.getSpaceById(orgId, id);
    const nextSpaceType = dto.spaceType;

    if (existing.accommodationLink) {
      if (
        nextSpaceType !== undefined &&
        nextSpaceType !== 'accommodation' &&
        nextSpaceType !== 'lodge_room' &&
        nextSpaceType !== 'dorm_bed'
      ) {
        throw new ConflictException(
          `Cannot change space type while it is linked to ${existing.accommodationLink.kind === 'lodge_room' ? 'a lodge room' : 'a dormitory room'}. Unlink the room first.`,
        );
      }
      if (dto.status !== undefined && dto.status !== existing.status) {
        throw new ConflictException(
          `Cannot change space status while it is linked to ${existing.accommodationLink.kind === 'lodge_room' ? 'a lodge room' : 'a dormitory room'}. Update the room or unlink it first.`,
        );
      }
    }

    if (dto.identifier && dto.identifier !== existing.identifier) {
      const dupCheck = await this.db.tenantQuery(
        orgId,
        `SELECT id FROM spaces WHERE organization_id = $1 AND floor_id = $2 AND identifier = $3 AND id != $4 AND status != 'inactive';`,
        [orgId, existing.floorId, dto.identifier, id],
      );
      if (dupCheck.rows.length > 0) {
        throw new ConflictException(
          `Space with identifier '${dto.identifier}' already exists on this floor`,
        );
      }
    }

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (dto.identifier !== undefined) {
      fields.push(`identifier = $${idx++}`);
      values.push(dto.identifier);
    }
    if (dto.displayName !== undefined) {
      fields.push(`display_name = $${idx++}`);
      values.push(dto.displayName);
    }
    if (nextSpaceType !== undefined) {
      fields.push(`space_type = $${idx++}`);
      values.push(nextSpaceType);
    }
    if (dto.status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(dto.status);
    }
    if (dto.areaSqFt !== undefined) {
      fields.push(`area_sqft = $${idx++}`);
      values.push(dto.areaSqFt);
    }
    if (dto.notes !== undefined) {
      fields.push(`notes = $${idx++}`);
      values.push(dto.notes);
    }

    if (fields.length === 0) {
      return existing;
    }

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(orgId, id);

    await this.db.tenantQuery(
      orgId,
      `UPDATE spaces
       SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND id = $${idx++};`,
      values,
    );

    return this.getSpaceById(orgId, id);
  }

  async deleteSpace(orgId: string, id: string): Promise<void> {
    const space = await this.getSpaceById(orgId, id);

    if (space.accommodationLink) {
      throw new ConflictException(
        `Cannot delete space '${space.identifier}' because it is linked to ${space.accommodationLink.kind === 'lodge_room' ? 'a lodge room' : 'a dormitory room'}. Remove or unlink the room first.`,
      );
    }

    if (space.assignedBusiness) {
      throw new ConflictException(
        `Cannot delete space '${space.identifier}' because it is actively assigned to business '${space.assignedBusiness.name}'`,
      );
    }

    const activeLeaseCheck = await this.db.tenantQuery(
      orgId,
      `SELECT l.lease_number
       FROM lease_spaces ls
       JOIN leases l ON l.id = ls.lease_id
       WHERE ls.organization_id = $1 AND ls.space_id = $2 AND ls.status = 'active' AND l.status = 'active'
       LIMIT 1;`,
      [orgId, id],
    );
    if (activeLeaseCheck.rows.length > 0) {
      throw new ConflictException(
        `Cannot delete space '${space.identifier}' because it is allocated to active lease '${activeLeaseCheck.rows[0].lease_number}'`,
      );
    }

    await this.db.tenantQuery(
      orgId,
      `UPDATE spaces
       SET status = 'inactive', updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, id],
    );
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
