import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  PaginationQueryDto,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import type { PropertySortBy } from '../properties.service.js';

export class PropertiesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(['active', 'inactive', 'all'])
  status?: 'active' | 'inactive' | 'all';

  @IsOptional()
  @TrimOptionalString()
  @IsIn(['newest', 'name-asc', 'spaces-desc', 'occupancy-desc'])
  sortBy?: PropertySortBy;
}
