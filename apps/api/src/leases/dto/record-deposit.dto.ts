import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  RENT_PAYMENT_METHODS,
  type RentPaymentMethod,
} from '../../common/types.js';

export class RecordDepositDto {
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
