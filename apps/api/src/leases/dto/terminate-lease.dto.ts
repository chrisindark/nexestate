import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class TerminateLeaseDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'terminationDate must be YYYY-MM-DD' })
  terminationDate?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  terminationReason: string;
}
