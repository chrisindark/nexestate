import fs from 'node:fs';
import path from 'node:path';
import { ConfigService } from '@nestjs/config';

/**
 * Fully resolved application configuration. Every value has a default, so the
 * service boots in development without environment variables. Production
 * startup rejects the public development defaults of security-sensitive
 * secrets instead of starting with a forgeable key (see `validateEnv`).
 */
export interface AppConfiguration {
  app: {
    env: string;
    isProduction: boolean;
    isTest: boolean;
    isVercel: boolean;
    port: number;
    projectName: string;
    apiPrefix: string;
    bodyLimit: string;
    cookieSecret: string;
    appUrl: string;
  };
  swagger: {
    enabled: boolean;
    path: string;
  };
  cors: {
    origins: string[];
    credentials: boolean;
  };
  throttle: {
    enabled: boolean;
    ttlMs: number;
    limit: number;
  };
  database: {
    url: string;
    ssl: false | { rejectUnauthorized: boolean; ca?: Buffer };
    poolMax: number;
    connectionTimeoutMs: number;
    idleTimeoutMs: number;
  };
  migrations: {
    url: string;
    lockTimeout: string;
    roleName: string;
    rolePassword: string;
  };
  auth: {
    enabled: boolean;
    explicitlyDisabled: boolean;
    supabaseUrl: string;
    secretKey: string | undefined;
    jwksUrl: string;
    audience: string | undefined;
    algorithms: string[];
    /** Expected `iss` claim; derived from the JWKS/Supabase URL when unset. */
    issuer: string | undefined;
  };
  platform: {
    signupGateMode: SignupGateMode;
    adminUserIds: string[];
    adminEmails: string[];
  };
  twoFactor: {
    secret: string;
    issuer: string;
    grantTtlSeconds: number;
  };
  security: {
    piiEncryptionKey: string;
    piiKeyVersion: number;
  };
  mail: {
    brevoApiKey?: string;
    fromEmail?: string;
    fromName: string;
    replyToEmail?: string;
  };
  jobs: {
    cronSecret?: string;
  };
  audit: {
    globalMaxRetentionDays: number;
    systemRetentionDays: number;
    retentionBatchSize: number;
  };
  cache: {
    enabled: boolean;
    url: string;
    keyPrefix: string;
    defaultTtlSeconds: number;
    connectTimeoutMs: number;
    commandTimeoutMs: number;
  };
}

export type SignupGateMode =
  'approval_required' | 'invite_only' | 'open_with_paywall';

/**
 * Typed ConfigService: `get('database.url', { infer: true })` returns a string.
 * Registered as an alias of the standard ConfigService provider so Nest can
 * resolve it as a class token.
 */
export class AppConfigService extends ConfigService<AppConfiguration, true> {}

export const LOCAL_DATABASE_URL =
  'postgresql://nexestate_app:nexestate_app@localhost:5432/nexestate';

/**
 * Public fallbacks committed to this repository. They are convenient in
 * development, but anyone can forge cookie signatures or 2FA grants with them,
 * so production startup refuses to boot when either is still in use.
 */
export const DEV_COOKIE_SECRET = 'nexestate-dev-only-cookie-secret-change-me';
export const DEV_TWO_FACTOR_SECRET = 'nexestate-dev-only-totp-secret-change-me';
export const DEV_PII_ENCRYPTION_KEY = 'nexestate-dev-only-pii-key-change-me';

function readString(key: string, fallback: string): string {
  const value = process.env[key]?.trim();
  return value ? value : fallback;
}

function readOptionalString(key: string): string | undefined {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
}

function readBoolean(key: string, fallback: boolean): boolean {
  const raw = process.env[key]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  return fallback;
}

function readOptionalBoolean(key: string): boolean | undefined {
  const raw = process.env[key]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return undefined;
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  return undefined;
}

function readInteger(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number.parseInt(process.env[key]?.trim() ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readList(key: string, fallback: string[]): string[] {
  const raw = readOptionalString(key);
  if (!raw) return fallback;
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return entries.length > 0 ? entries : fallback;
}

function readSignupGateMode(): SignupGateMode {
  const raw = readString('SIGNUP_GATE_MODE', 'approval_required').toLowerCase();
  return raw === 'invite_only' || raw === 'open_with_paywall'
    ? raw
    : 'approval_required';
}

/** Resolve the JWKS URL once, from an explicit override or SUPABASE_URL. */
function resolveJwksUrl(supabaseUrl: string): string {
  const explicit = readOptionalString('SUPABASE_JWKS_URL');
  if (explicit) return explicit;
  if (!supabaseUrl) return '';
  return `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/.well-known/jwks.json`;
}

const JWKS_WELL_KNOWN_SUFFIX = '/.well-known/jwks.json';

/**
 * Resolve the expected JWT issuer. Supabase signs with
 * `<project>/auth/v1`, which is the JWKS URL without its well-known suffix.
 * `SUPABASE_JWT_ISSUER` overrides that for custom auth domains.
 */
export function resolveJwtIssuer(
  jwksUrl: string,
  supabaseUrl: string,
  explicitIssuer?: string,
): string | undefined {
  const explicit = explicitIssuer?.trim().replace(/\/+$/, '');
  if (explicit) return explicit;
  if (jwksUrl.endsWith(JWKS_WELL_KNOWN_SUFFIX)) {
    return jwksUrl.slice(0, -JWKS_WELL_KNOWN_SUFFIX.length);
  }
  if (supabaseUrl) {
    return `${supabaseUrl.replace(/\/+$/, '')}/auth/v1`;
  }
  return undefined;
}

/**
 * Session-level settings and prepared statements are not supported by
 * Supabase's shared pooler in transaction mode. `ssl` is expressed as a pg
 * option so `sslmode=require` in the URL cannot silently downgrade to prefer.
 */
function resolveSsl(
  connectionString: string,
): false | { rejectUnauthorized: boolean; ca?: Buffer } {
  const explicit = readBoolean('DATABASE_SSL', false);
  // A second pass distinguishes "unset" from an explicit false.
  const raw = process.env.DATABASE_SSL?.trim().toLowerCase();
  let enabled: boolean;

  if (raw === 'true' || raw === '1' || raw === 'yes') {
    enabled = true;
  } else if (raw === 'false' || raw === '0' || raw === 'no') {
    enabled = false;
  } else {
    try {
      const parsed = new URL(connectionString);
      const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
      if (sslMode === 'disable') {
        enabled = false;
      } else if (
        sslMode === 'require' ||
        sslMode === 'verify-full' ||
        sslMode === 'verify-ca'
      ) {
        enabled = true;
      } else {
        const host = parsed.hostname.toLowerCase();
        const local =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === 'postgres' ||
          host.endsWith('.orb.local') ||
          host.endsWith('.internal');
        enabled = !local;
      }
    } catch {
      enabled = explicit;
    }
  }

  if (!enabled) return false;

  // Supabase's shared pooler uses a self-signed certificate, so verification
  // needs the root CA downloaded from Database settings. Without it we keep
  // encryption but cannot verify the peer.
  const rejectUnauthorized = readBoolean(
    'DATABASE_SSL_REJECT_UNAUTHORIZED',
    false,
  );
  const caPath = readOptionalString('DATABASE_SSL_ROOT_CERT');
  if (caPath) {
    return {
      rejectUnauthorized: true,
      ca: fs.readFileSync(path.resolve(caPath)),
    };
  }
  return { rejectUnauthorized };
}

export default function configuration(): AppConfiguration {
  const env = readString('NODE_ENV', 'development');
  const isVercel = readBoolean('VERCEL', false);
  const isProduction = env === 'production' || isVercel;

  const databaseUrl = readString(
    'DATABASE_URL',
    readString('DIRECT_URL', LOCAL_DATABASE_URL),
  );
  const supabaseUrl = readString('SUPABASE_URL', '');
  const jwksUrl = resolveJwksUrl(supabaseUrl);
  const authFlag = process.env.SUPABASE_AUTH_ENABLED?.trim().toLowerCase();
  const authExplicitlyDisabled =
    authFlag === 'false' || authFlag === '0' || authFlag === 'no';
  const redisUrl = readOptionalString('REDIS_URL') ?? '';
  const redisEnabledOverride = readOptionalBoolean('REDIS_ENABLED');
  const cacheKeyPrefix =
    readString('CACHE_KEY_PREFIX', 'nexestate').replace(/\s+/g, '') ||
    'nexestate';

  return {
    app: {
      env,
      isProduction,
      isTest: env === 'test',
      isVercel,
      port: readInteger('PORT', 4000, 1, 65535),
      projectName: readString('PROJECT_NAME', 'nexestate'),
      apiPrefix: readString('API_PREFIX', 'api'),
      bodyLimit: readString('BODY_LIMIT', '10mb'),
      cookieSecret: readString('COOKIE_SECRET', DEV_COOKIE_SECRET),
      appUrl: readString(
        'APP_URL',
        readString('NEXT_PUBLIC_APP_URL', 'http://localhost:3000'),
      ).replace(/\/+$/, ''),
    },
    swagger: {
      enabled: readBoolean('SWAGGER_ENABLED', !isProduction),
      path: readString('SWAGGER_PATH', 'docs').replace(/^\/+|\/+$/g, ''),
    },
    cors: {
      origins: readList(
        'CORS_ORIGINS',
        isProduction
          ? ['http://localhost:3000']
          : [
              'http://localhost:3000',
              'http://localhost:3001',
              'http://localhost:3002',
            ],
      ),
      credentials: readBoolean('CORS_ALLOW_CREDENTIALS', true),
    },
    throttle: {
      enabled: readBoolean('THROTTLE_ENABLED', env !== 'test'),
      ttlMs: readInteger('THROTTLE_TTL_MS', 60000, 1000, 3600000),
      limit: readInteger('THROTTLE_LIMIT', 120, 1, 10000),
    },
    database: {
      url: databaseUrl,
      ssl: resolveSsl(databaseUrl),
      // Supabase Free shares one 15-connection backend pool across clients.
      // One connection per warm serverless instance is the documented default.
      poolMax: readInteger('DATABASE_POOL_MAX', isVercel ? 1 : 10, 1, 50),
      connectionTimeoutMs: readInteger(
        'DATABASE_CONNECTION_TIMEOUT_MS',
        8000,
        100,
        60000,
      ),
      idleTimeoutMs: readInteger(
        'DATABASE_IDLE_TIMEOUT_MS',
        isVercel ? 10000 : 30000,
        1000,
        600000,
      ),
    },
    migrations: {
      url: readString(
        'MIGRATION_DATABASE_URL',
        readString('DIRECT_URL', databaseUrl),
      ),
      lockTimeout: readString('MIGRATION_LOCK_TIMEOUT', '5s'),
      roleName: readString('APP_DB_ROLE', 'nexestate_app'),
      rolePassword: readString('APP_DB_PASSWORD', 'nexestate_app'),
    },
    auth: {
      enabled: !authExplicitlyDisabled && jwksUrl.length > 0,
      explicitlyDisabled: authExplicitlyDisabled,
      supabaseUrl: supabaseUrl.replace(/\/+$/, ''),
      secretKey:
        readOptionalString('SUPABASE_SECRET_KEY') ??
        readOptionalString('SUPABASE_SERVICE_ROLE_KEY'),
      jwksUrl,
      audience: readOptionalString('SUPABASE_JWT_AUDIENCE') ?? 'authenticated',
      algorithms: readList('SUPABASE_JWT_ALGORITHMS', ['ES256', 'RS256']),
      issuer: resolveJwtIssuer(
        jwksUrl,
        supabaseUrl,
        readOptionalString('SUPABASE_JWT_ISSUER'),
      ),
    },
    platform: {
      signupGateMode: readSignupGateMode(),
      adminUserIds: readList('PLATFORM_ADMIN_USER_IDS', []),
      adminEmails: readList('PLATFORM_ADMIN_EMAILS', []).map((email) =>
        email.toLowerCase(),
      ),
    },
    twoFactor: {
      secret: readString('TWO_FACTOR_SECRET', DEV_TWO_FACTOR_SECRET),
      issuer: readString('TWO_FACTOR_ISSUER', 'Nexestate'),
      grantTtlSeconds: readInteger(
        'TWO_FACTOR_GRANT_TTL_SECONDS',
        12 * 60 * 60,
        300,
        7 * 24 * 60 * 60,
      ),
    },
    security: {
      piiEncryptionKey: readString(
        'PII_ENCRYPTION_KEY',
        DEV_PII_ENCRYPTION_KEY,
      ),
      piiKeyVersion: readInteger('PII_KEY_VERSION', 1, 1, 999),
    },
    mail: {
      // Brevo HTTP API transport. Both values are optional: when unset the
      // mail service logs and skips (local dev), never failing the caller.
      // fromEmail must be a sender verified in Brevo (single email is fine
      // on the free plan until a domain is authenticated).
      brevoApiKey: readOptionalString('BREVO_API_KEY'),
      fromEmail: readOptionalString('MAIL_FROM_EMAIL'),
      fromName: readString('MAIL_FROM_NAME', 'Nexestate'),
      replyToEmail: readOptionalString('MAIL_REPLY_TO_EMAIL'),
    },
    jobs: {
      cronSecret: readOptionalString('CRON_SECRET'),
    },
    audit: {
      globalMaxRetentionDays: readInteger(
        'AUDIT_LOG_GLOBAL_MAX_RETENTION_DAYS',
        365,
        7,
        3650,
      ),
      systemRetentionDays: readInteger(
        'AUDIT_LOG_SYSTEM_RETENTION_DAYS',
        90,
        7,
        3650,
      ),
      retentionBatchSize: readInteger(
        'AUDIT_LOG_RETENTION_BATCH_SIZE',
        5000,
        100,
        25000,
      ),
    },
    cache: {
      enabled: redisUrl.length > 0 && (redisEnabledOverride ?? true),
      url: redisUrl,
      keyPrefix: cacheKeyPrefix,
      defaultTtlSeconds: readInteger(
        'CACHE_DEFAULT_TTL_SECONDS',
        60,
        1,
        7 * 24 * 60 * 60,
      ),
      connectTimeoutMs: readInteger(
        'REDIS_CONNECT_TIMEOUT_MS',
        1500,
        100,
        30000,
      ),
      commandTimeoutMs: readInteger('REDIS_COMMAND_TIMEOUT_MS', 200, 10, 5000),
    },
  };
}
