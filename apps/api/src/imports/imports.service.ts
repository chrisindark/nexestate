import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  maskIdProofValue,
  normalizeIdValue,
  PiiCryptoService,
} from '../common/crypto/pii-crypto.service.js';
import {
  assertEntityScope,
  hasScopeAccess,
  isModuleEnabledForUser,
} from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import {
  firstPresentValue,
  parseRupeesInputToPaise,
} from '../common/csv.util.js';
import {
  LEASE_BILLING_FREQUENCIES,
  LEASE_BILLING_TIMINGS,
  LEASE_TYPES,
  SPACE_STATUSES,
  SPACE_TYPES,
  TENANT_TYPES,
  type AppModuleKey,
  type LeaseBillingFrequency,
  type LeaseBillingTiming,
  type LeaseType,
  type SpaceStatus,
  type SpaceType,
  type TenantType,
} from '../common/types.js';
import {
  parseTabularRecords,
  type TabularRecord,
} from '../common/xlsx.util.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { QuotasService } from '../quotas/quotas.service.js';
import {
  buildImportTemplateFile,
  IMPORT_HEADER_HINTS,
  listImportTemplates,
} from './import-templates.js';
import type { RunBulkImportDto } from './dto/imports.dto.js';
import type {
  ImportDuplicateMode,
  ImportEntityType,
  ImportExecutionResult,
  ImportFileFormat,
  ImportPreviewRow,
  ImportQuotaSummary,
  ImportRowError,
  ImportTemplateMetadata,
} from './imports.types.js';

const ENTITY_MODULE_MAP: Record<ImportEntityType, AppModuleKey> = {
  properties: 'properties',
  buildings: 'properties',
  spaces: 'properties',
  tenants: 'tenancy',
  leases: 'tenancy',
  products: 'pos',
};

const MAX_PREVIEW_ROWS = 100;
const POSTAL_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{1,18}[A-Za-z0-9]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SPACE_TYPE_ALIASES: Record<string, SpaceType> = {
  commercial_retail: 'commercial_retail',
  retail: 'commercial_retail',
  shop: 'commercial_retail',
  store: 'commercial_retail',
  office: 'commercial_retail',
  commercial_food: 'commercial_food',
  food: 'commercial_food',
  cafe: 'commercial_food',
  restaurant: 'commercial_food',
  residential: 'residential',
  flat: 'residential',
  apartment: 'residential',
  home: 'residential',
  house: 'residential',
  lodge_room: 'lodge_room',
  lodge: 'lodge_room',
  room: 'lodge_room',
  dorm_bed: 'dorm_bed',
  dorm: 'dorm_bed',
  dormitory: 'dorm_bed',
  bed: 'dorm_bed',
  common_area: 'common_area',
  common: 'common_area',
};

const LEASE_ALLOWED_IMPORT_STATUSES = [
  'active',
  'draft',
  'expired',
  'terminated',
] as const;
type LeaseImportStatus = (typeof LEASE_ALLOWED_IMPORT_STATUSES)[number];

function shortId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
}

function normKey(value: string): string {
  return value.trim().toLowerCase();
}

function normalizePhoneDigits(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function parseImportDate(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);

  if (isoMatch) {
    year = Number.parseInt(isoMatch[1], 10);
    month = Number.parseInt(isoMatch[2], 10);
    day = Number.parseInt(isoMatch[3], 10);
  } else if (dmyMatch) {
    day = Number.parseInt(dmyMatch[1], 10);
    month = Number.parseInt(dmyMatch[2], 10);
    year = Number.parseInt(dmyMatch[3], 10);
  } else if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
    const serial = Math.floor(Number.parseFloat(trimmed));
    if (serial < 25000 || serial > 80000) return null;
    // Excel 1900 epoch serial conversion (UTC)
    const utcMs = Date.UTC(1899, 11, 30) + serial * 86_400_000;
    const d = new Date(utcMs);
    return d.toISOString().slice(0, 10);
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parsePaiseField(
  values: Record<string, string>,
  rupeeKeys: string[],
  paiseKeys: string[],
):
  | { ok: true; paise: number | null; raw?: string }
  | { ok: false; raw: string } {
  const rupeeRaw = firstPresentValue(values, rupeeKeys);
  if (rupeeRaw !== undefined) {
    const parsed = parseRupeesInputToPaise(rupeeRaw);
    if (parsed === null) {
      return { ok: false, raw: rupeeRaw };
    }
    return { ok: true, paise: parsed, raw: rupeeRaw };
  }

  const paiseRaw = firstPresentValue(values, paiseKeys);
  if (paiseRaw !== undefined) {
    const cleaned = paiseRaw.trim().replace(/[,\s]/g, '');
    const parsed = Number(cleaned);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return { ok: false, raw: paiseRaw };
    }
    return { ok: true, paise: parsed, raw: paiseRaw };
  }

  return { ok: true, paise: null };
}

function pushPreview(
  previewRows: ImportPreviewRow[],
  entry: ImportPreviewRow,
): void {
  if (previewRows.length < MAX_PREVIEW_ROWS) {
    previewRows.push(entry);
  }
}

@Injectable()
export class ImportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
    private readonly audit: AuditService,
    private readonly funnel: FunnelService,
    private readonly inventory: InventoryService,
    @Optional() private readonly piiCrypto?: PiiCryptoService,
  ) {}

  listTemplates(user: AuthenticatedUser): ImportTemplateMetadata[] {
    return listImportTemplates(user.enabledModules).filter((tpl) => {
      const mod = ENTITY_MODULE_MAP[tpl.entityType];
      return (
        isModuleEnabledForUser(user, mod) && hasScopeAccess(user, mod, 'read')
      );
    });
  }

  downloadTemplate(
    user: AuthenticatedUser,
    entityType: ImportEntityType,
    format: ImportFileFormat = 'csv',
  ) {
    this.assertAccess(user, entityType, 'read');
    return buildImportTemplateFile(entityType, format);
  }

  /**
   * Per-row scope check: returns the denial message instead of throwing so
   * one out-of-scope row becomes a row error without aborting the batch.
   */
  private scopeErrorFor(
    user: AuthenticatedUser,
    module: AppModuleKey,
    target: { businessId?: string | null; propertyId?: string | null },
  ): string | null {
    try {
      assertEntityScope(user, module, 'manage', target);
      return null;
    } catch (error) {
      if (error instanceof ForbiddenException) return error.message;
      throw error;
    }
  }

  private assertAccess(
    user: AuthenticatedUser,
    entityType: ImportEntityType,
    level: 'read' | 'manage',
  ): void {
    const requiredModule = ENTITY_MODULE_MAP[entityType];
    if (!isModuleEnabledForUser(user, requiredModule)) {
      throw new ForbiddenException(
        `The '${requiredModule}' module is not enabled for this workspace.`,
      );
    }
    if (!hasScopeAccess(user, requiredModule, level)) {
      throw new ForbiddenException(
        `You do not have '${level}' permission for '${requiredModule}'.`,
      );
    }
  }

  async executeImport(
    orgId: string,
    user: AuthenticatedUser,
    dto: RunBulkImportDto,
  ): Promise<ImportExecutionResult> {
    this.assertAccess(user, dto.entityType, 'manage');

    const dryRun = dto.dryRun === true;
    const mode: ImportDuplicateMode =
      dto.mode ?? (dto.entityType === 'products' ? 'upsert' : 'skip_existing');

    if (dto.entityType === 'leases' && dto.mode === 'upsert') {
      throw new BadRequestException(
        'Upsert mode is not supported for leases. Re-import with skip_existing to add new leases only.',
      );
    }

    const parsed = parseTabularRecords({
      format: dto.format,
      csvText: dto.csvText,
      xlsxBase64: dto.xlsxBase64,
      headerHints: IMPORT_HEADER_HINTS,
    });

    if (parsed.records.length === 0) {
      throw new BadRequestException(
        'No data rows found below the header row. Download a template and add at least one row.',
      );
    }

    let result: ImportExecutionResult;
    switch (dto.entityType) {
      case 'properties':
        result = await this.importProperties(
          orgId,
          parsed.format,
          parsed.records,
          dryRun,
          mode,
        );
        break;
      case 'buildings':
        result = await this.importBuildings(
          orgId,
          user,
          parsed.format,
          parsed.records,
          dryRun,
          mode,
        );
        break;
      case 'spaces':
        result = await this.importSpaces(
          orgId,
          user,
          parsed.format,
          parsed.records,
          dryRun,
          mode,
        );
        break;
      case 'tenants':
        result = await this.importTenants(
          orgId,
          parsed.format,
          parsed.records,
          dryRun,
          mode,
        );
        break;
      case 'leases':
        result = await this.importLeases(
          orgId,
          user,
          parsed.format,
          parsed.records,
          dryRun,
          mode,
        );
        break;
      case 'products':
        result = await this.importProducts(
          orgId,
          user,
          parsed.format,
          parsed.records,
          dto,
          dryRun,
          mode,
        );
        break;
    }

    if (!dryRun && (result.createdCount > 0 || result.updatedCount > 0)) {
      await this.audit.record({
        category: 'import',
        action: 'import.completed',
        organizationId: orgId,
        user,
        resourceType: result.entityType,
        metadata: {
          entityType: result.entityType,
          format: result.format,
          mode: result.mode,
          totalRows: result.totalRows,
          createdCount: result.createdCount,
          updatedCount: result.updatedCount,
          skippedCount: result.skippedCount,
          failedCount: result.failedCount,
        },
      });

      if (result.entityType === 'properties' && result.createdCount > 0) {
        await this.funnel.recordMilestone(orgId, 'first_property_created', {
          metadata: {
            source: 'bulk_import',
            createdCount: result.createdCount,
          },
        });
      } else if (
        (result.entityType === 'tenants' || result.entityType === 'leases') &&
        result.createdCount > 0
      ) {
        await this.funnel.recordMilestone(
          orgId,
          'first_tenant_or_lease_created',
          {
            metadata: {
              source: 'bulk_import',
              entityType: result.entityType,
              createdCount: result.createdCount,
            },
          },
        );
      }
    }

    return result;
  }

  private async importProperties(
    orgId: string,
    format: ImportFileFormat,
    records: TabularRecord[],
    dryRun: boolean,
    mode: ImportDuplicateMode,
  ): Promise<ImportExecutionResult> {
    return this.db.tenantTransaction(orgId, async (client) => {
      if (!dryRun) {
        await this.quotas.lockQuotaSlot(client, orgId, 'properties');
      }

      const existingRes = await client.query<{
        id: string;
        name: string;
        status: string;
      }>(
        `SELECT id, name, status FROM public.properties
         WHERE organization_id = $1;`,
        [orgId],
      );
      const byName = new Map<string, Array<{ id: string; status: string }>>();
      for (const row of existingRes.rows) {
        const list = byName.get(normKey(row.name)) ?? [];
        list.push({ id: row.id, status: row.status });
        byName.set(normKey(row.name), list);
      }

      const quotaCtx = await this.quotas.getQuotaContext(orgId, client);
      const propertyLimit = quotaCtx.limits.properties;
      const existingActiveCount = existingRes.rows.filter(
        (r) => r.status !== 'inactive',
      ).length;
      let usedCount = existingActiveCount;

      const errors: ImportRowError[] = [];
      const previewRows: ImportPreviewRow[] = [];
      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const rec of records) {
        const v = rec.values;
        const name = firstPresentValue(v, ['name', 'property_name'])?.slice(
          0,
          255,
        );
        const addressLine1 = firstPresentValue(v, [
          'address_line1',
          'address',
          'street',
          'address_line_1',
        ])?.slice(0, 255);
        const city = firstPresentValue(v, ['city', 'town'])?.slice(0, 100);
        const state = firstPresentValue(v, ['state', 'province'])?.slice(
          0,
          100,
        );
        const pincode = firstPresentValue(v, [
          'pincode',
          'pin',
          'postal_code',
          'zip',
        ]);
        const statusProvided = firstPresentValue(v, ['status']) !== undefined;
        const statusRaw =
          firstPresentValue(v, ['status'])?.toLowerCase() ?? 'active';

        const ident = name || `Row ${rec.rowNumber}`;
        const fail = (field: string, message: string) => {
          errors.push({
            rowNumber: rec.rowNumber,
            identifier: ident,
            field,
            message,
          });
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'error',
            identifier: ident,
            summary: `${city ?? ''} ${pincode ?? ''}`.trim() || 'Invalid row',
            error: message,
          });
        };

        if (!name) {
          fail('name', 'Property name is required.');
          continue;
        }
        if (!addressLine1) {
          fail('address_line1', 'Address line 1 is required.');
          continue;
        }
        if (!city) {
          fail('city', 'City is required.');
          continue;
        }
        if (!state) {
          fail('state', 'State is required.');
          continue;
        }
        if (!pincode || !POSTAL_CODE_RE.test(pincode)) {
          fail(
            'pincode',
            `Invalid postal code '${pincode ?? ''}' (expected 3-20 alphanumeric characters).`,
          );
          continue;
        }
        if (statusRaw !== 'active' && statusRaw !== 'inactive') {
          fail(
            'status',
            `Invalid status '${statusRaw}' (use active or inactive).`,
          );
          continue;
        }

        const nameMatches = byName.get(normKey(name)) ?? [];
        const existingId = nameMatches[0]?.id;
        if (existingId) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
            pushPreview(previewRows, {
              rowNumber: rec.rowNumber,
              action: 'skip',
              identifier: name,
              summary: 'Already exists (skipped)',
            });
            continue;
          }

          if (nameMatches.length > 1) {
            fail(
              'name',
              `Multiple properties named '${name}' exist; upsert is ambiguous. Rename or remove duplicates first.`,
            );
            continue;
          }

          if (!dryRun) {
            await client.query(
              `UPDATE public.properties
               SET address_line1 = $3, city = $4, state = $5, pincode = $6,
                   status = $7, updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = $2;`,
              [
                orgId,
                existingId,
                addressLine1,
                city,
                state,
                pincode,
                statusProvided ? statusRaw : nameMatches[0].status,
              ],
            );
          }
          updatedCount += 1;
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'update',
            identifier: name,
            summary: `${city}, ${state} (${pincode})`,
          });
          continue;
        }

        if (statusRaw === 'active') {
          if (dryRun) {
            if (propertyLimit !== null && usedCount >= propertyLimit) {
              fail(
                'quota',
                `Property plan limit reached (${propertyLimit} max on ${quotaCtx.propertyPlan} plan).`,
              );
              continue;
            }
          } else {
            await this.quotas.assertCanCreate(orgId, 'properties', client);
          }
          usedCount += 1;
        }

        const propId = shortId('prop-');
        if (!dryRun) {
          await client.query(
            `INSERT INTO public.properties (
               id, organization_id, name, address_line1, city, state, pincode, status
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
            [
              propId,
              orgId,
              name,
              addressLine1,
              city,
              state,
              pincode,
              statusRaw,
            ],
          );
        }
        const createdList = byName.get(normKey(name)) ?? [];
        createdList.push({ id: propId, status: statusRaw });
        byName.set(normKey(name), createdList);
        createdCount += 1;
        pushPreview(previewRows, {
          rowNumber: rec.rowNumber,
          action: 'create',
          identifier: name,
          summary: `${city}, ${state} (${pincode})`,
        });
      }

      const requestedNew = createdCount;
      const quotaCheck: ImportQuotaSummary = {
        resource: 'properties',
        used: existingActiveCount,
        limit: propertyLimit,
        requestedNew,
        exceeded:
          propertyLimit !== null &&
          existingActiveCount + requestedNew > propertyLimit,
      };

      return {
        entityType: 'properties',
        format,
        dryRun,
        mode,
        totalRows: records.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
        previewRows,
        quotaCheck,
      };
    });
  }

  private async importBuildings(
    orgId: string,
    user: AuthenticatedUser,
    format: ImportFileFormat,
    records: TabularRecord[],
    dryRun: boolean,
    mode: ImportDuplicateMode,
  ): Promise<ImportExecutionResult> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const propsRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM public.properties
         WHERE organization_id = $1 AND status != 'inactive';`,
        [orgId],
      );
      const bldsRes = await client.query<{
        id: string;
        propertyId: string;
        name: string;
        status: string;
      }>(
        `SELECT id, property_id AS "propertyId", name, status
         FROM public.buildings
         WHERE organization_id = $1;`,
        [orgId],
      );

      const propById = new Map<string, { id: string; name: string }>();
      const propsByName = new Map<
        string,
        Array<{ id: string; name: string }>
      >();
      for (const p of propsRes.rows) {
        propById.set(p.id, p);
        const key = normKey(p.name);
        const arr = propsByName.get(key) ?? [];
        arr.push(p);
        propsByName.set(key, arr);
      }

      const bldByPropAndName = new Map<
        string,
        { id: string; status: string }
      >();
      for (const b of bldsRes.rows) {
        bldByPropAndName.set(`${b.propertyId}::${normKey(b.name)}`, {
          id: b.id,
          status: b.status,
        });
      }

      const errors: ImportRowError[] = [];
      const previewRows: ImportPreviewRow[] = [];
      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const rec of records) {
        const v = rec.values;
        const propertyIdRaw = firstPresentValue(v, ['property_id']);
        const propertyNameRaw = firstPresentValue(v, [
          'property_name',
          'property',
        ]);
        const name = firstPresentValue(v, [
          'name',
          'building_name',
          'block_name',
          'tower',
        ])?.slice(0, 255);
        const statusProvided = firstPresentValue(v, ['status']) !== undefined;
        const statusRaw =
          firstPresentValue(v, ['status'])?.toLowerCase() ?? 'active';

        const ident = name || `Row ${rec.rowNumber}`;
        const fail = (field: string, message: string) => {
          errors.push({
            rowNumber: rec.rowNumber,
            identifier: ident,
            field,
            message,
          });
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'error',
            identifier: ident,
            summary: propertyNameRaw || propertyIdRaw || 'Missing property',
            error: message,
          });
        };

        if (!name) {
          fail('name', 'Building name is required.');
          continue;
        }
        if (!['active', 'maintenance', 'inactive'].includes(statusRaw)) {
          fail(
            'status',
            `Invalid building status '${statusRaw}' (use active, maintenance, or inactive).`,
          );
          continue;
        }

        let prop: { id: string; name: string } | undefined;
        if (propertyIdRaw) {
          prop = propById.get(propertyIdRaw);
          if (!prop) {
            fail('property_id', `Property '${propertyIdRaw}' not found.`);
            continue;
          }
        } else if (propertyNameRaw) {
          const matches = propsByName.get(normKey(propertyNameRaw)) ?? [];
          if (matches.length === 0) {
            fail(
              'property_name',
              `Property '${propertyNameRaw}' not found. Import properties first.`,
            );
            continue;
          }
          if (matches.length > 1) {
            fail(
              'property_name',
              `Multiple properties named '${propertyNameRaw}' exist; specify property_id.`,
            );
            continue;
          }
          prop = matches[0];
        } else {
          fail('property_name', 'property_name or property_id is required.');
          continue;
        }

        const scopeError = this.scopeErrorFor(user, 'properties', {
          propertyId: prop.id,
        });
        if (scopeError) {
          fail('property_id', scopeError);
          continue;
        }

        const bldKey = `${prop.id}::${normKey(name)}`;
        const existingBuilding = bldByPropAndName.get(bldKey);
        const existingId = existingBuilding?.id;
        if (existingId) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
            pushPreview(previewRows, {
              rowNumber: rec.rowNumber,
              action: 'skip',
              identifier: name,
              summary: `${prop.name} (already exists)`,
            });
            continue;
          }

          if (!dryRun) {
            await client.query(
              `UPDATE public.buildings
               SET status = $3, updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = $2;`,
              [
                orgId,
                existingId,
                statusProvided ? statusRaw : existingBuilding.status,
              ],
            );
          }
          updatedCount += 1;
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'update',
            identifier: name,
            summary: `${prop.name} (${statusRaw})`,
          });
          continue;
        }

        const buildingId = shortId('bld-');
        if (!dryRun) {
          await client.query(
            `INSERT INTO public.buildings (id, organization_id, property_id, name, status)
             VALUES ($1, $2, $3, $4, $5);`,
            [buildingId, orgId, prop.id, name, statusRaw],
          );
        }
        bldByPropAndName.set(bldKey, { id: buildingId, status: statusRaw });
        createdCount += 1;
        pushPreview(previewRows, {
          rowNumber: rec.rowNumber,
          action: 'create',
          identifier: name,
          summary: prop.name,
        });
      }

      return {
        entityType: 'buildings',
        format,
        dryRun,
        mode,
        totalRows: records.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
        previewRows,
        quotaCheck: null,
      };
    });
  }

  private async importSpaces(
    orgId: string,
    user: AuthenticatedUser,
    format: ImportFileFormat,
    records: TabularRecord[],
    dryRun: boolean,
    mode: ImportDuplicateMode,
  ): Promise<ImportExecutionResult> {
    return this.db.tenantTransaction(orgId, async (client) => {
      if (!dryRun) {
        await this.quotas.lockQuotaSlot(client, orgId, 'spaces');
      }

      const propsRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM public.properties
         WHERE organization_id = $1 AND status != 'inactive';`,
        [orgId],
      );
      const bldsRes = await client.query<{
        id: string;
        propertyId: string;
        name: string;
      }>(
        `SELECT id, property_id AS "propertyId", name
         FROM public.buildings
         WHERE organization_id = $1 AND status != 'inactive';`,
        [orgId],
      );
      const floorsRes = await client.query<{
        id: string;
        buildingId: string;
        floorNumber: number;
        name: string;
      }>(
        `SELECT id, building_id AS "buildingId", floor_number AS "floorNumber", name
         FROM public.floors
         WHERE organization_id = $1;`,
        [orgId],
      );
      const spacesRes = await client.query<{
        id: string;
        floorId: string;
        identifier: string;
        displayName: string | null;
        spaceType: SpaceType;
        status: SpaceStatus;
        areaSqFt: number | null;
        notes: string | null;
      }>(
        `SELECT id, floor_id AS "floorId", identifier,
                display_name AS "displayName", space_type AS "spaceType",
                status, area_sqft AS "areaSqFt", notes
         FROM public.spaces
         WHERE organization_id = $1;`,
        [orgId],
      );

      const propById = new Map(propsRes.rows.map((p) => [p.id, p]));
      const propsByName = new Map<
        string,
        Array<{ id: string; name: string }>
      >();
      for (const p of propsRes.rows) {
        const list = propsByName.get(normKey(p.name)) ?? [];
        list.push(p);
        propsByName.set(normKey(p.name), list);
      }

      const bldById = new Map(bldsRes.rows.map((b) => [b.id, b]));
      const bldsByProp = new Map<
        string,
        Array<{ id: string; propertyId: string; name: string }>
      >();
      for (const b of bldsRes.rows) {
        const list = bldsByProp.get(b.propertyId) ?? [];
        list.push(b);
        bldsByProp.set(b.propertyId, list);
      }

      const floorById = new Map(floorsRes.rows.map((f) => [f.id, f]));
      const floorByBldNum = new Map<string, { id: string; name: string }>();
      for (const f of floorsRes.rows) {
        floorByBldNum.set(`${f.buildingId}::${f.floorNumber}`, {
          id: f.id,
          name: f.name,
        });
      }

      const spaceByFloorIdent = new Map<
        string,
        (typeof spacesRes.rows)[number]
      >();
      for (const s of spacesRes.rows) {
        spaceByFloorIdent.set(`${s.floorId}::${normKey(s.identifier)}`, s);
      }

      const quotaCtx = await this.quotas.getQuotaContext(orgId, client);
      const spaceLimit = quotaCtx.limits.spaces;
      const existingActiveSpaces = spacesRes.rows.filter(
        (s) => s.status !== 'inactive',
      ).length;
      let usedCount = existingActiveSpaces;

      const errors: ImportRowError[] = [];
      const previewRows: ImportPreviewRow[] = [];
      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const rec of records) {
        const v = rec.values;
        const identifier = firstPresentValue(v, [
          'identifier',
          'unit_code',
          'unit_number',
          'space_identifier',
        ])?.slice(0, 64);
        const displayNameProvided =
          firstPresentValue(v, ['display_name', 'name', 'label']) !== undefined;
        const displayName = (
          firstPresentValue(v, ['display_name', 'name', 'label']) ?? identifier
        )?.slice(0, 128);
        const rawSpaceType = firstPresentValue(v, [
          'space_type',
          'unit_type',
          'type',
        ]);
        const normalizedSpaceType = rawSpaceType
          ? (SPACE_TYPE_ALIASES[
              normKey(rawSpaceType).replace(/[\s-]+/g, '_')
            ] ??
            (SPACE_TYPES.includes(normKey(rawSpaceType) as SpaceType)
              ? (normKey(rawSpaceType) as SpaceType)
              : undefined))
          : undefined;
        const statusProvided = firstPresentValue(v, ['status']) !== undefined;
        const statusRaw = (firstPresentValue(v, ['status'])?.toLowerCase() ??
          'available') as SpaceStatus;
        const areaRaw = firstPresentValue(v, ['area_sqft', 'area', 'sqft']);
        const floorNumRaw = firstPresentValue(v, [
          'floor_number',
          'floor_no',
          'floor',
        ]);
        const floorNameRaw = firstPresentValue(v, ['floor_name'])?.slice(
          0,
          100,
        );
        const notesProvided = firstPresentValue(v, ['notes']) !== undefined;
        const notes = firstPresentValue(v, ['notes']) ?? null;

        const ident = identifier || `Row ${rec.rowNumber}`;
        const fail = (field: string, message: string) => {
          errors.push({
            rowNumber: rec.rowNumber,
            identifier: ident,
            field,
            message,
          });
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'error',
            identifier: ident,
            summary: rawSpaceType ?? 'Invalid space row',
            error: message,
          });
        };

        if (!identifier) {
          fail(
            'identifier',
            'Space identifier (e.g. Shop G-01, Flat 101) is required.',
          );
          continue;
        }
        if (rawSpaceType !== undefined && !normalizedSpaceType) {
          fail(
            'space_type',
            `Invalid space_type '${rawSpaceType}' (use commercial_retail, commercial_food, residential, lodge_room, dorm_bed, or common_area).`,
          );
          continue;
        }
        if (statusProvided && !SPACE_STATUSES.includes(statusRaw)) {
          fail(
            'status',
            `Invalid status '${statusRaw}' (use available, occupied, maintenance, or inactive).`,
          );
          continue;
        }

        let areaSqFt: number | null = null;
        if (areaRaw !== undefined) {
          const parsedArea = Number(areaRaw.replace(/,/g, ''));
          if (!Number.isInteger(parsedArea) || parsedArea < 0) {
            fail(
              'area_sqft',
              `Invalid area_sqft '${areaRaw}' (must be >= 0 integer).`,
            );
            continue;
          }
          areaSqFt = parsedArea;
        }

        let floorNumber = 0;
        if (floorNumRaw !== undefined) {
          const parsedFloor = Number(floorNumRaw);
          if (!Number.isInteger(parsedFloor)) {
            fail(
              'floor_number',
              `Invalid floor_number '${floorNumRaw}' (must be an integer, e.g. 0 for Ground Floor).`,
            );
            continue;
          }
          floorNumber = parsedFloor;
        }

        // Resolve Floor (either direct floor_id or via property + building + floor_number)
        const floorIdDirect = firstPresentValue(v, ['floor_id']);
        let resolvedFloorId: string | undefined;
        let resolvedPropertyId: string | undefined;
        let locationLabel = '';

        if (floorIdDirect) {
          const flr = floorById.get(floorIdDirect);
          if (!flr) {
            fail('floor_id', `Floor '${floorIdDirect}' not found.`);
            continue;
          }
          const bld = bldById.get(flr.buildingId);
          resolvedPropertyId = bld?.propertyId;
          if (resolvedPropertyId) {
            const scopeError = this.scopeErrorFor(user, 'properties', {
              propertyId: resolvedPropertyId,
            });
            if (scopeError) {
              fail('floor_id', scopeError);
              continue;
            }
          }
          resolvedFloorId = flr.id;
          locationLabel = flr.name;
        } else {
          const propIdRaw = firstPresentValue(v, ['property_id']);
          const propNameRaw = firstPresentValue(v, [
            'property_name',
            'property',
          ]);
          const bldIdRaw = firstPresentValue(v, ['building_id']);
          const bldNameRaw = firstPresentValue(v, [
            'building_name',
            'building',
            'block_name',
          ]);

          let building:
            { id: string; propertyId: string; name: string } | undefined;

          if (bldIdRaw) {
            building = bldById.get(bldIdRaw);
            if (!building) {
              fail('building_id', `Building '${bldIdRaw}' not found.`);
              continue;
            }
            const scopeError = this.scopeErrorFor(user, 'properties', {
              propertyId: building.propertyId,
            });
            if (scopeError) {
              fail('building_id', scopeError);
              continue;
            }
          } else {
            let prop: { id: string; name: string } | undefined;
            if (propIdRaw) {
              prop = propById.get(propIdRaw);
              if (!prop) {
                fail('property_id', `Property '${propIdRaw}' not found.`);
                continue;
              }
            } else if (propNameRaw) {
              const matches = propsByName.get(normKey(propNameRaw)) ?? [];
              if (matches.length === 0) {
                fail(
                  'property_name',
                  `Property '${propNameRaw}' not found. Import properties first.`,
                );
                continue;
              }
              if (matches.length > 1) {
                fail(
                  'property_name',
                  `Multiple properties named '${propNameRaw}' exist; specify property_id.`,
                );
                continue;
              }
              prop = matches[0];
            } else {
              fail(
                'property_name',
                'property_name (or building_id / floor_id) is required.',
              );
              continue;
            }

            const propScopeError = this.scopeErrorFor(user, 'properties', {
              propertyId: prop.id,
            });
            if (propScopeError) {
              fail('property_id', propScopeError);
              continue;
            }

            const propBuildings = bldsByProp.get(prop.id) ?? [];
            if (bldNameRaw) {
              building = propBuildings.find(
                (b) => normKey(b.name) === normKey(bldNameRaw),
              );
              if (!building) {
                fail(
                  'building_name',
                  `Building '${bldNameRaw}' not found on property '${prop.name}'. Import buildings first.`,
                );
                continue;
              }
            } else if (propBuildings.length === 1) {
              building = propBuildings[0];
            } else if (propBuildings.length === 0) {
              const autoId = shortId('bld-');
              if (!dryRun) {
                await client.query(
                  `INSERT INTO public.buildings (id, organization_id, property_id, name, status)
                   VALUES ($1, $2, $3, 'Main Block', 'active');`,
                  [autoId, orgId, prop.id],
                );
              }
              building = {
                id: autoId,
                propertyId: prop.id,
                name: 'Main Block',
              };
              bldById.set(autoId, building);
              bldsByProp.set(prop.id, [building]);
            } else {
              fail(
                'building_name',
                `Property '${prop.name}' has multiple buildings; specify building_name.`,
              );
              continue;
            }
          }

          resolvedPropertyId = building.propertyId;
          const propInfo = propById.get(building.propertyId);
          const floorKey = `${building.id}::${floorNumber}`;
          let flr = floorByBldNum.get(floorKey);
          if (!flr) {
            const newFloorId = shortId('flr-');
            const newFloorName =
              floorNameRaw ||
              (floorNumber === 0
                ? 'Ground Floor'
                : floorNumber < 0
                  ? `Basement ${Math.abs(floorNumber)}`
                  : `Floor ${floorNumber}`);
            if (!dryRun) {
              await client.query(
                `INSERT INTO public.floors (id, organization_id, building_id, floor_number, name, sort_order)
                 VALUES ($1, $2, $3, $4, $5, $4);`,
                [newFloorId, orgId, building.id, floorNumber, newFloorName],
              );
            }
            flr = { id: newFloorId, name: newFloorName };
            floorByBldNum.set(floorKey, flr);
            floorById.set(newFloorId, {
              id: newFloorId,
              buildingId: building.id,
              floorNumber,
              name: newFloorName,
            });
          }
          resolvedFloorId = flr.id;
          locationLabel =
            `${propInfo?.name ?? ''} / ${building.name} / ${flr.name}`.replace(
              /^ \/ /,
              '',
            );
        }

        const spaceKey = `${resolvedFloorId}::${normKey(identifier)}`;
        const existingSpace = spaceByFloorIdent.get(spaceKey);
        const existingSpaceId = existingSpace?.id;
        if (existingSpaceId) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
            pushPreview(previewRows, {
              rowNumber: rec.rowNumber,
              action: 'skip',
              identifier,
              summary: `${locationLabel} (already exists)`,
            });
            continue;
          }

          const effectiveSpaceType =
            normalizedSpaceType ?? existingSpace.spaceType;
          const effectiveStatus = statusProvided
            ? statusRaw
            : existingSpace.status;
          if (
            existingSpace.status === 'occupied' &&
            effectiveStatus === 'available'
          ) {
            fail(
              'status',
              `Space '${identifier}' is occupied by an active lease; its status cannot be changed to available via import.`,
            );
            continue;
          }
          const effectiveDisplayName = displayNameProvided
            ? (displayName ?? identifier)
            : (existingSpace.displayName ?? identifier);
          const effectiveArea =
            areaRaw !== undefined ? areaSqFt : existingSpace.areaSqFt;
          const effectiveNotes = notesProvided ? notes : existingSpace.notes;

          if (!dryRun) {
            await client.query(
              `UPDATE public.spaces
               SET display_name = $3, space_type = $4, status = $5,
                   area_sqft = $6, notes = $7, updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = $2;`,
              [
                orgId,
                existingSpaceId,
                effectiveDisplayName,
                effectiveSpaceType,
                effectiveStatus,
                effectiveArea,
                effectiveNotes,
              ],
            );
          }
          updatedCount += 1;
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'update',
            identifier,
            summary: `${locationLabel} · ${effectiveSpaceType}`,
          });
          continue;
        }

        const effectiveSpaceType = normalizedSpaceType;
        if (!effectiveSpaceType) {
          fail(
            'space_type',
            'Space type is required (use commercial_retail, commercial_food, residential, lodge_room, dorm_bed, or common_area).',
          );
          continue;
        }

        if (statusRaw !== 'inactive') {
          if (dryRun) {
            if (spaceLimit !== null && usedCount >= spaceLimit) {
              fail(
                'quota',
                `Spaces plan limit reached (${spaceLimit} max on ${quotaCtx.propertyPlan} plan).`,
              );
              continue;
            }
          } else {
            await this.quotas.assertCanCreate(orgId, 'spaces', client);
          }
          usedCount += 1;
        }

        const newSpaceId = shortId('spc-');
        if (!dryRun) {
          await client.query(
            `INSERT INTO public.spaces (
               id, organization_id, floor_id, identifier, display_name,
               space_type, status, area_sqft, notes
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
            [
              newSpaceId,
              orgId,
              resolvedFloorId,
              identifier,
              displayName ?? identifier,
              effectiveSpaceType,
              statusRaw,
              areaSqFt,
              notes,
            ],
          );
        }
        spaceByFloorIdent.set(spaceKey, {
          id: newSpaceId,
          floorId: resolvedFloorId as string,
          identifier,
          displayName: displayName ?? identifier,
          spaceType: effectiveSpaceType,
          status: statusRaw,
          areaSqFt,
          notes,
        });
        createdCount += 1;
        pushPreview(previewRows, {
          rowNumber: rec.rowNumber,
          action: 'create',
          identifier,
          summary: `${locationLabel} · ${effectiveSpaceType}`,
        });
      }

      const quotaCheck: ImportQuotaSummary = {
        resource: 'spaces',
        used: existingActiveSpaces,
        limit: spaceLimit,
        requestedNew: createdCount,
        exceeded:
          spaceLimit !== null &&
          existingActiveSpaces + createdCount > spaceLimit,
      };

      return {
        entityType: 'spaces',
        format,
        dryRun,
        mode,
        totalRows: records.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
        previewRows,
        quotaCheck,
      };
    });
  }

  private async importTenants(
    orgId: string,
    format: ImportFileFormat,
    records: TabularRecord[],
    dryRun: boolean,
    mode: ImportDuplicateMode,
  ): Promise<ImportExecutionResult> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query<{
        id: string;
        tenantType: TenantType;
        name: string;
        contactPerson: string | null;
        phone: string | null;
        alternatePhone: string | null;
        email: string | null;
        idProofType: string | null;
        idProofNumber: string | null;
        permanentAddress: string | null;
        emergencyContactName: string | null;
        emergencyContactPhone: string | null;
        notes: string | null;
        status: string;
      }>(
        `SELECT id, tenant_type AS "tenantType", name,
                contact_person AS "contactPerson", phone,
                alternate_phone AS "alternatePhone", email,
                id_proof_type AS "idProofType", id_proof_number AS "idProofNumber",
                permanent_address AS "permanentAddress",
                emergency_contact_name AS "emergencyContactName",
                emergency_contact_phone AS "emergencyContactPhone",
                notes, status
         FROM public.tenants
         WHERE organization_id = $1;`,
        [orgId],
      );
      type TenantRow = (typeof existingRes.rows)[number];
      const byId = new Map<string, TenantRow>();

      const byEmail = new Map<string, string[]>();
      const byPhone = new Map<string, string[]>();
      const byName = new Map<string, string[]>();
      const pushMatch = (
        map: Map<string, string[]>,
        key: string,
        id: string,
      ) => {
        const list = map.get(key) ?? [];
        if (!list.includes(id)) list.push(id);
        map.set(key, list);
      };
      for (const row of existingRes.rows) {
        byId.set(row.id, row);
        if (row.email) pushMatch(byEmail, normKey(row.email), row.id);
        const digits = normalizePhoneDigits(row.phone);
        if (digits) pushMatch(byPhone, digits, row.id);
        pushMatch(byName, normKey(row.name), row.id);
      }

      const errors: ImportRowError[] = [];
      const previewRows: ImportPreviewRow[] = [];
      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const rec of records) {
        const v = rec.values;
        const name = firstPresentValue(v, [
          'name',
          'tenant_name',
          'full_name',
        ])?.slice(0, 255);
        const typeRaw = firstPresentValue(v, [
          'tenant_type',
          'type',
        ])?.toLowerCase();
        const tenantType: TenantType | undefined = !typeRaw
          ? 'individual'
          : ['company', 'business', 'corporate', 'firm'].includes(typeRaw)
            ? 'company'
            : ['individual', 'person', 'resident'].includes(typeRaw)
              ? 'individual'
              : TENANT_TYPES.includes(typeRaw as TenantType)
                ? (typeRaw as TenantType)
                : undefined;

        const phoneProvided =
          firstPresentValue(v, ['phone', 'mobile']) !== undefined;
        const phone =
          firstPresentValue(v, ['phone', 'mobile'])?.slice(0, 32) ?? null;
        const alternatePhoneProvided =
          firstPresentValue(v, ['alternate_phone', 'alt_phone']) !== undefined;
        const alternatePhone =
          firstPresentValue(v, ['alternate_phone', 'alt_phone'])?.slice(
            0,
            32,
          ) ?? null;
        const emailProvided = firstPresentValue(v, ['email']) !== undefined;
        const email = firstPresentValue(v, ['email'])?.slice(0, 255) ?? null;
        const contactPersonProvided =
          firstPresentValue(v, ['contact_person']) !== undefined;
        const contactPerson =
          firstPresentValue(v, ['contact_person'])?.slice(0, 255) ?? null;
        const idProofTypeProvided =
          firstPresentValue(v, ['id_proof_type']) !== undefined;
        const idProofType =
          firstPresentValue(v, ['id_proof_type'])?.slice(0, 64) ?? null;
        const idProofNumberProvided =
          firstPresentValue(v, ['id_proof_number']) !== undefined;
        const idProofNumber =
          firstPresentValue(v, ['id_proof_number'])?.slice(0, 128) ?? null;
        const permanentAddressProvided =
          firstPresentValue(v, ['permanent_address', 'address']) !== undefined;
        const permanentAddress =
          firstPresentValue(v, ['permanent_address', 'address'])?.slice(
            0,
            1000,
          ) ?? null;
        const emergencyContactNameProvided =
          firstPresentValue(v, ['emergency_contact_name']) !== undefined;
        const emergencyContactName =
          firstPresentValue(v, ['emergency_contact_name'])?.slice(0, 255) ??
          null;
        const emergencyContactPhoneProvided =
          firstPresentValue(v, ['emergency_contact_phone']) !== undefined;
        const emergencyContactPhone =
          firstPresentValue(v, ['emergency_contact_phone'])?.slice(0, 32) ??
          null;
        const notesProvided = firstPresentValue(v, ['notes']) !== undefined;
        const notes = firstPresentValue(v, ['notes'])?.slice(0, 2000) ?? null;
        const statusProvided = firstPresentValue(v, ['status']) !== undefined;
        const statusRaw =
          firstPresentValue(v, ['status'])?.toLowerCase() ?? 'active';

        const ident = name || email || `Row ${rec.rowNumber}`;
        const fail = (field: string, message: string) => {
          errors.push({
            rowNumber: rec.rowNumber,
            identifier: ident,
            field,
            message,
          });
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'error',
            identifier: ident,
            summary: phone ?? email ?? 'Invalid tenant row',
            error: message,
          });
        };

        if (!name) {
          fail('name', 'Tenant name is required.');
          continue;
        }
        if (typeRaw !== undefined && !tenantType) {
          fail(
            'tenant_type',
            `Invalid tenant_type '${typeRaw}' (use individual or company).`,
          );
          continue;
        }
        if (email && !EMAIL_RE.test(email)) {
          fail('email', `Invalid email address '${email}'.`);
          continue;
        }
        if (
          statusProvided &&
          statusRaw !== 'active' &&
          statusRaw !== 'inactive'
        ) {
          fail(
            'status',
            `Invalid status '${statusRaw}' (use active or inactive).`,
          );
          continue;
        }

        const phoneDigits = normalizePhoneDigits(phone);
        const emailMatches = email ? (byEmail.get(normKey(email)) ?? []) : [];
        const phoneMatches = phoneDigits
          ? (byPhone.get(phoneDigits) ?? [])
          : [];
        const nameMatches = byName.get(normKey(name)) ?? [];
        const ambiguousField =
          emailMatches.length > 1
            ? 'email'
            : phoneMatches.length > 1
              ? 'phone'
              : nameMatches.length > 1
                ? 'name'
                : null;
        if (ambiguousField) {
          fail(
            ambiguousField,
            `Multiple existing tenants match this ${ambiguousField}; provide a unique email or phone to identify the tenant.`,
          );
          continue;
        }
        const candidateIds = new Set([
          ...emailMatches,
          ...phoneMatches,
          ...nameMatches,
        ]);
        if (candidateIds.size > 1) {
          fail(
            'email',
            'Row email, phone, and name match different existing tenants; correct the identifiers and retry.',
          );
          continue;
        }
        const existingId = [...candidateIds][0];
        const existingTenant = existingId ? byId.get(existingId) : undefined;

        if (existingId && existingTenant) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
            pushPreview(previewRows, {
              rowNumber: rec.rowNumber,
              action: 'skip',
              identifier: name,
              summary: 'Matching tenant already exists',
            });
            continue;
          }

          const effectiveTenantType =
            typeRaw !== undefined ? tenantType : existingTenant.tenantType;
          const effectivePhone = phoneProvided ? phone : existingTenant.phone;
          const effectiveStatus = statusProvided
            ? statusRaw
            : existingTenant.status;

          if (!dryRun) {
            const effectiveIdType = idProofTypeProvided
              ? idProofType
              : existingTenant.idProofType;
            const rawNextId = idProofNumberProvided
              ? idProofNumber
              : existingTenant.idProofNumber;
            const enc =
              idProofNumberProvided && rawNextId && this.piiCrypto
                ? this.piiCrypto.encryptId(rawNextId, effectiveIdType)
                : null;
            const updateParams: unknown[] = [
              orgId,
              existingId,
              effectiveTenantType,
              name,
              contactPersonProvided
                ? contactPerson
                : existingTenant.contactPerson,
              effectivePhone,
              alternatePhoneProvided
                ? alternatePhone
                : existingTenant.alternatePhone,
              emailProvided ? email : existingTenant.email,
              effectiveIdType,
              idProofNumberProvided
                ? enc
                  ? null
                  : rawNextId
                : existingTenant.idProofNumber,
              permanentAddressProvided
                ? permanentAddress
                : existingTenant.permanentAddress,
              emergencyContactNameProvided
                ? emergencyContactName
                : existingTenant.emergencyContactName,
              emergencyContactPhoneProvided
                ? emergencyContactPhone
                : existingTenant.emergencyContactPhone,
              notesProvided ? notes : existingTenant.notes,
              effectiveStatus,
            ];
            if (idProofNumberProvided) {
              updateParams.push(
                enc?.encrypted ?? null,
                enc?.masked ??
                  (rawNextId
                    ? maskIdProofValue(rawNextId, effectiveIdType)
                    : null),
                enc?.hash ?? null,
                enc?.last4 ??
                  (rawNextId ? normalizeIdValue(rawNextId).slice(-4) : null),
                enc?.keyVersion ?? 1,
              );
            }
            await client.query(
              `UPDATE public.tenants
               SET tenant_type = $3, name = $4, contact_person = $5, phone = $6,
                   alternate_phone = $7, email = $8, id_proof_type = $9,
                   id_proof_number = $10, permanent_address = $11,
                   emergency_contact_name = $12, emergency_contact_phone = $13,
                   notes = $14, status = $15, updated_at = CURRENT_TIMESTAMP
                   ${idProofNumberProvided ? ', id_proof_encrypted = $16, id_proof_masked = $17, id_proof_hash = $18, id_proof_last4 = $19, id_key_version = $20' : ''}
               WHERE organization_id = $1 AND id = $2;`,
              updateParams,
            );
          }
          updatedCount += 1;
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'update',
            identifier: name,
            summary: `${effectiveTenantType}${effectivePhone ? ` · ${effectivePhone}` : ''}`,
          });
          continue;
        }

        const tenantId = shortId('ten-');
        if (!dryRun) {
          const enc =
            idProofNumber && this.piiCrypto
              ? this.piiCrypto.encryptId(idProofNumber, idProofType)
              : null;
          await client.query(
            `INSERT INTO public.tenants (
               id, organization_id, tenant_type, name, contact_person, phone,
               alternate_phone, email, id_proof_type, id_proof_number,
               id_proof_encrypted, id_proof_masked, id_proof_hash, id_proof_last4, id_key_version,
               permanent_address, emergency_contact_name, emergency_contact_phone,
               notes, status
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20);`,
            [
              tenantId,
              orgId,
              tenantType,
              name,
              contactPerson,
              phone,
              alternatePhone,
              email,
              idProofType,
              enc ? null : idProofNumber,
              enc?.encrypted ?? null,
              enc?.masked ??
                (idProofNumber
                  ? maskIdProofValue(idProofNumber, idProofType)
                  : null),
              enc?.hash ?? null,
              enc?.last4 ??
                (idProofNumber
                  ? normalizeIdValue(idProofNumber).slice(-4)
                  : null),
              enc?.keyVersion ?? 1,
              permanentAddress,
              emergencyContactName,
              emergencyContactPhone,
              notes,
              statusRaw,
            ],
          );
        }
        if (email) pushMatch(byEmail, normKey(email), tenantId);
        if (phoneDigits) pushMatch(byPhone, phoneDigits, tenantId);
        pushMatch(byName, normKey(name), tenantId);
        byId.set(tenantId, {
          id: tenantId,
          tenantType: tenantType ?? 'individual',
          name,
          contactPerson,
          phone,
          alternatePhone,
          email,
          idProofType,
          idProofNumber,
          permanentAddress,
          emergencyContactName,
          emergencyContactPhone,
          notes,
          status: statusRaw,
        });

        createdCount += 1;
        pushPreview(previewRows, {
          rowNumber: rec.rowNumber,
          action: 'create',
          identifier: name,
          summary: `${tenantType}${phone ? ` · ${phone}` : ''}`,
        });
      }

      return {
        entityType: 'tenants',
        format,
        dryRun,
        mode,
        totalRows: records.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
        previewRows,
        quotaCheck: null,
      };
    });
  }

  private async importLeases(
    orgId: string,
    user: AuthenticatedUser,
    format: ImportFileFormat,
    records: TabularRecord[],
    dryRun: boolean,
    mode: ImportDuplicateMode,
  ): Promise<ImportExecutionResult> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const tenantsRes = await client.query<{
        id: string;
        name: string;
        email: string | null;
        phone: string | null;
      }>(
        `SELECT id, name, email, phone FROM public.tenants
         WHERE organization_id = $1 AND status != 'inactive';`,
        [orgId],
      );
      const spacesRes = await client.query<{
        id: string;
        identifier: string;
        spaceType: SpaceType;
        buildingName: string;
        propertyId: string;
        propertyName: string;
      }>(
        `SELECT s.id, s.identifier, s.space_type AS "spaceType",
                b.name AS "buildingName", p.id AS "propertyId", p.name AS "propertyName"
         FROM public.spaces s
         JOIN public.floors f ON f.id = s.floor_id
         JOIN public.buildings b ON b.id = f.building_id
         JOIN public.properties p ON p.id = b.property_id
         WHERE s.organization_id = $1 AND s.status != 'inactive';`,
        [orgId],
      );
      const leasesRes = await client.query<{ id: string; leaseNumber: string }>(
        `SELECT id, lease_number AS "leaseNumber"
         FROM public.leases
         WHERE organization_id = $1;`,
        [orgId],
      );
      const occupiedRes = await client.query<{
        spaceId: string;
        leaseNumber: string;
      }>(
        `SELECT ls.space_id AS "spaceId", l.lease_number AS "leaseNumber"
         FROM public.lease_spaces ls
         JOIN public.leases l ON l.id = ls.lease_id
         WHERE ls.organization_id = $1
           AND ls.status = 'active'
           AND l.status = 'active';`,
        [orgId],
      );

      const tenantById = new Map(tenantsRes.rows.map((t) => [t.id, t]));
      const tenantByEmail = new Map<string, string>();
      const tenantByPhone = new Map<string, string>();
      const tenantsByName = new Map<string, string[]>();
      for (const t of tenantsRes.rows) {
        if (t.email) tenantByEmail.set(normKey(t.email), t.id);
        const digits = normalizePhoneDigits(t.phone);
        if (digits) tenantByPhone.set(digits, t.id);
        const ids = tenantsByName.get(normKey(t.name)) ?? [];
        ids.push(t.id);
        tenantsByName.set(normKey(t.name), ids);
      }

      const spaceById = new Map(spacesRes.rows.map((s) => [s.id, s]));
      const leaseNumbers = new Set(
        leasesRes.rows.map((l) => normKey(l.leaseNumber)),
      );
      const activeSpaceLease = new Map(
        occupiedRes.rows.map((o) => [o.spaceId, o.leaseNumber]),
      );

      const errors: ImportRowError[] = [];
      const previewRows: ImportPreviewRow[] = [];
      let createdCount = 0;
      const updatedCount = 0;
      let skippedCount = 0;

      for (const rec of records) {
        const v = rec.values;
        const leaseNumberRaw = firstPresentValue(v, [
          'lease_number',
          'agreement_number',
        ])?.slice(0, 64);
        const tenantIdRaw = firstPresentValue(v, ['tenant_id']);
        const tenantEmailRaw = firstPresentValue(v, ['tenant_email']);
        const tenantPhoneRaw = firstPresentValue(v, ['tenant_phone']);
        const tenantNameRaw = firstPresentValue(v, ['tenant_name', 'tenant']);

        const spaceIdsRaw = firstPresentValue(v, ['space_ids', 'space_id']);
        const propertyNameRaw = firstPresentValue(v, [
          'property_name',
          'property',
        ]);
        const buildingNameRaw = firstPresentValue(v, [
          'building_name',
          'building',
        ]);
        const spaceIdentifierRaw = firstPresentValue(v, [
          'space_identifier',
          'space_identifiers',
          'space',
          'unit',
        ]);

        const leaseTypeRaw = firstPresentValue(v, [
          'lease_type',
          'type',
        ])?.toLowerCase();
        const startDateRaw = firstPresentValue(v, ['start_date', 'from_date']);
        const endDateRaw = firstPresentValue(v, ['end_date', 'to_date']);
        const billingFreqRaw = (firstPresentValue(v, [
          'billing_frequency',
          'frequency',
        ])?.toLowerCase() ?? 'monthly') as LeaseBillingFrequency;
        const dueDayRaw = firstPresentValue(v, ['due_day']);
        const billingTimingRaw = (firstPresentValue(v, [
          'billing_timing',
          'timing',
        ])?.toLowerCase() ?? 'prepaid') as LeaseBillingTiming;
        const graceDaysRaw = firstPresentValue(v, [
          'grace_period_days',
          'grace_days',
        ]);
        const escRaw = firstPresentValue(v, [
          'escalation_percent',
          'escalation',
        ]);
        const statusRaw = (firstPresentValue(v, ['status'])?.toLowerCase() ??
          'active') as LeaseImportStatus;
        const notes = firstPresentValue(v, ['notes']) ?? null;

        const ident =
          leaseNumberRaw ||
          `${tenantNameRaw ?? 'Tenant'} · ${spaceIdentifierRaw ?? spaceIdsRaw ?? `Row ${rec.rowNumber}`}`;
        const fail = (field: string, message: string) => {
          errors.push({
            rowNumber: rec.rowNumber,
            identifier: ident,
            field,
            message,
          });
          pushPreview(previewRows, {
            rowNumber: rec.rowNumber,
            action: 'error',
            identifier: ident,
            summary: startDateRaw ?? 'Invalid lease row',
            error: message,
          });
        };

        if (leaseNumberRaw && leaseNumbers.has(normKey(leaseNumberRaw))) {
          if (mode === 'skip_existing') {
            skippedCount += 1;
            pushPreview(previewRows, {
              rowNumber: rec.rowNumber,
              action: 'skip',
              identifier: leaseNumberRaw,
              summary: 'Lease number already exists',
            });
            continue;
          }
          fail('lease_number', `Lease '${leaseNumberRaw}' already exists.`);
          continue;
        }

        // Resolve Tenant
        let resolvedTenantId: string | undefined;
        if (tenantIdRaw) {
          if (!tenantById.has(tenantIdRaw)) {
            fail('tenant_id', `Tenant '${tenantIdRaw}' not found.`);
            continue;
          }
          resolvedTenantId = tenantIdRaw;
        } else {
          if (tenantEmailRaw) {
            resolvedTenantId = tenantByEmail.get(normKey(tenantEmailRaw));
          }
          if (!resolvedTenantId && tenantPhoneRaw) {
            const digits = normalizePhoneDigits(tenantPhoneRaw);
            if (digits) resolvedTenantId = tenantByPhone.get(digits);
          }
          if (!resolvedTenantId && tenantNameRaw) {
            const matches = tenantsByName.get(normKey(tenantNameRaw)) ?? [];
            if (matches.length > 1) {
              fail(
                'tenant_name',
                `Multiple tenants named '${tenantNameRaw}' exist; provide tenant_email or tenant_phone.`,
              );
              continue;
            }
            resolvedTenantId = matches[0];
          }
          if (!resolvedTenantId) {
            fail(
              'tenant_name',
              `Tenant '${tenantNameRaw || tenantEmailRaw || tenantPhoneRaw || ''}' not found. Import tenants first.`,
            );
            continue;
          }
        }

        // Resolve Space(s)
        const targetSpaces: typeof spacesRes.rows = [];
        if (spaceIdsRaw) {
          const ids = spaceIdsRaw
            .split(/[;,]/)
            .map((s) => s.trim())
            .filter(Boolean);
          let spaceErr = false;
          for (const id of ids) {
            const sp = spaceById.get(id);
            if (!sp) {
              fail('space_id', `Space '${id}' not found.`);
              spaceErr = true;
              break;
            }
            targetSpaces.push(sp);
          }
          if (spaceErr) continue;
        } else if (spaceIdentifierRaw) {
          const idents = spaceIdentifierRaw
            .split(/[;,]/)
            .map((s) => s.trim())
            .filter(Boolean);
          let spaceErr = false;
          for (const spIdent of idents) {
            const matches = spacesRes.rows.filter((s) => {
              if (normKey(s.identifier) !== normKey(spIdent)) return false;
              if (
                propertyNameRaw &&
                normKey(s.propertyName) !== normKey(propertyNameRaw)
              ) {
                return false;
              }
              if (
                buildingNameRaw &&
                normKey(s.buildingName) !== normKey(buildingNameRaw)
              ) {
                return false;
              }
              return true;
            });
            if (matches.length === 0) {
              fail(
                'space_identifier',
                `Space '${spIdent}'${propertyNameRaw ? ` in '${propertyNameRaw}'` : ''} not found. Import spaces first.`,
              );
              spaceErr = true;
              break;
            }
            if (matches.length > 1) {
              fail(
                'space_identifier',
                `Multiple spaces match '${spIdent}'; specify property_name and building_name (or space_id).`,
              );
              spaceErr = true;
              break;
            }
            targetSpaces.push(matches[0]);
          }
          if (spaceErr) continue;
        } else {
          fail(
            'space_identifier',
            'space_identifier (with property_name) or space_id is required.',
          );
          continue;
        }

        if (targetSpaces.length === 0) {
          fail('space_identifier', 'At least one space is required.');
          continue;
        }

        const scopePropertyIds = [
          ...new Set(targetSpaces.map((s) => s.propertyId)),
        ];
        let scopeError: string | null = null;
        for (const propertyId of scopePropertyIds) {
          scopeError = this.scopeErrorFor(user, 'properties', { propertyId });
          if (scopeError) break;
        }
        if (scopeError) {
          fail('space_identifier', scopeError);
          continue;
        }

        const startDate = parseImportDate(startDateRaw);
        if (!startDate) {
          fail(
            'start_date',
            `Invalid start_date '${startDateRaw ?? ''}' (expected YYYY-MM-DD or DD/MM/YYYY).`,
          );
          continue;
        }
        const endDate = endDateRaw ? parseImportDate(endDateRaw) : null;
        if (endDateRaw && !endDate) {
          fail(
            'end_date',
            `Invalid end_date '${endDateRaw}' (expected YYYY-MM-DD or DD/MM/YYYY).`,
          );
          continue;
        }
        if (endDate && endDate < startDate) {
          fail(
            'end_date',
            `end_date (${endDate}) must be on or after start_date (${startDate}).`,
          );
          continue;
        }

        const rentParsed = parsePaiseField(
          v,
          ['monthly_rent_rupees', 'monthly_rent', 'rent_rupees', 'rent'],
          ['monthly_rent_paise'],
        );
        if (!rentParsed.ok || rentParsed.paise === null) {
          fail(
            'monthly_rent_rupees',
            `Valid monthly_rent_rupees is required (got '${!rentParsed.ok ? rentParsed.raw : ''}').`,
          );
          continue;
        }
        const monthlyRentPaise = rentParsed.paise;

        const secDepParsed = parsePaiseField(
          v,
          ['security_deposit_rupees', 'security_deposit', 'deposit_rupees'],
          ['security_deposit_paise'],
        );
        if (!secDepParsed.ok) {
          fail(
            'security_deposit_rupees',
            `Invalid security_deposit_rupees '${secDepParsed.raw}'.`,
          );
          continue;
        }
        const securityDepositPaise = secDepParsed.paise ?? 0;

        const depPaidParsed = parsePaiseField(
          v,
          ['deposit_paid_rupees', 'deposit_paid'],
          ['deposit_paid_paise'],
        );
        if (!depPaidParsed.ok) {
          fail(
            'deposit_paid_rupees',
            `Invalid deposit_paid_rupees '${depPaidParsed.raw}'.`,
          );
          continue;
        }
        const depositPaidPaise = depPaidParsed.paise ?? 0;

        if (!LEASE_BILLING_FREQUENCIES.includes(billingFreqRaw)) {
          fail(
            'billing_frequency',
            `Invalid billing_frequency '${billingFreqRaw}' (use monthly, quarterly, or annual).`,
          );
          continue;
        }
        if (!LEASE_BILLING_TIMINGS.includes(billingTimingRaw)) {
          fail(
            'billing_timing',
            `Invalid billing_timing '${billingTimingRaw}' (use prepaid or postpaid).`,
          );
          continue;
        }
        if (!LEASE_ALLOWED_IMPORT_STATUSES.includes(statusRaw)) {
          fail(
            'status',
            `Invalid lease status '${statusRaw}' (use active, draft, expired, or terminated).`,
          );
          continue;
        }

        const dueDay = dueDayRaw ? Number(dueDayRaw) : 5;
        if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
          fail(
            'due_day',
            `due_day must be an integer between 1 and 31 (got '${dueDayRaw}').`,
          );
          continue;
        }
        const gracePeriodDays = graceDaysRaw ? Number(graceDaysRaw) : 0;
        if (
          !Number.isInteger(gracePeriodDays) ||
          gracePeriodDays < 0 ||
          gracePeriodDays > 90
        ) {
          fail(
            'grace_period_days',
            `grace_period_days must be 0–90 (got '${graceDaysRaw}').`,
          );
          continue;
        }
        let escalationPercentBps = 0;
        if (escRaw !== undefined) {
          const escNum = Number(escRaw.replace(/%/g, '').trim());
          if (!Number.isFinite(escNum) || escNum < 0 || escNum > 100) {
            fail(
              'escalation_percent',
              `escalation_percent must be 0–100 (got '${escRaw}').`,
            );
            continue;
          }
          escalationPercentBps = Math.round(escNum * 100);
        }

        const inferredLeaseType: LeaseType = targetSpaces.some((s) =>
          s.spaceType.startsWith('commercial'),
        )
          ? 'commercial'
          : 'residential';
        const leaseType: LeaseType | undefined = !leaseTypeRaw
          ? inferredLeaseType
          : LEASE_TYPES.includes(leaseTypeRaw as LeaseType)
            ? (leaseTypeRaw as LeaseType)
            : undefined;
        if (!leaseType) {
          fail(
            'lease_type',
            `Invalid lease_type '${leaseTypeRaw}' (use residential or commercial).`,
          );
          continue;
        }

        if (statusRaw === 'active') {
          const conflict = targetSpaces.find((sp) =>
            activeSpaceLease.has(sp.id),
          );
          if (conflict) {
            fail(
              'space_identifier',
              `Space '${conflict.identifier}' already has active lease '${activeSpaceLease.get(conflict.id)}'.`,
            );
            continue;
          }
        }

        const leaseNumber =
          leaseNumberRaw ||
          `LSE-IMP-${randomUUID().slice(0, 8).toUpperCase()}-${String(rec.rowNumber).padStart(3, '0')}`;
        const leaseId = shortId('lse-');

        if (!dryRun) {
          await client.query(
            `INSERT INTO public.leases (
               id, organization_id, tenant_id, lease_number, lease_type,
               start_date, end_date, monthly_rent_paise, security_deposit_paise,
               deposit_paid_paise, billing_frequency, due_day, billing_timing, grace_period_days,
               escalation_percent_bps, status, notes
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17);`,
            [
              leaseId,
              orgId,
              resolvedTenantId,
              leaseNumber,
              leaseType,
              startDate,
              endDate,
              monthlyRentPaise,
              securityDepositPaise,
              depositPaidPaise,
              billingFreqRaw,
              dueDay,
              billingTimingRaw,
              gracePeriodDays,
              escalationPercentBps,
              statusRaw,
              notes,
            ],
          );

          const allocatedDefault =
            targetSpaces.length === 1 ? monthlyRentPaise : null;
          const lsStatus =
            statusRaw === 'active' || statusRaw === 'draft'
              ? 'active'
              : 'released';
          const lsEndDate =
            statusRaw === 'expired' || statusRaw === 'terminated'
              ? endDate
              : null;

          for (const sp of targetSpaces) {
            await client.query(
              `INSERT INTO public.lease_spaces (
                 id, organization_id, lease_id, space_id, allocated_rent_paise,
                 start_date, end_date, status
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
              [
                shortId('lsp-'),
                orgId,
                leaseId,
                sp.id,
                allocatedDefault,
                startDate,
                lsEndDate,
                lsStatus,
              ],
            );
          }

          if (statusRaw === 'active') {
            await client.query(
              `UPDATE public.spaces
               SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = ANY($2::varchar[]);`,
              [orgId, targetSpaces.map((s) => s.id)],
            );
          }

          await client.query(
            `INSERT INTO public.lease_term_history (
               id, organization_id, lease_id, effective_from, monthly_rent_paise,
               security_deposit_paise, billing_frequency, due_day, billing_timing, change_reason, changed_by
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'CSV/Excel bulk import', $10);`,
            [
              shortId('lth-'),
              orgId,
              leaseId,
              startDate,
              monthlyRentPaise,
              securityDepositPaise,
              billingFreqRaw,
              dueDay,
              billingTimingRaw,
              user.userId,
            ],
          );

          if (depositPaidPaise > 0) {
            await client.query(
              `INSERT INTO public.deposit_transactions (
                 id, organization_id, lease_id, tenant_id, transaction_type,
                 amount_paise, transaction_date, payment_method, notes, created_by
               ) VALUES ($1, $2, $3, $4, 'received', $5, $6, 'OTHER', 'Imported opening deposit', $7);`,
              [
                shortId('dep-'),
                orgId,
                leaseId,
                resolvedTenantId,
                depositPaidPaise,
                startDate,
                user.userId,
              ],
            );
          }

          await client.query(
            `INSERT INTO public.lease_audit_logs (
               id, organization_id, lease_id, action, actor_user_id, actor_email, reason, changes
             ) VALUES ($1, $2, $3, 'created', $4, $5, 'CSV/Excel bulk import', $6);`,
            [
              shortId('lal-'),
              orgId,
              leaseId,
              user.userId,
              user.email,
              JSON.stringify({
                leaseNumber,
                tenantId: resolvedTenantId,
                spaceIds: targetSpaces.map((s) => s.id),
                monthlyRentPaise,
                status: statusRaw,
              }),
            ],
          );
        }

        leaseNumbers.add(normKey(leaseNumber));
        if (statusRaw === 'active') {
          for (const sp of targetSpaces) {
            activeSpaceLease.set(sp.id, leaseNumber);
          }
        }
        createdCount += 1;
        const tenantInfo = tenantById.get(resolvedTenantId);
        pushPreview(previewRows, {
          rowNumber: rec.rowNumber,
          action: 'create',
          identifier: leaseNumber,
          summary: `${tenantInfo?.name ?? ''} -> ${targetSpaces.map((s) => s.identifier).join(', ')} (₹${Math.round(monthlyRentPaise / 100)}/mo)`,
        });
      }

      return {
        entityType: 'leases',
        format,
        dryRun,
        mode,
        totalRows: records.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount: errors.length,
        errors,
        previewRows,
        quotaCheck: null,
      };
    });
  }

  private async importProducts(
    orgId: string,
    user: AuthenticatedUser,
    format: ImportFileFormat,
    records: TabularRecord[],
    dto: RunBulkImportDto,
    dryRun: boolean,
    mode: ImportDuplicateMode,
  ): Promise<ImportExecutionResult> {
    let businessId = dto.businessId?.trim();
    if (!businessId) {
      const bizRes = await this.db.tenantQuery<{ id: string; name: string }>(
        orgId,
        `SELECT id, name FROM public.businesses
         WHERE organization_id = $1 AND status != 'inactive'
         ORDER BY created_at ASC;`,
        [orgId],
      );
      if (bizRes.rows.length === 0) {
        throw new NotFoundException(
          'Create a business/shop first before importing POS products.',
        );
      }
      if (bizRes.rows.length === 1) {
        businessId = bizRes.rows[0].id;
      } else {
        throw new BadRequestException(
          'Workspace has multiple active businesses; select the target POS shop.',
        );
      }
    }

    assertEntityScope(user, 'pos', 'manage', { businessId });

    const invResult = await this.inventory.bulkImportProducts(
      orgId,
      businessId,
      {
        mode,
        stockMode: dto.stockMode ?? 'set',
      },
      {
        dryRun,
        preParsedRecords: records,
      },
    );

    const errMap = new Map<number, ImportRowError>();
    const errors: ImportRowError[] = invResult.errors.map((e) => {
      const mapped: ImportRowError = {
        rowNumber: e.rowNumber,
        identifier: e.sku || e.barcode || `Row ${e.rowNumber}`,
        message: e.message,
      };
      errMap.set(e.rowNumber, mapped);
      return mapped;
    });

    const outcomeMap = new Map(
      (invResult.rowOutcomes ?? []).map((o) => [o.rowNumber, o.action]),
    );
    const previewRows: ImportPreviewRow[] = [];
    for (const rec of records.slice(0, MAX_PREVIEW_ROWS)) {
      const rowErr = errMap.get(rec.rowNumber);
      const ident =
        firstPresentValue(rec.values, [
          'name',
          'product_name',
          'sku',
          'barcode',
        ]) ?? `Row ${rec.rowNumber}`;
      const price = firstPresentValue(rec.values, [
        'selling_price_rupees',
        'selling_price',
        'mrp_rupees',
        'mrp',
      ]);
      if (rowErr) {
        previewRows.push({
          rowNumber: rec.rowNumber,
          action: 'error',
          identifier: rowErr.identifier ?? ident,
          summary: price ? `₹${price}` : 'Invalid product row',
          error: rowErr.message,
        });
      } else {
        previewRows.push({
          rowNumber: rec.rowNumber,
          action: outcomeMap.get(rec.rowNumber) ?? 'create',
          identifier: ident,
          summary: [
            firstPresentValue(rec.values, ['sku', 'barcode']),
            price ? `₹${price}` : undefined,
          ]
            .filter(Boolean)
            .join(' · '),
        });
      }
    }

    return {
      entityType: 'products',
      format,
      dryRun,
      mode,
      totalRows: invResult.totalRows,
      createdCount: invResult.createdCount,
      updatedCount: invResult.updatedCount,
      skippedCount: invResult.skippedCount,
      failedCount: invResult.failedCount,
      errors,
      previewRows,
      quotaCheck: null,
    };
  }
}
