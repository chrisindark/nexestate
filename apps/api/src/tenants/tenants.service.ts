import crypto from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import {
  maskIdProofValue,
  normalizeIdValue,
  PiiCryptoService,
} from '../common/crypto/pii-crypto.service.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { executePaginatedQuery } from '../common/pagination.util.js';
import type {
  PaginatedResult,
  Tenant,
  TenantStatus,
  TenantType,
} from '../common/types.js';
import { CreateTenantDto } from './dto/create-tenant.dto.js';
import { UpdateTenantDto } from './dto/update-tenant.dto.js';

@Injectable()
export class TenantsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly funnel: FunnelService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly piiCrypto?: PiiCryptoService,
    @Optional() private readonly audit?: AuditService,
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
        namespace: CACHE_NAMESPACES.TENANTS,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  private buildTenantsWhere(
    orgId: string,
    filters?: {
      status?: TenantStatus | 'all';
      tenantType?: TenantType;
      search?: string;
      allowedPropertyIds?: string[];
    },
  ): { whereSql: string; params: unknown[] } {
    const where: string[] = ['t.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.status && filters.status !== 'all') {
      where.push(`t.status = $${idx++}`);
      params.push(filters.status);
    } else if (!filters?.status) {
      where.push(`t.status != 'inactive'`);
    }

    if (filters?.tenantType) {
      where.push(`t.tenant_type = $${idx++}`);
      params.push(filters.tenantType);
    }

    if (filters?.search?.trim()) {
      const trimmed = filters.search.trim();
      const q = `%${trimmed}%`;
      const norm = normalizeIdValue(trimmed);
      const orClauses = [
        `t.name ILIKE $${idx}`,
        `COALESCE(t.phone, '') ILIKE $${idx}`,
        `COALESCE(t.email, '') ILIKE $${idx}`,
        `COALESCE(t.contact_person, '') ILIKE $${idx}`,
      ];
      params.push(q);
      idx += 1;
      if (this.piiCrypto && norm.length >= 6) {
        orClauses.push(`t.id_proof_hash = $${idx}`);
        params.push(this.piiCrypto.hashForLookup(norm));
        idx += 1;
      }
      if (norm.length === 4 && /\d/.test(norm)) {
        orClauses.push(`t.id_proof_last4 = $${idx}`);
        params.push(norm);
        idx += 1;
      }
      where.push(`(${orClauses.join(' OR ')})`);
    }

    if (filters?.allowedPropertyIds) {
      where.push(`EXISTS (
        SELECT 1
        FROM leases scoped_lease
        JOIN lease_spaces lss
          ON lss.lease_id = scoped_lease.id AND lss.organization_id = scoped_lease.organization_id
        JOIN spaces sp ON sp.id = lss.space_id
        JOIN floors fl ON fl.id = sp.floor_id
        JOIN buildings bl ON bl.id = fl.building_id
        WHERE scoped_lease.tenant_id = t.id
          AND scoped_lease.organization_id = t.organization_id
          AND bl.property_id = ANY($${idx}::text[])
      )`);
      params.push(filters.allowedPropertyIds);
      idx += 1;
    }

    return { whereSql: where.join(' AND '), params };
  }

  private mapTenantRow(row: Record<string, unknown>): Tenant {
    const rawMasked = (row.idProofMasked as string | null) ?? null;
    const legacyRaw = (row.idProofNumber as string | null) ?? null;
    const idProofType = (row.idProofType as string | null) ?? null;
    const idProofMasked =
      rawMasked ??
      (legacyRaw ? maskIdProofValue(legacyRaw, idProofType) : null);
    const idProofLast4 =
      (row.idProofLast4 as string | null) ??
      (legacyRaw ? normalizeIdValue(legacyRaw).slice(-4) || null : null);
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      tenantType: row.tenantType as Tenant['tenantType'],
      name: String(row.name),
      contactPerson: (row.contactPerson as string | null) ?? null,
      phone: (row.phone as string | null) ?? null,
      alternatePhone: (row.alternatePhone as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      idProofType,
      // Never return plaintext government ID numbers in list/detail responses.
      idProofNumber: idProofMasked,
      idProofMasked,
      idProofLast4,
      hasIdProof: Boolean(idProofMasked || row.hasEncryptedId),
      permanentAddress: (row.permanentAddress as string | null) ?? null,
      emergencyContactName: (row.emergencyContactName as string | null) ?? null,
      emergencyContactPhone:
        (row.emergencyContactPhone as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      taxId: (row.taxId as string | null) ?? null,
      taxStateName: (row.taxStateName as string | null) ?? null,
      status: row.status as TenantStatus,
      activeLeaseCount: Number(row.activeLeaseCount ?? 0),
      outstandingPaise: Number(row.outstandingPaise ?? 0),
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  async getAllTenants(
    orgId: string,
    filters?: {
      status?: TenantStatus | 'all';
      tenantType?: TenantType;
      search?: string;
      allowedPropertyIds?: string[];
    },
  ): Promise<Tenant[]> {
    const key = hashCacheKey({
      status: filters?.status ?? null,
      tenantType: filters?.tenantType ?? null,
      search: filters?.search?.trim() || null,
      allowedPropertyIds:
        filters?.allowedPropertyIds === undefined
          ? 'all'
          : [...new Set(filters.allowedPropertyIds)].sort(),
    });
    return this.cached(orgId, `list:${key}`, () =>
      this.loadAllTenants(orgId, filters),
    );
  }

  private async loadAllTenants(
    orgId: string,
    filters?: {
      status?: TenantStatus | 'all';
      tenantType?: TenantType;
      search?: string;
      allowedPropertyIds?: string[];
    },
  ): Promise<Tenant[]> {
    const { whereSql, params } = this.buildTenantsWhere(orgId, filters);

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        t.id,
        t.organization_id AS "organizationId",
        t.tenant_type AS "tenantType",
        t.name,
        t.contact_person AS "contactPerson",
        t.phone,
        t.alternate_phone AS "alternatePhone",
        t.email,
        t.id_proof_type AS "idProofType",
        t.id_proof_masked AS "idProofMasked",
        t.id_proof_last4 AS "idProofLast4",
        (t.id_proof_encrypted IS NOT NULL OR t.id_proof_number IS NOT NULL) AS "hasEncryptedId",
        t.id_proof_number AS "idProofNumber",
        t.permanent_address AS "permanentAddress",
        t.emergency_contact_name AS "emergencyContactName",
        t.emergency_contact_phone AS "emergencyContactPhone",
        t.notes,
        t.tax_id AS "taxId",
        t.tax_state_name AS "taxStateName",
        t.status,
        t.created_at AS "createdAt",
        t.updated_at AS "updatedAt",
        COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'active')::int AS "activeLeaseCount",
        COALESCE((
          SELECT SUM(GREATEST(0, rc.net_amount_paise - rc.paid_amount_paise))
          FROM rent_charges rc
          WHERE rc.organization_id = t.organization_id
            AND rc.tenant_id = t.id
            AND rc.status IN ('pending', 'partially_paid')
        ), 0)::bigint AS "outstandingPaise"
      FROM tenants t
      LEFT JOIN leases l
        ON l.tenant_id = t.id AND l.organization_id = t.organization_id
      WHERE ${whereSql}
      GROUP BY t.id
      ORDER BY t.created_at DESC;`,
      params,
    );

    return res.rows.map((r) => this.mapTenantRow(r));
  }

  async getTenantsPaginated(
    orgId: string,
    filters: {
      status?: TenantStatus | 'all';
      tenantType?: TenantType;
      search?: string;
      allowedPropertyIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<Tenant>> {
    const key = hashCacheKey({
      status: filters.status ?? null,
      tenantType: filters.tenantType ?? null,
      search: filters.search?.trim() || null,
      allowedPropertyIds:
        filters.allowedPropertyIds === undefined
          ? 'all'
          : [...new Set(filters.allowedPropertyIds)].sort(),
      page: filters.page,
      limit: filters.limit,
    });
    return this.cached(orgId, `page:${key}`, () =>
      this.loadTenantsPaginated(orgId, filters),
    );
  }

  private async loadTenantsPaginated(
    orgId: string,
    filters: {
      status?: TenantStatus | 'all';
      tenantType?: TenantType;
      search?: string;
      allowedPropertyIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<Tenant>> {
    const { whereSql, params } = this.buildTenantsWhere(orgId, filters);
    return executePaginatedQuery<Record<string, unknown>, Tenant>({
      db: this.db,
      orgId,
      page: filters.page,
      limit: filters.limit,
      params,
      allowedScopeIds: filters.allowedPropertyIds,
      countSql: `SELECT COUNT(*)::int AS total
       FROM tenants t
       WHERE ${whereSql};`,
      buildItemsSql: (limitParam, offsetParam) => `SELECT
        t.id,
        t.organization_id AS "organizationId",
        t.tenant_type AS "tenantType",
        t.name,
        t.contact_person AS "contactPerson",
        t.phone,
        t.alternate_phone AS "alternatePhone",
        t.email,
        t.id_proof_type AS "idProofType",
        t.id_proof_masked AS "idProofMasked",
        t.id_proof_last4 AS "idProofLast4",
        (t.id_proof_encrypted IS NOT NULL OR t.id_proof_number IS NOT NULL) AS "hasEncryptedId",
        t.id_proof_number AS "idProofNumber",
        t.permanent_address AS "permanentAddress",
        t.emergency_contact_name AS "emergencyContactName",
        t.emergency_contact_phone AS "emergencyContactPhone",
        t.notes,
        t.tax_id AS "taxId",
        t.tax_state_name AS "taxStateName",
        t.status,
        t.created_at AS "createdAt",
        t.updated_at AS "updatedAt",
        COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'active')::int AS "activeLeaseCount",
        COALESCE((
          SELECT SUM(GREATEST(0, rc.net_amount_paise - rc.paid_amount_paise))
          FROM rent_charges rc
          WHERE rc.organization_id = t.organization_id
            AND rc.tenant_id = t.id
            AND rc.status IN ('pending', 'partially_paid')
        ), 0)::bigint AS "outstandingPaise"
      FROM tenants t
      LEFT JOIN leases l
        ON l.tenant_id = t.id AND l.organization_id = t.organization_id
      WHERE ${whereSql}
      GROUP BY t.id
      ORDER BY t.created_at DESC
      LIMIT ${limitParam} OFFSET ${offsetParam};`,
      mapRow: (r) => this.mapTenantRow(r),
    });
  }

  /** Properties a tenant is linked to through its leases (used for scoped access). */
  async getPropertyIdsForTenant(
    orgId: string,
    tenantId: string,
  ): Promise<string[]> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT DISTINCT b.property_id
       FROM leases l
       JOIN lease_spaces ls
         ON ls.lease_id = l.id AND ls.organization_id = l.organization_id
       JOIN spaces sp ON sp.id = ls.space_id
       JOIN floors fl ON fl.id = sp.floor_id
       JOIN buildings b ON b.id = fl.building_id
       WHERE l.organization_id = $1 AND l.tenant_id = $2;`,
      [orgId, tenantId],
    );
    return res.rows.map((r) => r.property_id);
  }

  async getTenantById(orgId: string, id: string): Promise<Tenant> {
    return this.cached(orgId, `by-id:${id}`, () =>
      this.loadTenantById(orgId, id),
    );
  }

  private async loadTenantById(orgId: string, id: string): Promise<Tenant> {
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        t.id,
        t.organization_id AS "organizationId",
        t.tenant_type AS "tenantType",
        t.name,
        t.contact_person AS "contactPerson",
        t.phone,
        t.alternate_phone AS "alternatePhone",
        t.email,
        t.id_proof_type AS "idProofType",
        t.id_proof_masked AS "idProofMasked",
        t.id_proof_last4 AS "idProofLast4",
        (t.id_proof_encrypted IS NOT NULL OR t.id_proof_number IS NOT NULL) AS "hasEncryptedId",
        t.id_proof_number AS "idProofNumber",
        t.permanent_address AS "permanentAddress",
        t.emergency_contact_name AS "emergencyContactName",
        t.emergency_contact_phone AS "emergencyContactPhone",
        t.notes,
        t.tax_id AS "taxId",
        t.tax_state_name AS "taxStateName",
        t.status,
        t.created_at AS "createdAt",
        t.updated_at AS "updatedAt",
        COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'active')::int AS "activeLeaseCount",
        COALESCE((
          SELECT SUM(GREATEST(0, rc.net_amount_paise - rc.paid_amount_paise))
          FROM rent_charges rc
          WHERE rc.organization_id = t.organization_id
            AND rc.tenant_id = t.id
            AND rc.status IN ('pending', 'partially_paid')
        ), 0)::bigint AS "outstandingPaise"
      FROM tenants t
      LEFT JOIN leases l
        ON l.tenant_id = t.id AND l.organization_id = t.organization_id
      WHERE t.organization_id = $1 AND t.id = $2
      GROUP BY t.id;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Tenant with ID '${id}' not found`);
    }
    return this.mapTenantRow(res.rows[0]);
  }

  async createTenant(orgId: string, dto: CreateTenantDto): Promise<Tenant> {
    const id = `ten-${crypto.randomUUID().slice(0, 12)}`;
    const status = dto.status ?? 'active';
    const rawId = dto.idProofNumber?.trim() || null;
    const idProofType = dto.idProofType?.trim() || null;
    const enc =
      rawId && this.piiCrypto
        ? this.piiCrypto.encryptId(rawId, idProofType)
        : null;

    await this.db.tenantQuery(
      orgId,
      `INSERT INTO tenants (
         id, organization_id, tenant_type, name, contact_person, phone, alternate_phone,
         email, id_proof_type, id_proof_number,
         id_proof_encrypted, id_proof_masked, id_proof_hash, id_proof_last4, id_key_version,
         permanent_address,
         emergency_contact_name, emergency_contact_phone, notes, tax_id, tax_state_name, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22);`,
      [
        id,
        orgId,
        dto.tenantType,
        dto.name.trim(),
        dto.contactPerson?.trim() || null,
        dto.phone?.trim() || null,
        dto.alternatePhone?.trim() || null,
        dto.email?.trim() || null,
        idProofType,
        enc ? null : rawId,
        enc?.encrypted ?? null,
        enc?.masked ?? (rawId ? maskIdProofValue(rawId, idProofType) : null),
        enc?.hash ?? null,
        enc?.last4 ?? (rawId ? normalizeIdValue(rawId).slice(-4) : null),
        enc?.keyVersion ?? 1,
        dto.permanentAddress?.trim() || null,
        dto.emergencyContactName?.trim() || null,
        dto.emergencyContactPhone?.trim() || null,
        dto.notes?.trim() || null,
        dto.taxId?.trim().toUpperCase() || null,
        dto.taxStateName?.trim() || null,
        status,
      ],
    );

    await this.funnel.recordMilestone(orgId, 'first_tenant_or_lease_created', {
      metadata: { tenantId: id },
    });

    return this.getTenantById(orgId, id);
  }

  async revealTenantId(
    orgId: string,
    id: string,
    reason: string,
    user?: AuthenticatedUser,
  ): Promise<{
    idProofType: string | null;
    idProofNumber: string | null;
    idProofMasked: string | null;
    revealedAt: string;
  }> {
    const res = await this.db.tenantQuery<{
      id_proof_type: string | null;
      id_proof_encrypted: string | null;
      id_proof_masked: string | null;
      id_proof_last4: string | null;
      id_proof_number: string | null;
    }>(
      orgId,
      `SELECT id_proof_type, id_proof_encrypted, id_proof_masked, id_proof_last4, id_proof_number
       FROM tenants
       WHERE organization_id = $1 AND id = $2
       LIMIT 1;`,
      [orgId, id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`Tenant with ID '${id}' not found`);
    }
    const plaintext = row.id_proof_encrypted
      ? this.piiCrypto
        ? this.piiCrypto.decryptId(row.id_proof_encrypted)
        : null
      : (row.id_proof_number ?? null);

    if (this.audit) {
      await this.audit.record({
        category: 'document',
        action: 'pii.id_revealed',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'tenant',
        resourceId: id,
        metadata: {
          reason: reason.trim(),
          idProofType: row.id_proof_type,
          last4: row.id_proof_last4,
        },
      });
    }

    return {
      idProofType: row.id_proof_type,
      idProofNumber: plaintext,
      idProofMasked:
        row.id_proof_masked ??
        (plaintext ? maskIdProofValue(plaintext, row.id_proof_type) : null),
      revealedAt: new Date().toISOString(),
    };
  }

  async updateTenant(
    orgId: string,
    id: string,
    dto: UpdateTenantDto,
  ): Promise<Tenant> {
    const existing = await this.getTenantById(orgId, id);

    if (dto.status === 'inactive' && (existing.activeLeaseCount ?? 0) > 0) {
      throw new ConflictException(
        'Cannot deactivate a tenant who still has active leases. Terminate or expire leases first.',
      );
    }

    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    const pushField = (col: string, val: unknown) => {
      fields.push(`${col} = $${idx++}`);
      values.push(val);
    };

    if (dto.tenantType !== undefined) pushField('tenant_type', dto.tenantType);
    if (dto.name !== undefined) pushField('name', dto.name.trim());
    if (dto.contactPerson !== undefined)
      pushField('contact_person', dto.contactPerson?.trim() || null);
    if (dto.phone !== undefined) pushField('phone', dto.phone?.trim() || null);
    if (dto.alternatePhone !== undefined)
      pushField('alternate_phone', dto.alternatePhone?.trim() || null);
    if (dto.email !== undefined) pushField('email', dto.email?.trim() || null);
    if (dto.idProofType !== undefined)
      pushField('id_proof_type', dto.idProofType?.trim() || null);
    if (dto.idProofNumber !== undefined) {
      const rawId = dto.idProofNumber?.trim() || null;
      const effectiveType =
        dto.idProofType !== undefined
          ? dto.idProofType?.trim() || null
          : (existing.idProofType ?? null);
      if (!rawId) {
        pushField('id_proof_number', null);
        pushField('id_proof_encrypted', null);
        pushField('id_proof_masked', null);
        pushField('id_proof_hash', null);
        pushField('id_proof_last4', null);
      } else if (this.piiCrypto) {
        const enc = this.piiCrypto.encryptId(rawId, effectiveType);
        pushField('id_proof_number', null);
        pushField('id_proof_encrypted', enc.encrypted);
        pushField('id_proof_masked', enc.masked);
        pushField('id_proof_hash', enc.hash);
        pushField('id_proof_last4', enc.last4);
        pushField('id_key_version', enc.keyVersion);
      } else {
        pushField('id_proof_number', rawId);
        pushField('id_proof_masked', maskIdProofValue(rawId, effectiveType));
        pushField('id_proof_last4', normalizeIdValue(rawId).slice(-4));
      }
    }
    if (dto.permanentAddress !== undefined)
      pushField('permanent_address', dto.permanentAddress?.trim() || null);
    if (dto.emergencyContactName !== undefined)
      pushField(
        'emergency_contact_name',
        dto.emergencyContactName?.trim() || null,
      );
    if (dto.emergencyContactPhone !== undefined)
      pushField(
        'emergency_contact_phone',
        dto.emergencyContactPhone?.trim() || null,
      );
    if (dto.notes !== undefined) pushField('notes', dto.notes?.trim() || null);
    if (dto.taxId !== undefined)
      pushField('tax_id', dto.taxId?.trim().toUpperCase() || null);
    if (dto.taxStateName !== undefined)
      pushField('tax_state_name', dto.taxStateName?.trim() || null);
    if (dto.status !== undefined) pushField('status', dto.status);

    if (fields.length === 0) {
      return existing;
    }

    fields.push('updated_at = CURRENT_TIMESTAMP');
    values.push(orgId, id);

    await this.db.tenantQuery(
      orgId,
      `UPDATE tenants
       SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND id = $${idx++};`,
      values,
    );

    return this.getTenantById(orgId, id);
  }

  async deleteTenant(orgId: string, id: string): Promise<void> {
    const existing = await this.getTenantById(orgId, id);
    if ((existing.activeLeaseCount ?? 0) > 0) {
      throw new ConflictException(
        'Cannot deactivate a tenant with active leases. Terminate active leases first.',
      );
    }

    await this.db.tenantQuery(
      orgId,
      `UPDATE tenants
       SET status = 'inactive', updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, id],
    );
  }
}
