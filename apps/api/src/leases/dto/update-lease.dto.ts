import {
  ArrayMinSize,
  IsArray,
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
import type { LeaseBillingFrequency, LeaseType } from '../../common/types.js';
import { LeaseSpaceAllocationDto } from './create-lease.dto.js';

export class UpdateLeaseDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  tenantId?: string;

  @IsOptional()
  @IsIn(['residential', 'commercial'])
  leaseType?: LeaseType;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' })
  startDate?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  spaceIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LeaseSpaceAllocationDto)
  spaceAllocations?: LeaseSpaceAllocationDto[];

  @IsOptional()
  @IsInt()
  @Min(0)
  monthlyRentPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  securityDepositPaise?: number;

  @IsOptional()
  @IsIn(['monthly', 'quarterly', 'annual'])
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
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'effectiveFrom must be YYYY-MM-DD',
  })
  effectiveFrom?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeReason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
