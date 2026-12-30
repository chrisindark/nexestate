import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import {
  assertOrgScope,
  hasScopeAccess,
  isModuleEnabledForUser,
  isOrganizationOwner,
} from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AppConfigService } from '../config/configuration.js';
import {
  DOCUMENT_ENTITY_TYPES,
  type AccessLevel,
  type DocumentCategory,
  type DocumentDownloadLink,
  type DocumentEntityType,
  type DocumentUploadIntent,
  type VaultDocument,
  type VaultDocumentStatus,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { QuotasService } from '../quotas/quotas.service.js';
import type {
  ConfirmDocumentUploadDto,
  CreateUploadIntentDto,
  ListDocumentsQueryDto,
} from './dto/documents.dto.js';
import { VAULT_MAX_FILE_BYTES } from './dto/documents.dto.js';

export const VAULT_BUCKET_NAME = 'org-vault';
const SIGNED_URL_EXPIRES_SECONDS = 3600;
const STORAGE_TIMEOUT_MS = 15_000;

interface DocumentRow {
  id: string;
  organization_id: string;
  entity_type: DocumentEntityType;
  entity_id: string | null;
  category: DocumentCategory;
  title: string;
  file_name: string;
  mime_type: string;
  byte_size: string | number;
  sha256: string | null;
  bucket_name: string;
  object_path: string;
  status: VaultDocumentStatus;
  uploaded_by: string;
  notes: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const DOCUMENT_COLUMNS = `
  id, organization_id, entity_type, entity_id, category,
  title, file_name, mime_type, byte_size, sha256,
  bucket_name, object_path, status, uploaded_by, notes,
  created_at, updated_at
`;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function sanitizeFileName(raw: string): string {
  const base = path.posix.basename(raw.trim().replace(/\\/g, '/'));
  const clean = base.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
  if (!clean || clean === '.' || clean === '..') {
    return 'document';
  }
  return clean;
}

function encodeStoragePath(objectPath: string): string {
  return objectPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function buildSupabaseAdminHeaders(secretKey: string): Record<string, string> {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/json',
  };
}

function mapDocument(row: DocumentRow): VaultDocument {
  return {
    id: row.id,
    organizationId: row.organization_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    category: row.category,
    title: row.title,
    fileName: row.file_name,
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size),
    sha256: row.sha256,
    status: row.status,
    uploadedBy: row.uploaded_by,
    notes: row.notes,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  private getStorageConfig(): { supabaseUrl: string; secretKey: string } {
    const auth = this.config.get('auth', { infer: true });
    if (!auth.supabaseUrl || !auth.secretKey) {
      throw new ServiceUnavailableException(
        'Document Vault storage is not configured (SUPABASE_URL and SUPABASE_SECRET_KEY required). See docs/document-vault-setup.md.',
      );
    }
    return {
      supabaseUrl: auth.supabaseUrl.replace(/\/+$/, ''),
      secretKey: auth.secretKey,
    };
  }

  private resolveAbsoluteStorageUrl(
    supabaseUrl: string,
    rawPath: string,
  ): string {
    if (rawPath.startsWith('http://') || rawPath.startsWith('https://')) {
      return rawPath;
    }
    const prefix = rawPath.startsWith('/storage/v1') ? '' : '/storage/v1';
    return `${supabaseUrl}${prefix}${rawPath.startsWith('/') ? '' : '/'}${rawPath}`;
  }

  private async signUploadUrl(objectPath: string): Promise<string> {
    const { supabaseUrl, secretKey } = this.getStorageConfig();
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/upload/sign/${VAULT_BUCKET_NAME}/${encodeStoragePath(objectPath)}`,
      {
        method: 'POST',
        headers: buildSupabaseAdminHeaders(secretKey),
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      this.logger.warn(
        `Storage sign upload failed for ${objectPath}: HTTP ${res.status} ${detail.slice(0, 200)}`,
      );
      throw new ServiceUnavailableException(
        `Document Vault storage bucket '${VAULT_BUCKET_NAME}' is unavailable (HTTP ${res.status}). Ensure the private bucket exists per docs/document-vault-setup.md.`,
      );
    }

    const body = (await res.json().catch(() => ({}))) as {
      url?: string;
      signedURL?: string;
      signedUrl?: string;
    };
    const signed = body.url ?? body.signedURL ?? body.signedUrl;
    if (!signed) {
      throw new ServiceUnavailableException(
        'Supabase Storage returned an empty signed upload URL.',
      );
    }
    return this.resolveAbsoluteStorageUrl(supabaseUrl, signed);
  }

  private async verifyStoredObject(
    objectPath: string,
  ): Promise<{ size: number; contentType: string | null }> {
    const { supabaseUrl, secretKey } = this.getStorageConfig();
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/info/${VAULT_BUCKET_NAME}/${encodeStoragePath(objectPath)}`,
      {
        method: 'GET',
        headers: buildSupabaseAdminHeaders(secretKey),
        signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      },
    );

    if (res.status === 404 || res.status === 400) {
      throw new BadRequestException(
        'Uploaded file was not found in vault storage. Please upload the file again before confirming.',
      );
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new ServiceUnavailableException(
        `Could not verify uploaded file metadata (HTTP ${res.status}): ${detail.slice(0, 200)}`,
      );
    }

    const info = (await res.json().catch(() => ({}))) as {
      size?: number | string;
      contentType?: string;
      content_type?: string;
      metadata?: {
        size?: number | string;
        mimetype?: string;
        mimeType?: string;
        contentType?: string;
      };
    };
    const rawSize = info.size ?? info.metadata?.size;
    const size = Number(rawSize);
    if (!Number.isFinite(size) || size <= 0) {
      throw new BadRequestException(
        'Uploaded file metadata is missing a valid byte size.',
      );
    }
    if (size > VAULT_MAX_FILE_BYTES) {
      throw new BadRequestException(
        `Uploaded file exceeds the ${Math.round(VAULT_MAX_FILE_BYTES / (1024 * 1024))} MB maximum file size.`,
      );
    }
    const contentType =
      info.metadata?.mimetype ??
      info.metadata?.mimeType ??
      info.metadata?.contentType ??
      info.content_type ??
      info.contentType ??
      null;
    return { size, contentType };
  }

  /**
   * Compute the SHA-256 of the stored object server-side. The
   * client-supplied digest from the confirm DTO is never trusted —
   * integrity must be anchored in the bytes actually in storage.
   */
  private async computeStoredObjectSha256(objectPath: string): Promise<string> {
    const { supabaseUrl, secretKey } = this.getStorageConfig();
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/${VAULT_BUCKET_NAME}/${encodeStoragePath(objectPath)}`,
      {
        method: 'GET',
        headers: {
          apikey: secretKey,
          Authorization: `Bearer ${secretKey}`,
        },
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!res.ok) {
      throw new ServiceUnavailableException(
        `Could not read uploaded file from vault storage to verify its integrity (HTTP ${res.status}).`,
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > VAULT_MAX_FILE_BYTES) {
      throw new BadRequestException(
        `Uploaded file exceeds the ${Math.round(VAULT_MAX_FILE_BYTES / (1024 * 1024))} MB maximum file size.`,
      );
    }
    return createHash('sha256').update(buf).digest('hex');
  }

  private async signDownloadUrl(objectPath: string): Promise<string | null> {
    const auth = this.config.get('auth', { infer: true });
    if (!auth.supabaseUrl || !auth.secretKey) {
      return null;
    }
    const supabaseUrl = auth.supabaseUrl.replace(/\/+$/, '');
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/sign/${VAULT_BUCKET_NAME}/${encodeStoragePath(objectPath)}`,
      {
        method: 'POST',
        headers: buildSupabaseAdminHeaders(auth.secretKey),
        body: JSON.stringify({ expiresIn: SIGNED_URL_EXPIRES_SECONDS }),
        signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      return null;
    }
    const body = (await res.json().catch(() => ({}))) as {
      signedURL?: string;
      signedUrl?: string;
    };
    const signed = body.signedURL ?? body.signedUrl;
    if (!signed) return null;
    return this.resolveAbsoluteStorageUrl(supabaseUrl, signed);
  }

  private async deleteStorageObject(objectPath: string): Promise<void> {
    const auth = this.config.get('auth', { infer: true });
    if (!auth.supabaseUrl || !auth.secretKey) return;
    const supabaseUrl = auth.supabaseUrl.replace(/\/+$/, '');
    await fetch(
      `${supabaseUrl}/storage/v1/object/${VAULT_BUCKET_NAME}/${encodeStoragePath(objectPath)}`,
      {
        method: 'DELETE',
        headers: buildSupabaseAdminHeaders(auth.secretKey),
        signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      },
    ).catch((err: unknown) => {
      this.logger.warn(
        `Failed to delete storage object ${objectPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  private isEntityTypePermitted(
    user: AuthenticatedUser | undefined,
    entityType: DocumentEntityType,
    level: AccessLevel,
    uploadedBy?: string,
  ): boolean {
    if (!user?.memberRole || isOrganizationOwner(user)) {
      return true;
    }
    switch (entityType) {
      case 'support_ticket':
        // Screenshots can contain sensitive screen/financial data: when a
        // concrete row is in hand (uploadedBy), only its uploader may
        // read/operate/manage it. Without a row (type-level gate for
        // listings/intents) any member passes here and row-level
        // filtering in listDocuments enforces ownership.
        if (uploadedBy) return uploadedBy === user.userId;
        return true;
      case 'tenant_kyc':
      case 'lease':
        return (
          isModuleEnabledForUser(user, 'tenancy') &&
          hasScopeAccess(user, 'tenancy', level)
        );
      case 'lodge_guest_id':
        return (
          isModuleEnabledForUser(user, 'lodge') &&
          hasScopeAccess(user, 'lodge', level)
        );
      case 'dorm_resident_id':
        return (
          isModuleEnabledForUser(user, 'dormitory') &&
          hasScopeAccess(user, 'dormitory', level)
        );
      case 'expense_receipt':
      case 'vendor_bill':
        return (
          (isModuleEnabledForUser(user, 'pos') &&
            hasScopeAccess(user, 'pos', level)) ||
          (isModuleEnabledForUser(user, 'finance') &&
            hasScopeAccess(user, 'finance', level))
        );
      case 'general':
        if (level === 'manage') {
          return Boolean(uploadedBy && uploadedBy === user.userId);
        }
        return true;
    }
  }

  private assertEntityAccess(
    user: AuthenticatedUser | undefined,
    entityType: DocumentEntityType,
    level: AccessLevel,
    uploadedBy?: string,
  ): void {
    if (!this.isEntityTypePermitted(user, entityType, level, uploadedBy)) {
      throw new ForbiddenException(
        `You do not have ${level} access to ${entityType} documents.`,
      );
    }
  }

  private async verifyTargetEntityInTx(
    client: pg.PoolClient,
    orgId: string,
    entityType: DocumentEntityType,
    entityId?: string,
  ): Promise<void> {
    if (!entityId) {
      if (entityType !== 'general') {
        throw new BadRequestException(
          `entityId is required for ${entityType} documents.`,
        );
      }
      return;
    }

    const sqlMap: Partial<Record<DocumentEntityType, string>> = {
      tenant_kyc:
        'SELECT id FROM public.tenants WHERE organization_id = $1 AND id = $2 LIMIT 1',
      lease:
        'SELECT id FROM public.leases WHERE organization_id = $1 AND id = $2 LIMIT 1',
      lodge_guest_id: `SELECT id FROM public.lodge_guests WHERE organization_id = $1 AND id = $2
         UNION ALL
         SELECT id FROM public.lodge_reservations WHERE organization_id = $1 AND id = $2
         LIMIT 1`,
      dorm_resident_id:
        'SELECT id FROM public.dorm_residents WHERE organization_id = $1 AND id = $2 LIMIT 1',
      expense_receipt:
        'SELECT id FROM public.shop_expenses WHERE organization_id = $1 AND id = $2 LIMIT 1',
      vendor_bill:
        'SELECT id FROM public.vendor_bills WHERE organization_id = $1 AND id = $2 LIMIT 1',
      support_ticket:
        'SELECT id FROM public.support_tickets WHERE organization_id = $1 AND id = $2 LIMIT 1',
    };

    const sql = sqlMap[entityType];
    if (!sql) return;
    const res = await client.query<{ id: string }>(sql, [orgId, entityId]);
    if (!res.rows[0]) {
      throw new NotFoundException(
        `Referenced ${entityType} record '${entityId}' not found.`,
      );
    }
  }

  private async getDormResidentScopeTargets(
    orgId: string,
    entityIds: string[],
    client?: pg.PoolClient,
  ): Promise<
    Map<
      string,
      Array<{ businessId?: string | null; propertyId?: string | null }>
    >
  > {
    const byEntity = new Map<
      string,
      Array<{ businessId?: string | null; propertyId?: string | null }>
    >();
    const ids = Array.from(new Set(entityIds.filter(Boolean)));
    if (ids.length === 0) return byEntity;

    const sql = `SELECT da.resident_id AS "residentId", da.id AS "allocationId",
            dr.business_id AS "businessId", b.property_id AS "propertyId"
       FROM public.dorm_allocations da
       JOIN public.dorm_beds db ON db.id = da.bed_id
       JOIN public.dorm_rooms dr ON dr.id = db.dorm_room_id
       LEFT JOIN public.spaces sp ON sp.id = dr.space_id
       LEFT JOIN public.floors f ON f.id = sp.floor_id
       LEFT JOIN public.buildings b ON b.id = f.building_id
       WHERE da.organization_id = $1
         AND (da.resident_id = ANY($2::text[]) OR da.id = ANY($2::text[]))`;
    const res = client
      ? await client.query<{
          residentId: string;
          allocationId: string;
          businessId: string | null;
          propertyId: string | null;
        }>(sql, [orgId, ids])
      : await this.db.tenantQuery<{
          residentId: string;
          allocationId: string;
          businessId: string | null;
          propertyId: string | null;
        }>(orgId, sql, [orgId, ids]);

    for (const row of res.rows) {
      const target = {
        businessId: row.businessId ?? null,
        propertyId: row.propertyId ?? null,
      };
      for (const key of [row.residentId, row.allocationId]) {
        const list = byEntity.get(key) ?? [];
        list.push(target);
        byEntity.set(key, list);
      }
    }
    return byEntity;
  }

  private canAccessDormResidentScope(
    user: AuthenticatedUser | undefined,
    level: AccessLevel,
    targets: Array<{ businessId?: string | null; propertyId?: string | null }>,
  ): boolean {
    if (!user?.memberRole || isOrganizationOwner(user)) return true;
    const linked = targets.filter((t) => t.businessId || t.propertyId);
    if (linked.length === 0) {
      try {
        assertOrgScope(user, 'dormitory', level);
        return true;
      } catch {
        return false;
      }
    }
    return linked.some((t) => hasScopeAccess(user, 'dormitory', level, t));
  }

  private async assertDocumentEntityScope(
    user: AuthenticatedUser | undefined,
    entityType: DocumentEntityType,
    entityId: string | null | undefined,
    level: AccessLevel,
    client?: pg.PoolClient,
  ): Promise<void> {
    if (entityType !== 'dorm_resident_id') return;
    if (!user?.memberRole || isOrganizationOwner(user)) return;
    if (!entityId) {
      throw new ForbiddenException(
        `You do not have ${level} access to this dormitory resident.`,
      );
    }
    const byEntity = await this.getDormResidentScopeTargets(
      user.organizationId,
      [entityId],
      client,
    );
    const targets = byEntity.get(entityId) ?? [];
    if (!this.canAccessDormResidentScope(user, level, targets)) {
      throw new ForbiddenException(
        `You do not have ${level} access to this dormitory resident.`,
      );
    }
  }

  async listDocuments(
    user: AuthenticatedUser,
    query?: ListDocumentsQueryDto,
  ): Promise<VaultDocument[]> {
    const orgId = user.organizationId;
    const allowedTypes = query?.entityType
      ? (() => {
          this.assertEntityAccess(user, query.entityType, 'read');
          return [query.entityType];
        })()
      : DOCUMENT_ENTITY_TYPES.filter((t) =>
          this.isEntityTypePermitted(user, t, 'read'),
        );

    if (allowedTypes.length === 0) return [];

    const params: unknown[] = [orgId, allowedTypes];
    const conditions: string[] = [
      'organization_id = $1',
      "status = 'active'",
      'entity_type = ANY($2::text[])',
    ];

    if (query?.entityId) {
      params.push(query.entityId);
      conditions.push(`entity_id = $${params.length}`);
    }
    if (query?.category) {
      params.push(query.category);
      conditions.push(`category = $${params.length}`);
    }

    const limit = query?.limit ?? 100;
    params.push(limit);

    const res = await this.db.tenantQuery<DocumentRow>(
      orgId,
      `SELECT ${DOCUMENT_COLUMNS}
       FROM public.documents
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT $${params.length}`,
      params,
    );
    const mapped = res.rows.map(mapDocument);
    // Support screenshots are private to their uploader within the org
    // (owners/platform admins bypass via the early return in
    // isEntityTypePermitted's caller-side checks above).
    if (user.memberRole && !isOrganizationOwner(user)) {
      let visible = mapped.filter(
        (doc) =>
          doc.entityType !== 'support_ticket' || doc.uploadedBy === user.userId,
      );
      const dormDocs = visible.filter(
        (doc) => doc.entityType === 'dorm_resident_id',
      );
      if (dormDocs.length > 0) {
        const entityIds = dormDocs
          .map((doc) => doc.entityId)
          .filter((id): id is string => Boolean(id));
        const targetsByEntity = await this.getDormResidentScopeTargets(
          orgId,
          entityIds,
        );
        const allowedDocIds = new Set<string>();
        for (const doc of dormDocs) {
          const targets = doc.entityId
            ? (targetsByEntity.get(doc.entityId) ?? [])
            : [];
          if (this.canAccessDormResidentScope(user, 'read', targets)) {
            allowedDocIds.add(doc.id);
          }
        }
        visible = visible.filter(
          (doc) =>
            doc.entityType !== 'dorm_resident_id' || allowedDocIds.has(doc.id),
        );
      }
      return visible;
    }
    return mapped;
  }

  async createUploadIntent(
    user: AuthenticatedUser,
    dto: CreateUploadIntentDto,
  ): Promise<DocumentUploadIntent> {
    this.assertEntityAccess(user, dto.entityType, 'operate');
    const orgId = user.organizationId;
    const docId = `doc-${randomUUID().replace(/-/g, '').slice(0, 28)}`;
    const safeName = sanitizeFileName(dto.fileName);
    const objectPath = `${orgId}/${docId}/${safeName}`;

    return this.db.tenantTransaction(orgId, async (client) => {
      await this.verifyTargetEntityInTx(
        client,
        orgId,
        dto.entityType,
        dto.entityId,
      );
      await this.assertDocumentEntityScope(
        user,
        dto.entityType,
        dto.entityId,
        'operate',
        client,
      );
      await this.quotas.lockQuotaSlot(client, orgId, 'storageMb');
      await this.quotas.assertCanStoreBytes(orgId, dto.byteSize, client);

      const uploadUrl = await this.signUploadUrl(objectPath);

      const insertRes = await client.query<DocumentRow>(
        `INSERT INTO public.documents (
           id, organization_id, entity_type, entity_id, category,
           title, file_name, mime_type, byte_size, bucket_name,
           object_path, status, uploaded_by, notes
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           $11, 'pending_upload', $12, $13
         )
         RETURNING ${DOCUMENT_COLUMNS}`,
        [
          docId,
          orgId,
          dto.entityType,
          dto.entityId ?? null,
          dto.category,
          dto.title.trim(),
          safeName,
          dto.mimeType,
          dto.byteSize,
          VAULT_BUCKET_NAME,
          objectPath,
          user.userId,
          dto.notes?.trim() || null,
        ],
      );

      return {
        document: mapDocument(insertRes.rows[0]),
        uploadUrl,
        expiresInSeconds: SIGNED_URL_EXPIRES_SECONDS,
      };
    });
  }

  async confirmUpload(
    user: AuthenticatedUser,
    documentId: string,
    // Accepted for client compatibility; the stored digest is always
    // computed server-side from the object bytes (see above).
    _dto?: ConfirmDocumentUploadDto,
  ): Promise<VaultDocument> {
    const orgId = user.organizationId;

    return this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS}
         FROM public.documents
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE`,
        [orgId, documentId],
      );
      const row = existingRes.rows[0];
      if (!row || row.status === 'deleted') {
        throw new NotFoundException(`Document '${documentId}' not found.`);
      }

      this.assertEntityAccess(
        user,
        row.entity_type,
        'operate',
        row.uploaded_by,
      );
      await this.assertDocumentEntityScope(
        user,
        row.entity_type,
        row.entity_id,
        'operate',
        client,
      );
      if (row.status === 'active') {
        return mapDocument(row);
      }

      const { size: actualBytes, contentType: actualContentType } =
        await this.verifyStoredObject(row.object_path);
      if (
        actualContentType &&
        actualContentType.toLowerCase() !== row.mime_type.toLowerCase()
      ) {
        throw new BadRequestException(
          `Uploaded file type (${actualContentType}) does not match the declared type (${row.mime_type}). Delete this document and upload it again.`,
        );
      }
      const reservedBytes = Number(row.byte_size);
      if (actualBytes > reservedBytes) {
        await this.quotas.lockQuotaSlot(client, orgId, 'storageMb');
        await this.quotas.assertCanStoreBytes(
          orgId,
          actualBytes - reservedBytes,
          client,
        );
      }

      const computedSha256 = await this.computeStoredObjectSha256(
        row.object_path,
      );

      const updatedRes = await client.query<DocumentRow>(
        `UPDATE public.documents
         SET status = 'active',
             byte_size = $3,
             sha256 = $4,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2
         RETURNING ${DOCUMENT_COLUMNS}`,
        [orgId, documentId, actualBytes, computedSha256],
      );
      const mapped = mapDocument(updatedRes.rows[0]);

      await this.audit.record({
        client,
        category: 'document',
        action: 'document.uploaded',
        organizationId: orgId,
        user,
        resourceType: 'document',
        resourceId: mapped.id,
        metadata: {
          entityType: mapped.entityType,
          entityId: mapped.entityId,
          category: mapped.category,
          fileName: mapped.fileName,
          byteSize: mapped.byteSize,
          mimeType: mapped.mimeType,
        },
      });

      return mapped;
    });
  }

  async getDownloadUrl(
    user: AuthenticatedUser,
    documentId: string,
  ): Promise<DocumentDownloadLink> {
    const orgId = user.organizationId;

    const doc = await this.db.tenantQuery<DocumentRow>(
      orgId,
      `SELECT ${DOCUMENT_COLUMNS}
       FROM public.documents
       WHERE organization_id = $1 AND id = $2 AND status = 'active'
       LIMIT 1`,
      [orgId, documentId],
    );
    const row = doc.rows[0];
    if (!row) {
      throw new NotFoundException(`Document '${documentId}' not found.`);
    }
    this.assertEntityAccess(user, row.entity_type, 'read', row.uploaded_by);
    await this.assertDocumentEntityScope(
      user,
      row.entity_type,
      row.entity_id,
      'read',
    );

    const signed = await this.signDownloadUrl(row.object_path);
    if (!signed) {
      throw new ServiceUnavailableException(
        `Could not generate signed download link for '${row.file_name}'. Ensure the '${VAULT_BUCKET_NAME}' bucket is configured.`,
      );
    }

    await this.audit.record({
      category: 'document',
      action: 'document.downloaded',
      organizationId: orgId,
      user,
      resourceType: 'document',
      resourceId: row.id,
      metadata: {
        entityType: row.entity_type,
        entityId: row.entity_id,
        fileName: row.file_name,
      },
    });

    return {
      documentId: row.id,
      fileName: row.file_name,
      mimeType: row.mime_type,
      downloadUrl: signed,
      expiresInSeconds: SIGNED_URL_EXPIRES_SECONDS,
    };
  }

  async deleteDocument(
    user: AuthenticatedUser,
    documentId: string,
  ): Promise<{ deleted: true; id: string }> {
    const orgId = user.organizationId;

    const objectPath = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const existingRes = await client.query<DocumentRow>(
          `SELECT ${DOCUMENT_COLUMNS}
         FROM public.documents
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE`,
          [orgId, documentId],
        );
        const row = existingRes.rows[0];
        if (!row || row.status === 'deleted') {
          throw new NotFoundException(`Document '${documentId}' not found.`);
        }

        this.assertEntityAccess(
          user,
          row.entity_type,
          'manage',
          row.uploaded_by,
        );
        await this.assertDocumentEntityScope(
          user,
          row.entity_type,
          row.entity_id,
          'manage',
          client,
        );

        await client.query(
          `UPDATE public.documents
         SET status = 'deleted',
             deleted_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2`,
          [orgId, documentId],
        );

        await this.audit.record({
          client,
          category: 'document',
          action: 'document.deleted',
          organizationId: orgId,
          user,
          resourceType: 'document',
          resourceId: row.id,
          metadata: {
            entityType: row.entity_type,
            entityId: row.entity_id,
            fileName: row.file_name,
            byteSize: Number(row.byte_size),
          },
        });

        return row.object_path;
      },
    );

    await this.deleteStorageObject(objectPath);
    return { deleted: true, id: documentId };
  }

  async listSupportScreenshotsForAdmin(
    ticketId: string,
  ): Promise<VaultDocument[]> {
    const res = await this.db.userContextQuery<DocumentRow>(
      { platformAdmin: true },
      `SELECT ${DOCUMENT_COLUMNS}
       FROM public.documents
       WHERE entity_type = 'support_ticket'
         AND entity_id = $1
         AND status = 'active'
       ORDER BY created_at DESC`,
      [ticketId],
    );

    const docs = res.rows.map(mapDocument);
    return Promise.all(
      docs.map(async (doc, idx) => ({
        ...doc,
        downloadUrl: await this.signDownloadUrl(res.rows[idx].object_path),
      })),
    );
  }
}
