import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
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
  DIET_TYPES,
  KOT_STATUSES,
  POS_SLOT_TYPES,
  type DietType,
  type KotStatus,
  type PosSlotType,
} from '../../common/types.js';

export class ShiftCashMovementParamsDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  shiftId!: string;
}

export class RecordCashMovementDto {
  @IsIn(['in', 'out'])
  direction!: 'in' | 'out';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  amountPaise!: number;

  @IsString()
  @MaxLength(255)
  reason!: string;
}

export class CloseShiftDenominationsDto {
  @IsObject()
  counts!: Record<string, number>;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  closingNotes?: string;
}

export class DaypartIdParamsDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  daypartId!: string;
}

export class CreateDaypartDto {
  @IsString()
  @MaxLength(64)
  name!: string;

  @Matches(/^\d{2}:\d{2}(:\d{2})?$/)
  startTime!: string;

  @Matches(/^\d{2}:\d{2}(:\d{2})?$/)
  endTime!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateDaypartDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  name?: string;

  @IsOptional()
  @Matches(/^\d{2}:\d{2}(:\d{2})?$/)
  startTime?: string;

  @IsOptional()
  @Matches(/^\d{2}:\d{2}(:\d{2})?$/)
  endTime?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateMenuMetadataParamsDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsIn(['product', 'otc_item'])
  itemType!: 'product' | 'otc_item';

  @IsString()
  @MaxLength(36)
  itemId!: string;
}

export class UpdateMenuMetadataDto {
  @IsOptional()
  @IsIn(DIET_TYPES)
  diet?: DietType;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  prepNote?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(240)
  prepMinutes?: number | null;

  @IsOptional()
  @IsBoolean()
  showOnMenu?: boolean;

  @IsOptional()
  @IsBoolean()
  spiceChoiceEnabled?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  daypartIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  foodTags?: string[];
}

export class ServiceSlotParamsDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  slotId!: string;
}

export class CreateServiceSlotDto {
  @IsString()
  @MaxLength(64)
  name!: string;

  @IsOptional()
  @IsIn(POS_SLOT_TYPES)
  slotType?: PosSlotType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateServiceSlotDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  name?: string;

  @IsOptional()
  @IsIn(['available', 'occupied'])
  status?: 'available' | 'occupied';

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class KitchenTicketLineDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  otcItemId?: string;

  @IsString()
  @MaxLength(255)
  itemName!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  prepNote?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(240)
  prepMinutes?: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  spiceLevel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  customerNote?: string;
}

export class FireKitchenTicketDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  salesOrderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  heldOrderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  slotId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  slotLabel?: string;

  @IsOptional()
  @IsIn(POS_SLOT_TYPES)
  serviceType?: PosSlotType;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => KitchenTicketLineDto)
  items!: KitchenTicketLineDto[];
}

export class KitchenTicketParamsDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  ticketId!: string;
}

export class UpdateKotStatusDto {
  @IsIn(KOT_STATUSES)
  status!: KotStatus;
}

export class BillSplitPreviewDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  subtotalPaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  taxPaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountPaise!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(50)
  sharesCount?: number;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  weights?: number[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  labels?: string[];
}

export class BusinessOrderParamsDto {
  @IsString()
  @MaxLength(36)
  businessId!: string;

  @IsString()
  @MaxLength(36)
  orderId!: string;
}

export class ChargeOrderToLodgeFolioDto {
  @IsString()
  @MaxLength(36)
  reservationId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class CorrectOrderPaymentDto {
  @IsIn(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER'])
  newPaymentMethod!: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'OTHER';

  @IsString()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  newFinanceAccountId?: string;
}

export class UpdatePosCounterSettingsDto {
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,24}$/)
  invoicePrefix?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^[A-Za-z0-9_{}/.-]+$/)
  invoiceFormat?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(10)
  invoicePadding?: number;

  @IsOptional()
  @IsObject()
  hotkeys?: Record<string, string> | null;
}
