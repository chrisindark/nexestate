import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import {
  ALL_APP_MODULES,
  type AccessLevel,
  type AppModuleKey,
  type MemberRole,
  type ScopeType,
} from '../../common/types.js';

export class MemberScopeDto {
  @IsIn(ALL_APP_MODULES)
  module!: AppModuleKey;

  @IsIn(['organization', 'property', 'business'])
  scopeType!: ScopeType;

  @IsOptional()
  @IsString()
  scopeId?: string | null;

  @IsIn(['read', 'operate', 'manage'])
  accessLevel!: AccessLevel;
}

export class UpdateMemberDto {
  @IsOptional()
  @IsIn(['owner', 'partner', 'manager', 'accountant', 'staff'])
  role?: MemberRole;

  @IsOptional()
  @IsIn(['active', 'suspended'])
  status?: 'active' | 'suspended';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MemberScopeDto)
  scopes?: MemberScopeDto[];
}
