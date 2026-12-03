import {
  BadRequestException,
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
import { DecisionDto } from './dto/decision.dto.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { PlatformAccessService } from './platform-access.service.js';
import type { AccountApprovalStatus } from './platform-access.constants.js';

const VALID_STATUSES: AccountApprovalStatus[] = [
  'pending',
  'approved',
  'revoked',
];

@Controller('admin/accounts')
@RequireAuth()
@UseGuards(PlatformAdminGuard)
export class PlatformAccessController {
  constructor(private readonly access: PlatformAccessService) {}

  @Get()
  list(@Query('status') status?: string) {
    if (status && !VALID_STATUSES.includes(status as AccountApprovalStatus)) {
      throw new BadRequestException(`Unknown status: ${status}`);
    }
    return this.access.listApprovals(
      status as AccountApprovalStatus | undefined,
    );
  }

  @Post(':userId/accept')
  accept(
    @Param('userId') userId: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: DecisionDto,
  ) {
    return this.access.accept(userId, admin, dto?.note);
  }

  @Post(':userId/revoke')
  revoke(
    @Param('userId') userId: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: DecisionDto,
  ) {
    return this.access.revoke(userId, admin, dto?.note);
  }
}
