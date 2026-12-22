import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  OWNER_DIGEST_FREQUENCIES,
  type OwnerDigestFrequency,
} from '../../common/types.js';

export class UpdateDigestSettingsDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsIn(OWNER_DIGEST_FREQUENCIES)
  frequency?: OwnerDigestFrequency;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(28)
  dayOfMonth?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(23)
  sendHourLocal?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsEmail({}, { each: true })
  recipientEmails?: string[];

  @IsOptional()
  @IsBoolean()
  includePosRevenue?: boolean;

  @IsOptional()
  @IsBoolean()
  includeMaintenance?: boolean;

  @IsOptional()
  @IsBoolean()
  includeExpenses?: boolean;
}

export class DigestPeriodQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodStart?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodEnd?: string;
}
