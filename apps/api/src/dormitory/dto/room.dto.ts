import { PartialType } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  DORM_GENDER_POLICIES,
  DORM_HOUSEKEEPING_STATUSES,
  DORM_OPERATIONAL_STATUSES,
  type DormGenderPolicy,
  type DormHousekeepingStatus,
  type DormOperationalStatus,
} from '../../common/types.js';

export class ConfigureDormRoomDto {
  @IsOptional()
  @IsString()
  spaceId?: string | null;

  @IsOptional()
  @IsString()
  businessId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  roomNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  roomName?: string | null;

  @IsOptional()
  @IsIn(DORM_GENDER_POLICIES)
  genderPolicy?: DormGenderPolicy;

  @IsOptional()
  @IsIn(DORM_OPERATIONAL_STATUSES)
  operationalStatus?: DormOperationalStatus;

  @IsOptional()
  @IsIn(DORM_HOUSEKEEPING_STATUSES)
  housekeepingStatus?: DormHousekeepingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class UpdateDormRoomDto extends PartialType(ConfigureDormRoomDto) {}
