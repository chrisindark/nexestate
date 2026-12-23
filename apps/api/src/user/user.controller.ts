import { Controller, Get, Logger } from '@nestjs/common';
import {
  CurrentUser,
  RequireAuth,
  SkipTwoFactor,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ALL_APP_MODULES, type WorkspaceMembership } from '../common/types.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { PlatformAccessService } from '../platform-access/platform-access.service.js';

@Controller('user')
@RequireAuth()
@SkipTwoFactor()
export class UserController {
  private readonly logger = new Logger(UserController.name);

  constructor(
    private readonly organizations: OrganizationsService,
    private readonly platformAccess: PlatformAccessService,
  ) {}

  @Get('me')
  async getProfile(@CurrentUser() user: AuthenticatedUser) {
    let workspaces: WorkspaceMembership[] = [];
    try {
      workspaces = await this.organizations.listUserWorkspaces(
        user.userId,
        user.email,
      );
    } catch (error) {
      this.logger.warn(
        `Could not load workspaces for ${user.userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const active =
      workspaces.find((w) => w.organizationId === user.organizationId) ??
      workspaces[0];

    let organizationName = active?.organizationName ?? 'My Property Portfolio';
    let memberRole: string =
      active?.role ?? user.memberRole ?? user.role ?? 'owner';

    if (!active) {
      try {
        const profile = await this.organizations.getMembershipProfile(
          user.organizationId,
          user.userId,
        );
        if (profile?.organizationName)
          organizationName = profile.organizationName;
        if (profile?.memberRole) memberRole = profile.memberRole;
      } catch (error) {
        this.logger.warn(
          `Could not load membership for ${user.userId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return {
      userId: user.userId,
      organizationId: active?.organizationId ?? user.organizationId,
      organizationName,
      email: user.email,
      fullName: user.fullName,
      role: memberRole,
      isPrimaryOwner: active?.isPrimaryOwner ?? user.isPrimaryOwner ?? true,
      enabledModules: active?.enabledModules ??
        user.enabledModules ?? [...ALL_APP_MODULES],
      onboardingPreset: active?.onboardingPreset ?? null,
      onboardingCompleted: active?.onboardingCompleted ?? false,
      hideCostProfit:
        memberRole === 'owner'
          ? false
          : Boolean(active?.hideCostProfit ?? user.hideCostProfit),
      scopes: active?.scopes ?? user.scopes ?? [],
      workspaces,
      isPlatformAdmin: await this.platformAccess.isPlatformAdmin(user),
    };
  }
}
