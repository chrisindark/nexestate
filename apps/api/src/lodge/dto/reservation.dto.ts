import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateLodgeReservationDto {
  @IsString()
  @IsNotEmpty()
  roomId: string;

  @IsString()
  @IsNotEmpty()
  guestId: string;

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
