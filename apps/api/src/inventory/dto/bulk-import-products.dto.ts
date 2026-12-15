import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class BulkProductRowDto {
  @IsString()
  @IsOptional()
  @MaxLength(255)
  name?: string;

  @IsString()
  @IsOptional()
  @MaxLength(64)
  sku?: string;

  @IsString()
  @IsOptional()
  @MaxLength(64)
  barcode?: string;

  @IsIn(['gtin', 'custom'])
  @IsOptional()
  barcodeKind?: 'gtin' | 'custom';

  @IsString()
  @IsOptional()
  @MaxLength(100)
  category?: string;

  @IsString()
  @IsOptional()
  @MaxLength(32)
  unit?: string;

  @IsString()
  @IsOptional()
  @MaxLength(128)
  brand?: string;

  @IsString()
  @IsOptional()
  @MaxLength(64)
  packSize?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  costPricePaise?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  mrpPaise?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  sellingPricePaise?: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  gstPercent?: number;

  @IsInt()
  @Min(0)
  @Max(10000)
  @IsOptional()
  gstRateBps?: number;

  @IsBoolean()
  @IsOptional()
  taxInclusive?: boolean;

  @IsString()
  @IsOptional()
  @MaxLength(16)
  hsnSacCode?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  currentStock?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  lowStockThreshold?: number;
}

export class BulkImportProductsDto {
  @IsString()
  @IsOptional()
  csvText?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => BulkProductRowDto)
  rows?: BulkProductRowDto[];

  @IsIn(['upsert', 'skip_existing'])
  @IsOptional()
  mode?: 'upsert' | 'skip_existing';

  @IsIn(['set', 'add'])
  @IsOptional()
  stockMode?: 'set' | 'add';
}
