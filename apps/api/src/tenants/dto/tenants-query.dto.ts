import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  PaginationQueryDto,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import {
  TENANT_TYPES,
  type TenantStatus,
  type TenantType,
} from '../../common/types.js';

export class TenantsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(['active', 'inactive', 'all'])
  status?: TenantStatus | 'all';

  @IsOptional()
  @TrimOptionalString()
  @IsIn(TENANT_TYPES)
  tenantType?: TenantType;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  search?: string;
}
