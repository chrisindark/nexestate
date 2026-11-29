import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class ReconcileSourceDto {
  @IsString()
  @IsNotEmpty()
  accountId: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
