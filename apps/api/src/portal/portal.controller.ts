import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, Public } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { RequiresFlag } from '../feature-flags/feature-flag.decorator.js';
import { FeatureFlagGuard } from '../feature-flags/feature-flag.guard.js';
import {
  IssuePortalTokenDto,
  ListPortalTokensQueryDto,
  PortalCreateTicketDto,
  PortalIdParamDto,
  PortalTokenParamDto,
} from './dto/portal.dto.js';
import { PortalService } from './portal.service.js';

@Controller('portal')
export class PortalController {
  constructor(private readonly service: PortalService) {}

  @Public()
  @Get('public/:token')
  async getPublic(@Param() params: PortalTokenParamDto) {
    return this.service.getPublicPortalSummary(params.token);
  }

  @Public()
  @Post('public/:token/tickets')
  async submitPublicTicket(
    @Param() params: PortalTokenParamDto,
    @Body() dto: PortalCreateTicketDto,
  ) {
    return this.service.createTicketFromPortal(params.token, dto);
  }

  @Get('tokens')
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('self_service_portal')
  async listTokens(
    @CurrentOrg() orgId: string,
    @Query() query: ListPortalTokensQueryDto,
  ) {
    return this.service.listTokens(orgId, query);
  }

  @Post('tokens')
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('self_service_portal')
  async issueToken(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: IssuePortalTokenDto,
  ) {
    return this.service.issueToken(orgId, dto, user?.userId);
  }

  @Delete('tokens/:id')
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('self_service_portal')
  async revokeToken(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: PortalIdParamDto,
  ) {
    return this.service.revokeToken(orgId, params.id, user?.userId);
  }
}
