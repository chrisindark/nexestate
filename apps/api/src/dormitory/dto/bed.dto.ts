import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import type {
  DormBedType,
  DormGenderPolicy,
  DormHousekeepingStatus,
  DormOperationalStatus,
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
  @IsIn(['single', 'lower_bunk', 'upper_bunk'])
  bedType?: DormBedType;

  @IsOptional()
  @IsIn(['mixed', 'male', 'female'])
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
  @IsIn(['available', 'occupied', 'maintenance'])
  operationalStatus?: DormOperationalStatus;

  @IsOptional()
  @IsIn(['clean', 'dirty', 'out_of_order'])
  housekeepingStatus?: DormHousekeepingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateDormBedDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  bedIdentifier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bedName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  roomLabel?: string;

  @IsOptional()
  @IsIn(['single', 'lower_bunk', 'upper_bunk'])
  bedType?: DormBedType;

  @IsOptional()
  @IsIn(['mixed', 'male', 'female'])
  genderPolicy?: DormGenderPolicy;

  @IsOptional()
  @IsInt()
  @Min(0)
  monthlyFeePaise?: number;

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
  @IsIn(['available', 'occupied', 'maintenance'])
  operationalStatus?: DormOperationalStatus;

  @IsOptional()
  @IsIn(['clean', 'dirty', 'out_of_order'])
  housekeepingStatus?: DormHousekeepingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}
