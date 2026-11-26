import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const CurrentOrg = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest();
    const orgHeader = request.headers['x-organization-id'];
    return typeof orgHeader === 'string' && orgHeader.trim().length > 0
      ? orgHeader.trim()
      : 'org-default';
  },
);
