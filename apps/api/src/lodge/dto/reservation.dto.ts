import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { TrimOptionalString } from '../../common/dto/query.dto.js';

const GUEST_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function trimStringArray({ value }: { value: unknown }): unknown {
  return Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;
}

export class CreateLodgeReservationDto {
  @IsString()
  @IsNotEmpty()
  roomId: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(GUEST_ID_PATTERN, { message: 'guestId contains invalid characters' })
  guestId: string;

  @Transform(trimStringArray)
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  @Matches(GUEST_ID_PATTERN, {
    each: true,
    message: 'guestId contains invalid characters',
  })
  additionalGuestIds?: string[];

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'checkInDate must be YYYY-MM-DD' })
  checkInDate: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'checkOutDate must be YYYY-MM-DD',
  })
  checkOutDate: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  adultsCount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  childrenCount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  nightlyRatePaise?: number;

  @IsOptional()
  @IsBoolean()
  postRoomCharge?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sacCode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  gstRateBps?: number;

  @IsOptional()
  @IsBoolean()
  taxInclusive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  checkInImmediately?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientIdempotencyKey?: string;
}

export class UpdateLodgeReservationDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  roomId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'checkInDate must be YYYY-MM-DD' })
  checkInDate?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'checkOutDate must be YYYY-MM-DD',
  })
  checkOutDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  adultsCount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  childrenCount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  nightlyRatePaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sacCode?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  gstRateBps?: number;

  @IsOptional()
  @IsBoolean()
  taxInclusive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class RevertCheckInReservationDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(5, {
    message: 'Please provide a clear reason (at least 5 characters).',
  })
  @MaxLength(1000)
  reason!: string;
}

export class AddLodgeReservationGuestDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(GUEST_ID_PATTERN, { message: 'guestId contains invalid characters' })
  guestId!: string;

  @IsOptional()
  @IsIn(['co_guest', 'child'])
  guestRole?: 'co_guest' | 'child';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RemoveLodgeReservationGuestQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CheckInReservationDto {
  @IsOptional()
  @IsBoolean()
  postRoomCharge?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sacCode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  gstRateBps?: number;

  @IsOptional()
  @IsBoolean()
  taxInclusive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CheckOutReservationDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'asOfDate must be YYYY-MM-DD' })
  asOfDate?: string;

  @IsOptional()
  @IsBoolean()
  allowOutstandingBalance?: boolean;

  @IsOptional()
  @IsBoolean()
  markDirty?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class ExtendLodgeReservationDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'checkOutDate must be YYYY-MM-DD',
  })
  checkOutDate!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  nightlyRatePaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CancelReservationDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
