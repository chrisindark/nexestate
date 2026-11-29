import { Controller, Get, Logger } from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { OrganizationsService } from '../organizations/organizations.service.js';

@Controller('user')
@RequireAuth()
export class UserController {
  private readonly logger = new Logger(UserController.name);

  constructor(private readonly organizations: OrganizationsService) {}

  @Get('me')
  async getProfile(@CurrentUser() user: AuthenticatedUser) {
    let organizationName = 'My Property Portfolio';
    let memberRole = user.role || 'owner';

    try {
      const profile = await this.organizations.getMembershipProfile(
        user.organizationId,
        user.userId,
      );
      if (profile?.organizationName) organizationName = profile.organizationName;
      if (profile?.memberRole) memberRole = profile.memberRole;
    } catch (error) {
      this.logger.warn(
        `Could not load membership for ${user.userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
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
