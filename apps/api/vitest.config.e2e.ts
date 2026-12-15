import { defineConfig } from 'vitest/config';
import { assertE2eDatabaseIsSafeFromDisk } from './test/e2e-db-guard.js';

// Refuse to run the suites against a non-local (e.g. production) database:
// they create and delete real records. Fails fast at config load, before any
// spec imports the app; globalSetup re-checks before execution. Override
// with TEST_E2E_ALLOW_REMOTE_DB=true for a dedicated staging database.
assertE2eDatabaseIsSafeFromDisk();

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: './test/global-setup.ts',
    // Supabase session/transaction poolers have small backend pools. Running
    // suites in parallel opens one Pool per test app and exhausts them.
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 60000,
    env: {
      SUPABASE_AUTH_ENABLED: 'false',
      DATABASE_POOL_MAX: '1',
      // Legacy feature specs assume first-call auto-provisioning. The approval
      // gate has its own spec which opts into `approval_required` explicitly.
      SIGNUP_GATE_MODE: 'open_with_paywall',
    },
  },
});
