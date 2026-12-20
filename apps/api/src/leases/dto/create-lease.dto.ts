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
import { Type } from 'class-transformer';
import {
  LEASE_BILLING_FREQUENCIES,
  LEASE_BILLING_TIMINGS,
  LEASE_TYPES,
  type LeaseBillingFrequency,
  type LeaseBillingTiming,
  type LeaseType,
} from '../../common/types.js';

export class LeaseSpaceAllocationDto {
  @IsString()
  @IsNotEmpty()
  spaceId: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  allocatedRentPaise?: number;
}

export class CreateLeaseDto {
  @IsString()
  @IsNotEmpty()
  tenantId: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  leaseNumber?: string;

  @IsOptional()
  @IsIn(LEASE_TYPES)
  leaseType?: LeaseType;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  spaceIds: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LeaseSpaceAllocationDto)
  spaceAllocations?: LeaseSpaceAllocationDto[];

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' })
  startDate: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @IsInt()
  @Min(0)
  monthlyRentPaise: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  securityDepositPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  depositPaidPaise?: number;

  @IsOptional()
  @IsIn(LEASE_BILLING_FREQUENCIES)
  billingFrequency?: LeaseBillingFrequency;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dueDay?: number;

  @IsOptional()
  @IsIn(LEASE_BILLING_TIMINGS)
  billingTiming?: LeaseBillingTiming;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  gracePeriodDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  escalationPercentBps?: number;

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
  @IsInt()
  @Min(0)
  @Max(10000)
  tdsRateBps?: number;

  @IsOptional()
  @IsIn(['draft', 'active'])
  status?: 'draft' | 'active';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
