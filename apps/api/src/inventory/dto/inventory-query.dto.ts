import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ToOptionalNumber,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import {
  INVENTORY_TRANSACTION_TYPES,
  type InventoryTransactionType,
} from '../../common/types.js';

export class InventoryProductsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  category?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  barcode?: string;
}

export class InventoryTransactionsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(INVENTORY_TRANSACTION_TYPES)
  type?: InventoryTransactionType;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  productId?: string;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class BarcodeReferenceSyncQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsISO8601()
  updatedAfter?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  cursor?: string;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number;
}
