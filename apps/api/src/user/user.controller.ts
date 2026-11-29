import { Controller, Get } from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.service.js';

@Controller('user')
@RequireAuth()
export class UserController {
  constructor(private readonly db: DatabaseService) {}

  @Get('me')
  async getProfile(@CurrentUser() user: AuthenticatedUser) {
    let organizationName = 'My Property Portfolio';
    let memberRole = user.role || 'owner';

    try {
      const res = await this.db.tenantQuery<{
        organizationName: string;
        memberRole: string | null;
      }>(
        user.organizationId,
        `SELECT o.name AS "organizationName", m.role AS "memberRole"
         FROM organizations o
         LEFT JOIN organization_members m
           ON m.organization_id = o.id AND m.user_id = $2
         WHERE o.id = $1
         LIMIT 1;`,
        [user.organizationId, user.userId],
      );
      if (res.rows[0]?.organizationName) {
        organizationName = res.rows[0].organizationName;
      }
      if (res.rows[0]?.memberRole) {
        memberRole = res.rows[0].memberRole;
      }
    } catch {
      // Fallback if Postgres is offline
    }

    return {
      userId: user.userId,
      organizationId: user.organizationId,
      organizationName,
      email: user.email,
      fullName: user.fullName,
      role: memberRole,
    };
  }
}
