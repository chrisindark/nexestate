import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import type { InventoryTransactionType } from '../../common/types.js';

export class AdjustStockDto {
  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsInt()
  quantityDelta!: number; // can be positive (add stock) or negative (damaged/wastage/audit reduction)

  @IsIn(['STOCK_IN', 'STOCK_OUT', 'DAMAGE', 'WASTAGE', 'ADJUSTMENT'])
  type!: InventoryTransactionType;

  @IsString()
  @IsOptional()
  @MaxLength(128)
  referenceId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  supplierName?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  unitCostPaise?: number;

  @IsString()
  @IsOptional()
  notes?: string;
}
