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
import type { RentChargeType } from '../../common/types.js';

export class CreateChargeDto {
  @IsString()
  @IsNotEmpty()
  leaseId: string;

  @IsIn(['rent', 'prorated_rent', 'deposit', 'late_fee', 'utility', 'other'])
  chargeType: RentChargeType;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'periodStart must be YYYY-MM-DD' })
  periodStart: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'periodEnd must be YYYY-MM-DD' })
  periodEnd: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate: string;

  @IsInt()
  @Min(1)
  baseAmountPaise: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
