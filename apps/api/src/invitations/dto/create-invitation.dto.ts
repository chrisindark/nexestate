import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MEMBER_ROLES, type MemberRole } from '../../common/types.js';
import { MemberScopeDto } from '../../members/dto/update-member.dto.js';

export type InviteRoleTemplate =
  | 'co_owner'
  | 'business_partner'
  | 'pos_cashier'
  | 'lodge_desk'
  | 'dorm_desk'
  | 'hotel_front_desk'
  | 'hotel_housekeeping'
  | 'hotel_night_auditor'
  | 'rental_manager'
  | 'accountant'
  | 'custom';

export const INVITE_ROLE_TEMPLATES: InviteRoleTemplate[] = [
  'co_owner',
  'business_partner',
  'pos_cashier',
  'lodge_desk',
  'dorm_desk',
  'hotel_front_desk',
  'hotel_housekeeping',
  'hotel_night_auditor',
  'rental_manager',
  'accountant',
  'custom',
];

export class CreateInvitationDto {
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @IsOptional()
  @IsIn(INVITE_ROLE_TEMPLATES)
  roleTemplate?: InviteRoleTemplate;

  @IsOptional()
  @IsIn(MEMBER_ROLES)
  invitedRole?: MemberRole;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  businessIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  propertyIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MemberScopeDto)
  scopes?: MemberScopeDto[];

  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  expiresInDays?: number;
}

export class AcceptInvitationDto {
  @IsOptional()
  @IsString()
  @MaxLength(256)
  token?: string;

  @IsOptional()
  @IsString()
  @MaxLength(36)
  invitationId?: string;
}
