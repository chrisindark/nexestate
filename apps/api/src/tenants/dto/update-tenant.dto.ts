import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { TenantStatus, TenantType } from '../../common/types.js';

export class UpdateTenantDto {
  @IsOptional()
  @IsIn(['individual', 'company'])
  tenantType?: TenantType;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  contactPerson?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  alternatePhone?: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  idProofType?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idProofNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  permanentAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  emergencyContactName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  emergencyContactPhone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: TenantStatus;
}
