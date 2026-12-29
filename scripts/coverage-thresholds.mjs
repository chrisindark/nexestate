/**
 * Coverage thresholds for Nexestate API CI quality gate.
 *
 * Floors are calibrated just below the baseline measured on 2026-12-29
 * (apps/api vitest v8 coverage: lines 55.00%, statements 54.37%,
 * functions 52.24%, branches 42.67%) so regressions fail CI without
 * breaking the current tree. Ratchet upward as test coverage grows.
 */
export const COVERAGE_THRESHOLDS = {
  global: {
    lines: 53,
    statements: 52,
    functions: 50,
    branches: 40,
  },
};
