import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_PRIORITIES,
  PORTAL_SUBJECT_TYPES,
  type MaintenanceCategory,
  type MaintenancePriority,
  type PortalSubjectType,
} from '../../common/types.js';

export class PortalIdParamDto {
  @IsString()
  @MaxLength(36)
  id!: string;
}

export class PortalTokenParamDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,96}$/)
  token!: string;
}

export class ListPortalTokensQueryDto {
  @IsOptional()
  @IsIn(PORTAL_SUBJECT_TYPES)
  subjectType?: PortalSubjectType;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  subjectId?: string;
}

export class IssuePortalTokenDto {
  @IsIn(PORTAL_SUBJECT_TYPES)
  subjectType!: PortalSubjectType;

  @IsString()
  @MaxLength(36)
  subjectId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  expiryDays?: number;

  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}

export class PortalCreateTicketDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(MAINTENANCE_CATEGORIES)
  category?: MaintenanceCategory;

  @IsOptional()
  @IsIn(MAINTENANCE_PRIORITIES)
  priority?: MaintenancePriority;
}
