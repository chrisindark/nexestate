import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { DashboardSummary } from '../common/types.js';

@Injectable()
export class DashboardService {
  constructor(private readonly db: DatabaseService) {}

  async getSummary(orgId: string): Promise<DashboardSummary> {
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

    const row = res.rows[0] ?? {};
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
