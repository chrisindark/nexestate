import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  PaginationQueryDto,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import { BUSINESS_TYPES, type BusinessType } from '../../common/types.js';

export class BusinessesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(BUSINESS_TYPES)
  businessType?: BusinessType;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(['active', 'inactive', 'all'])
  status?: 'active' | 'inactive' | 'all';
}
