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
import {
  RENT_PAYMENT_METHODS,
  type FinanceTransactionType,
  type RentPaymentMethod,
} from '../../common/types.js';

export class CreateFinanceTransactionDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'transactionDate must be YYYY-MM-DD',
  })
  transactionDate?: string;

  @IsIn(['income', 'expense', 'transfer'])
  transactionType: Exclude<FinanceTransactionType, 'refund'>;

  @IsString()
  @IsNotEmpty()
  accountId: string;

  @IsOptional()
  @IsString()
  transferAccountId?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsInt()
  @Min(1)
  amountPaise: number;

  @IsOptional()
  @IsIn(RENT_PAYMENT_METHODS)
  paymentMethod?: RentPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  counterparty?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  attachmentUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  attachmentName?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  businessId?: string;

  @IsOptional()
  @IsString()
  leaseId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
