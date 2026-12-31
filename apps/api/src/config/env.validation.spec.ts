import { describe, expect, it } from 'vitest';
import {
  DEV_COOKIE_SECRET,
  DEV_PII_ENCRYPTION_KEY,
  DEV_TWO_FACTOR_SECRET,
} from './configuration.js';
import {
  assertProductionDatabasePassword,
  assertProductionPlatformAdmins,
  assertProductionSecrets,
  validateEnv,
} from './env.validation.js';

describe('validateEnv', () => {
  it('accepts empty environment and empty string overrides', () => {
    expect(validateEnv({})).toEqual({});
    expect(
      validateEnv({
        PORT: '',
        SIGNUP_GATE_MODE: '',
        SUPABASE_URL: '',
      }),
    ).toEqual({
      PORT: '',
      SIGNUP_GATE_MODE: '',
      SUPABASE_URL: '',
    });
  });

  it('accepts valid typed env overrides', () => {
    const valid = {
      PORT: '4000',
      THROTTLE_TTL_MS: '60000',
      THROTTLE_LIMIT: '120',
      SIGNUP_GATE_MODE: 'invite_only',
      SUPABASE_URL: 'http://localhost:54321',
      SUPABASE_JWT_ISSUER: 'https://project.supabase.co/auth/v1',
      APP_URL: 'https://nexestate.example.com',
    };
    expect(validateEnv(valid)).toEqual(valid);
  });

  it('rejects malformed port, gate mode, or URL values', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ PORT: '70000' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ SIGNUP_GATE_MODE: 'bogus' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ SUPABASE_URL: 'not-a-url' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ SUPABASE_JWT_ISSUER: 'not-a-url' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('rejects production without real secrets', () => {
    expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(
      /Insecure production configuration/,
    );
  });

  it('rejects production with the public database password', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        COOKIE_SECRET: 'cookie-secret-from-openssl-rand-base64-32',
        TWO_FACTOR_SECRET: 'totp-secret-from-openssl-rand-base64-32',
        PII_ENCRYPTION_KEY: 'pii-secret-from-openssl-rand-base64-32',
        DATABASE_URL:
          'postgresql://nexestate_app.abcdefgh:nexestate_app@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
      }),
    ).toThrow(/public development password for the `nexestate_app` role/);
  });

  it('rejects unverifiable email platform admins in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        COOKIE_SECRET: 'cookie-secret-from-openssl-rand-base64-32',
        TWO_FACTOR_SECRET: 'totp-secret-from-openssl-rand-base64-32',
        PII_ENCRYPTION_KEY: 'pii-secret-from-openssl-rand-base64-32',
        DATABASE_URL:
          'postgresql://nexestate_app.abcdefgh:s3cure-Random-Value@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
        SUPABASE_URL: 'https://project.supabase.co',
        PLATFORM_ADMIN_EMAILS: 'admin@example.com',
      }),
    ).toThrow(/PLATFORM_ADMIN_EMAILS cannot be trusted/);
  });
});

describe('assertProductionSecrets', () => {
  const realSecrets = {
    COOKIE_SECRET: 'cookie-secret-from-openssl-rand-base64-32',
    TWO_FACTOR_SECRET: 'totp-secret-from-openssl-rand-base64-32',
    PII_ENCRYPTION_KEY: 'pii-secret-from-openssl-rand-base64-32',
  };

  it('does nothing outside production', () => {
    expect(() => assertProductionSecrets({})).not.toThrow();
    expect(() =>
      assertProductionSecrets({
        NODE_ENV: 'development',
        COOKIE_SECRET: DEV_COOKIE_SECRET,
        TWO_FACTOR_SECRET: DEV_TWO_FACTOR_SECRET,
      }),
    ).not.toThrow();
    expect(() =>
      assertProductionSecrets({ NODE_ENV: 'test', VERCEL: '' }),
    ).not.toThrow();
  });

  it('accepts real secrets in production', () => {
    expect(() =>
      assertProductionSecrets({ NODE_ENV: 'production', ...realSecrets }),
    ).not.toThrow();
  });

  it('treats VERCEL=1 as production', () => {
    expect(() => assertProductionSecrets({ VERCEL: '1' })).toThrow(
      /Insecure production configuration/,
    );
  });

  it('rejects missing or blank secrets in production', () => {
    expect(() =>
      assertProductionSecrets({
        NODE_ENV: 'production',
        TWO_FACTOR_SECRET: realSecrets.TWO_FACTOR_SECRET,
      }),
    ).toThrow(/COOKIE_SECRET must be set/);
    expect(() =>
      assertProductionSecrets({
        NODE_ENV: 'production',
        COOKIE_SECRET: '   ',
        TWO_FACTOR_SECRET: realSecrets.TWO_FACTOR_SECRET,
      }),
    ).toThrow(/COOKIE_SECRET must be set/);
    expect(() =>
      assertProductionSecrets({
        NODE_ENV: 'production',
        COOKIE_SECRET: realSecrets.COOKIE_SECRET,
        TWO_FACTOR_SECRET: '',
      }),
    ).toThrow(/TWO_FACTOR_SECRET must be set/);
  });

  it('rejects the public development defaults in production', () => {
    expect(() =>
      assertProductionSecrets({
        NODE_ENV: 'production',
        COOKIE_SECRET: DEV_COOKIE_SECRET,
        TWO_FACTOR_SECRET: realSecrets.TWO_FACTOR_SECRET,
      }),
    ).toThrow(/COOKIE_SECRET still uses the public development default/);
    expect(() =>
      assertProductionSecrets({
        NODE_ENV: 'production',
        COOKIE_SECRET: realSecrets.COOKIE_SECRET,
        TWO_FACTOR_SECRET: DEV_TWO_FACTOR_SECRET,
        PII_ENCRYPTION_KEY: realSecrets.PII_ENCRYPTION_KEY,
      }),
    ).toThrow(/TWO_FACTOR_SECRET still uses the public development default/);
    expect(() =>
      assertProductionSecrets({
        NODE_ENV: 'production',
        COOKIE_SECRET: realSecrets.COOKIE_SECRET,
        TWO_FACTOR_SECRET: realSecrets.TWO_FACTOR_SECRET,
        PII_ENCRYPTION_KEY: DEV_PII_ENCRYPTION_KEY,
      }),
    ).toThrow(/PII_ENCRYPTION_KEY still uses the public development default/);
  });
});

describe('assertProductionDatabasePassword', () => {
  const strongUrl =
    'postgresql://nexestate_app.abcdefgh:s3cure-Random-Value@aws-0-us-east-1.pooler.supabase.com:6543/postgres';
  const defaultUrl =
    'postgresql://nexestate_app.abcdefgh:nexestate_app@aws-0-us-east-1.pooler.supabase.com:6543/postgres';

  it('does nothing outside production', () => {
    expect(() => assertProductionDatabasePassword({})).not.toThrow();
    expect(() =>
      assertProductionDatabasePassword({
        NODE_ENV: 'development',
        DATABASE_URL: defaultUrl,
      }),
    ).not.toThrow();
  });

  it('accepts a strong runtime password', () => {
    expect(() =>
      assertProductionDatabasePassword({
        NODE_ENV: 'production',
        DATABASE_URL: strongUrl,
      }),
    ).not.toThrow();
  });

  it('rejects the public default in DATABASE_URL', () => {
    expect(() =>
      assertProductionDatabasePassword({
        NODE_ENV: 'production',
        DATABASE_URL: defaultUrl,
      }),
    ).toThrow(/public development password/);
  });

  it('falls back to DIRECT_URL when DATABASE_URL is unset', () => {
    expect(() =>
      assertProductionDatabasePassword({
        NODE_ENV: 'production',
        DIRECT_URL: defaultUrl,
      }),
    ).toThrow(/public development password/);
  });

  it('rejects the local fallback when no URL is configured', () => {
    expect(() =>
      assertProductionDatabasePassword({ NODE_ENV: 'production' }),
    ).toThrow(/public development password/);
  });

  it('treats VERCEL=1 as production', () => {
    expect(() =>
      assertProductionDatabasePassword({
        VERCEL: '1',
        DATABASE_URL: defaultUrl,
      }),
    ).toThrow(/public development password/);
  });

  it('compares decoded passwords', () => {
    expect(() =>
      assertProductionDatabasePassword({
        NODE_ENV: 'production',
        DATABASE_URL:
          'postgresql://nexestate_app.abcdefgh:p%40ssword-strong@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
      }),
    ).not.toThrow();
  });
});

describe('assertProductionPlatformAdmins', () => {
  const realSecrets = {
    NODE_ENV: 'production',
    COOKIE_SECRET: 'cookie-secret-from-openssl-rand-base64-32',
    TWO_FACTOR_SECRET: 'totp-secret-from-openssl-rand-base64-32',
  };

  it('does nothing outside production', () => {
    expect(() =>
      assertProductionPlatformAdmins({
        PLATFORM_ADMIN_EMAILS: 'admin@example.com',
      }),
    ).not.toThrow();
  });

  it('accepts user-ID admins without Admin API credentials', () => {
    expect(() =>
      assertProductionPlatformAdmins({
        ...realSecrets,
        PLATFORM_ADMIN_USER_IDS: 'user-1,user-2',
      }),
    ).not.toThrow();
  });

  it('accepts email admins when the Admin API is configured', () => {
    expect(() =>
      assertProductionPlatformAdmins({
        ...realSecrets,
        SUPABASE_URL: 'https://project.supabase.co',
        SUPABASE_SECRET_KEY: 'sb_secret_test',
        PLATFORM_ADMIN_EMAILS: 'admin@example.com',
      }),
    ).not.toThrow();
  });

  it('accepts the legacy service-role key as the Admin API credential', () => {
    expect(() =>
      assertProductionPlatformAdmins({
        ...realSecrets,
        SUPABASE_URL: 'https://project.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'service-role-jwt',
        PLATFORM_ADMIN_EMAILS: 'admin@example.com',
      }),
    ).not.toThrow();
  });

  it('rejects email admins without the Admin API secret', () => {
    expect(() =>
      assertProductionPlatformAdmins({
        ...realSecrets,
        SUPABASE_URL: 'https://project.supabase.co',
        PLATFORM_ADMIN_EMAILS: 'admin@example.com',
      }),
    ).toThrow(/SUPABASE_SECRET_KEY/);
  });

  it('rejects email admins without SUPABASE_URL', () => {
    expect(() =>
      assertProductionPlatformAdmins({
        ...realSecrets,
        SUPABASE_SECRET_KEY: 'sb_secret_test',
        PLATFORM_ADMIN_EMAILS: 'admin@example.com',
      }),
    ).toThrow(/SUPABASE_URL/);
  });

  it('treats VERCEL=1 as production', () => {
    expect(() =>
      assertProductionPlatformAdmins({
        VERCEL: '1',
        SUPABASE_URL: 'https://project.supabase.co',
        PLATFORM_ADMIN_EMAILS: 'admin@example.com',
      }),
    ).toThrow(/PLATFORM_ADMIN_EMAILS/);
  });
});
