import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Min } from 'class-validator';
import type { ExpenseCategory } from '../../common/types.js';

export class CreateExpenseDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'expenseDate must be in YYYY-MM-DD format' })
  expenseDate!: string;

  @IsIn([
    'SUPPLIES',
    'RAW_INGREDIENTS',
    'PACKAGING',
    'TRANSPORT',
    'UTILITIES',
    'MAINTENANCE',
    'OTHER',
  ])
  category!: ExpenseCategory;

  @IsInt()
  @Min(1)
  amountPaise!: number;

  @IsIn(['CASH', 'UPI'])
  paymentMode!: 'CASH' | 'UPI';

  @IsString()
  @IsNotEmpty()
  payee!: string;

  @IsString()
  @IsOptional()
  notes?: string;
}
