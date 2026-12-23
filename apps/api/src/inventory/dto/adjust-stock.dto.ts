import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  INVENTORY_REASON_CODES,
  INVENTORY_TRANSACTION_TYPES,
  type InventoryReasonCode,
  type InventoryTransactionType,
} from '../../common/types.js';

export class AdjustStockDto {
  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsInt()
  quantityDelta!: number; // can be positive (add stock) or negative (damaged/wastage/audit reduction)

  @IsIn(INVENTORY_TRANSACTION_TYPES)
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

  @IsOptional()
  @IsIn(INVENTORY_REASON_CODES)
  reasonCode?: InventoryReasonCode;
}
