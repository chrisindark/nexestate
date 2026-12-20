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
} from 'class-validator';
import { RENT_CHARGE_TYPES, type RentChargeType } from '../../common/types.js';

export class CreateChargeDto {
  @IsString()
  @IsNotEmpty()
  leaseId: string;

  @IsIn(RENT_CHARGE_TYPES)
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
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
