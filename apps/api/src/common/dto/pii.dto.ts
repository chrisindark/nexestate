import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class RevealIdProofDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(5, {
    message:
      'Please provide a clear reason (at least 5 characters) to reveal an ID number.',
  })
  @MaxLength(500)
  reason!: string;
}
