import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { AccessLevel, AppModuleKey } from '../common/types.js';
import type { AuthenticatedUser } from './auth.types.js';

export const IS_PUBLIC_KEY = 'isPublic';
export const REQUIRE_AUTH_KEY = 'requireAuth';
export const SKIP_ORG_PROVISION_KEY = 'skipOrgProvision';
export const SKIP_TWO_FACTOR_KEY = 'skipTwoFactor';
export const REQUIRED_MODULE_KEY = 'requiredModule';
export const REQUIRED_ACCESS_KEY = 'requiredAccess';

export interface RequiredAccessMetadata {
  module: AppModuleKey;
  level: AccessLevel;
}

/** Marks a controller or route handler as publicly accessible without a JWT. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Marks a route as strictly requiring a verified JWT even when fallback dev mode is active. */
export const RequireAuth = () => SetMetadata(REQUIRE_AUTH_KEY, true);

/**
 * Skips auto-provisioning a personal owner organization when an authenticated
 * user has no memberships yet (used by invitation preview & acceptance routes).
 */
export const SkipOrgProvision = () => SetMetadata(SKIP_ORG_PROVISION_KEY, true);

/**
 * Allows an authenticated but not-yet-2FA-verified user through, for the TOTP
 * setup/challenge endpoints themselves. Never apply to data routes.
 */
export const SkipTwoFactor = () => SetMetadata(SKIP_TWO_FACTOR_KEY, true);

/** Requires the active organization to have the given module enabled. */
export const RequiresModule = (module: AppModuleKey) =>
  SetMetadata(REQUIRED_MODULE_KEY, module);

/**
 * Requires both the module to be enabled on the active organization AND the
 * authenticated member to hold at least `level` access for that module.
 */
export const RequireAccess = (
  module: AppModuleKey,
  level: AccessLevel = 'read',
) =>
  SetMetadata(REQUIRED_ACCESS_KEY, {
    module,
    level,
  } satisfies RequiredAccessMetadata);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined => {
    const request = ctx
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    return request.user;
  },
);
