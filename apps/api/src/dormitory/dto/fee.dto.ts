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
import type { DormFeeChargeType, RentPaymentMethod } from '../../common/types.js';

export class CreateDormFeeChargeDto {
  @IsIn(['bed_fee', 'prorated_fee', 'late_fee', 'mess_utility', 'discount', 'other'])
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
  @MaxLength(2000)
  notes?: string;
}

export class RecordDormPaymentDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsInt()
  @Min(1)
  amountPaise: number;

  @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER'])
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

export class RecordDormDepositDto {
  @IsIn(['received', 'refunded', 'deducted'])
  transactionType: 'received' | 'refunded' | 'deducted';

  @IsInt()
  @Min(1)
  amountPaise: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'transactionDate must be YYYY-MM-DD' })
  transactionDate?: string;

  @IsOptional()
  @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER'])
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
