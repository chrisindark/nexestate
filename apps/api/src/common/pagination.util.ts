import type { DatabaseService } from '../database/database.service.js';
import type { PaginatedResult } from './types.js';

export interface PaginatedQueryOptions<TRow, TItem = TRow> {
  db: DatabaseService;
  orgId: string;
  page: number;
  limit: number;
  params: unknown[];
  countSql: string;
  buildItemsSql: (limitParam: string, offsetParam: string) => string;
  mapRow?: (row: TRow) => TItem;
  allowedScopeIds?: readonly unknown[];
  maxLimit?: number;
}

/**
 * Executes a two-step count + page query under RLS context with clamped page
 * and limit bounds and a short-circuit when an explicit scope allowlist is empty.
 */
export async function executePaginatedQuery<TRow, TItem = TRow>(
  options: PaginatedQueryOptions<TRow, TItem>,
): Promise<PaginatedResult<TItem>> {
  const maxLimit = options.maxLimit ?? 100;
  const limit = Math.min(Math.max(options.limit, 1), maxLimit);
  const requestedPage = Math.max(options.page, 1);

  if (options.allowedScopeIds && options.allowedScopeIds.length === 0) {
    return { items: [], total: 0, page: 1, limit, totalPages: 1 };
  }

  const countRes = await options.db.tenantQuery<{ total: number }>(
    options.orgId,
    options.countSql,
    options.params,
  );
  const total = Number(countRes.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * limit;

  const limitParam = `$${options.params.length + 1}`;
  const offsetParam = `$${options.params.length + 2}`;
  const res = await options.db.tenantQuery(
    options.orgId,
    options.buildItemsSql(limitParam, offsetParam),
    [...options.params, limit, offset],
  );
  const rows = res.rows as unknown as TRow[];

  const items = options.mapRow
    ? rows.map((row) => options.mapRow!(row))
    : (rows as unknown as TItem[]);

  return {
    items,
    total,
    page,
    limit,
    totalPages,
  };
}
