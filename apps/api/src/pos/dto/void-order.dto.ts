import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class VoidOrderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
