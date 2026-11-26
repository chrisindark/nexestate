import { IsString, MaxLength, IsIn, IsOptional, IsInt, Min } from 'class-validator';
import type { SpaceType, SpaceStatus } from '../../common/types.js';

export class UpdateSpaceDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  identifier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  displayName?: string;

  @IsOptional()
  @IsIn([
    'commercial_retail',
    'commercial_food',
    'residential',
    'lodge_room',
    'dorm_bed',
    'common_area',
  ])
  spaceType?: SpaceType;

  @IsOptional()
  @IsIn(['available', 'occupied', 'maintenance', 'inactive'])
  status?: SpaceStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  areaSqFt?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}
