import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ReverseFinanceTransactionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}
