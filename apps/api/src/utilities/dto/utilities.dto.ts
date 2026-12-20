import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  UTILITY_METER_TYPES,
  UTILITY_READING_STATUSES,
  UTILITY_TARGET_TYPES,
  type UtilityMeterType,
  type UtilityReadingStatus,
  type UtilityTargetType,
} from '../../common/types.js';

export class UtilityIdParamDto {
  @IsString()
  @MaxLength(36)
  id!: string;
}

export class ListMetersQueryDto {
  @IsOptional()
  @IsIn(UTILITY_METER_TYPES)
  meterType?: UtilityMeterType;

  @IsOptional()
  @IsIn(UTILITY_TARGET_TYPES)
  targetType?: UtilityTargetType;
}

export class ListReadingsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  meterId?: string;

  @IsOptional()
  @IsIn(UTILITY_READING_STATUSES)
  status?: UtilityReadingStatus;
}

export class CreateUtilityMeterDto {
  @IsString()
  @MaxLength(64)
  meterCode!: string;

  @IsIn(UTILITY_METER_TYPES)
  meterType!: UtilityMeterType;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  unitLabel?: string;

  @IsIn(UTILITY_TARGET_TYPES)
  targetType!: UtilityTargetType;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  spaceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  lodgeRoomId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  dormBedId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  ratePerUnitPaise!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  fixedChargePaise?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  initialReadingMilli?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateUtilityMeterDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  ratePerUnitPaise?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  fixedChargePaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  unitLabel?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class RecordUtilityReadingDto {
  @IsString()
  @MaxLength(36)
  meterId!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodStart!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodEnd!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  readingDate?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  currentReadingMilli!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class BillUtilityReadingDto {
  /** Optional explicit lease ID when billing a space meter. */
  @IsOptional()
  @IsString()
  @MaxLength(36)
  leaseId?: string;

  /** Optional explicit lodge reservation ID when billing a lodge room meter. */
  @IsOptional()
  @IsString()
  @MaxLength(36)
  reservationId?: string;

  /** Optional explicit dorm allocation ID when billing a dorm bed meter. */
  @IsOptional()
  @IsString()
  @MaxLength(36)
  allocationId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dueDate?: string;
}
