import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Validates a single `:id` route parameter (supports prefixed IDs and UUIDs). */
export class IdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'id contains invalid characters' })
  id!: string;
}

export class PropertyIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'propertyId contains invalid characters' })
  propertyId!: string;
}

export class BuildingIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'buildingId contains invalid characters' })
  buildingId!: string;
}

export class FloorIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'floorId contains invalid characters' })
  floorId!: string;
}

export class BusinessIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'businessId contains invalid characters' })
  businessId!: string;
}

export class UserIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'userId contains invalid characters' })
  userId!: string;
}

export class PaymentIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'paymentId contains invalid characters' })
  paymentId!: string;
}

export class OrderIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'orderId contains invalid characters' })
  orderId!: string;
}

export class ExpenseIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'expenseId contains invalid characters' })
  expenseId!: string;
}

export class ChargeIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'chargeId contains invalid characters' })
  chargeId!: string;
}

export class BusinessAssignmentParamsDto extends IdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'assignmentId contains invalid characters' })
  assignmentId!: string;
}

export class BusinessItemParamsDto extends BusinessIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'itemId contains invalid characters' })
  itemId!: string;
}

export class BarcodeParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  barcode!: string;
}

export class BusinessBarcodeParamsDto extends BusinessIdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  barcode!: string;
}

export class ReservationGuestParamsDto extends IdParamDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(ID_PATTERN, { message: 'guestId contains invalid characters' })
  guestId!: string;
}
