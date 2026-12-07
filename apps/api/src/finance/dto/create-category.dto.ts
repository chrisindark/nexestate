import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  FINANCE_CATEGORY_KINDS,
  type FinanceCategoryKind,
} from '../../common/types.js';

export class CreateFinanceCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  name: string;

  @IsIn(FINANCE_CATEGORY_KINDS)
  kind: FinanceCategoryKind;
}
