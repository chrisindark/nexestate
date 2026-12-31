import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { TrimOptionalString } from '../../common/dto/query.dto.js';
import {
  DORM_ALLOCATION_STATUSES,
  DORM_GENDER_POLICIES,
  DORM_HOUSEKEEPING_STATUSES,
  DORM_OPERATIONAL_STATUSES,
  type DormAllocationStatus,
  type DormGenderPolicy,
  type DormHousekeepingStatus,
  type DormOperationalStatus,
} from '../../common/types.js';

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class AvailableDormBedsQueryDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(YMD_REGEX, { message: 'startDate must be YYYY-MM-DD' })
  startDate!: string;

  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  buildingId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  floorId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  dormRoomId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(DORM_GENDER_POLICIES)
  genderPolicy?: DormGenderPolicy;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(DORM_HOUSEKEEPING_STATUSES)
  housekeepingStatus?: DormHousekeepingStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  search?: string;
}

export class DormFloorAvailabilityQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'startDate must be YYYY-MM-DD' })
  startDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @Matches(YMD_REGEX, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  buildingId?: string;
}

export class DormBedsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  propertyId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  businessId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(DORM_OPERATIONAL_STATUSES)
  operationalStatus?: DormOperationalStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(DORM_HOUSEKEEPING_STATUSES)
  housekeepingStatus?: DormHousekeepingStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(DORM_GENDER_POLICIES)
  genderPolicy?: DormGenderPolicy;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  buildingId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  floorId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  dormRoomId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  updatedSince?: string;
}

export class DormRoomsQueryDto extends DormBedsQueryDto {}

export class DormResidentsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  updatedSince?: string;
}

export class DormAllocationsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(DORM_ALLOCATION_STATUSES)
  status?: DormAllocationStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  bedId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(128)
  residentId?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  updatedSince?: string;
}
