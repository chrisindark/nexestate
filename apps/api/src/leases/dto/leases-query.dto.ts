import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ToOptionalBoolean,
  ToOptionalNumber,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import { LEASE_STATUSES, type LeaseStatus } from '../../common/types.js';

export class LeasesQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(LEASE_STATUSES)
  status?: LeaseStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  tenantId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  spaceId?: string;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(0)
  expiringWithinDays?: number;

  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  includeVoid?: boolean;
}
