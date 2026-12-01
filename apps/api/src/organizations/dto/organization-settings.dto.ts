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
  @IsIn(['pos_only', 'rentals', 'lodge', 'dormitory', 'full'])
  onboardingPreset?: OnboardingPreset;

  @IsOptional()
  @IsBoolean()
  onboardingCompleted?: boolean;
}

export class CompleteOnboardingDto {
  @IsIn(['pos_only', 'rentals', 'lodge', 'dormitory', 'full'])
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
  @IsIn(['retail_fmcg', 'food_beverage', 'lodge', 'dormitory', 'service', 'other'])
  businessType?: BusinessType;

  @IsOptional()
  @IsArray()
  @IsIn(ALL_APP_MODULES, { each: true })
  extraModules?: AppModuleKey[];
}
