import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { buildXlsxBuffer } from '../common/xlsx.util.js';
import { ImportsService } from './imports.service.js';

const OWNER_USER: AuthenticatedUser = {
  userId: 'user-owner-1',
  email: 'owner@nexestate.in',
  organizationId: 'org-1',
  memberRole: 'owner',
  enabledModules: ['properties', 'tenancy', 'pos', 'finance'],
  scopes: [],
};

function createServiceHarness(opts?: {
  propertyLimit?: number | null;
  spaceLimit?: number | null;
  existingProperties?: Array<{ id: string; name: string; status?: string }>;
  existingBuildings?: Array<{
    id: string;
    propertyId: string;
    name: string;
    status?: string;
  }>;
  existingFloors?: Array<{
    id: string;
    buildingId: string;
    floorNumber: number;
    name: string;
  }>;
  existingSpaces?: Array<{
    id: string;
    floorId: string;
    identifier: string;
    spaceType?: string;
    buildingName?: string;
    propertyId?: string;
    propertyName?: string;
    displayName?: string | null;
    status?: string;
    areaSqFt?: number | null;
    notes?: string | null;
  }>;
  existingTenants?: Array<{
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    tenantType?: string;
    contactPerson?: string | null;
    alternatePhone?: string | null;
    idProofType?: string | null;
    idProofNumber?: string | null;
    permanentAddress?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    notes?: string | null;
    status?: string;
  }>;
  existingLeases?: Array<{ id: string; leaseNumber: string }>;
  occupiedSpaces?: Array<{ spaceId: string; leaseNumber: string }>;
  existingBusinesses?: Array<{ id: string; name: string }>;
  assertCanCreateOverride?: (resource: string) => Promise<void>;
}) {
  const executedQueries: Array<{ sql: string; params: unknown[] }> = [];

  const mockClient = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      executedQueries.push({ sql, params });
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (
        normalized.includes('FROM public.properties') &&
        normalized.includes('SELECT id, name')
      ) {
        return { rows: opts?.existingProperties ?? [] };
      }
      if (
        normalized.includes('FROM public.buildings') &&
        normalized.includes('property_id AS')
      ) {
        return { rows: opts?.existingBuildings ?? [] };
      }
      if (normalized.includes('FROM public.floors')) {
        return { rows: opts?.existingFloors ?? [] };
      }
      if (normalized.includes('JOIN public.floors f ON f.id = s.floor_id')) {
        return {
          rows: (opts?.existingSpaces ?? []).map((s) => ({
            id: s.id,
            identifier: s.identifier,
            spaceType: s.spaceType ?? 'residential',
            buildingName: s.buildingName ?? 'Main Block',
            propertyId: s.propertyId ?? 'prop-1',
            propertyName: s.propertyName ?? 'Greenpark Arcade',
          })),
        };
      }
      if (normalized.includes('FROM public.spaces')) {
        return { rows: opts?.existingSpaces ?? [] };
      }
      if (normalized.includes('FROM public.tenants')) {
        return { rows: opts?.existingTenants ?? [] };
      }
      if (normalized.includes('FROM public.lease_spaces ls')) {
        return { rows: opts?.occupiedSpaces ?? [] };
      }
      if (normalized.includes('FROM public.leases')) {
        return { rows: opts?.existingLeases ?? [] };
      }
      return { rows: [] };
    }),
  };

  const db = {
    tenantQuery: vi.fn(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM public.businesses')) {
        return {
          rows: opts?.existingBusinesses ?? [
            { id: 'biz-1', name: 'Sunrise Mart' },
          ],
        };
      }
      return { rows: [] };
    }),
    tenantTransaction: vi.fn(
      async (
        _orgId: string,
        fn: (client: typeof mockClient) => Promise<unknown>,
      ) => fn(mockClient),
    ),
  };

  const quotas = {
    lockQuotaSlot: vi.fn(async () => undefined),
    assertCanCreate: vi.fn(async (_orgId: string, resource: string) => {
      if (opts?.assertCanCreateOverride) {
        return opts.assertCanCreateOverride(resource);
      }
    }),
    getQuotaContext: vi.fn(async () => ({
      plan: 'starter',
      propertyPlan: 'starter',
      posPlan: 'starter',
      billingExempt: false,
      limits: {
        properties: opts?.propertyLimit === undefined ? 10 : opts.propertyLimit,
        spaces: opts?.spaceLimit === undefined ? 50 : opts.spaceLimit,
        seats: 5,
        posOrdersPerMonth: 500,
        storageMb: 500,
      },
    })),
  };

  const audit = {
    record: vi.fn(async () => undefined),
  };

  const funnel = {
    recordMilestone: vi.fn(async () => undefined),
  };

  const inventory = {
    bulkImportProducts: vi.fn(async () => ({
      totalRows: 2,
      createdCount: 1,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 1,
      dryRun: false,
      errors: [{ rowNumber: 3, sku: 'BAD', message: 'Invalid price.' }],
      rowOutcomes: [{ rowNumber: 2, action: 'create' as const }],
    })),
  };

  const service = new ImportsService(
    db as never,
    quotas as never,
    audit as never,
    funnel as never,
    inventory as never,
  );

  return {
    service,
    db,
    quotas,
    audit,
    funnel,
    inventory,
    executedQueries,
  };
}

describe('ImportsService (P1.3 bulk CSV / Excel importer)', () => {
  it('generates and round-trips property XLSX template without errors in dryRun and commit', async () => {
    const { service, audit, funnel, executedQueries } = createServiceHarness();

    const tpl = service.downloadTemplate(OWNER_USER, 'properties', 'xlsx');
    expect(tpl.filename).toBe('nexestate-properties-template.xlsx');
    expect(tpl.contentType).toContain('spreadsheetml');

    const xlsxBase64 = tpl.data.toString('base64');

    // Dry run must NOT execute INSERT or emit audit/funnel
    const preview = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'properties',
      format: 'xlsx',
      xlsxBase64,
      dryRun: true,
    });
    expect(preview.dryRun).toBe(true);
    expect(preview.totalRows).toBe(2);
    expect(preview.createdCount).toBe(2);
    expect(preview.failedCount).toBe(0);
    expect(preview.quotaCheck?.exceeded).toBe(false);
    expect(
      executedQueries.some((q) =>
        q.sql.includes('INSERT INTO public.properties'),
      ),
    ).toBe(false);
    expect(audit.record).not.toHaveBeenCalled();
    expect(funnel.recordMilestone).not.toHaveBeenCalled();

    // Commit writes rows and emits audit + funnel
    const committed = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'properties',
      format: 'xlsx',
      xlsxBase64,
      dryRun: false,
    });
    expect(committed.createdCount).toBe(2);
    expect(
      executedQueries.filter((q) =>
        q.sql.includes('INSERT INTO public.properties'),
      ),
    ).toHaveLength(2);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'import',
        action: 'import.completed',
        resourceType: 'properties',
      }),
    );
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'first_property_created',
      expect.any(Object),
    );
  });

  it('commits valid property rows while reporting exact per-row validation and duplicate errors', async () => {
    const { service, executedQueries } = createServiceHarness({
      existingProperties: [{ id: 'prop-old', name: 'Existing Tower' }],
    });

    const csvText = [
      'name,address_line1,city,state,pincode,status',
      'Existing Tower,1 MG Road,Bengaluru,Karnataka,560001,active',
      'Bad Pincode Heights,22 Brigade Rd,Bengaluru,Karnataka,012345,active',
      'Banyan Enclave,44 Indiranagar,Bengaluru,Karnataka,560038,active',
    ].join('\n');

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'properties',
      csvText,
      mode: 'skip_existing',
      dryRun: false,
    });

    expect(res.totalRows).toBe(3);
    expect(res.skippedCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(res.createdCount).toBe(1);
    expect(res.errors[0]).toMatchObject({
      rowNumber: 3,
      identifier: 'Bad Pincode Heights',
      field: 'pincode',
    });
    expect(
      executedQueries.filter((q) =>
        q.sql.includes('INSERT INTO public.properties'),
      ),
    ).toHaveLength(1);
  });

  it('flags property quota exhaustion cleanly in dryRun', async () => {
    const { service } = createServiceHarness({
      propertyLimit: 1,
      existingProperties: [{ id: 'prop-1', name: 'Existing Plaza' }],
    });

    const csvText = [
      'name,address_line1,city,state,pincode',
      'Second Plaza,100 Feet Rd,Bengaluru,Karnataka,560038',
    ].join('\n');

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'properties',
      csvText,
      dryRun: true,
    });

    expect(res.failedCount).toBe(1);
    expect(res.errors[0].field).toBe('quota');
    expect(res.quotaCheck).toEqual({
      resource: 'properties',
      used: 1,
      limit: 1,
      requestedNew: 0,
      exceeded: false,
    });
  });

  it('auto-creates missing floors on spaces import and reports missing parent building cleanly', async () => {
    const { service, executedQueries } = createServiceHarness({
      existingProperties: [{ id: 'prop-1', name: 'Greenpark Arcade' }],
      existingBuildings: [
        { id: 'bld-1', propertyId: 'prop-1', name: 'Main Block' },
      ],
      existingFloors: [],
      existingSpaces: [],
    });

    const csvText = [
      'property_name,building_name,floor_number,floor_name,identifier,display_name,space_type,area_sqft',
      'Greenpark Arcade,Main Block,0,Ground Floor,Shop G-01,Corner Shop,shop,450',
      'Greenpark Arcade,Missing Wing,1,First Floor,Flat 101,Flat 101,flat,900',
    ].join('\n');

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'spaces',
      csvText,
      dryRun: false,
    });

    expect(res.createdCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(res.errors[0]).toMatchObject({
      rowNumber: 3,
      field: 'building_name',
    });
    expect(
      executedQueries.some((q) => q.sql.includes('INSERT INTO public.floors')),
    ).toBe(true);
    expect(
      executedQueries.some((q) => q.sql.includes('INSERT INTO public.spaces')),
    ).toBe(true);
  });

  it('imports leases with INR rupees, Excel serial dates, deposits, space occupancy, and conflict checks', async () => {
    const { service, executedQueries, funnel } = createServiceHarness({
      existingTenants: [
        {
          id: 'ten-1',
          name: 'Rohan Kulkarni',
          email: 'rohan@example.in',
          phone: '+91 98450 11223',
        },
      ],
      existingSpaces: [
        {
          id: 'spc-1',
          floorId: 'flr-1',
          identifier: 'Flat 101',
          spaceType: 'residential',
          propertyName: 'Greenpark Arcade',
          buildingName: 'Main Block',
        },
        {
          id: 'spc-busy',
          floorId: 'flr-1',
          identifier: 'Shop G-01',
          spaceType: 'commercial_retail',
          propertyName: 'Greenpark Arcade',
          buildingName: 'Main Block',
        },
      ],
      occupiedSpaces: [{ spaceId: 'spc-busy', leaseNumber: 'LSE-OLD-1' }],
    });

    const xlsx = buildXlsxBuffer([
      {
        name: 'Leases',
        headers: [
          'lease_number',
          'tenant_email',
          'property_name',
          'space_identifier',
          'start_date',
          'end_date',
          'monthly_rent_rupees',
          'deposit_paid_rupees',
          'status',
        ],
        rows: [
          [
            'LSE-NEW-101',
            'rohan@example.in',
            'Greenpark Arcade',
            'Flat 101',
            46113, // Excel serial date -> 2026-04-01
            '2027-03-31',
            '22,000',
            '44000',
            'active',
          ],
          [
            'LSE-NEW-102',
            'rohan@example.in',
            'Greenpark Arcade',
            'Shop G-01',
            '2026-04-01',
            '',
            '35000',
            '0',
            'active',
          ],
        ],
      },
    ]);

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'leases',
      format: 'xlsx',
      xlsxBase64: xlsx.toString('base64'),
      dryRun: false,
    });

    expect(res.createdCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(res.errors[0].rowNumber).toBe(3);
    expect(res.errors[0].message).toContain('LSE-OLD-1');
    expect(
      executedQueries.some((q) => q.sql.includes('INSERT INTO public.leases')),
    ).toBe(true);
    expect(
      executedQueries.some((q) =>
        q.sql.includes('INSERT INTO public.deposit_transactions'),
      ),
    ).toBe(true);
    expect(
      executedQueries.some((q) => q.sql.includes("SET status = 'occupied'")),
    ).toBe(true);
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'first_tenant_or_lease_created',
      expect.any(Object),
    );
  });

  it('delegates POS products import cleanly and enforces module permissions', async () => {
    const posOnlyUser: AuthenticatedUser = {
      userId: 'u-pos',
      email: 'pos@nexestate.in',
      organizationId: 'org-1',
      memberRole: 'owner',
      enabledModules: ['pos'],
      scopes: [],
    };
    const { service, inventory } = createServiceHarness();

    const templates = service.listTemplates(posOnlyUser);
    expect(templates.map((t) => t.entityType)).toEqual(['products']);

    await expect(
      service.executeImport('org-1', posOnlyUser, {
        entityType: 'properties',
        csvText:
          'name,address_line1,city,state,pincode\nA,B,C,Karnataka,560001',
      }),
    ).rejects.toThrow(ForbiddenException);

    const res = await service.executeImport('org-1', posOnlyUser, {
      entityType: 'products',
      csvText: 'name,selling_price_rupees\nChai Pack,130\nBroken,abc',
      dryRun: true,
    });

    expect(inventory.bulkImportProducts).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      { mode: 'upsert', stockMode: 'set' },
      expect.objectContaining({ dryRun: true }),
    );
    expect(res.entityType).toBe('products');
    expect(res.previewRows).toHaveLength(2);
    expect(res.previewRows[0].action).toBe('create');
    expect(res.previewRows[1].action).toBe('error');
  });

  it('rejects uploads with empty data rows', async () => {
    const { service } = createServiceHarness();
    await expect(
      service.executeImport('org-1', OWNER_USER, {
        entityType: 'tenants',
        csvText: 'name,phone,email\n',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates buildings against existing properties and skips in-file duplicates', async () => {
    const { service, executedQueries } = createServiceHarness({
      existingProperties: [{ id: 'prop-1', name: 'Greenpark Arcade' }],
    });

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'buildings',
      csvText:
        'property_name,name,status\nGreenpark Arcade,Main Block,active\nGreenpark Arcade,Main Block,active\nMissing Prop,West Wing,active',
    });

    expect(res.createdCount).toBe(1);
    expect(res.skippedCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(res.errors[0].field).toBe('property_name');
    expect(
      executedQueries.filter((q) =>
        q.sql.includes('INSERT INTO public.buildings'),
      ),
    ).toHaveLength(1);
  });

  it('reports ambiguous tenant name matches instead of silently picking one', async () => {
    const { service } = createServiceHarness({
      existingTenants: [
        { id: 'ten-1', name: 'Ramesh Kumar', email: null, phone: '9000000001' },
        { id: 'ten-2', name: 'Ramesh Kumar', email: null, phone: '9000000002' },
      ],
    });

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'tenants',
      csvText: 'name\nRamesh Kumar',
    });

    expect(res.createdCount).toBe(0);
    expect(res.failedCount).toBe(1);
    expect(res.errors[0].field).toBe('name');
  });

  it('preserves existing tenant fields on upsert when the row omits them', async () => {
    const { service, executedQueries } = createServiceHarness({
      existingTenants: [
        {
          id: 'ten-3',
          name: 'Priya Nair',
          email: 'priya@example.in',
          phone: '9000000003',
          tenantType: 'company',
          status: 'active',
        },
      ],
    });

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'tenants',
      mode: 'upsert',
      csvText: 'name,email\nPriya Nair,priya@example.in',
    });

    expect(res.updatedCount).toBe(1);
    const update = executedQueries.find((q) =>
      q.sql.includes('UPDATE public.tenants'),
    );
    expect(update?.params[2]).toBe('company');
    expect(update?.params[5]).toBe('9000000003');
  });

  it('preserves space fields on upsert and refuses to free an occupied space', async () => {
    const { service, executedQueries } = createServiceHarness({
      existingProperties: [{ id: 'prop-1', name: 'Greenpark Arcade' }],
      existingBuildings: [
        { id: 'bld-1', propertyId: 'prop-1', name: 'Main Block' },
      ],
      existingFloors: [
        {
          id: 'flr-1',
          buildingId: 'bld-1',
          floorNumber: 0,
          name: 'Ground Floor',
        },
      ],
      existingSpaces: [
        {
          id: 'spc-1',
          floorId: 'flr-1',
          identifier: 'Flat 101',
          spaceType: 'residential',
          displayName: '2BHK East',
          status: 'occupied',
          areaSqFt: 950,
          notes: 'keep me',
        },
      ],
    });

    const res = await service.executeImport('org-1', OWNER_USER, {
      entityType: 'spaces',
      mode: 'upsert',
      csvText:
        'property_name,identifier,status\nGreenpark Arcade,Flat 101,\nGreenpark Arcade,Flat 101,available',
    });

    // Row 1 merges absent columns from the existing space; row 2 explicitly
    // tries to free the occupied space and must be a row error, not a write.
    expect(res.updatedCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(res.errors[0].field).toBe('status');
    const updates = executedQueries.filter((q) =>
      q.sql.includes('UPDATE public.spaces'),
    );
    expect(updates).toHaveLength(1);
    expect(updates[0].params[4]).toBe('occupied');
    expect(updates[0].params[5]).toBe(950);
    expect(updates[0].params[6]).toBe('keep me');
  });

  it('turns out-of-scope property rows into row errors instead of aborting the batch', async () => {
    const scopedUser: AuthenticatedUser = {
      ...OWNER_USER,
      userId: 'user-scoped',
      memberRole: 'staff',
      scopes: [
        {
          id: 'scope-1',
          module: 'properties',
          scopeType: 'property',
          scopeId: 'prop-other',
          accessLevel: 'manage',
        },
      ],
    };
    const { service } = createServiceHarness({
      existingProperties: [{ id: 'prop-1', name: 'Greenpark Arcade' }],
    });

    const res = await service.executeImport('org-1', scopedUser, {
      entityType: 'buildings',
      csvText: 'property_name,name\nGreenpark Arcade,Main Block',
    });

    expect(res.createdCount).toBe(0);
    expect(res.failedCount).toBe(1);
    expect(res.errors[0].field).toBe('property_id');
  });

  it('rejects leases upsert mode explicitly', async () => {
    const { service } = createServiceHarness();
    await expect(
      service.executeImport('org-1', OWNER_USER, {
        entityType: 'leases',
        mode: 'upsert',
        csvText: 'tenant_name\nAnyone',
      }),
    ).rejects.toThrow(/Upsert mode is not supported for leases/);
  });
});
