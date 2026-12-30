import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  ToOptionalNumber,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import {
  LODGE_HOUSEKEEPING_STATUSES,
  LODGE_OPERATIONAL_STATUSES,
  LODGE_RESERVATION_STATUSES,
  LODGE_ROOM_CATEGORIES,
  type LodgeHousekeepingStatus,
  type LodgeOperationalStatus,
  type LodgeReservationStatus,
  type LodgeRoomCategory,
} from '../../common/types.js';

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class AvailableLodgeRoomsQueryDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(YMD_REGEX, { message: 'checkInDate must be YYYY-MM-DD' })
  checkInDate!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(YMD_REGEX, { message: 'checkOutDate must be YYYY-MM-DD' })
  checkOutDate!: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  buildingId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  floorId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(LODGE_ROOM_CATEGORIES)
  roomCategory?: LodgeRoomCategory;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  minOccupancy?: number;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(LODGE_HOUSEKEEPING_STATUSES)
  housekeepingStatus?: LodgeHousekeepingStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  search?: string;
}

export class LodgeFloorAvailabilityQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'checkInDate must be YYYY-MM-DD' })
  checkInDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'checkOutDate must be YYYY-MM-DD' })
  checkOutDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  buildingId?: string;
}

export class LodgeRoomsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  businessId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(LODGE_OPERATIONAL_STATUSES)
  operationalStatus?: LodgeOperationalStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(LODGE_HOUSEKEEPING_STATUSES)
  housekeepingStatus?: LodgeHousekeepingStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  buildingId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  floorId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(LODGE_ROOM_CATEGORIES)
  roomCategory?: LodgeRoomCategory;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  updatedSince?: string;
}

export class LodgeGuestsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  updatedSince?: string;
}

export class LodgeReservationsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(LODGE_RESERVATION_STATUSES)
  status?: LodgeReservationStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  roomId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  guestId?: string;

  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'fromDate must be YYYY-MM-DD' })
  fromDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'toDate must be YYYY-MM-DD' })
  toDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(['arrivals', 'departures', 'in_house'])
  view?: 'arrivals' | 'departures' | 'in_house';

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  updatedSince?: string;
}
