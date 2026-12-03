import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const CODE_MESSAGE = 'Enter the 6-digit code from your authenticator app.';

export class ConfirmTwoFactorDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: CODE_MESSAGE })
  code!: string;
}

export class VerifyTwoFactorDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: CODE_MESSAGE })
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  recoveryCode?: string;
}

export class DisableTwoFactorDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: CODE_MESSAGE })
  code!: string;
}
