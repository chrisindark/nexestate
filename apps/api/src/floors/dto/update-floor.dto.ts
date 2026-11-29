import { IsString, MaxLength, IsInt, IsOptional } from 'class-validator';

export class UpdateFloorDto {
  @IsOptional()
  @IsInt()
  floorNumber?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}
