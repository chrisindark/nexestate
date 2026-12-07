import { plainToInstance, Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsUrl,
  Max,
  Min,
  validateSync,
} from 'class-validator';
import {
  ToOptionalNumber,
  TrimOptionalString,
} from '../common/dto/query.dto.js';

const SIGNUP_GATE_MODES = [
  'approval_required',
  'invite_only',
  'open_with_paywall',
] as const;

const HTTP_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};

export class EnvironmentVariables {
  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT?: number;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1000)
  @Max(3600000)
  THROTTLE_TTL_MS?: number;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  @Max(10000)
  THROTTLE_LIMIT?: number;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  @Max(50)
  DATABASE_POOL_MAX?: number;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(100)
  @Max(60000)
  DATABASE_CONNECTION_TIMEOUT_MS?: number;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1000)
  @Max(600000)
  DATABASE_IDLE_TIMEOUT_MS?: number;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(300)
  @Max(7 * 24 * 60 * 60)
  TWO_FACTOR_GRANT_TTL_SECONDS?: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() || undefined : value,
  )
  @IsIn(SIGNUP_GATE_MODES)
  SIGNUP_GATE_MODE?: (typeof SIGNUP_GATE_MODES)[number];

  @IsOptional()
  @TrimOptionalString()
  @IsUrl(HTTP_URL_OPTIONS)
  SUPABASE_URL?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsUrl(HTTP_URL_OPTIONS)
  SUPABASE_JWKS_URL?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsUrl(HTTP_URL_OPTIONS)
  APP_URL?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsUrl(HTTP_URL_OPTIONS)
  NEXT_PUBLIC_APP_URL?: string;
}

/**
 * Validates explicitly configured environment variables at startup using
 * `class-validator` so invalid ports, URLs, or gate modes fail fast.
 */
export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
  });
  const errors = validateSync(validated, {
    skipMissingProperties: false,
    whitelist: false,
  });
  if (errors.length > 0) {
    const details = errors
      .map(
        (err) =>
          `${err.property}: ${Object.values(err.constraints ?? {}).join(', ')}`,
      )
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return config;
}
