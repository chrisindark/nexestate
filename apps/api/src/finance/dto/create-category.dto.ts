import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { FinanceCategoryKind } from '../../common/types.js';

export class CreateFinanceCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  name: string;

  @IsIn(['income', 'expense'])
  kind: FinanceCategoryKind;
}
