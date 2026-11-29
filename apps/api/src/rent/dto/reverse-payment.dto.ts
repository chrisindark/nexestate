import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ReversePaymentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
