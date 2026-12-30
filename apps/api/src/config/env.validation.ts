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
import {
  DEV_COOKIE_SECRET,
  DEV_PII_ENCRYPTION_KEY,
  DEV_TWO_FACTOR_SECRET,
  LOCAL_DATABASE_URL,
} from './configuration.js';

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
  SUPABASE_JWT_ISSUER?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsUrl(HTTP_URL_OPTIONS)
  APP_URL?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsUrl(HTTP_URL_OPTIONS)
  NEXT_PUBLIC_APP_URL?: string;

  // Transactional mail (Brevo). All optional: unset means mail is skipped
  // (logged), which is the expected local-development state.
  @IsOptional()
  @TrimOptionalString()
  BREVO_API_KEY?: string;

  @IsOptional()
  @TrimOptionalString()
  MAIL_FROM_EMAIL?: string;

  @IsOptional()
  @TrimOptionalString()
  MAIL_FROM_NAME?: string;

  @IsOptional()
  @TrimOptionalString()
  MAIL_REPLY_TO_EMAIL?: string;

  // Internal cron / scheduled job bearer token (Vercel Cron + launchd/curl).
  @IsOptional()
  @TrimOptionalString()
  CRON_SECRET?: string;
}

const DEFAULT_APP_DB_PASSWORD = 'nexestate_app';

function isProductionEnvironment(config: Record<string, unknown>): boolean {
  const nodeEnv =
    typeof config.NODE_ENV === 'string'
      ? config.NODE_ENV.trim().toLowerCase()
      : '';
  const vercel = config.VERCEL;
  return (
    nodeEnv === 'production' ||
    (typeof vercel === 'string' &&
      ['1', 'true', 'yes'].includes(vercel.trim().toLowerCase()))
  );
}

function readConfiguredString(
  config: Record<string, unknown>,
  key: string,
): string | undefined {
  const raw = config[key];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
}

function readConfiguredList(
  config: Record<string, unknown>,
  key: string,
): string[] {
  const raw = config[key];
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function usesDefaultAppDbPassword(connectionString: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    // `pg` also accepts keyword/value strings; leave those alone.
    return false;
  }
  if (!parsed.password) return false;
  try {
    return decodeURIComponent(parsed.password) === DEFAULT_APP_DB_PASSWORD;
  } catch {
    return parsed.password === DEFAULT_APP_DB_PASSWORD;
  }
}

/**
 * Refuse to boot in production while a public development secret is in use.
 * Anyone with this repository can forge cookie signatures and 2FA grants with
 * those values, so a warning is not enough.
 */
export function assertProductionSecrets(config: Record<string, unknown>): void {
  if (!isProductionEnvironment(config)) return;

  const requiredSecrets: Array<[key: string, devDefault: string]> = [
    ['COOKIE_SECRET', DEV_COOKIE_SECRET],
    ['TWO_FACTOR_SECRET', DEV_TWO_FACTOR_SECRET],
    ['PII_ENCRYPTION_KEY', DEV_PII_ENCRYPTION_KEY],
  ];

  const problems: string[] = [];
  for (const [key, devDefault] of requiredSecrets) {
    const raw = config[key];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      problems.push(`${key} must be set to a long random value in production`);
    } else if (value === devDefault) {
      problems.push(`${key} still uses the public development default`);
    }
  }

  if (problems.length > 0) {
    throw new Error(
      `Insecure production configuration: ${problems.join('; ')}. ` +
        'Generate a value with `openssl rand -base64 32`.',
    );
  }
}

/**
 * RLS on tenant tables keys off GUCs that the application role can set, so the
 * role password is the real boundary. The default is committed to this
 * repository, which makes every tenant readable to anyone who finds it.
 */
export function assertProductionDatabasePassword(
  config: Record<string, unknown>,
): void {
  if (!isProductionEnvironment(config)) return;

  const connectionString =
    readConfiguredString(config, 'DATABASE_URL') ??
    readConfiguredString(config, 'DIRECT_URL') ??
    LOCAL_DATABASE_URL;

  if (usesDefaultAppDbPassword(connectionString)) {
    throw new Error(
      'Insecure production configuration: DATABASE_URL uses the public ' +
        'development password for the `nexestate_app` role. Run ' +
        '`pnpm db:set-role-password` with a strong APP_DB_PASSWORD, then update ' +
        'DATABASE_URL to match.',
    );
  }
}

/**
 * An email-only platform-admin allowlist is only safe when the API can prove
 * the address belongs to a confirmed Supabase account, which needs the Admin
 * API. Without that, a deployment could silently hand out admin rights to an
 * unconfirmed address (or silently lose admin access). Fail at boot instead.
 */
export function assertProductionPlatformAdmins(
  config: Record<string, unknown>,
): void {
  if (!isProductionEnvironment(config)) return;

  const emails = readConfiguredList(config, 'PLATFORM_ADMIN_EMAILS');
  if (emails.length === 0) return;

  const problems: string[] = [];
  if (!readConfiguredString(config, 'SUPABASE_URL')) {
    problems.push('SUPABASE_URL is required to look up the account');
  }
  const secretKey =
    readConfiguredString(config, 'SUPABASE_SECRET_KEY') ??
    readConfiguredString(config, 'SUPABASE_SERVICE_ROLE_KEY');
  if (!secretKey) {
    problems.push(
      'SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is required to verify email ownership',
    );
  }

  if (problems.length > 0) {
    throw new Error(
      'Insecure production configuration: PLATFORM_ADMIN_EMAILS cannot be ' +
        `trusted without verification — ${problems.join('; ')}. ` +
        'Use PLATFORM_ADMIN_USER_IDS instead, or configure the secret key.',
    );
  }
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
  assertProductionSecrets(config);
  assertProductionDatabasePassword(config);
  assertProductionPlatformAdmins(config);
  return config;
}
