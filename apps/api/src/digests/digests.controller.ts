import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { isOrganizationOwner } from '../auth/access-control.util.js';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { addDaysYmd, getTodayKolkata } from '../common/date.util.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { RequiresFlag } from '../feature-flags/feature-flag.decorator.js';
import { FeatureFlagGuard } from '../feature-flags/feature-flag.guard.js';
import { DigestsService } from './digests.service.js';
import {
  DigestPeriodQueryDto,
  UpdateDigestSettingsDto,
} from './dto/digests.dto.js';

@Controller('digests')
@UseGuards(FeatureFlagGuard)
@RequiresFlag('owner_digests')
export class DigestsController {
  constructor(private readonly service: DigestsService) {}

  @Get('settings')
  async getSettings(@CurrentOrg() orgId: string) {
    return this.service.getSettings(orgId);
  }

  @Put('settings')
  async updateSettings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateDigestSettingsDto,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can update automated digest settings.',
      );
    }
    return this.service.updateSettings(orgId, dto, user?.userId);
  }

  @Get('preview')
  async preview(
    @CurrentOrg() orgId: string,
    @Query() query: DigestPeriodQueryDto,
  ) {
    const end = query.periodEnd ?? getTodayKolkata();
    const start = query.periodStart ?? addDaysYmd(end, -6);
    const { summary } = await this.service.computeSummary(orgId, start, end);
    return summary;
  }

  @Get('logs')
  async logs(@CurrentOrg() orgId: string) {
    return this.service.listLogs(orgId);
  }

  @Post('send-now')
  async sendNow(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: DigestPeriodQueryDto,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can trigger an owner digest email.',
      );
    }
    return this.service.sendDigestForOrg(
      orgId,
      'manual',
      dto.periodStart,
      dto.periodEnd,
      user?.userId,
    );
  }
}
