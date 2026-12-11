import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PlatformAccessService } from './platform-access.service.js';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly access: PlatformAccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>().user;
    if (!(await this.access.isPlatformAdmin(user))) {
      throw new ForbiddenException('Platform administrator access required.');
    }
    return true;
  }
}
