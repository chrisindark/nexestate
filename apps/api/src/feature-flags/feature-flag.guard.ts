import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { REQUIRED_FEATURE_FLAG_KEY } from './feature-flag.decorator.js';
import { FeatureFlagsService } from './feature-flags.service.js';

@Injectable()
export class FeatureFlagGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly featureFlags: FeatureFlagsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const flagKey = this.reflector.getAllAndOverride<string | undefined>(
      REQUIRED_FEATURE_FLAG_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!flagKey) {
      return true;
    }

    const req = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser; organizationId?: string }>();
    const orgId = req.organizationId ?? req.user?.organizationId;
    if (!orgId) {
      throw new ForbiddenException('Organization context is required.');
    }

    const enabled = await this.featureFlags.isEnabled(orgId, flagKey);
    if (!enabled) {
      throw new ForbiddenException(
        `Feature '${flagKey}' is currently disabled for this workspace.`,
      );
    }
    return true;
  }
}
