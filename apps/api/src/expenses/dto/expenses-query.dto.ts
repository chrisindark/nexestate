import { IsNumber, IsOptional, Matches, Min } from 'class-validator';
import {
  ToOptionalNumber,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';

export class ExpensesQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date?: string;
}

export class ExpenseReconciliationQueryDto extends ExpensesQueryDto {
  @IsOptional()
  @ToOptionalNumber()
  @IsNumber()
  @Min(0)
  openingCash?: number;
}
