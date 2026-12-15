import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class CreateImpersonationDto {
  @ValidateIf((o: CreateImpersonationDto) => !o.supportTicketId)
  @IsString()
  @IsNotEmpty()
  subjectUserId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(36)
  supportTicketId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
