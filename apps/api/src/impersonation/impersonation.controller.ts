import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  CurrentUser,
  RequireAuth,
  SkipTwoFactor,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import { PlatformAdminGuard } from '../platform-access/platform-admin.guard.js';
import { CreateImpersonationDto } from './dto/create-impersonation.dto.js';
import { ImpersonationService } from './impersonation.service.js';

@Controller('admin/impersonations')
@RequireAuth()
@UseGuards(PlatformAdminGuard)
export class ImpersonationController {
  constructor(private readonly impersonation: ImpersonationService) {}

  @Post()
  create(
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: CreateImpersonationDto,
  ) {
    return this.impersonation.create(admin, dto);
  }

  @Delete(':id')
  async revoke(
    @CurrentUser() admin: AuthenticatedUser,
    @Param() { id }: IdParamDto,
  ) {
    const revoked = await this.impersonation.revoke(id, admin.userId);
    if (!revoked) {
      return { revoked: false };
    }
    return { revoked: true };
  }
}

/** Readable while impersonating: the effective user is the customer, not an admin. */
@Controller('user/impersonation')
@RequireAuth()
@SkipTwoFactor()
export class ImpersonationStatusController {
  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return user.impersonation ?? null;
  }
}
