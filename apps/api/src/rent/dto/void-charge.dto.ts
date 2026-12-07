import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class VoidChargeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
