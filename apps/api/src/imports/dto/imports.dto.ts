import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  IMPORT_ENTITY_TYPES,
  type ImportDuplicateMode,
  type ImportEntityType,
  type ImportFileFormat,
  type ImportStockMode,
} from '../imports.types.js';

export class ImportEntityParamDto {
  @IsIn(IMPORT_ENTITY_TYPES)
  entityType!: ImportEntityType;
}

export class ImportTemplateQueryDto {
  @IsOptional()
  @IsIn(['csv', 'xlsx'])
  format?: ImportFileFormat;
}

export class RunBulkImportDto {
  @IsIn(IMPORT_ENTITY_TYPES)
  entityType!: ImportEntityType;

  @IsOptional()
  @IsIn(['csv', 'xlsx'])
  format?: ImportFileFormat;

  @IsOptional()
  @IsString()
  @MaxLength(5_000_000)
  csvText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8_000_000)
  xlsxBase64?: string;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @IsOptional()
  @IsIn(['skip_existing', 'upsert'])
  mode?: ImportDuplicateMode;

  @IsOptional()
  @IsIn(['set', 'add'])
  stockMode?: ImportStockMode;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  businessId?: string;
}
