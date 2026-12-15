import { OmitType, PartialType } from '@nestjs/swagger';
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
  DORM_BED_TYPES,
  DORM_GENDER_POLICIES,
  DORM_HOUSEKEEPING_STATUSES,
  DORM_OPERATIONAL_STATUSES,
  type DormBedType,
  type DormGenderPolicy,
  type DormHousekeepingStatus,
  type DormOperationalStatus,
} from '../../common/types.js';

export class ConfigureDormBedDto {
  @IsOptional()
  @IsString()
  spaceId?: string;

  @IsOptional()
  @IsString()
  businessId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  bedIdentifier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bedName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  roomLabel?: string;

  @IsOptional()
  @IsIn(DORM_BED_TYPES)
  bedType?: DormBedType;

  @IsOptional()
  @IsIn(DORM_GENDER_POLICIES)
  genderPolicy?: DormGenderPolicy;

  @IsInt()
  @Min(0)
  monthlyFeePaise: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  dailyFeePaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  securityDepositPaise?: number;

  @IsOptional()
  @IsBoolean()
  isSellable?: boolean;

  @IsOptional()
  @IsIn(DORM_OPERATIONAL_STATUSES)
  operationalStatus?: DormOperationalStatus;

  @IsOptional()
  @IsIn(DORM_HOUSEKEEPING_STATUSES)
  housekeepingStatus?: DormHousekeepingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateDormBedDto extends PartialType(
  OmitType(ConfigureDormBedDto, ['spaceId', 'businessId'] as const),
) {}
