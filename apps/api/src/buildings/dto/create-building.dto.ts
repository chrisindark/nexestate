import { IsNotEmpty, IsString, MaxLength, IsOptional, IsIn } from 'class-validator';

export class CreateBuildingDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  name!: string;

  @IsOptional()
  @IsIn(['active', 'maintenance', 'inactive'])
  status?: 'active' | 'maintenance' | 'inactive';
}
