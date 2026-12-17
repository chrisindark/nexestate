import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  PaginationQueryDto,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import {
  AUDIT_RETENTION_MAX_DAYS,
  AUDIT_RETENTION_MIN_DAYS,
  ORG_PLANS,
  type OrgPlan,
} from '../../quotas/quota.constants.js';

export class ListAdminOrganizationsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  search?: string;
}

export class ListAdminFunnelQueryDto extends PaginationQueryDto {}

/** Server-side only: plan/exempt are never writable by workspace users. */
export class UpdateOrganizationQuotaDto {
  @IsOptional()
  @IsIn(ORG_PLANS)
  plan?: OrgPlan;

  @IsOptional()
  @IsIn(ORG_PLANS)
  propertyPlan?: OrgPlan;

  @IsOptional()
  @IsIn(ORG_PLANS)
  posPlan?: OrgPlan;

  @IsOptional()
  @IsBoolean()
  billingExempt?: boolean;

  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(AUDIT_RETENTION_MIN_DAYS)
  @Max(AUDIT_RETENTION_MAX_DAYS)
  auditRetentionDays?: number | null;
}

export class PurgeOrganizationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  confirmOrganizationId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  totpCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  recoveryCode?: string;

  @IsOptional()
  @IsBoolean()
  allowBillingExempt?: boolean;

  @IsOptional()
  @IsBoolean()
  deleteOrphanAuthUsers?: boolean;
}
