import { PartialType } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsAcceptableTaxId } from '../../common/dto/tax-id.validator.js';

export class CreateLodgeGuestDto {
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
  @MaxLength(1000)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  nationality?: string;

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
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientIdempotencyKey?: string;
}

export class UpdateLodgeGuestDto extends PartialType(CreateLodgeGuestDto) {
  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}
