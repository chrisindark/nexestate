import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateDormResidentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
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
  @MaxLength(255)
  emergencyContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  emergencyContactPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  guardianOrOrg?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  permanentAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateDormResidentDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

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
  @MaxLength(64)
  idProofType?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idProofNumber?: string | null;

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
  @MaxLength(255)
  guardianOrOrg?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  permanentAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}
