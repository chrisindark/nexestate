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

export class RefundFinanceTransactionDto {
  @IsInt()
  @Min(1)
  amountPaise: number;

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
  @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER'])
  paymentMethod?: RentPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;
}
