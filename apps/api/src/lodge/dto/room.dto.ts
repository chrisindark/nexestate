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
  LodgeHousekeepingStatus,
  LodgeOperationalStatus,
  LodgeRoomCategory,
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
  @IsIn(['standard', 'deluxe', 'suite', 'family', 'single', 'double'])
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
  @IsIn(['available', 'occupied', 'maintenance'])
  operationalStatus?: LodgeOperationalStatus;

  @IsOptional()
  @IsIn(['clean', 'dirty', 'inspecting', 'out_of_order'])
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

export class UpdateLodgeRoomDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  roomNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  roomName?: string | null;

  @IsOptional()
  @IsIn(['standard', 'deluxe', 'suite', 'family', 'single', 'double'])
  roomCategory?: LodgeRoomCategory;

  @IsOptional()
  @IsInt()
  @Min(1)
  bedCount?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxOccupancy?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  baseNightlyRatePaise?: number;

  @IsOptional()
  @IsBoolean()
  isSellable?: boolean;

  @IsOptional()
  @IsIn(['available', 'occupied', 'maintenance'])
  operationalStatus?: LodgeOperationalStatus;

  @IsOptional()
  @IsIn(['clean', 'dirty', 'inspecting', 'out_of_order'])
  housekeepingStatus?: LodgeHousekeepingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  amenities?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}
