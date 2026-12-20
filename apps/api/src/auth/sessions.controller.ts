import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { IdParamDto } from '../common/dto/params.dto.js';
import { CurrentUser, RequireAuth, SkipTwoFactor } from './auth.decorators.js';
import type { AuthenticatedUser } from './auth.types.js';
import { SessionsService } from './sessions.service.js';

function extractBearer(authorization: string | undefined): string | undefined {
  if (!authorization) return undefined;
  const trimmed = authorization.trim();
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx <= 0) return undefined;
  const scheme = trimmed.slice(0, spaceIdx).toLowerCase();
  const token = trimmed.slice(spaceIdx + 1).trim();
  return scheme === 'bearer' && token ? token : undefined;
}

@Controller('auth/sessions')
@RequireAuth()
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  // Read-only own-session metadata: exempt from the 2FA grant so the card
  // works on the two-factor setup page before verification. Revoking
  // sessions (POST/DELETE below) still requires a valid grant when 2FA is on.
  @Get()
  @SkipTwoFactor()
  list(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.sessions.getSessions(user);
  }

  @Post('revoke-others')
  @HttpCode(HttpStatus.OK)
  revokeOthers(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Headers('authorization') authorization: string | undefined,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.sessions.revokeOtherSessions(
      user,
      extractBearer(authorization),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  revokeOne(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.sessions.revokeSession(user, id);
  }
}
