import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { TrimOptionalString } from '../../common/dto/query.dto.js';
import {
  SPACE_STATUSES,
  SPACE_TYPES,
  type SpaceStatus,
  type SpaceType,
} from '../../common/types.js';

export class SpacesQueryDto {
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
  @IsIn(SPACE_TYPES)
  spaceType?: SpaceType;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(SPACE_STATUSES)
  status?: SpaceStatus;
}
