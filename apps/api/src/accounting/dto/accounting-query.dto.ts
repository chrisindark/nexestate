import { IsIn, IsOptional, Matches } from 'class-validator';
import { TrimOptionalString } from '../../common/dto/query.dto.js';

export class AccountingQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'fromDate must be YYYY-MM-DD',
  })
  fromDate?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'toDate must be YYYY-MM-DD',
  })
  toDate?: string;

  @TrimOptionalString()
  businessId?: string;
}

export class AccountingPackExportQueryDto extends AccountingQueryDto {
  @IsOptional()
  @IsIn(['xlsx', 'csv'])
  format?: 'xlsx' | 'csv';
}

export class Gstr1ExportQueryDto extends AccountingQueryDto {
  @IsOptional()
  @IsIn(['summary', 'portal'])
  format?: 'summary' | 'portal';
}

export class AccountingStreamExportQueryDto extends AccountingQueryDto {
  @IsOptional()
  @IsIn(['csv', 'ndjson'])
  format?: 'csv' | 'ndjson';
}
