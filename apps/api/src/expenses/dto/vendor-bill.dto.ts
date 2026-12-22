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

import { IsValidGstin } from '../../common/dto/tax-id.validator.js';

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateVendorBillDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  billNumber!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  vendorName!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsValidGstin({
    message: 'Invalid 15-character GSTIN format or check digit',
  })
  vendorGstin?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  supplierStateName?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  category?: string;

  @Transform(trimString)
  @IsString()
  @Matches(YMD_RE, { message: 'billDate must be YYYY-MM-DD' })
  billDate!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(YMD_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;

  @IsInt()
  @Min(1)
  subtotalPaise!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  taxPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  cgstPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  sgstPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  igstPaise?: number;

  @IsOptional()
  @IsBoolean()
  itcEligible?: boolean;

  @IsOptional()
  @IsInt()
  @Min(-100)
  @Max(100)
  roundOffPaise?: number;

  @IsOptional()
  @IsBoolean()
  autoRoundOff?: boolean;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  propertyId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class RecordVendorBillPaymentDto {
  @IsInt()
  @Min(1)
  amountPaise!: number;

  @IsIn(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'])
  paymentMethod!:
    'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';

  @IsOptional()
  @IsIn(['PENDING', 'CAPTURED'])
  paymentState?: 'PENDING' | 'CAPTURED';

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(YMD_RE, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(128)
  externalReference?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  financeAccountId?: string;

  @IsOptional()
  @IsBoolean()
  postToLedger?: boolean;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class VendorBillPaymentParamsDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  billId!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  paymentId!: string;
}

export class UpdateVendorBillPaymentStateDto {
  @IsIn(['CAPTURED', 'FAILED'])
  paymentState!: 'CAPTURED' | 'FAILED';

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(128)
  externalReference?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  financeAccountId?: string;

  @IsOptional()
  @IsBoolean()
  postToLedger?: boolean;
}
