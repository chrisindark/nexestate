import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  LEASE_BILLING_FREQUENCIES,
  type LeaseBillingFrequency,
} from '../../common/types.js';

export class RenewLeaseDto {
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
  @IsIn(LEASE_BILLING_FREQUENCIES)
  billingFrequency?: LeaseBillingFrequency;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dueDay?: number;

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
  @IsArray()
  @IsString({ each: true })
  spaceIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
