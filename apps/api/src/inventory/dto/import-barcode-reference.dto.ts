import { Type } from 'class-transformer';
import {
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class BarcodeReferenceRowDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  barcode!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @IsString()
  @IsOptional()
  @MaxLength(128)
  brand?: string;

  @IsString()
  @IsOptional()
  @MaxLength(64)
  packSize?: string;

  @IsString()
  @IsOptional()
  @MaxLength(128)
  category?: string;
}

export class ImportBarcodeReferenceDto {
  @IsString()
  @IsOptional()
  csvText?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => BarcodeReferenceRowDto)
  rows?: BarcodeReferenceRowDto[];

  @IsString()
  @IsOptional()
  @MaxLength(32)
  source?: string;
}
