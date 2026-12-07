import {
  IsNotEmpty,
  IsString,
  MaxLength,
  IsIn,
  IsOptional,
  IsInt,
  Min,
} from 'class-validator';
import {
  SPACE_STATUSES,
  SPACE_TYPES,
  type SpaceStatus,
  type SpaceType,
} from '../../common/types.js';

export class CreateSpaceDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(64)
  identifier!: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(128)
  displayName!: string;

  @IsNotEmpty()
  @IsIn(SPACE_TYPES)
  spaceType!: SpaceType;

  @IsOptional()
  @IsIn(SPACE_STATUSES)
  status?: SpaceStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  areaSqFt?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}
