import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateImpersonationDto {
  @IsString()
  @IsNotEmpty()
  subjectUserId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
