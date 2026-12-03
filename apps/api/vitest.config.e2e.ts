import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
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
