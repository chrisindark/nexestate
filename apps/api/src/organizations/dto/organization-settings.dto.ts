import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  ALL_APP_MODULES,
  BUSINESS_TYPES,
  ONBOARDING_PRESETS,
  type AppModuleKey,
  type BusinessType,
  type OnboardingPreset,
} from '../../common/types.js';

export class UpdateOrganizationModulesDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(ALL_APP_MODULES, { each: true })
  enabledModules?: AppModuleKey[];

  @IsOptional()
  @IsIn(ONBOARDING_PRESETS)
  onboardingPreset?: OnboardingPreset;

  @IsOptional()
  @IsBoolean()
  onboardingCompleted?: boolean;
}

export class CompleteOnboardingDto {
  @IsIn(ONBOARDING_PRESETS)
  preset!: OnboardingPreset;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  organizationName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  businessName?: string;

  @IsOptional()
  @IsIn(BUSINESS_TYPES)
  businessType?: BusinessType;

  @IsOptional()
  @IsArray()
  @IsIn(ALL_APP_MODULES, { each: true })
  extraModules?: AppModuleKey[];
}

export class UpdateOrganizationTaxProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  taxRegistrationNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  taxLegalName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  taxAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  taxStateName?: string | null;
}

export class SelfPurgeOrganizationDto {
  /** Must match the exact workspace name to prevent accidental deletion. */
  @IsString()
  @MaxLength(255)
  confirmOrganizationName!: string;

  /** Owner must explicitly confirm they downloaded/saved their data backup. */
  @IsBoolean()
  acknowledgeBackupDownloaded!: boolean;

  /** Optional succeeded export snapshot ID tied to this workspace. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  backupExportId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  totpCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  recoveryCode?: string;

  /** When true, also delete the requesting owner's Auth user if orphaned. */
  @IsOptional()
  @IsBoolean()
  deleteAuthUserIfOrphan?: boolean;
}

export class UpdateOrganizationLocaleDto {
  @IsOptional()
  @IsString()
  @MaxLength(3)
  defaultCurrency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  locale?: string;
}
