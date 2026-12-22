import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
  type MaintenanceCategory,
  type MaintenancePriority,
  type MaintenanceStatus,
} from '../../common/types.js';

export class MaintenanceIdParamDto {
  @IsString()
  @MaxLength(36)
  id!: string;
}

export class ListMaintenanceTicketsQueryDto {
  @IsOptional()
  @IsIn(MAINTENANCE_STATUSES)
  status?: MaintenanceStatus;

  @IsOptional()
  @IsIn(MAINTENANCE_PRIORITIES)
  priority?: MaintenancePriority;

  @IsOptional()
  @IsIn(MAINTENANCE_CATEGORIES)
  category?: MaintenanceCategory;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  propertyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  spaceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class CreateMaintenanceTicketDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(MAINTENANCE_CATEGORIES)
  category?: MaintenanceCategory;

  @IsOptional()
  @IsIn(MAINTENANCE_PRIORITIES)
  priority?: MaintenancePriority;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  propertyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  spaceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  lodgeRoomId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  dormBedId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  businessId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  vendorName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  vendorPhone?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  estimatedCostPaise?: number;

  @IsOptional()
  @IsBoolean()
  markCleanOnResolve?: boolean;
}

export class UpdateMaintenanceTicketDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsIn(MAINTENANCE_CATEGORIES)
  category?: MaintenanceCategory;

  @IsOptional()
  @IsIn(MAINTENANCE_PRIORITIES)
  priority?: MaintenancePriority;

  @IsOptional()
  @IsIn(MAINTENANCE_STATUSES)
  status?: MaintenanceStatus;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  vendorName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  vendorPhone?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  estimatedCostPaise?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  actualCostPaise?: number;

  @IsOptional()
  @IsBoolean()
  markCleanOnResolve?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  resolutionNotes?: string | null;
}

export class PostMaintenanceExpenseDto {
  @IsString()
  @MaxLength(36)
  financeAccountId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amountPaise?: number;

  @IsOptional()
  @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER'])
  paymentMethod?:
    'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'OTHER';

  @IsOptional()
  @IsString()
  @MaxLength(10)
  transactionDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
