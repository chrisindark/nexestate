import {
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey, stableSerialize } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import {
  assertCanReadBusinesses,
  assertModuleReadAccess,
  BUSINESS_FACING_MODULES,
  filterByAllowedIds,
  getAllowedScopeIds,
  getAnyBusinessAllowedIds,
  getBusinessAndPropertyScope,
  isModuleEnabledForUser,
} from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { BusinessesService } from '../businesses/businesses.service.js';
import { DatabaseService } from '../database/database.service.js';
import { DormitoryService } from '../dormitory/dormitory.service.js';
import { FinanceService } from '../finance/finance.service.js';
import { LodgeService } from '../lodge/lodge.service.js';
import { PropertiesService } from '../properties/properties.service.js';
import { RentService } from '../rent/rent.service.js';
import { SpacesService } from '../spaces/spaces.service.js';
import {
  DashboardOverview,
  DashboardSection,
  DashboardSummary,
} from '../common/types.js';
import { captureServiceError } from '../common/sentry.js';

const SECTION_FALLBACKS: Partial<
  Record<DashboardSection, DashboardOverview[DashboardSection]>
> = {
  properties: [],
  spaces: [],
  businesses: [],
};

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly propertiesService: PropertiesService,
    private readonly businessesService: BusinessesService,
    private readonly spacesService: SpacesService,
    private readonly rentService: RentService,
    private readonly financeService: FinanceService,
    private readonly lodgeService: LodgeService,
    private readonly dormitoryService: DormitoryService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  async getSummary(
    orgId: string,
    user?: AuthenticatedUser,
  ): Promise<DashboardSummary> {
    const canSeeProperties =
      !user?.memberRole || isModuleEnabledForUser(user, 'properties');
    const canSeeBusinesses =
      !user?.memberRole ||
      BUSINESS_FACING_MODULES.some((mod) => isModuleEnabledForUser(user, mod));

    const allowedPropertyIds = canSeeProperties
      ? getAllowedScopeIds(user, 'properties', 'property', 'read')
      : ([] as string[]);
    const allowedBusinessIds = canSeeBusinesses
      ? getAnyBusinessAllowedIds(user)
      : ([] as string[]);

    const scopeKey = hashCacheKey({
      properties:
        allowedPropertyIds === 'all'
          ? 'all'
          : [...new Set(allowedPropertyIds)].sort(),
      businesses:
        allowedBusinessIds === 'all'
          ? 'all'
          : [...new Set(allowedBusinessIds)].sort(),
    });

    return this.cached(orgId, `summary:${scopeKey}`, () =>
      this.loadSummary(orgId, allowedPropertyIds, allowedBusinessIds),
    );
  }

  private async loadSummary(
    orgId: string,
    allowedPropertyIds: 'all' | string[],
    allowedBusinessIds: 'all' | string[],
  ): Promise<DashboardSummary> {
    if (allowedPropertyIds === 'all' && allowedBusinessIds === 'all') {
      const res = await this.db.tenantQuery<any>(
        orgId,
        `SELECT
          (SELECT COUNT(*)::int FROM properties WHERE organization_id = $1 AND status != 'inactive') AS "totalProperties",
          (SELECT COUNT(*)::int FROM buildings WHERE organization_id = $1 AND status != 'inactive') AS "totalBuildings",
          (SELECT COUNT(*)::int FROM floors WHERE organization_id = $1) AS "totalFloors",
          (SELECT COUNT(*)::int FROM spaces WHERE organization_id = $1 AND status != 'inactive') AS "totalSpaces",
          (SELECT COUNT(*)::int FROM businesses WHERE organization_id = $1 AND status != 'inactive') AS "totalBusinesses",
          (
              SELECT COALESCE(json_object_agg(status, count), '{}'::json)
              FROM (
                  SELECT status, COUNT(*)::int AS count
                  FROM spaces
                  WHERE organization_id = $1 AND status != 'inactive'
                  GROUP BY status
              ) s
          ) AS "spacesByStatus",
          (
              SELECT COALESCE(json_object_agg(space_type, count), '{}'::json)
              FROM (
                  SELECT space_type, COUNT(*)::int AS count
                  FROM spaces
                  WHERE organization_id = $1 AND status != 'inactive'
                  GROUP BY space_type
              ) t
          ) AS "spacesByType";`,
        [orgId],
      );

      return this.mapSummaryRow(res.rows[0] ?? {});
    }

    let propMetrics: Record<string, any> = {};
    if (allowedPropertyIds === 'all' || allowedPropertyIds.length > 0) {
      const propFilterClause =
        allowedPropertyIds === 'all' ? '' : 'AND p.id = ANY($2::text[])';
      const propParams =
        allowedPropertyIds === 'all' ? [orgId] : [orgId, allowedPropertyIds];

      const propRes = await this.db.tenantQuery<any>(
        orgId,
        `SELECT
          (SELECT COUNT(*)::int FROM properties p WHERE p.organization_id = $1 AND p.status != 'inactive' ${propFilterClause}) AS "totalProperties",
          (SELECT COUNT(*)::int FROM buildings b JOIN properties p ON p.id = b.property_id WHERE b.organization_id = $1 AND b.status != 'inactive' ${propFilterClause}) AS "totalBuildings",
          (SELECT COUNT(*)::int FROM floors f JOIN buildings b ON b.id = f.building_id JOIN properties p ON p.id = b.property_id WHERE f.organization_id = $1 ${propFilterClause}) AS "totalFloors",
          (SELECT COUNT(*)::int FROM spaces s JOIN floors f ON f.id = s.floor_id JOIN buildings b ON b.id = f.building_id JOIN properties p ON p.id = b.property_id WHERE s.organization_id = $1 AND s.status != 'inactive' ${propFilterClause}) AS "totalSpaces",
          (
              SELECT COALESCE(json_object_agg(status, count), '{}'::json)
              FROM (
                  SELECT s.status, COUNT(*)::int AS count
                  FROM spaces s
                  JOIN floors f ON f.id = s.floor_id
                  JOIN buildings b ON b.id = f.building_id
                  JOIN properties p ON p.id = b.property_id
                  WHERE s.organization_id = $1 AND s.status != 'inactive' ${propFilterClause}
                  GROUP BY s.status
              ) st
          ) AS "spacesByStatus",
          (
              SELECT COALESCE(json_object_agg(space_type, count), '{}'::json)
              FROM (
                  SELECT s.space_type, COUNT(*)::int AS count
                  FROM spaces s
                  JOIN floors f ON f.id = s.floor_id
                  JOIN buildings b ON b.id = f.building_id
                  JOIN properties p ON p.id = b.property_id
                  WHERE s.organization_id = $1 AND s.status != 'inactive' ${propFilterClause}
                  GROUP BY s.space_type
              ) ty
          ) AS "spacesByType";`,
        propParams,
      );
      propMetrics = propRes.rows[0] ?? {};
    }

    let totalBusinesses = 0;
    if (allowedBusinessIds === 'all' || allowedBusinessIds.length > 0) {
      const bizRes = await this.db.tenantQuery<{ cnt: number }>(
        orgId,
        allowedBusinessIds === 'all'
          ? `SELECT COUNT(*)::int AS cnt FROM businesses WHERE organization_id = $1 AND status != 'inactive';`
          : `SELECT COUNT(*)::int AS cnt FROM businesses WHERE organization_id = $1 AND status != 'inactive' AND id = ANY($2::text[]);`,
        allowedBusinessIds === 'all' ? [orgId] : [orgId, allowedBusinessIds],
      );
      totalBusinesses = bizRes.rows[0]?.cnt ?? 0;
    }

    return this.mapSummaryRow({
      ...propMetrics,
      totalBusinesses,
    });
  }

  /** One request returns every requested card; sections are loaded in parallel in-process. */
  async getOverview(
    orgId: string,
    user: AuthenticatedUser | undefined,
    sections: DashboardSection[],
  ): Promise<DashboardOverview> {
    const requested = [...new Set(sections)];
    const key = hashCacheKey({
      sections: requested,
      scope: describeUserScope(user),
    });
    let partial = false;

    return this.cached(
      orgId,
      `overview:${key}`,
      async () => {
        const values = await Promise.all(
          requested.map(async (section) => {
            try {
              return await this.loadSection(orgId, user, section);
            } catch (err) {
              if (section === 'summary' || err instanceof ForbiddenException) {
                throw err;
              }
              partial = true;
              captureServiceError(err, {
                service: 'DashboardService',
                operation: 'getOverview',
                tags: { section },
              });
              this.logger.warn(
                `Dashboard section '${section}' failed for org ${orgId}: ${err instanceof Error ? err.message : String(err)}`,
              );
              return SECTION_FALLBACKS[section];
            }
          }),
        );
        return Object.fromEntries(
          requested.map((section, index) => [section, values[index]]),
        ) as DashboardOverview;
      },
      () => !partial,
    );
  }

  private cached<T>(
    orgId: string,
    key: string,
    loader: () => Promise<T>,
    shouldCache?: (value: T) => boolean,
  ): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.DASHBOARD,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
        shouldCache,
      },
      loader,
    );
  }

  private async loadSection(
    orgId: string,
    user: AuthenticatedUser | undefined,
    section: DashboardSection,
  ): Promise<DashboardOverview[DashboardSection]> {
    switch (section) {
      case 'summary':
        return this.getSummary(orgId, user);

      case 'properties': {
        assertModuleReadAccess(user, 'properties');
        const properties = await this.propertiesService.getAllProperties(orgId);
        return filterByAllowedIds(
          properties,
          (property) => property.id,
          getAllowedScopeIds(user, 'properties', 'property', 'read'),
        );
      }

      case 'spaces': {
        assertModuleReadAccess(user, 'properties');
        const spaces = await this.spacesService.getAllSpaces(orgId);
        return filterByAllowedIds(
          spaces,
          (space) => space.propertyId,
          getAllowedScopeIds(user, 'properties', 'property', 'read'),
        );
      }

      case 'businesses': {
        assertCanReadBusinesses(user);
        const businesses = await this.businessesService.getAllBusinesses(orgId);
        return filterByAllowedIds(
          businesses,
          (business) => business.id,
          getAnyBusinessAllowedIds(user),
        );
      }

      case 'rent': {
        assertModuleReadAccess(user, 'tenancy');
        const allowed = getAllowedScopeIds(user, 'tenancy', 'property', 'read');
        return this.rentService.getSummary(
          orgId,
          7,
          allowed === 'all' ? undefined : allowed,
        );
      }

      case 'finance': {
        assertModuleReadAccess(user, 'finance');
        return this.financeService.getSummary(
          orgId,
          undefined,
          undefined,
          getBusinessAndPropertyScope(user, 'finance'),
          'property',
        );
      }

      case 'lodge': {
        assertModuleReadAccess(user, 'lodge');
        return this.lodgeService.getSummary(
          orgId,
          getBusinessAndPropertyScope(user, 'lodge'),
        );
      }

      case 'dormitory': {
        assertModuleReadAccess(user, 'dormitory');
        return this.dormitoryService.getSummary(
          orgId,
          getBusinessAndPropertyScope(user, 'dormitory'),
        );
      }
    }
  }

  private mapSummaryRow(row: Record<string, any>): DashboardSummary {
    const rawStatus = row.spacesByStatus || {};
    const rawType = row.spacesByType || {};

    return {
      totalProperties: row.totalProperties ?? 0,
      totalBuildings: row.totalBuildings ?? 0,
      totalFloors: row.totalFloors ?? 0,
      totalSpaces: row.totalSpaces ?? 0,
      totalBusinesses: row.totalBusinesses ?? 0,
      spacesByStatus: {
        available: Number(rawStatus.available ?? 0),
        occupied: Number(rawStatus.occupied ?? 0),
        maintenance: Number(rawStatus.maintenance ?? 0),
        inactive: Number(rawStatus.inactive ?? 0),
      },
      spacesByType: {
        commercial_retail: Number(rawType.commercial_retail ?? 0),
        commercial_food: Number(rawType.commercial_food ?? 0),
        residential: Number(rawType.residential ?? 0),
        accommodation: Number(rawType.accommodation ?? 0),
        lodge_room: Number(rawType.lodge_room ?? 0),
        dorm_bed: Number(rawType.dorm_bed ?? 0),
        common_area: Number(rawType.common_area ?? 0),
      },
    };
  }
}

function describeUserScope(user: AuthenticatedUser | undefined) {
  const enabledModules = user?.enabledModules
    ? [...user.enabledModules].sort()
    : null;
  if (!user || !user.memberRole) {
    return { legacy: true, enabledModules };
  }
  const scopes = (user.scopes ?? [])
    .map((scope) => ({
      module: scope.module,
      scopeType: scope.scopeType,
      scopeId: scope.scopeId ?? null,
      accessLevel: scope.accessLevel,
    }))
    .map((scope) => ({ scope, key: stableSerialize(scope) }))
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((entry) => entry.scope);

  return {
    legacy: false,
    role: user.memberRole,
    enabledModules,
    hideCostProfit: Boolean(user.hideCostProfit),
    scopes,
  };
}
