import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class FeatureFlagKeyParamDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,62}$/)
  key!: string;
}

export class FeatureFlagOrgParamDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,62}$/)
  key!: string;

  @IsString()
  @MaxLength(36)
  orgId!: string;
}

export class UpdateFeatureFlagDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  defaultEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  killSwitch?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  rolloutPercent?: number;
}

export class SetOrganizationFeatureFlagDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}
