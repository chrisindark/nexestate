import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class VoidLeaseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
