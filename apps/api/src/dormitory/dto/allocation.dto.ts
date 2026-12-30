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
  DORM_BILLING_CYCLES,
  RENT_PAYMENT_METHODS,
  type DormBillingCycle,
  type RentPaymentMethod,
} from '../../common/types.js';

export class CreateDormAllocationDto {
  @IsString()
  @IsNotEmpty()
  bedId: string;

  @IsString()
  @IsNotEmpty()
  residentId: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' })
  startDate: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @IsOptional()
  @IsIn(DORM_BILLING_CYCLES)
  billingCycle?: DormBillingCycle;

  @IsOptional()
  @IsInt()
  @Min(0)
  feeAmountPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  securityDepositPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  depositPaidPaise?: number;

  @IsOptional()
  @IsIn(RENT_PAYMENT_METHODS)
  depositPaymentMethod?: RentPaymentMethod;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dueDay?: number;

  @IsOptional()
  @IsIn(['reserved', 'active'])
  status?: 'reserved' | 'active';

  @IsOptional()
  @IsBoolean()
  generateInitialCharge?: boolean;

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
  @MaxLength(128)
  clientIdempotencyKey?: string;
}

export class MoveOutDormAllocationDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'moveOutDate must be YYYY-MM-DD' })
  moveOutDate?: string;

  @IsOptional()
  @IsBoolean()
  allowOutstandingBalance?: boolean;

  @IsOptional()
  @IsBoolean()
  markDirty?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class ExtendDormAllocationDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @IsOptional()
  @IsBoolean()
  openEnded?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  feeAmountPaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class TransferDormBedDto {
  @IsString()
  @IsNotEmpty()
  targetBedId: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'transferDate must be YYYY-MM-DD',
  })
  transferDate?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  feeAmountPaise?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}

export class CancelDormAllocationDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class UpdateDormAllocationDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  bedId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' })
  startDate?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string | null;

  @IsOptional()
  @IsIn(DORM_BILLING_CYCLES)
  billingCycle?: DormBillingCycle;

  @IsOptional()
  @IsInt()
  @Min(0)
  feeAmountPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  securityDepositPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dueDay?: number;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sacCode?: string | null;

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
  notes?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class RevertMoveInDormAllocationDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(5, {
    message: 'Please provide a clear reason (at least 5 characters).',
  })
  @MaxLength(1000)
  reason!: string;
}
