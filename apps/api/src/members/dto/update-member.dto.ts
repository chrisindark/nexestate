import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import {
  ACCESS_LEVELS,
  ALL_APP_MODULES,
  MEMBER_ROLES,
  SCOPE_TYPES,
  type AccessLevel,
  type AppModuleKey,
  type MemberRole,
  type ScopeType,
} from '../../common/types.js';

export class MemberScopeDto {
  @IsIn(ALL_APP_MODULES)
  module!: AppModuleKey;

  @IsIn(SCOPE_TYPES)
  scopeType!: ScopeType;

  @IsOptional()
  @IsString()
  scopeId?: string | null;

  @IsIn(ACCESS_LEVELS)
  accessLevel!: AccessLevel;
}

export class UpdateMemberDto {
  @IsOptional()
  @IsIn(MEMBER_ROLES)
  role?: MemberRole;

  @IsOptional()
  @IsIn(['active', 'suspended'])
  status?: 'active' | 'suspended';

  @IsOptional()
  @IsBoolean()
  hideCostProfit?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MemberScopeDto)
  scopes?: MemberScopeDto[];
}
