import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { UserIdParamDto } from '../common/dto/params.dto.js';
import { DecisionDto } from './dto/decision.dto.js';
import { ListPlatformAccountsQueryDto } from './dto/platform-access-query.dto.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { PlatformAccessService } from './platform-access.service.js';

@Controller('admin/accounts')
@RequireAuth()
@UseGuards(PlatformAdminGuard)
export class PlatformAccessController {
  constructor(private readonly access: PlatformAccessService) {}

  @Get()
  list(@Query() { status }: ListPlatformAccountsQueryDto) {
    return this.access.listApprovals(status);
  }

  @Post(':userId/accept')
  accept(
    @Param() { userId }: UserIdParamDto,
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: DecisionDto,
  ) {
    return this.access.accept(userId, admin, dto?.note);
  }

  @Post(':userId/revoke')
  revoke(
    @Param() { userId }: UserIdParamDto,
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: DecisionDto,
  ) {
    return this.access.revoke(userId, admin, dto?.note);
  }
}
