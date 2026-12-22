import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  SUPPLIER_TYPES,
  WEIGHTED_BARCODE_MODES,
  type SupplierType,
  type WeightedBarcodeMode,
} from '../../common/types.js';

export class SupplierIdParamDto {
  @IsString()
  @MaxLength(36)
  id!: string;
}

export class BusinessProductParamDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  productId!: string;
}

export class BusinessBarcodeIdParamDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  barcodeId!: string;
}

export class BusinessAuditParamDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  sessionId!: string;
}

export class CreateSupplierDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  businessId?: string;

  @IsString()
  @MaxLength(255)
  name!: string;

  @IsOptional()
  @IsIn(SUPPLIER_TYPES)
  supplierType?: SupplierType;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  gstin?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  taxStateName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateSupplierDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsIn(SUPPLIER_TYPES)
  supplierType?: SupplierType;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  gstin?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  taxStateName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  address?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class StockReceivingLineDto {
  @IsString()
  @MaxLength(36)
  productId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantityPacks!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  packMultiplier?: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  unitCostPaise!: number;
}

export class CreateStockReceivingDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  receivedDate?: string;

  @IsOptional()
  @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'CREDIT', 'OTHER'])
  paymentMethod?:
    'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'CREDIT' | 'OTHER';

  @IsOptional()
  @IsString()
  @MaxLength(36)
  financeAccountId?: string;

  @IsOptional()
  @IsBoolean()
  updateProductCost?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => StockReceivingLineDto)
  items!: StockReceivingLineDto[];
}

export class AddProductBarcodeDto {
  @IsString()
  @MaxLength(64)
  barcode!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  packMultiplier?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  label?: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class AuditCountLineDto {
  @IsString()
  @MaxLength(36)
  productId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  countedStock!: number;
}

export class CreateAuditSessionDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  productIds?: string[];
}

export class UpsertAuditCountsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AuditCountLineDto)
  lines!: AuditCountLineDto[];
}

export class SetProductBomLineDto {
  @IsString()
  @MaxLength(36)
  componentProductId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  componentQuantity!: number;
}

export class SetProductBomDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SetProductBomLineDto)
  items!: SetProductBomLineDto[];
}

export class TransferStockDto {
  @IsString()
  @MaxLength(36)
  sourceBusinessId!: string;

  @IsString()
  @MaxLength(36)
  targetBusinessId!: string;

  @IsString()
  @MaxLength(36)
  sourceProductId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  targetProductId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpsertWeightedBarcodeRuleDto {
  @IsBoolean()
  enabled!: boolean;

  @IsString()
  @Matches(/^[0-9]{2,3}$/)
  prefix!: string;

  @IsIn(WEIGHTED_BARCODE_MODES)
  mode!: WeightedBarcodeMode;

  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(7)
  itemCodeDigits!: number;

  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(6)
  valueDigits!: number;
}
