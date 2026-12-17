import {
  IsIn,
  IsInt,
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
} from '../../quotas/quota.constants.js';
import { AUDIT_CATEGORIES, type AuditCategory } from '../audit.types.js';

export class ListAuditLogsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(AUDIT_CATEGORIES)
  category?: AuditCategory;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  action?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  actor?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  resourceType?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  resourceId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(40)
  from?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(40)
  to?: string;
}

export class UpdateAuditRetentionDto {
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(AUDIT_RETENTION_MIN_DAYS)
  @Max(AUDIT_RETENTION_MAX_DAYS)
  retentionDays!: number | null;
}
