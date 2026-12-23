import { Transform } from 'class-transformer';
import {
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
} from 'class-validator';
import type { PosCashierRole } from '../../common/types.js';

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
export const CASHIER_ID_RE = ID_PATTERN;
export const CASHIER_PIN_RE = /^\d{4,8}$/;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class BusinessCashierParamsDto {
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
  @Matches(ID_PATTERN, { message: 'cashierId contains invalid characters' })
  cashierId!: string;
}

export class CreateCashierDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  displayName!: string;

  @IsOptional()
  @IsIn(['cashier', 'manager'])
  role?: PosCashierRole;

  @IsOptional()
  @IsBoolean()
  hideCostProfit?: boolean;

  @Transform(trimString)
  @IsString()
  @Matches(CASHIER_PIN_RE, {
    message: 'PIN must be 4 to 8 numeric digits',
  })
  pin!: string;
}

export class UpdateCashierDto {
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  displayName?: string;

  @IsOptional()
  @IsIn(['cashier', 'manager'])
  role?: PosCashierRole;

  @IsOptional()
  @IsBoolean()
  hideCostProfit?: boolean;

  @Transform(trimString)
  @IsOptional()
  @IsString()
  @Matches(CASHIER_PIN_RE, {
    message: 'PIN must be 4 to 8 numeric digits',
  })
  pin?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  unlock?: boolean;
}

export class VerifyCashierPinDto {
  // Required: staff selection is mandatory so failed attempts are always
  // attributed to a profile for lockout counting (no anonymous PIN match).
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'cashierId contains invalid characters' })
  cashierId!: string;

  @Transform(trimString)
  @IsString()
  @Matches(CASHIER_PIN_RE, {
    message: 'PIN must be 4 to 8 numeric digits',
  })
  pin!: string;

  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(64)
  terminalLabel?: string;
}

export class UpdateCashierSettingsDto {
  @IsOptional()
  @IsBoolean()
  requireCashierPin?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  cashierDiscountLimitBps?: number;
}
