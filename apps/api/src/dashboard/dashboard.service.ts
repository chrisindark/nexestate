import { Injectable } from '@nestjs/common';
import {
  getAllowedScopeIds,
  getAnyBusinessAllowedIds,
  isModuleEnabledForUser,
} from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.service.js';
import { AppModuleKey, DashboardSummary } from '../common/types.js';

const BUSINESS_DASHBOARD_MODULES: AppModuleKey[] = [
  'businesses',
  'pos',
  'lodge',
  'dormitory',
  'finance',
];

@Injectable()
export class DashboardService {
  constructor(private readonly db: DatabaseService) {}

  async getSummary(orgId: string, user?: AuthenticatedUser): Promise<DashboardSummary> {
    const canSeeProperties = !user?.memberRole || isModuleEnabledForUser(user, 'properties');
    const canSeeBusinesses =
      !user?.memberRole ||
      BUSINESS_DASHBOARD_MODULES.some((mod) => isModuleEnabledForUser(user, mod));

    const allowedPropertyIds = canSeeProperties
      ? getAllowedScopeIds(user, 'properties', 'property', 'read')
      : ([] as string[]);
    const allowedBusinessIds = canSeeBusinesses
      ? getAnyBusinessAllowedIds(user)
      : ([] as string[]);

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
        lodge_room: Number(rawType.lodge_room ?? 0),
        dorm_bed: Number(rawType.dorm_bed ?? 0),
        common_area: Number(rawType.common_area ?? 0),
      },
    };
  }
}
