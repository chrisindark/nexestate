import {
  IsNotEmpty,
  IsString,
  MaxLength,
  IsIn,
  IsOptional,
  Matches,
} from 'class-validator';
import type { BusinessType } from '../../common/types.js';

export class CreateBusinessDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  name!: string;

  @IsNotEmpty()
  @IsIn([
    'retail_fmcg',
    'food_beverage',
    'lodge',
    'dormitory',
    'service',
    'other',
  ])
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

  /** Supplier GSTIN printed on GST tax invoices. */
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i, {
    message: 'gstin must be a valid 15-character GSTIN',
  })
  gstin?: string;

  /** Registered address printed on GST tax invoices. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  stateName?: string;
}
