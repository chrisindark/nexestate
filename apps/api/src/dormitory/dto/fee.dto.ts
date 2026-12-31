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
  MinLength,
} from 'class-validator';
import {
  DORM_FEE_CHARGE_TYPES,
  RENT_PAYMENT_METHODS,
  type DormFeeChargeType,
  type RentPaymentMethod,
} from '../../common/types.js';

export class CreateDormFeeChargeDto {
  @IsIn(DORM_FEE_CHARGE_TYPES)
  chargeType: DormFeeChargeType;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'periodStart must be YYYY-MM-DD' })
  periodStart: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'periodEnd must be YYYY-MM-DD' })
  periodEnd: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate: string;

  @IsInt()
  baseAmountPaise: number;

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
  @IsString()
  @MaxLength(36)
  replacesChargeId?: string;
}

export class RecordDormPaymentDto {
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

export class ReverseDormPaymentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}

export class VoidDormFeeChargeDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(5, {
    message: 'Please provide a clear reason (at least 5 characters).',
  })
  @MaxLength(1000)
  reason!: string;
}

export class RecordDormDepositDto {
  @IsIn(['received', 'refunded', 'deducted'])
  transactionType: 'received' | 'refunded' | 'deducted';

  @IsInt()
  @Min(1)
  amountPaise: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'transactionDate must be YYYY-MM-DD',
  })
  transactionDate?: string;

  @IsOptional()
  @IsIn(RENT_PAYMENT_METHODS)
  paymentMethod?: RentPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
