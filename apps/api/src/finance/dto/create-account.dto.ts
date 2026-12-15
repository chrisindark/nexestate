import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  FINANCE_ACCOUNT_TYPES,
  type FinanceAccountType,
} from '../../common/types.js';

export class CreateFinanceAccountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  name: string;

  @IsIn(FINANCE_ACCOUNT_TYPES)
  accountType: FinanceAccountType;

  @IsOptional()
  @IsInt()
  openingBalancePaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
