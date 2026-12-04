import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, SKIP_TWO_FACTOR_KEY } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  TWO_FACTOR_GRANT_HEADER,
  TWO_FACTOR_REQUIRED,
} from './two-factor.constants.js';
import { TwoFactorService } from './two-factor.service.js';

interface RequestWithTwoFactor {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
}

/**
 * Enforces TOTP on every authenticated data route for users who enabled it.
 * The short-lived signed grant is checked first so normal requests need no
 * extra database read; only un-verified sessions query the 2FA state.
 */
@Injectable()
export class TwoFactorGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly twoFactor: TwoFactorService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const keys = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, keys)) {
      return true;
    }
    if (this.reflector.getAllAndOverride<boolean>(SKIP_TWO_FACTOR_KEY, keys)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithTwoFactor>();
    const user = request.user;
    if (!user) return true;

    // During view-as, 2FA belongs to the acting admin, not the customer.
    const actorId = user.impersonation?.actorUserId ?? user.userId;
    const rawToken = request.headers[TWO_FACTOR_GRANT_HEADER];
    const token = Array.isArray(rawToken) ? rawToken[0] : rawToken;
    if (token && (await this.twoFactor.isGrantValid(token, actorId))) {
      return true;
    }

    const state = await this.twoFactor.getState(actorId, false);
    if (state.enabled) {
      throw new ForbiddenException(TWO_FACTOR_REQUIRED);
    }
    return true;
  }
}
