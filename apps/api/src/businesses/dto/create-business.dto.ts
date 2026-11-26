import { IsNotEmpty, IsString, MaxLength, IsIn, IsOptional } from 'class-validator';
import type { BusinessType } from '../../common/types.js';

export class CreateBusinessDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  name!: string;

  @IsNotEmpty()
  @IsIn(['retail_fmcg', 'food_beverage', 'lodge', 'dormitory', 'service', 'other'])
  businessType!: BusinessType;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  contactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  contactPhone?: string;

  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}
