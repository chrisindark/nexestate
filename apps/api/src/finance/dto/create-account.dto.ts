import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import type { FinanceAccountType } from '../../common/types.js';

export class CreateFinanceAccountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  name: string;

  @IsIn(['cash', 'bank', 'upi', 'card_terminal', 'other'])
  accountType: FinanceAccountType;

  @IsOptional()
  @IsInt()
  openingBalancePaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
