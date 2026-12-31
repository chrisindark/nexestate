/**
 * Coverage thresholds for Nexestate API CI quality gate.
 *
 * Floors are calibrated just below the measured apps/api vitest v8 coverage
 * (lines 64.45%, statements 63.64%, functions 59.51%, branches 51.77%) so
 * regressions fail CI without breaking the current tree. Ratchet upward as
 * test coverage grows.
 */
export const COVERAGE_THRESHOLDS = {
  global: {
    lines: 64,
    statements: 63,
    functions: 59,
    branches: 51,
  },
};
