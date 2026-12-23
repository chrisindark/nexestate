import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { isOrganizationOwner } from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getTodayKolkata } from '../common/date.util.js';
import type { AppModuleKey } from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { autoDetectBarcodeKind } from '../inventory/barcode.util.js';
import { QuotaExceededException } from '../quotas/quota-exceeded.exception.js';
import { QuotasService } from '../quotas/quotas.service.js';
import {
  type DemoCounts,
  type DemoMode,
  type DemoResetResult,
  type DemoSeedResult,
  type DemoStatus,
  type OnboardingChecklistStatus,
} from './demo.types.js';

interface DemoSeedRecordRow {
  table_name: string;
  record_id: string;
}

const SAMPLE_POS_PRODUCTS = [
  {
    name: 'Masala Chai Mix (250g)',
    sku: 'DEMO-CHAI-250',
    barcode: '8901030700019',
    category: 'Tea & Coffee',
    brand: 'Nilgiri Gold',
    packSize: '250g',
    hsnSacCode: '0902',
    costPricePaise: 8500,
    mrpPaise: 12000,
    sellingPricePaise: 11000,
    gstRateBps: 500,
    taxInclusive: true,
    stock: 40,
    unit: 'packet',
  },
  {
    name: 'Artisan Filter Coffee (200g)',
    sku: 'DEMO-COFF-200',
    barcode: '8901030700026',
    category: 'Tea & Coffee',
    brand: 'Coorg Roast',
    packSize: '200g',
    hsnSacCode: '0901',
    costPricePaise: 12500,
    mrpPaise: 18000,
    sellingPricePaise: 16500,
    gstRateBps: 500,
    taxInclusive: true,
    stock: 25,
    unit: 'packet',
  },
  {
    name: 'Classic Salted Chips (50g)',
    sku: 'DEMO-CHIPS-50',
    barcode: '8901030700033',
    category: 'Snacks',
    brand: 'CrispCo',
    packSize: '50g',
    hsnSacCode: '2106',
    costPricePaise: 1400,
    mrpPaise: 2000,
    sellingPricePaise: 2000,
    gstRateBps: 1200,
    taxInclusive: true,
    stock: 60,
    unit: 'packet',
  },
  {
    name: 'Mineral Water Bottle (1L)',
    sku: 'DEMO-WATER-1L',
    barcode: '8901030700040',
    category: 'Beverages',
    brand: 'AquaPure',
    packSize: '1L',
    hsnSacCode: '2201',
    costPricePaise: 1200,
    mrpPaise: 2000,
    sellingPricePaise: 2000,
    gstRateBps: 1800,
    taxInclusive: true,
    stock: 50,
    unit: 'piece',
  },
  {
    name: 'Chai Premix Sachet (Single)',
    sku: 'DEMO-CHAI-SAC',
    barcode: '8901030700057',
    category: 'Ingredients',
    brand: 'Nilgiri Gold',
    packSize: '15g',
    hsnSacCode: '2101',
    costPricePaise: 600,
    mrpPaise: 1000,
    sellingPricePaise: 1000,
    gstRateBps: 500,
    taxInclusive: true,
    stock: 100,
    unit: 'piece',
  },
] as const;

const RESET_DELETE_ORDER: ReadonlyArray<{
  table: string;
  archiveSql?: string;
}> = [
  {
    table: 'rent_charges',
    archiveSql: `UPDATE public.rent_charges SET status = 'void', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  { table: 'lease_term_history' },
  { table: 'lease_spaces' },
  {
    table: 'leases',
    archiveSql: `UPDATE public.leases SET status = 'void', void_reason = 'Sample data reset', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  {
    table: 'tenants',
    archiveSql: `UPDATE public.tenants SET status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  {
    table: 'lodge_rooms',
    archiveSql: `UPDATE public.lodge_rooms SET is_sellable = FALSE, operational_status = 'maintenance', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  {
    table: 'dorm_beds',
    archiveSql: `UPDATE public.dorm_beds SET is_sellable = FALSE, operational_status = 'maintenance', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  {
    table: 'dorm_rooms',
    archiveSql: `UPDATE public.dorm_rooms SET operational_status = 'maintenance', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  { table: 'otc_item_recipes' },
  {
    table: 'otc_items',
    archiveSql: `UPDATE public.otc_items SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  { table: 'inventory_transactions' },
  {
    table: 'products',
    archiveSql: `UPDATE public.products SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  { table: 'business_space_assignments' },
  {
    table: 'businesses',
    archiveSql: `UPDATE public.businesses SET status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  // Finance defaults created by seeding (tracked only when actually
  // inserted) — attempted late because live transactions may reference them.
  {
    table: 'finance_accounts',
    archiveSql: `UPDATE public.finance_accounts SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  {
    table: 'finance_categories',
    archiveSql: `UPDATE public.finance_categories SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  {
    table: 'spaces',
    archiveSql: `UPDATE public.spaces SET status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  { table: 'floors' },
  {
    table: 'buildings',
    archiveSql: `UPDATE public.buildings SET status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
  {
    table: 'properties',
    archiveSql: `UPDATE public.properties SET status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2;`,
  },
];

function emptyCounts(): DemoCounts {
  return {
    properties: 0,
    spaces: 0,
    businesses: 0,
    products: 0,
    otcItems: 0,
    tenants: 0,
    leases: 0,
    rentCharges: 0,
    lodgeRooms: 0,
    dormBeds: 0,
  };
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * Resettable Demo Portfolio & Sample POS Catalog (P1.5).
 *
 * Every seeded record is tracked in `public.demo_seed_records` inside an
 * organization-scoped transaction so seeding is idempotent and resetting
 * cleanly removes demo data without touching user-created records.
 */
@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly quotas: QuotasService,
    private readonly audit: AuditService,
    private readonly funnel: FunnelService,
  ) {}

  private assertOwner(user: AuthenticatedUser): void {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can load or reset sample workspace data.',
      );
    }
  }

  private resolveDefaultMode(enabledModules: AppModuleKey[]): DemoMode {
    const hasProp = enabledModules.includes('properties');
    const hasPos = enabledModules.includes('pos');
    if (hasProp && hasPos) return 'full';
    if (!hasProp && hasPos) return 'pos';
    // Property-only, plus lodge/dormitory-only presets whose sample rooms
    // and beds are property-mode records.
    return 'property';
  }

  private async trackDemoRecord(
    client: pg.PoolClient,
    orgId: string,
    tableName: string,
    recordId: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO public.demo_seed_records (id, organization_id, table_name, record_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (organization_id, table_name, record_id) DO NOTHING;`,
      [randomUUID(), orgId, tableName, recordId],
    );
  }

  private async readStatusInTx(
    client: pg.PoolClient,
    orgId: string,
  ): Promise<DemoStatus> {
    const [orgRes, seedRes, checklistRes] = await Promise.all([
      client.query<{
        demoSeededAt: Date | string | null;
        demoMode: DemoMode | null;
      }>(
        `SELECT demo_seeded_at AS "demoSeededAt", demo_mode AS "demoMode"
         FROM public.organizations
         WHERE id = $1
         LIMIT 1;`,
        [orgId],
      ),
      client.query<{ table_name: string; cnt: number }>(
        `SELECT table_name, COUNT(*)::int AS cnt
         FROM public.demo_seed_records
         WHERE organization_id = $1
         GROUP BY table_name;`,
        [orgId],
      ),
      client.query<OnboardingChecklistStatus>(
        `SELECT
           EXISTS(SELECT 1 FROM public.properties WHERE organization_id = $1 AND status != 'inactive') AS "hasProperty",
           EXISTS(SELECT 1 FROM public.spaces WHERE organization_id = $1 AND status != 'inactive') AS "hasSpace",
           EXISTS(SELECT 1 FROM public.businesses WHERE organization_id = $1 AND status != 'inactive') AS "hasBusiness",
           (
             EXISTS(SELECT 1 FROM public.tenants WHERE organization_id = $1 AND status != 'inactive')
             OR EXISTS(SELECT 1 FROM public.leases WHERE organization_id = $1 AND status != 'void')
           ) AS "hasTenantOrLease",
           EXISTS(SELECT 1 FROM public.rent_payments WHERE organization_id = $1 AND status = 'posted') AS "hasRentPayment",
           EXISTS(SELECT 1 FROM public.products WHERE organization_id = $1 AND is_active = TRUE) AS "hasPosProduct",
           EXISTS(SELECT 1 FROM public.sales_orders WHERE organization_id = $1 AND status = 'COMPLETED') AS "hasPosCheckout";`,
        [orgId],
      ),
    ]);

    const counts = emptyCounts();
    for (const row of seedRes.rows) {
      if (row.table_name === 'properties') counts.properties = row.cnt;
      else if (row.table_name === 'spaces') counts.spaces = row.cnt;
      else if (row.table_name === 'businesses') counts.businesses = row.cnt;
      else if (row.table_name === 'products') counts.products = row.cnt;
      else if (row.table_name === 'otc_items') counts.otcItems = row.cnt;
      else if (row.table_name === 'tenants') counts.tenants = row.cnt;
      else if (row.table_name === 'leases') counts.leases = row.cnt;
      else if (row.table_name === 'rent_charges') counts.rentCharges = row.cnt;
      else if (row.table_name === 'lodge_rooms') counts.lodgeRooms = row.cnt;
      else if (row.table_name === 'dorm_beds') counts.dormBeds = row.cnt;
    }

    const org = orgRes.rows[0];
    const demoSeededAt = toIso(org?.demoSeededAt);
    const checklist: OnboardingChecklistStatus = checklistRes.rows[0] ?? {
      hasProperty: false,
      hasSpace: false,
      hasBusiness: false,
      hasTenantOrLease: false,
      hasRentPayment: false,
      hasPosProduct: false,
      hasPosCheckout: false,
    };

    return {
      // Seeded-at is the source of truth: tracked rows can remain after a
      // partial reset (residuals with live references) and must not block
      // re-seeding or read as an active dataset.
      demoSeeded: Boolean(demoSeededAt),
      demoSeededAt,
      demoMode: org?.demoMode ?? null,
      counts,
      checklist,
    };
  }

  async getStatus(user: AuthenticatedUser): Promise<DemoStatus> {
    this.assertOwner(user);
    const orgId = user.organizationId;
    return this.db.tenantTransaction(orgId, (client) =>
      this.readStatusInTx(client, orgId),
    );
  }

  async seed(
    user: AuthenticatedUser,
    requestedMode?: DemoMode,
  ): Promise<DemoSeedResult> {
    this.assertOwner(user);
    const orgId = user.organizationId;

    const { result, seededMode } = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtextextended($1, 0));`,
          [`demo:${orgId}`],
        );

        const current = await this.readStatusInTx(client, orgId);
        if (current.demoSeeded) {
          return {
            result: { ...current, seededNow: false },
            seededMode: null as DemoMode | null,
          };
        }

        const orgRowRes = await client.query<{ enabled_modules: unknown }>(
          `SELECT enabled_modules FROM public.organizations WHERE id = $1 LIMIT 1;`,
          [orgId],
        );
        const rawModules = orgRowRes.rows[0]?.enabled_modules;
        const enabledModules: AppModuleKey[] = Array.isArray(rawModules)
          ? rawModules.filter((m): m is AppModuleKey => typeof m === 'string')
          : ['properties', 'businesses', 'tenancy', 'finance', 'pos'];

        const mode = requestedMode ?? this.resolveDefaultMode(enabledModules);
        const includeProperty = mode === 'full' || mode === 'property';
        const includePos = mode === 'full' || mode === 'pos';

        if (requestedMode) {
          // An explicitly requested mode must match the workspace's enabled
          // modules; the auto-selected default above already does. (The
          // property-mode default for lodge/dormitory-only presets is
          // intentional sample infrastructure and is not rejected.)
          if (includeProperty && !enabledModules.includes('properties')) {
            throw new BadRequestException(
              `Sample ${mode} data requires the properties module, which is not enabled for this workspace.`,
            );
          }
          if (includePos && !enabledModules.includes('pos')) {
            throw new BadRequestException(
              `Sample ${mode} data requires the pos module, which is not enabled for this workspace.`,
            );
          }
        }

        if (includeProperty) {
          await this.quotas.lockQuotaSlot(client, orgId, 'properties');
          await this.quotas.assertCanCreate(orgId, 'properties', client);

          await this.quotas.lockQuotaSlot(client, orgId, 'spaces');
          const quotaCtx = await this.quotas.getQuotaContext(orgId, client);
          if (quotaCtx.limits.spaces !== null) {
            const spaceCountRes = await client.query<{ cnt: number }>(
              `SELECT COUNT(*)::int AS cnt FROM public.spaces
               WHERE organization_id = $1 AND status != 'inactive';`,
              [orgId],
            );
            const usedSpaces = spaceCountRes.rows[0]?.cnt ?? 0;
            const neededSpaces = 5;
            if (usedSpaces + neededSpaces > quotaCtx.limits.spaces) {
              throw new QuotaExceededException({
                organizationId: orgId,
                resource: 'spaces',
                limit: quotaCtx.limits.spaces,
                used: usedSpaces,
                plan: quotaCtx.propertyPlan,
              });
            }
          }
        }

        const today = getTodayKolkata();
        const yearMonth = today.slice(0, 7);
        const periodStart = `${yearMonth}-01`;
        const periodEnd = `${yearMonth}-28`;
        const nextYearDate = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
        const shortSuffix = randomUUID().slice(0, 8);

        let retailSpaceId: string | null = null;
        let residentialSpaceId: string | null = null;
        let lodgeSpaceId: string | null = null;
        let dormSpaceId: string | null = null;

        if (includeProperty) {
          const propertyId = `prop-demo-${shortSuffix}`;
          const buildingId = `bld-demo-${shortSuffix}`;
          const groundFloorId = `flr-demo-g-${shortSuffix}`;
          const firstFloorId = `flr-demo-1-${shortSuffix}`;

          await client.query(
            `INSERT INTO public.properties (
               id, organization_id, name, address_line1, city, state, pincode, status
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active');`,
            [
              propertyId,
              orgId,
              'Sunrise Residency & Plaza (Demo)',
              '42 MG Road, Indiranagar',
              'Bengaluru',
              'Karnataka',
              '560038',
            ],
          );
          await this.trackDemoRecord(client, orgId, 'properties', propertyId);

          await client.query(
            `INSERT INTO public.buildings (id, organization_id, property_id, name, status)
             VALUES ($1, $2, $3, 'Main Block', 'active');`,
            [buildingId, orgId, propertyId],
          );
          await this.trackDemoRecord(client, orgId, 'buildings', buildingId);

          await client.query(
            `INSERT INTO public.floors (id, organization_id, building_id, floor_number, name)
             VALUES ($1, $2, $3, 0, 'Ground Floor'), ($4, $2, $3, 1, 'First Floor');`,
            [groundFloorId, orgId, buildingId, firstFloorId],
          );
          await this.trackDemoRecord(client, orgId, 'floors', groundFloorId);
          await this.trackDemoRecord(client, orgId, 'floors', firstFloorId);

          retailSpaceId = `spc-demo-g01-${shortSuffix}`;
          const foodSpaceId = `spc-demo-g02-${shortSuffix}`;
          residentialSpaceId = `spc-demo-101-${shortSuffix}`;
          lodgeSpaceId = `spc-demo-102-${shortSuffix}`;
          dormSpaceId = `spc-demo-d01-${shortSuffix}`;

          const spacesToSeed = [
            {
              id: retailSpaceId,
              floorId: groundFloorId,
              identifier: 'Shop G-01',
              displayName: 'Corner Mart (Ground)',
              spaceType: 'commercial_retail',
              status: includePos ? 'occupied' : 'available',
            },
            {
              id: foodSpaceId,
              floorId: groundFloorId,
              identifier: 'Shop G-02',
              displayName: 'Chai & Cafe Counter',
              spaceType: 'commercial_food',
              status: 'available',
            },
            {
              id: residentialSpaceId,
              floorId: firstFloorId,
              identifier: 'Flat 101',
              displayName: '2BHK East Wing',
              spaceType: 'residential',
              status: 'occupied',
            },
            {
              id: lodgeSpaceId,
              floorId: firstFloorId,
              identifier: 'Room 102',
              displayName: 'Deluxe Room 102',
              spaceType: 'accommodation',
              status: 'available',
            },
            {
              id: dormSpaceId,
              floorId: firstFloorId,
              identifier: 'Bed D-01',
              displayName: 'Dormitory Bed D-01',
              spaceType: 'accommodation',
              status: 'available',
            },
          ];

          for (const sp of spacesToSeed) {
            await client.query(
              `INSERT INTO public.spaces (
                 id, organization_id, floor_id, identifier, display_name, space_type, status
               ) VALUES ($1, $2, $3, $4, $5, $6, $7);`,
              [
                sp.id,
                orgId,
                sp.floorId,
                sp.identifier,
                sp.displayName,
                sp.spaceType,
                sp.status,
              ],
            );
            await this.trackDemoRecord(client, orgId, 'spaces', sp.id);
          }

          // Sample tenant, active lease, and open rent charge
          const tenantId = `ten-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.tenants (
               id, organization_id, tenant_type, name, phone, email, status
             ) VALUES ($1, $2, 'individual', 'Aarav Sharma (Demo)', '+91 98450 00001', 'aarav.demo@example.in', 'active');`,
            [tenantId, orgId],
          );
          await this.trackDemoRecord(client, orgId, 'tenants', tenantId);

          const leaseId = `lse-demo-${shortSuffix}`;
          const leaseNumber = `LSE-DEMO-${shortSuffix.toUpperCase()}`;
          await client.query(
            `INSERT INTO public.leases (
               id, organization_id, tenant_id, lease_number, lease_type,
               start_date, end_date, monthly_rent_paise, security_deposit_paise,
               deposit_paid_paise, billing_frequency, due_day, status
             ) VALUES ($1, $2, $3, $4, 'residential', $5, $6, 1800000, 3600000, 3600000, 'monthly', 5, 'active');`,
            [leaseId, orgId, tenantId, leaseNumber, periodStart, nextYearDate],
          );
          await this.trackDemoRecord(client, orgId, 'leases', leaseId);

          const leaseSpaceId = `lsp-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.lease_spaces (
               id, organization_id, lease_id, space_id, allocated_rent_paise, start_date, status
             ) VALUES ($1, $2, $3, $4, 1800000, $5, 'active');`,
            [leaseSpaceId, orgId, leaseId, residentialSpaceId, periodStart],
          );
          await this.trackDemoRecord(
            client,
            orgId,
            'lease_spaces',
            leaseSpaceId,
          );

          const termHistoryId = `lth-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.lease_term_history (
               id, organization_id, lease_id, effective_from, monthly_rent_paise,
               security_deposit_paise, billing_frequency, due_day, change_reason, changed_by
             ) VALUES ($1, $2, $3, $4, 1800000, 3600000, 'monthly', 5, 'Demo initial lease terms', $5);`,
            [termHistoryId, orgId, leaseId, periodStart, user.userId],
          );
          await this.trackDemoRecord(
            client,
            orgId,
            'lease_term_history',
            termHistoryId,
          );

          const chargeId = `chg-demo-${shortSuffix}`;
          const chargeNumber = `CHG-DEMO-${shortSuffix.toUpperCase()}`;
          await client.query(
            `INSERT INTO public.rent_charges (
               id, organization_id, lease_id, tenant_id, charge_number, charge_type,
               period_start, period_end, due_date, base_amount_paise, adjustment_paise,
               net_amount_paise, paid_amount_paise, status, notes
             ) VALUES ($1, $2, $3, $4, $5, 'rent', $6, $7, $8, 1800000, 0, 1800000, 0, 'pending', 'Sample monthly rent charge');`,
            [
              chargeId,
              orgId,
              leaseId,
              tenantId,
              chargeNumber,
              periodStart,
              periodEnd,
              today,
            ],
          );
          await this.trackDemoRecord(client, orgId, 'rent_charges', chargeId);

          // Sample Lodge room & Dormitory bed linked to spaces
          const lodgeRoomId = `lrm-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.lodge_rooms (
               id, organization_id, space_id, room_category, bed_count, max_occupancy,
               base_nightly_rate_paise, is_sellable, operational_status, housekeeping_status, notes
             ) VALUES ($1, $2, $3, 'deluxe', 1, 2, 220000, TRUE, 'available', 'clean', 'Sample lodge room');`,
            [lodgeRoomId, orgId, lodgeSpaceId],
          );
          await this.trackDemoRecord(client, orgId, 'lodge_rooms', lodgeRoomId);

          const dormRoomId = `drm-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.dorm_rooms (
               id, organization_id, space_id, room_number, room_name,
               gender_policy, operational_status, housekeeping_status, notes
             ) VALUES ($1, $2, $3, 'D-01', 'Dorm Hall A', 'mixed', 'available', 'clean', 'Sample dormitory room');`,
            [dormRoomId, orgId, dormSpaceId],
          );
          await this.trackDemoRecord(client, orgId, 'dorm_rooms', dormRoomId);

          const dormBedId = `dbd-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.dorm_beds (
               id, organization_id, dorm_room_id, bed_identifier, bed_name,
               bed_type, gender_policy,
               monthly_fee_paise, daily_fee_paise, security_deposit_paise,
               is_sellable, operational_status, housekeeping_status, notes
             ) VALUES ($1, $2, $3, 'B-01', 'Lower Bunk', 'lower_bunk', 'mixed', 650000, 35000, 500000, TRUE, 'available', 'clean', 'Sample dormitory bed');`,
            [dormBedId, orgId, dormRoomId],
          );
          await this.trackDemoRecord(client, orgId, 'dorm_beds', dormBedId);
        }

        if (includePos) {
          // Ensure default finance accounts & category exist so immediate checkout succeeds
          const defaultAccounts = [
            { name: 'Cash Drawer', type: 'cash' },
            { name: 'Primary Bank Account', type: 'bank' },
            { name: 'UPI Business Account', type: 'upi' },
          ];
          for (const acc of defaultAccounts) {
            const accRes = await client.query<{ id: string }>(
              `INSERT INTO public.finance_accounts (id, organization_id, name, account_type, opening_balance_paise)
               VALUES ($1, $2, $3, $4, 0)
               ON CONFLICT (organization_id, name) DO NOTHING
               RETURNING id;`,
              [`facc-${randomUUID().slice(0, 12)}`, orgId, acc.name, acc.type],
            );
            // Track only defaults this seeding actually created, so reset
            // never removes accounts the workspace already had.
            const createdAccountId = accRes.rows[0]?.id;
            if (createdAccountId) {
              await this.trackDemoRecord(
                client,
                orgId,
                'finance_accounts',
                createdAccountId,
              );
            }
          }
          const categoryRes = await client.query<{ id: string }>(
            `INSERT INTO public.finance_categories (id, organization_id, name, kind, is_system)
             VALUES ($1, $2, 'Retail & Cafe Sales', 'income', TRUE)
             ON CONFLICT (organization_id, kind, name) DO NOTHING
             RETURNING id;`,
            [`fcat-${randomUUID().slice(0, 12)}`, orgId],
          );
          const createdCategoryId = categoryRes.rows[0]?.id;
          if (createdCategoryId) {
            await this.trackDemoRecord(
              client,
              orgId,
              'finance_categories',
              createdCategoryId,
            );
          }

          const businessId = `biz-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.businesses (
               id, organization_id, name, business_type, contact_name, contact_phone,
               gstin, address, state_name, status
             ) VALUES (
               $1, $2, 'Sunrise Mart & Cafe (Demo)', 'retail_fmcg',
               'Kavya Nair', '+91 98450 00002',
               '29ABCDE1234F1ZW', 'Shop G-01, 42 MG Road, Indiranagar, Bengaluru 560038',
               'Karnataka', 'active'
             );`,
            [businessId, orgId],
          );
          await this.trackDemoRecord(client, orgId, 'businesses', businessId);

          if (retailSpaceId) {
            const assignId = `bsa-demo-${shortSuffix}`;
            await client.query(
              `INSERT INTO public.business_space_assignments (
                 id, organization_id, business_id, space_id, start_date, status
               ) VALUES ($1, $2, $3, $4, $5, 'active');`,
              [assignId, orgId, businessId, retailSpaceId, periodStart],
            );
            await this.trackDemoRecord(
              client,
              orgId,
              'business_space_assignments',
              assignId,
            );
          }

          let recipeIngredientId: string | null = null;
          for (const item of SAMPLE_POS_PRODUCTS) {
            const productId = `prd-demo-${randomUUID().slice(0, 12)}`;
            const barcodeKind = autoDetectBarcodeKind(item.barcode);
            await client.query(
              `INSERT INTO public.products (
                 id, business_id, organization_id, name, sku, barcode, barcode_kind,
                 category, cost_price_paise, mrp_paise, selling_price_paise,
                 gst_rate_bps, tax_inclusive, hsn_sac_code, brand, pack_size,
                 current_stock, low_stock_threshold, unit, is_active
               ) VALUES (
                 $1, $2, $3, $4, $5, $6, $7,
                 $8, $9, $10, $11,
                 $12, $13, $14, $15, $16,
                 $17, 10, $18, TRUE
               );`,
              [
                productId,
                businessId,
                orgId,
                item.name,
                item.sku,
                item.barcode,
                barcodeKind,
                item.category,
                item.costPricePaise,
                item.mrpPaise,
                item.sellingPricePaise,
                item.gstRateBps,
                item.taxInclusive,
                item.hsnSacCode,
                item.brand,
                item.packSize,
                item.stock,
                item.unit,
              ],
            );
            await this.trackDemoRecord(client, orgId, 'products', productId);

            if (item.sku === 'DEMO-CHAI-SAC') {
              recipeIngredientId = productId;
            }

            const txId = `itx-demo-${randomUUID().slice(0, 12)}`;
            await client.query(
              `INSERT INTO public.inventory_transactions (
                 id, business_id, product_id, type, quantity, balance_after,
                 reference_id, notes, created_by
               ) VALUES ($1, $2, $3, 'STOCK_IN', $4, $4, 'DEMO-OPENING', 'Sample catalog opening stock', $5);`,
              [txId, businessId, productId, item.stock, user.userId],
            );
            await this.trackDemoRecord(
              client,
              orgId,
              'inventory_transactions',
              txId,
            );
          }

          // Saved OTC / Cafe menu item + Recipe BOM deduction
          const otcItemId = `otc-demo-${shortSuffix}`;
          await client.query(
            `INSERT INTO public.otc_items (
               id, business_id, organization_id, name, category,
               default_price_paise, gst_rate_bps, tax_inclusive, sort_order, is_active
             ) VALUES ($1, $2, $3, 'Hot Masala Chai (Cup)', 'Cafe', 2500, 500, TRUE, 1, TRUE);`,
            [otcItemId, businessId, orgId],
          );
          await this.trackDemoRecord(client, orgId, 'otc_items', otcItemId);

          if (recipeIngredientId) {
            const recipeId = `rec-demo-${shortSuffix}`;
            await client.query(
              `INSERT INTO public.otc_item_recipes (
                 id, organization_id, business_id, otc_item_id, ingredient_product_id, quantity_per_unit
               ) VALUES ($1, $2, $3, $4, $5, 1);`,
              [recipeId, orgId, businessId, otcItemId, recipeIngredientId],
            );
            await this.trackDemoRecord(
              client,
              orgId,
              'otc_item_recipes',
              recipeId,
            );
          }
        }

        await client.query(
          `UPDATE public.organizations
           SET demo_seeded_at = CURRENT_TIMESTAMP,
               demo_mode = $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [orgId, mode],
        );

        const nextStatus = await this.readStatusInTx(client, orgId);
        return {
          result: { ...nextStatus, seededNow: true },
          seededMode: mode,
        };
      },
    );

    if (result.seededNow && seededMode) {
      await this.funnel.recordMilestone(orgId, 'demo_seeded', {
        actorUserId: user.userId,
        metadata: { mode: seededMode },
      });
      await this.audit.record({
        category: 'onboarding',
        action: 'onboarding.demo_seeded',
        organizationId: orgId,
        user,
        resourceType: 'organization',
        resourceId: orgId,
        metadata: { mode: seededMode, counts: result.counts },
      });
    }

    return result;
  }

  async reset(user: AuthenticatedUser): Promise<DemoResetResult> {
    this.assertOwner(user);
    const orgId = user.organizationId;

    const { status, removedCount, archivedCount, residualCount } =
      await this.db.tenantTransaction(orgId, async (client) => {
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtextextended($1, 0));`,
          [`demo:${orgId}`],
        );

        const trackedRes = await client.query<DemoSeedRecordRow>(
          `SELECT table_name, record_id
           FROM public.demo_seed_records
           WHERE organization_id = $1;`,
          [orgId],
        );

        const byTable = new Map<string, string[]>();
        for (const row of trackedRes.rows) {
          const list = byTable.get(row.table_name) ?? [];
          list.push(row.record_id);
          byTable.set(row.table_name, list);
        }

        let removed = 0;
        let archived = 0;
        let residual = 0;

        const untrack = async (table: string, recordId: string) => {
          await client.query(
            `DELETE FROM public.demo_seed_records
             WHERE organization_id = $1 AND table_name = $2 AND record_id = $3;`,
            [orgId, table, recordId],
          );
        };

        for (const step of RESET_DELETE_ORDER) {
          const ids = byTable.get(step.table);
          if (!ids || ids.length === 0) continue;

          for (const id of ids) {
            await client.query('SAVEPOINT demo_reset_item;');
            try {
              const delSql =
                step.table === 'inventory_transactions'
                  ? `DELETE FROM public.inventory_transactions WHERE id = $2 AND EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.organization_id = $1);`
                  : `DELETE FROM public.${step.table} WHERE organization_id = $1 AND id = $2;`;
              const delRes = await client.query(delSql, [orgId, id]);
              await client.query('RELEASE SAVEPOINT demo_reset_item;');
              removed += delRes.rowCount ?? 0;
              // Deleting the tracking row is part of the same transaction:
              // if anything later rolls back, tracking is restored too.
              // A zero rowcount means the record was already gone.
              await untrack(step.table, id);
            } catch (deleteError) {
              await client.query('ROLLBACK TO SAVEPOINT demo_reset_item;');
              await client.query('RELEASE SAVEPOINT demo_reset_item;');
              const deleteMessage =
                deleteError instanceof Error
                  ? deleteError.message
                  : String(deleteError);
              if (!step.archiveSql) {
                residual += 1;
                this.logger.warn(
                  `Demo reset could not remove ${step.table}/${id} and no archive path exists; keeping it tracked: ${deleteMessage}`,
                );
                continue;
              }
              await client.query('SAVEPOINT demo_reset_archive;');
              try {
                const archRes = await client.query(step.archiveSql, [
                  orgId,
                  id,
                ]);
                await client.query('RELEASE SAVEPOINT demo_reset_archive;');
                if ((archRes.rowCount ?? 0) > 0) {
                  archived += archRes.rowCount ?? 0;
                  await untrack(step.table, id);
                } else {
                  residual += 1;
                  this.logger.warn(
                    `Demo reset could not archive ${step.table}/${id}; keeping it tracked.`,
                  );
                }
              } catch (archiveError) {
                await client.query('ROLLBACK TO SAVEPOINT demo_reset_archive;');
                await client.query('RELEASE SAVEPOINT demo_reset_archive;');
                residual += 1;
                const archiveMessage =
                  archiveError instanceof Error
                    ? archiveError.message
                    : String(archiveError);
                this.logger.warn(
                  `Demo reset could not archive ${step.table}/${id}; keeping it tracked: ${archiveMessage}`,
                );
              }
            }
          }
        }

        // Drop tracking rows for tables no longer in the reset order;
        // anything still tracked above is a reported residual, not swept.
        await client.query(
          `DELETE FROM public.demo_seed_records
           WHERE organization_id = $1 AND NOT (table_name = ANY($2::varchar[]));`,
          [orgId, RESET_DELETE_ORDER.map((step) => step.table)],
        );

        await client.query(
          `UPDATE public.organizations
           SET demo_seeded_at = NULL,
               demo_mode = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [orgId],
        );

        const nextStatus = await this.readStatusInTx(client, orgId);
        return {
          status: nextStatus,
          removedCount: removed,
          archivedCount: archived,
          residualCount: residual,
        };
      });

    await this.audit.record({
      category: 'onboarding',
      action: 'onboarding.demo_reset',
      organizationId: orgId,
      user,
      resourceType: 'organization',
      resourceId: orgId,
      metadata: { removedCount, archivedCount, residualCount },
    });

    return {
      ...status,
      removedCount,
      archivedCount,
      residualCount,
    };
  }
}
