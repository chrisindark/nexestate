import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  PAYMENT_LINK_PROVIDERS,
  PAYMENT_LINK_STATUSES,
  PAYMENT_LINK_TARGET_TYPES,
  type PaymentLinkProvider,
  type PaymentLinkStatus,
  type PaymentLinkTargetType,
} from '../../common/types.js';

export class PaymentLinkIdParamDto {
  @IsString()
  @MaxLength(36)
  id!: string;
}

export class PaymentLinkTokenParamDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,96}$/)
  token!: string;
}

export class PaymentWebhookProviderParamDto {
  @IsIn(['razorpay', 'cashfree'])
  provider!: 'razorpay' | 'cashfree';
}

export class UpdatePaymentSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  upiId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  upiPayeeName?: string | null;

  @IsOptional()
  @IsIn(PAYMENT_LINK_PROVIDERS)
  defaultProvider?: PaymentLinkProvider;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  defaultExpiryHours?: number;
}

export class ListPaymentLinksQueryDto {
  @IsOptional()
  @IsIn(PAYMENT_LINK_STATUSES)
  status?: PaymentLinkStatus;

  @IsOptional()
  @IsIn(PAYMENT_LINK_TARGET_TYPES)
  targetType?: PaymentLinkTargetType;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  targetId?: string;
}

export class CreatePaymentLinkDto {
  @IsIn(PAYMENT_LINK_TARGET_TYPES)
  targetType!: PaymentLinkTargetType;

  @IsString()
  @MaxLength(36)
  targetId!: string;

  @IsOptional()
  @IsIn(PAYMENT_LINK_PROVIDERS)
  provider?: PaymentLinkProvider;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amountPaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  expiryHours?: number;
}

export class ReconcilePaymentLinkDto {
  @IsOptional()
  @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER'])
  paymentMethod?:
    'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'OTHER';

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  financeAccountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  paymentDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
