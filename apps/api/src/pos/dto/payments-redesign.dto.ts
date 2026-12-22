import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
import type {
  PaymentState,
  SalesReturnRefundMethod,
  SplitTenderMethod,
} from '../../common/types.js';
import { IsValidGstin } from '../../common/dto/tax-id.validator.js';
import { CASHIER_ID_RE, CASHIER_PIN_RE } from './cashier.dto.js';

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const TERMINAL_PREFIX_RE = /^[A-Za-z0-9_-]{1,16}$/;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class SplitTenderLegDto {
  @IsIn(['CASH', 'UPI', 'CARD', 'CREDIT', 'ADVANCE', 'BANK_TRANSFER', 'OTHER'])
  paymentMethod!: SplitTenderMethod;

  @IsInt()
  @Min(1)
  amountPaise!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  tenderedPaise?: number;

  @IsOptional()
  @IsIn(['PENDING', 'CAPTURED', 'FAILED'])
  paymentState?: PaymentState;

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
}

export class OrderPaymentParamsDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  orderId!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  paymentId!: string;
}

export class UpdatePaymentStateDto {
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
  @MaxLength(500)
  failedReason?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  financeAccountId?: string;
}

export class ReturnLineItemDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  salesOrderItemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsBoolean()
  restock?: boolean;
}

export class CreateSalesReturnDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReturnLineItemDto)
  items!: ReturnLineItemDto[];

  @IsIn(['CASH', 'UPI', 'CARD', 'CREDIT_ADJUSTMENT', 'ADVANCE_CREDIT'])
  refundMethod!: SalesReturnRefundMethod;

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
  financeAccountId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(TERMINAL_PREFIX_RE, {
    message: 'terminalPrefix must contain 1–16 alphanumeric characters',
  })
  terminalPrefix?: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(128)
  @Matches(CASHIER_ID_RE, {
    message: 'managerOverrideCashierId contains invalid characters',
  })
  managerOverrideCashierId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(CASHIER_PIN_RE, {
    message: 'managerOverridePin must be 4 to 8 numeric digits',
  })
  managerOverridePin?: string;
}

export class HeldOrderItemInputDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  otcItemId?: string;

  @IsOptional()
  @IsIn(['inventory', 'custom_otc'])
  itemType?: 'inventory' | 'custom_otc';

  @IsOptional()
  @Transform(trimString)
  @IsString()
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
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  barcode?: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateHeldOrderDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(128)
  holdLabel?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  customerId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  taxPaise?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(1000)
  customerNotes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => HeldOrderItemInputDto)
  items!: HeldOrderItemInputDto[];
}

export class BusinessCustomerParamsDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  businessId!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  customerId!: string;
}

export class BusinessCustomerPaymentParamsDto extends BusinessCustomerParamsDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  paymentId!: string;
}

export class BusinessHoldParamsDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  businessId!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  holdId!: string;
}

export class CreatePosCustomerDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  name!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  email?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsValidGstin({
    message: 'Invalid 15-character GSTIN format or check digit',
  })
  gstin?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  taxStateName?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  creditLimitPaise?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdatePosCustomerDto extends PartialType(CreatePosCustomerDto) {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CustomerInvoiceAllocationDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  salesOrderId!: string;

  @IsInt()
  @Min(1)
  amountPaise!: number;
}

export class RecordCustomerPaymentDto {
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
  @Transform(trimString)
  @IsString()
  @Matches(TERMINAL_PREFIX_RE, {
    message: 'terminalPrefix must contain 1–16 alphanumeric characters',
  })
  terminalPrefix?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  autoAllocateOldest?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomerInvoiceAllocationDto)
  allocations?: CustomerInvoiceAllocationDto[];
}
