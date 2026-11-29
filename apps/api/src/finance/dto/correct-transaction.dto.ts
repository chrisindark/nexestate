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
import type { RentPaymentMethod } from '../../common/types.js';

export class CorrectFinanceTransactionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'transactionDate must be YYYY-MM-DD' })
  transactionDate?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  transferAccountId?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  amountPaise?: number;

  @IsOptional()
  @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER'])
  paymentMethod?: RentPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  counterparty?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  attachmentUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  attachmentName?: string | null;

  @IsOptional()
  @IsString()
  propertyId?: string | null;

  @IsOptional()
  @IsString()
  businessId?: string | null;

  @IsOptional()
  @IsString()
  leaseId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
