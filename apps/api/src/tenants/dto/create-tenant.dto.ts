import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsAcceptableTaxId } from '../../common/dto/tax-id.validator.js';
import {
  TENANT_STATUSES,
  TENANT_TYPES,
  type TenantStatus,
  type TenantType,
} from '../../common/types.js';

export class CreateTenantDto {
  @IsIn(TENANT_TYPES)
  tenantType: TenantType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  contactPerson?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  alternatePhone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  idProofType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idProofNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  permanentAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  emergencyContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  emergencyContactPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @IsAcceptableTaxId()
  taxId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  taxStateName?: string;

  @IsOptional()
  @IsIn(TENANT_STATUSES)
  status?: TenantStatus;
}
