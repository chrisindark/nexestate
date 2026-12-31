import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { isOrganizationOwner } from '../auth/access-control.util.js';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import {
  ALL_APP_MODULES,
  type AppModuleKey,
  type BusinessType,
  type OnboardingPreset,
  type OrganizationLocaleSettings,
  type OrganizationTaxProfile,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import {
  CompleteOnboardingDto,
  SelfPurgeOrganizationDto,
  UpdateOrganizationLocaleDto,
  UpdateOrganizationModulesDto,
  UpdateOrganizationTaxProfileDto,
} from './dto/organization-settings.dto.js';
import { OrganizationsService } from './organizations.service.js';

function modulesForPreset(
  preset: OnboardingPreset,
  extraModules: AppModuleKey[] = [],
): AppModuleKey[] {
  const base: Record<OnboardingPreset, AppModuleKey[]> = {
    pos_only: ['pos'],
    rentals: ['properties', 'tenancy', 'finance'],
    lodge: ['lodge', 'finance'],
    dormitory: ['dormitory', 'finance'],
    hotel: ['hotel', 'finance'],
    full: [...ALL_APP_MODULES],
  };

  const merged = new Set<AppModuleKey>([...base[preset], ...extraModules]);
  // Tenancy requires properties to manage buildings/floors/spaces for leases.
  if (merged.has('tenancy')) {
    merged.add('properties');
  }
  return Array.from(merged);
}

@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly db: DatabaseService,
    private readonly funnel: FunnelService,
    private readonly audit: AuditService,
  ) {}

  @Get('current')
  async getCurrent(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    const orgRes = await this.db.tenantQuery<{
      id: string;
      name: string;
      defaultCurrency: string;
      timezone: string;
      locale: string;
      enabledModules: AppModuleKey[];
      onboardingPreset: OnboardingPreset | null;
      onboardingCompleted: boolean;
    }>(
      orgId,
      `SELECT
        id,
        name,
        default_currency AS "defaultCurrency",
        timezone,
        locale,
        enabled_modules AS "enabledModules",
        onboarding_preset AS "onboardingPreset",
        onboarding_completed AS "onboardingCompleted"
       FROM organizations
       WHERE id = $1
       LIMIT 1;`,
      [orgId],
    );

    const row = orgRes.rows[0];
    return {
      id: row?.id ?? orgId,
      name: row?.name ?? 'My Property Portfolio',
      defaultCurrency: row?.defaultCurrency ?? 'INR',
      timezone: row?.timezone ?? 'Asia/Kolkata',
      locale: row?.locale ?? 'en-IN',
      enabledModules: row?.enabledModules ?? [...ALL_APP_MODULES],
      onboardingPreset: row?.onboardingPreset ?? null,
      onboardingCompleted: Boolean(row?.onboardingCompleted),
      role: user?.memberRole ?? 'owner',
      isPrimaryOwner: user?.isPrimaryOwner ?? true,
      hideCostProfit: isOrganizationOwner(user)
        ? false
        : Boolean(user?.hideCostProfit),
      scopes: user?.scopes ?? [],
    };
  }

  @Put('current/modules')
  async updateModules(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateOrganizationModulesDto,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can update workspace modules.',
      );
    }

    let nextModules = dto.enabledModules ? [...dto.enabledModules] : undefined;
    if (
      nextModules &&
      nextModules.includes('tenancy') &&
      !nextModules.includes('properties')
    ) {
      nextModules.push('properties');
    }

    await this.organizationsService.updateOrganizationConfig(orgId, {
      name: dto.name,
      enabledModules: nextModules,
      onboardingPreset: dto.onboardingPreset,
      onboardingCompleted: dto.onboardingCompleted,
    });

    await this.audit.record({
      category: 'organization',
      action: 'organization.modules_updated',
      organizationId: orgId,
      user: user ?? null,
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        name: dto.name ?? null,
        enabledModules: nextModules ?? null,
        onboardingPreset: dto.onboardingPreset ?? null,
        onboardingCompleted: dto.onboardingCompleted ?? null,
      },
    });

    if (dto.onboardingCompleted === true) {
      await this.funnel.recordMilestone(orgId, 'onboarding_completed', {
        actorUserId: user?.userId,
        metadata: { preset: dto.onboardingPreset ?? 'custom' },
      });
    }

    return this.getCurrent(orgId, user);
  }

  @Post('current/onboarding')
  async completeOnboarding(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CompleteOnboardingDto,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can configure onboarding.',
      );
    }

    const enabledModules = modulesForPreset(dto.preset, dto.extraModules ?? []);

    await this.organizationsService.updateOrganizationConfig(orgId, {
      name: dto.organizationName,
      enabledModules,
      onboardingPreset: dto.preset,
      onboardingCompleted: true,
    });

    // Auto-provision an initial standalone business for POS / Lodge / Dormitory / Hotel presets
    // when the workspace does not have one yet.
    let createdBusinessId: string | null = null;
    if (
      dto.preset === 'pos_only' ||
      dto.preset === 'lodge' ||
      dto.preset === 'dormitory' ||
      dto.preset === 'hotel'
    ) {
      const existingBiz = await this.db.tenantQuery<{ id: string }>(
        orgId,
        `SELECT id FROM businesses WHERE organization_id = $1 AND status != 'inactive' LIMIT 1;`,
        [orgId],
      );

      if (existingBiz.rows.length === 0) {
        const defaultType: BusinessType =
          dto.businessType ??
          (dto.preset === 'lodge'
            ? 'lodge'
            : dto.preset === 'dormitory'
              ? 'dormitory'
              : dto.preset === 'hotel'
                ? 'hotel'
                : 'retail_fmcg');
        const defaultName =
          dto.businessName?.trim() ||
          dto.organizationName?.trim() ||
          (dto.preset === 'lodge'
            ? 'My Lodge'
            : dto.preset === 'dormitory'
              ? 'My Dormitory'
              : dto.preset === 'hotel'
                ? 'My Hotel'
                : 'My Store');

        createdBusinessId = `biz-${crypto.randomUUID().slice(0, 12)}`;
        await this.db.tenantQuery(
          orgId,
          `INSERT INTO businesses (id, organization_id, name, business_type, status)
           VALUES ($1, $2, $3, $4, 'active');`,
          [createdBusinessId, orgId, defaultName, defaultType],
        );
        await this.funnel.recordMilestone(orgId, 'first_business_created', {
          actorUserId: user?.userId,
          metadata: { businessId: createdBusinessId, source: 'onboarding' },
        });
      }
    }

    await this.funnel.recordMilestone(orgId, 'onboarding_completed', {
      actorUserId: user?.userId,
      metadata: { preset: dto.preset },
    });

    const workspace = await this.getCurrent(orgId, user);
    return {
      ...workspace,
      createdBusinessId,
    };
  }

  @Get('current/tax-profile')
  async getTaxProfile(
    @CurrentOrg() orgId: string,
  ): Promise<OrganizationTaxProfile> {
    return this.organizationsService.getTaxProfile(orgId);
  }

  @Put('current/tax-profile')
  async updateTaxProfile(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateOrganizationTaxProfileDto,
  ): Promise<OrganizationTaxProfile> {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can update workspace tax identity.',
      );
    }

    const updated = await this.organizationsService.updateTaxProfile(
      orgId,
      dto,
    );
    await this.audit.record({
      category: 'organization',
      action: 'organization.tax_profile_updated',
      organizationId: orgId,
      user: user ?? null,
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        taxRegistrationNumber: updated.taxRegistrationNumber,
        taxStateName: updated.taxStateName,
      },
    });
    return updated;
  }

  @Get('current/locale')
  async getLocaleSettings(
    @CurrentOrg() orgId: string,
  ): Promise<OrganizationLocaleSettings> {
    return this.organizationsService.getLocaleSettings(orgId);
  }

  @Put('current/locale')
  async updateLocaleSettings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateOrganizationLocaleDto,
  ): Promise<OrganizationLocaleSettings> {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can update workspace currency and timezone settings.',
      );
    }

    const updated = await this.organizationsService.updateLocaleSettings(
      orgId,
      dto,
    );
    await this.audit.record({
      category: 'organization',
      action: 'organization.locale_updated',
      organizationId: orgId,
      user: user ?? null,
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        defaultCurrency: updated.defaultCurrency,
        timezone: updated.timezone,
        locale: updated.locale,
      },
    });
    return updated;
  }

  @Post('current/purge')
  @HttpCode(HttpStatus.OK)
  async selfPurgeWorkspace(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: SelfPurgeOrganizationDto,
  ) {
    return this.organizationsService.selfPurgeWorkspace(orgId, user, dto);
  }
}
