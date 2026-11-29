import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/auth.types.js';

export const CurrentOrg = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
      headers: Record<string, string | string[] | undefined>;
    }>();

    if (request.user?.organizationId) {
      return request.user.organizationId;
    }

    const orgHeader = request.headers['x-organization-id'];
    return typeof orgHeader === 'string' && orgHeader.trim().length > 0
      ? orgHeader.trim()
      : 'org-default';
  },
);
