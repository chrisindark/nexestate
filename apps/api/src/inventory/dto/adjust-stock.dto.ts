import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import type { InventoryTransactionType } from '../../common/types.js';

export class AdjustStockDto {
  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsInt()
  quantityDelta!: number; // can be positive (add stock) or negative (damaged/audit reduction)

  @IsIn(['STOCK_IN', 'STOCK_OUT', 'DAMAGE', 'ADJUSTMENT'])
  type!: InventoryTransactionType;

  @IsString()
  @IsOptional()
  notes?: string;
}
