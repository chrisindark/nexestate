/**
 * Small client-side stale-while-revalidate cache for API reads.
 *
 * Serverless functions are ephemeral, so this lives in the browser instead of
 * the API. Every read still goes through apiFetch, which makes this a single
 * choke point for lookup, deduplication and invalidation.
 */

type Fetcher = () => Promise<Response>;

interface CacheEntry {
  response: Response;
  storedAt: number;
}

const DEFAULT_TTL_MS = 15_000;
const MAX_ENTRIES = 200;

function readTtl(): number {
  const configured = Number(process.env.NEXT_PUBLIC_API_CACHE_TTL_MS);
  return Number.isFinite(configured) && configured > 0
    ? configured
    : DEFAULT_TTL_MS;
}

const TTL_MS = readTtl();
const ENABLED = process.env.NEXT_PUBLIC_API_CACHE_ENABLED !== 'false';

const entries = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<Response>>();
let generation = 0;

function store(key: string, response: Response): void {
  entries.delete(key);
  entries.set(key, { response: response.clone(), storedAt: Date.now() });

  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

function runFetch(key: string, fetcher: Fetcher): Promise<Response> {
  const startedGen = generation;
  const pending = fetcher()
    .then((response) => {
      if (response.ok && startedGen === generation) store(key, response);
      return response;
    })
    .finally(() => {
      if (inflight.get(key) === pending) inflight.delete(key);
    });

  inflight.set(key, pending);
  return pending;
}

/** Cache key includes the credential so one user/session can never read another's cached response. */
export function buildApiCacheKey(input: string, headers: Headers): string | null {
  if (!ENABLED) return null;
  const token = headers.get('Authorization') ?? '';
  const orgId = headers.get('x-organization-id') ?? '';
  return `${token}|${orgId}|${input}`;
}

/**
 * Returns a fresh clone for every caller — a Response body can only be read once.
 * Stale entries are returned immediately and revalidated in the background.
 */
export async function cachedFetch(
  key: string | null,
  fetcher: Fetcher,
  options?: { bypassCache?: boolean },
): Promise<Response> {
  if (!key || !ENABLED) return fetcher();

  if (options?.bypassCache) {
    return (await runFetch(key, fetcher)).clone();
  }

  const pending = inflight.get(key);
  if (pending) return (await pending).clone();

  const cached = entries.get(key);
  if (cached) {
    if (Date.now() - cached.storedAt < TTL_MS) {
      return cached.response.clone();
    }
    void runFetch(key, fetcher).catch(() => {});
    return cached.response.clone();
  }

  return (await runFetch(key, fetcher)).clone();
}

/** Called after any successful mutation or auth change — bumps generation so in-flight reads cannot re-seed stale data. */
export function clearApiCache(): void {
  generation += 1;
  entries.clear();
}
