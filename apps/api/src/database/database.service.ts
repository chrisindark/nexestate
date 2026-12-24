import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import pg from 'pg';
import { CacheService } from '../cache/cache.service.js';
import { AppConfigService } from '../config/configuration.js';
import { isMutatingSql } from './mutation.util.js';

const { Pool, types } = pg;

let pgTypesConfigured = false;

/** Keep PostgreSQL DATE columns as exact 'YYYY-MM-DD' strings across timezones. */
function configurePgTypes(): void {
  if (pgTypesConfigured) return;
  types.setTypeParser(types.builtins.DATE, (value: string) => value);
  pgTypesConfigured = true;
}

/**
 * Owns the PostgreSQL connection pool and tenant session context only.
 * Table-specific SQL lives in the feature module that owns that table.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool!: pg.Pool;

  constructor(
    private readonly config: AppConfigService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  onModuleInit(): void {
    configurePgTypes();

    const db = this.config.get('database', { infer: true });
    this.pool = new Pool({
      connectionString: db.url,
      ssl: db.ssl,
      max: db.poolMax,
      idleTimeoutMillis: db.idleTimeoutMs,
      connectionTimeoutMillis: db.connectionTimeoutMs,
    });

    // node-postgres does not use named prepared statements; transaction mode
    // limitations do not apply to the queries issued by the feature modules.
    this.logger.log(
      `PostgreSQL pool ready (max=${db.poolMax}, ssl=${Boolean(db.ssl)}, ` +
        `idleTimeoutMs=${db.idleTimeoutMs})`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
    }
  }

  /** Liveness probe for the health check. */
  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  /**
   * Run `fn` only when a session-scoped PostgreSQL advisory lock can be
   * acquired on a dedicated connection. The lock is explicitly released and
   * the connection returned to the pool afterward. Returns `null` when another
   * holder already has the lock.
   */
  async withSessionAdvisoryLock<T>(
    key: number,
    fn: () => Promise<T>,
  ): Promise<T | null> {
    const client = await this.pool.connect();
    try {
      const res = await client.query<{ pg_try_advisory_lock: boolean }>(
        'SELECT pg_try_advisory_lock($1)',
        [key],
      );
      if (!res.rows[0]?.pg_try_advisory_lock) {
        return null;
      }
      try {
        return await fn();
      } finally {
        await client
          .query('SELECT pg_advisory_unlock($1)', [key])
          .catch(() => undefined);
      }
    } finally {
      client.release();
    }
  }

  /**
   * Run one statement under the tenant RLS context. The context is
   * transaction-local (`set_config(..., true)`), so it works with both direct
   * connections and Supabase's transaction pooler and is cleared on COMMIT.
   */
  // `any` default preserves call-site inference in feature modules that pass a
  // row type explicitly and those that rely on untyped rows.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async tenantQuery<T extends pg.QueryResultRow = any>(
    orgId: string,
    sql: string,
    params: unknown[] = [],
  ): Promise<pg.QueryResult<T>> {
    return this.tenantTransaction(orgId, (client) =>
      client.query<T>(sql, params),
    );
  }

  /**
   * Run a callback in one transaction with tenant RLS applied. All statement
   * in the callback share a single pooled client and a single backend
   * connection, even through a transaction pooler.
   */
  async tenantTransaction<T>(
    orgId: string,
    fn: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.current_organization_id', $1, true)",
        [orgId],
      );
      let mutated = false;
      const trackedClient = this.trackMutations(client, () => {
        mutated = true;
      });
      const result = await fn(trackedClient);
      await client.query('COMMIT');
      if (mutated) {
        await this.invalidateOrgCache(orgId);
      }
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private trackMutations(
    client: pg.PoolClient,
    onMutation: () => void,
  ): pg.PoolClient {
    return new Proxy(client, {
      get(target, prop) {
        if (prop === 'query') {
          return async (...args: unknown[]) => {
            const runQuery = target.query.bind(target) as (
              ...queryArgs: unknown[]
            ) => Promise<unknown>;
            const result = await runQuery(...args);
            if (isMutatingSql(args[0])) onMutation();
            return result;
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }

  private async invalidateOrgCache(orgId: string): Promise<void> {
    if (!this.cache) return;
    try {
      await this.cache.invalidateOrg(orgId);
    } catch (error) {
      this.logger.warn(
        `Cache invalidation failed for org ${orgId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Run one statement under authenticated user RLS context (`app.current_user_id`,
   * `app.current_user_email`, and optional `app.invite_token_hash`), used for
   * discovering multi-organization memberships and pending invitations safely.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async userContextQuery<T extends pg.QueryResultRow = any>(
    ctx: {
      userId?: string | null;
      email?: string | null;
      inviteTokenHash?: string | null;
      organizationId?: string | null;
      platformAdmin?: boolean;
    },
    sql: string,
    params: unknown[] = [],
  ): Promise<pg.QueryResult<T>> {
    return this.userContextTransaction(ctx, (client) =>
      client.query<T>(sql, params),
    );
  }

  async userContextTransaction<T>(
    ctx: {
      userId?: string | null;
      email?: string | null;
      inviteTokenHash?: string | null;
      organizationId?: string | null;
      platformAdmin?: boolean;
    },
    fn: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT
           set_config('app.current_user_id', $1, true),
           set_config('app.current_user_email', $2, true),
           set_config('app.invite_token_hash', $3, true),
           set_config('app.current_organization_id', $4, true),
           set_config('app.is_platform_admin', $5, true)`,
        [
          ctx.userId ?? '',
          ctx.email ?? '',
          ctx.inviteTokenHash ?? '',
          ctx.organizationId ?? '',
          ctx.platformAdmin ? 'on' : 'off',
        ],
      );
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
