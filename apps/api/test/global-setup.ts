import { assertE2eDatabaseIsSafeFromDisk } from './e2e-db-guard.js';

/**
 * Vitest global setup for the e2e config. Runs before any spec so a
 * production-pointing `DATABASE_URL` aborts the suite before a test app can
 * boot or connect. See `e2e-db-guard.ts`.
 */
export default function globalSetup(): void {
  assertE2eDatabaseIsSafeFromDisk();
}
