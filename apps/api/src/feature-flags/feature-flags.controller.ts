import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { PlatformAdminGuard } from '../platform-access/platform-admin.guard.js';
import {
  FeatureFlagKeyParamDto,
  FeatureFlagOrgParamDto,
  SetOrganizationFeatureFlagDto,
  UpdateFeatureFlagDto,
} from './dto/feature-flags.dto.js';
import { FeatureFlagsService } from './feature-flags.service.js';

@Controller('feature-flags')
export class FeatureFlagsController {
  constructor(private readonly service: FeatureFlagsService) {}

  @Get('current')
  async getCurrent(@CurrentOrg() orgId: string) {
    return this.service.resolveForOrganization(orgId);
  }
}

@Controller('admin/feature-flags')
@UseGuards(PlatformAdminGuard)
export class AdminFeatureFlagsController {
  constructor(
    private readonly service: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listAllForAdmin(user.userId);
  }

  @Patch(':key')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: FeatureFlagKeyParamDto,
    @Body() dto: UpdateFeatureFlagDto,
  ) {
    const updated = await this.service.updateFlag(user.userId, params.key, dto);
    await this.audit.record({
      category: 'admin',
      action: 'feature_flag.updated',
      organizationId: user.organizationId ?? null,
      user,
      resourceType: 'feature_flag',
      resourceId: params.key,
      metadata: {
        defaultEnabled: updated.defaultEnabled,
        killSwitch: updated.killSwitch,
        rolloutPercent: updated.rolloutPercent,
      },
    });
    return updated;
  }

  @Put(':key/organizations/:orgId')
  async setOverride(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: FeatureFlagOrgParamDto,
    @Body() dto: SetOrganizationFeatureFlagDto,
  ) {
    const override = await this.service.setOrgOverride(
      user.userId,
      params.key,
      params.orgId,
      dto.enabled,
      dto.reason,
    );
    await this.audit.record({
      category: 'admin',
      action: 'feature_flag.override_set',
      organizationId: params.orgId,
      user,
      resourceType: 'feature_flag',
      resourceId: params.key,
      metadata: {
        targetOrganizationId: params.orgId,
        enabled: dto.enabled,
        reason: dto.reason ?? null,
      },
    });
    return override;
  }

  @Delete(':key/organizations/:orgId')
  async deleteOverride(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: FeatureFlagOrgParamDto,
  ) {
    const res = await this.service.removeOrgOverride(
      user.userId,
      params.key,
      params.orgId,
    );
    await this.audit.record({
      category: 'admin',
      action: 'feature_flag.override_removed',
      organizationId: params.orgId,
      user,
      resourceType: 'feature_flag',
      resourceId: params.key,
      metadata: { targetOrganizationId: params.orgId },
    });
    return res;
  }
}
