import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { TrimOptionalString } from '../../common/dto/query.dto.js';
import {
  FINANCE_CATEGORY_KINDS,
  FINANCE_DOMAINS,
  FINANCE_TRANSACTION_TYPES,
  type FinanceCategoryKind,
  type FinanceDomain,
  type FinanceTransactionType,
} from '../../common/types.js';

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class FinanceCategoriesQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(FINANCE_CATEGORY_KINDS)
  kind?: FinanceCategoryKind;
}

export class FinanceDateRangeQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'fromDate must be YYYY-MM-DD' })
  fromDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'toDate must be YYYY-MM-DD' })
  toDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(FINANCE_DOMAINS)
  domain?: FinanceDomain;
}

export class FinanceSummaryQueryDto extends FinanceDateRangeQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;
}

export class FinanceExportCsvQueryDto extends FinanceDateRangeQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(FINANCE_TRANSACTION_TYPES)
  transactionType?: FinanceTransactionType;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(['posted', 'reversed'])
  status?: 'posted' | 'reversed';

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  businessId?: string;
}

export class FinanceTransactionsQueryDto extends FinanceExportCsvQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  accountId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  categoryId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  leaseId?: string;
}
