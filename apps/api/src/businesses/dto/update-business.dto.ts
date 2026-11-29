import { IsString, MaxLength, IsIn, IsOptional } from 'class-validator';
import type { BusinessType } from '../../common/types.js';

export class UpdateBusinessDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsIn(['retail_fmcg', 'food_beverage', 'lodge', 'dormitory', 'service', 'other'])
  businessType?: BusinessType;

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
