import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BARCODE_KINDS, type BarcodeKind } from '../../common/types.js';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  sku!: string;

  @IsString()
  @IsOptional()
  @MaxLength(64)
  barcode?: string;

  @IsIn(BARCODE_KINDS)
  @IsOptional()
  barcodeKind?: BarcodeKind;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category!: string;

  @IsInt()
  @Min(0)
  costPricePaise!: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  mrpPaise?: number;

  @IsInt()
  @Min(0)
  sellingPricePaise!: number;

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
  currentStock!: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  lowStockThreshold?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  unit!: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
