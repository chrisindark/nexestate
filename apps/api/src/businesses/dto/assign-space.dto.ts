import { IsNotEmpty, IsString, Matches, IsOptional, IsIn } from 'class-validator';

export class AssignSpaceDto {
  @IsNotEmpty()
  @IsString()
  spaceId!: string;

  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be in YYYY-MM-DD format' })
  startDate!: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be in YYYY-MM-DD format' })
  endDate?: string;

  @IsOptional()
  @IsIn(['lease', 'internal_operation'])
  assignmentType?: 'lease' | 'internal_operation';
}
