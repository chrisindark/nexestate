import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AppModuleKey } from '../common/types.js';
import { hasScopeAccess, isModuleEnabledForUser } from './access-control.util.js';
import {
  IS_PUBLIC_KEY,
  REQUIRED_ACCESS_KEY,
  REQUIRED_MODULE_KEY,
  type RequiredAccessMetadata,
} from './auth.decorators.js';
import type { AuthenticatedUser } from './auth.types.js';

@Injectable()
export class ModuleAccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requiredAccess = this.reflector.getAllAndOverride<RequiredAccessMetadata | undefined>(
      REQUIRED_ACCESS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requiredModule =
      requiredAccess?.module ??
      this.reflector.getAllAndOverride<AppModuleKey | undefined>(REQUIRED_MODULE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);

    if (!requiredModule) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      // Auth-disabled local/legacy test mode without JWT user context
      return true;
    }

    if (!isModuleEnabledForUser(user, requiredModule)) {
      throw new ForbiddenException(
        `The '${requiredModule}' module is not enabled for this workspace.`,
      );
    }

    if (requiredAccess && !hasScopeAccess(user, requiredAccess.module, requiredAccess.level)) {
      throw new ForbiddenException(
        `You do not have '${requiredAccess.level}' permission for '${requiredAccess.module}'.`,
      );
    }

    return true;
  }
}
