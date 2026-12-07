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
  PaginationQueryDto,
  ToOptionalBoolean,
  ToOptionalNumber,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import {
  RENT_CHARGE_STATUSES,
  type RentChargeStatus,
} from '../../common/types.js';

export class RentSummaryQueryDto {
  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(0)
  upcomingDays?: number;
}

export class RentChargesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  leaseId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  tenantId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(RENT_CHARGE_STATUSES)
  status?: RentChargeStatus;

  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  overdueOnly?: boolean;

  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  upcomingOnly?: boolean;

  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  includeVoid?: boolean;
}

export class RentPaymentsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  leaseId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  tenantId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(['posted', 'reversed'])
  status?: 'posted' | 'reversed';
}
