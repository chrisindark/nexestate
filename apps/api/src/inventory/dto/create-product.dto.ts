import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  sku!: string;

  @IsString()
  @IsOptional()
  barcode?: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsInt()
  @Min(0)
  costPricePaise!: number;

  @IsInt()
  @Min(0)
  sellingPricePaise!: number;

  @IsInt()
  @Min(0)
  currentStock!: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  lowStockThreshold?: number;

  @IsString()
  @IsNotEmpty()
  unit!: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
