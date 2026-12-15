import {
  assertE2eDatabaseIsSafe,
  getE2eDatabaseRisk,
  isAllowRemoteDatabaseEnabled,
  isLocalDatabaseHost,
  mergeEnvPrecedence,
  parseEnvFile,
  resolveEffectiveDatabaseUrl,
} from './e2e-db-guard.js';

const LOCAL_URL =
  'postgresql://nexestate_app:nexestate_app@postgres.nexestate.orb.local:5432/nexestate';
const PROD_URL =
  'postgresql://nexestate_app:secret-password@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';

describe('e2e-db-guard', () => {
  describe('isLocalDatabaseHost', () => {
    it.each([
      'localhost',
      '127.0.0.1',
      '::1',
      '[::1]',
      'postgres',
      'db',
      'host.docker.internal',
      'postgres.nexestate.orb.local',
      'db.internal',
      'myhost.local',
    ])('treats %s as local', (host) => {
      expect(isLocalDatabaseHost(host)).toBe(true);
    });

    it.each([
      'aws-1-ap-northeast-1.pooler.supabase.com',
      'db.example.supabase.co',
      'my-db.ap-southeast-1.rds.amazonaws.com',
    ])('treats %s as remote', (host) => {
      expect(isLocalDatabaseHost(host)).toBe(false);
    });
  });

  describe('resolveEffectiveDatabaseUrl', () => {
    it('prefers DATABASE_URL over DIRECT_URL, mirroring configuration.ts', () => {
      expect(
        resolveEffectiveDatabaseUrl({
          DATABASE_URL: LOCAL_URL,
          DIRECT_URL: PROD_URL,
        }),
      ).toEqual({ key: 'DATABASE_URL', url: LOCAL_URL });
    });

    it('falls back to DIRECT_URL when DATABASE_URL is absent', () => {
      expect(resolveEffectiveDatabaseUrl({ DIRECT_URL: PROD_URL })).toEqual({
        key: 'DIRECT_URL',
        url: PROD_URL,
      });
    });

    it('returns undefined when neither is set (local fallback applies)', () => {
      expect(resolveEffectiveDatabaseUrl({})).toBeUndefined();
    });
  });

  describe('getE2eDatabaseRisk / assertE2eDatabaseIsSafe', () => {
    it('allows the local OrbStack database', () => {
      expect(getE2eDatabaseRisk({ DATABASE_URL: LOCAL_URL })).toBeNull();
      expect(() =>
        assertE2eDatabaseIsSafe({ DATABASE_URL: LOCAL_URL }),
      ).not.toThrow();
    });

    it('allows loopback and compose service hosts', () => {
      expect(
        getE2eDatabaseRisk({
          DATABASE_URL: 'postgresql://u:p@localhost:5432/nexestate',
        }),
      ).toBeNull();
      expect(
        getE2eDatabaseRisk({
          DATABASE_URL: 'postgresql://u:p@postgres:5432/nexestate',
        }),
      ).toBeNull();
    });

    it('allows unset URLs (the app falls back to the local OrbStack DB)', () => {
      expect(getE2eDatabaseRisk({})).toBeNull();
      expect(() => assertE2eDatabaseIsSafe({})).not.toThrow();
    });

    it('blocks a production Supabase pooler URL and names only the host', () => {
      const risk = getE2eDatabaseRisk({ DATABASE_URL: PROD_URL });
      expect(risk).toMatchObject({
        key: 'DATABASE_URL',
        host: 'aws-1-ap-northeast-1.pooler.supabase.com',
        reason: 'remote-host',
      });

      let message = '';
      try {
        assertE2eDatabaseIsSafe({ DATABASE_URL: PROD_URL });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toContain('aws-1-ap-northeast-1.pooler.supabase.com');
      expect(message).toContain('TEST_E2E_ALLOW_REMOTE_DB');
      expect(message).not.toContain('secret-password');
    });

    it('blocks a remote DIRECT_URL when DATABASE_URL is absent', () => {
      expect(getE2eDatabaseRisk({ DIRECT_URL: PROD_URL })).toMatchObject({
        key: 'DIRECT_URL',
        reason: 'remote-host',
      });
    });

    it('blocks an unparseable DATABASE_URL (fails closed)', () => {
      expect(getE2eDatabaseRisk({ DATABASE_URL: 'not-a-url' })).toMatchObject({
        key: 'DATABASE_URL',
        reason: 'unparseable-url',
      });
    });

    it('honours TEST_E2E_ALLOW_REMOTE_DB for dedicated staging databases', () => {
      const env = {
        DATABASE_URL: PROD_URL,
        TEST_E2E_ALLOW_REMOTE_DB: 'true',
      };
      expect(isAllowRemoteDatabaseEnabled(env)).toBe(true);
      expect(() => assertE2eDatabaseIsSafe(env)).not.toThrow();
      expect(
        isAllowRemoteDatabaseEnabled({ TEST_E2E_ALLOW_REMOTE_DB: 'false' }),
      ).toBe(false);
    });
  });

  describe('env file parsing and precedence', () => {
    it('parses dotenv content with quotes, comments, and export prefixes', () => {
      const parsed = parseEnvFile(
        [
          '# comment',
          '',
          'DATABASE_URL=postgresql://u:p@postgres.nexestate.orb.local:5432/nexestate',
          'export DIRECT_URL="postgresql://u:p@db.internal:5432/nexestate"',
          "NODE_ENV='production' # trailing comment ignored for quotes",
          'EMPTY=',
        ].join('\n'),
      );
      expect(parsed.DATABASE_URL).toContain('@postgres.nexestate.orb.local');
      expect(parsed.DIRECT_URL).toBe(
        'postgresql://u:p@db.internal:5432/nexestate',
      );
      expect(parsed.EMPTY).toBe('');
    });

    it('applies shell > .env.local > .env precedence like Nest ConfigModule', () => {
      const fromDotEnv = parseEnvFile(`DATABASE_URL=${PROD_URL}`);
      const fromDotEnvLocal = parseEnvFile(`DATABASE_URL=${LOCAL_URL}`);

      // .env.local (local) wins over .env (production): safe to run.
      const localOverride = mergeEnvPrecedence({}, fromDotEnvLocal, fromDotEnv);
      expect(() => assertE2eDatabaseIsSafe(localOverride)).not.toThrow();

      // Shell env (production) wins over .env.local (local): blocked.
      const shellProd = mergeEnvPrecedence(
        { DATABASE_URL: PROD_URL },
        fromDotEnvLocal,
        fromDotEnv,
      );
      expect(() => assertE2eDatabaseIsSafe(shellProd)).toThrow(
        /Refusing to run e2e tests/,
      );

      // Shell env (local) wins over .env (production): safe to run.
      const shellLocal = mergeEnvPrecedence(
        { DATABASE_URL: LOCAL_URL },
        fromDotEnv,
      );
      expect(() => assertE2eDatabaseIsSafe(shellLocal)).not.toThrow();
    });
  });
});
