import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { CASHIER_ID_RE, CASHIER_PIN_RE } from './cashier.dto.js';

export class VoidOrderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(CASHIER_ID_RE, {
    message: 'managerOverrideCashierId contains invalid characters',
  })
  managerOverrideCashierId?: string;

  @IsOptional()
  @IsString()
  @Matches(CASHIER_PIN_RE, {
    message: 'managerOverridePin must be 4 to 8 numeric digits',
  })
  managerOverridePin?: string;
}
