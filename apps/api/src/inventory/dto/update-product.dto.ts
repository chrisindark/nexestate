import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateProductDto {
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

  @IsString()
  @IsOptional()
  @MaxLength(100)
  category?: string;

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
  lowStockThreshold?: number;

  @IsString()
  @IsOptional()
  @MaxLength(32)
  unit?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
