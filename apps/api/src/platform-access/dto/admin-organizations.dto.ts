import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import {
  PaginationQueryDto,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import { ORG_PLANS, type OrgPlan } from '../../quotas/quota.constants.js';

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
}
