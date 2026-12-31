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
import {
  LODGE_CHARGE_TYPES,
  RENT_PAYMENT_METHODS,
  type LodgeChargeType,
  type RentPaymentMethod,
} from '../../common/types.js';

export class CreateLodgeChargeDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'chargeDate must be YYYY-MM-DD' })
  chargeDate?: string;

  @IsIn(LODGE_CHARGE_TYPES)
  chargeType: LodgeChargeType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  description: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  @IsInt()
  unitAmountPaise: number;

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
  @MaxLength(36)
  replacesChargeId?: string;
}

export class VoidLodgeChargeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}

export class RecordLodgePaymentDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsInt()
  @Min(1)
  amountPaise: number;

  @IsIn(RENT_PAYMENT_METHODS)
  paymentMethod: RentPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  financeAccountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class ReverseLodgePaymentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}
