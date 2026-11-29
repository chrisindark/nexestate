import { IsOptional, IsString, Matches } from 'class-validator';

export class GenerateChargesDto {
  @IsOptional()
  @IsString()
  leaseId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'upToDate must be YYYY-MM-DD' })
  upToDate?: string;
}
