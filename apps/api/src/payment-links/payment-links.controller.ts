import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, Public } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { RequiresFlag } from '../feature-flags/feature-flag.decorator.js';
import { FeatureFlagGuard } from '../feature-flags/feature-flag.guard.js';
import {
  CreatePaymentLinkDto,
  ListPaymentLinksQueryDto,
  PaymentLinkIdParamDto,
  PaymentLinkTokenParamDto,
  PaymentWebhookProviderParamDto,
  ReconcilePaymentLinkDto,
  UpdatePaymentSettingsDto,
} from './dto/payment-links.dto.js';
import { PaymentLinksService } from './payment-links.service.js';

interface WebhookRequestLike {
  rawBody?: Buffer;
  headers: Record<string, string | string[] | undefined>;
}

@Controller('payment-links')
export class PaymentLinksController {
  constructor(private readonly service: PaymentLinksService) {}

  @Public()
  @Get('public/:token')
  async getPublic(@Param() params: PaymentLinkTokenParamDto) {
    return this.service.getPublicLink(params.token);
  }

  @Public()
  @Post('webhook/:provider')
  @HttpCode(HttpStatus.OK)
  async webhook(
    @Param() params: PaymentWebhookProviderParamDto,
    @Req() req: WebhookRequestLike,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.handleWebhook(
      params.provider,
      req.rawBody,
      req.headers,
      body,
    );
  }

  @Get('settings')
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('payment_links')
  async getSettings(@CurrentOrg() orgId: string) {
    return this.service.getSettings(orgId);
  }

  @Put('settings')
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('payment_links')
  async updateSettings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdatePaymentSettingsDto,
  ) {
    return this.service.updateSettings(orgId, dto, user?.userId);
  }

  @Get()
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('payment_links')
  async list(
    @CurrentOrg() orgId: string,
    @Query() query: ListPaymentLinksQueryDto,
  ) {
    return this.service.listLinks(orgId, query);
  }

  @Post()
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('payment_links')
  async create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreatePaymentLinkDto,
  ) {
    return this.service.createLink(orgId, dto, user?.userId);
  }

  @Post(':id/reconcile')
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('payment_links')
  async reconcile(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: PaymentLinkIdParamDto,
    @Body() dto: ReconcilePaymentLinkDto,
  ) {
    return this.service.reconcileLink(orgId, params.id, dto, user?.userId);
  }

  @Post(':id/cancel')
  @UseGuards(FeatureFlagGuard)
  @RequiresFlag('payment_links')
  async cancel(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: PaymentLinkIdParamDto,
  ) {
    return this.service.cancelLink(orgId, params.id, user?.userId);
  }
}
