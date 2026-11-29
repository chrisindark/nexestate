import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { AuthenticatedUser } from './auth.types.js';

export const IS_PUBLIC_KEY = 'isPublic';
export const REQUIRE_AUTH_KEY = 'requireAuth';

/** Marks a controller or route handler as publicly accessible without a JWT. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Marks a route as strictly requiring a verified JWT even when fallback dev mode is active. */
export const RequireAuth = () => SetMetadata(REQUIRE_AUTH_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined => {
    const request = ctx.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    return request.user;
  },
);
