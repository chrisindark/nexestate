import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  RENT_PAYMENT_METHODS,
  type RentPaymentMethod,
} from '../../common/types.js';

export class PaymentAllocationItemDto {
  @IsString()
  @IsNotEmpty()
  chargeId: string;

  @IsInt()
  @Min(1)
  amountPaise: number;
}

export class RecordPaymentDto {
  @IsString()
  @IsNotEmpty()
  tenantId: string;

  @IsOptional()
  @IsString()
  leaseId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsInt()
  @Min(1)
  amountPaise: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  tdsDeductedPaise?: number;

  @IsIn(RENT_PAYMENT_METHODS)
  paymentMethod: RentPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  autoAllocate?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationItemDto)
  allocations?: PaymentAllocationItemDto[];
}
