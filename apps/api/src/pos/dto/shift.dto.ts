import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const TERMINAL_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class BusinessShiftParamsDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'businessId contains invalid characters' })
  businessId!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'shiftId contains invalid characters' })
  shiftId!: string;
}

export class ListShiftsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  @Matches(TERMINAL_PATTERN, {
    message: 'terminalLabel must be alphanumeric with _ or -',
  })
  terminalLabel?: string;
}

export class OpenShiftDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  @Matches(TERMINAL_PATTERN, {
    message: 'terminalLabel must be alphanumeric with _ or -',
  })
  terminalLabel?: string;

  @IsInt()
  @Min(0)
  @Max(100000000)
  openingFloatPaise!: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  openingNotes?: string;
}

export class CloseShiftDto {
  @IsInt()
  @Min(0)
  @Max(100000000)
  countedCashPaise!: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  closingNotes?: string;
}

export class RecordPrintDto {
  @IsOptional()
  @IsIn(['browser', 'web_serial', 'escpos_bridge'])
  transport?: 'browser' | 'web_serial' | 'escpos_bridge';

  @IsOptional()
  @IsIn(['invoice', 'receipt'])
  view?: 'invoice' | 'receipt';

  /** Client-generated idempotency key for one physical print attempt. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9-]+$/, {
    message: 'attemptId must contain alphanumeric characters or hyphens',
  })
  attemptId?: string;

  /**
   * RESERVED (default): count this attempt and return its copy number.
   * SUCCEEDED: confirm a prior reservation (no count change).
   * FAILED: void a prior reservation (decrement, for hardware-failure fallback).
   */
  @IsOptional()
  @IsIn(['RESERVED', 'SUCCEEDED', 'FAILED'])
  outcome?: 'RESERVED' | 'SUCCEEDED' | 'FAILED';
}

export class KickCashDrawerDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsOptional()
  @IsIn(['browser', 'web_serial', 'escpos_bridge'])
  transport?: 'browser' | 'web_serial' | 'escpos_bridge';

  /** Physical outcome of the ESC p pulse attempt, audited after the fact. */
  @IsOptional()
  @IsIn(['SUCCEEDED', 'FAILED'])
  outcome?: 'SUCCEEDED' | 'FAILED';
}
