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
  LODGE_HOUSEKEEPING_STATUSES,
  LODGE_OPERATIONAL_STATUSES,
  LODGE_ROOM_CATEGORIES,
  type LodgeHousekeepingStatus,
  type LodgeOperationalStatus,
  type LodgeRoomCategory,
} from '../../common/types.js';

export class ConfigureLodgeRoomDto {
  @IsOptional()
  @IsString()
  spaceId?: string;

  @IsOptional()
  @IsString()
  businessId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  roomNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  roomName?: string;

  @IsOptional()
  @IsIn(LODGE_ROOM_CATEGORIES)
  roomCategory?: LodgeRoomCategory;

  @IsOptional()
  @IsInt()
  @Min(1)
  bedCount?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxOccupancy?: number;

  @IsInt()
  @Min(0)
  baseNightlyRatePaise: number;

  @IsOptional()
  @IsBoolean()
  isSellable?: boolean;

  @IsOptional()
  @IsIn(LODGE_OPERATIONAL_STATUSES)
  operationalStatus?: LodgeOperationalStatus;

  @IsOptional()
  @IsIn(LODGE_HOUSEKEEPING_STATUSES)
  housekeepingStatus?: LodgeHousekeepingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  amenities?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateLodgeRoomDto extends PartialType(
  OmitType(ConfigureLodgeRoomDto, ['spaceId', 'businessId'] as const),
) {}
