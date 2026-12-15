import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import type { PaymentMethod } from '../../common/types.js';
import { CASHIER_ID_RE, CASHIER_PIN_RE } from './cashier.dto.js';

export class OrderItemDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  productId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  otcItemId?: string;

  @IsOptional()
  @IsIn(['inventory', 'custom_otc'])
  itemType?: 'inventory' | 'custom_otc';

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  customName?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  unitPricePaise?: number;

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
  @MaxLength(64)
  barcode?: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CheckoutDto {
  @IsIn(['CASH', 'UPI', 'CARD', 'CREDIT'])
  paymentMethod!: PaymentMethod;

  @IsInt()
  @Min(0)
  @IsOptional()
  cashTenderedPaise?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  discountPaise?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  taxPaise?: number;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  customerNotes?: string;

  @IsBoolean()
  @IsOptional()
  postToLedger?: boolean;

  @IsString()
  @IsOptional()
  financeAccountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(CASHIER_ID_RE, {
    message: 'managerOverrideCashierId contains invalid characters',
  })
  managerOverrideCashierId?: string;

  @IsOptional()
  @IsString()
  @Matches(CASHIER_PIN_RE, {
    message: 'managerOverridePin must be 4 to 8 numeric digits',
  })
  managerOverridePin?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}
