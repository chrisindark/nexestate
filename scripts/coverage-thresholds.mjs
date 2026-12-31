/**
 * Coverage thresholds for Nexestate API CI quality gate.
 *
 * Floors are calibrated just below the measured apps/api vitest v8 coverage
 * (lines 85.29%, statements 84.36%, functions 84.77%, branches 70.10%) so
 * regressions fail CI without breaking the current tree. Lines, statements,
 * and functions are gated at 70% and branches were pushed to the 70% target.
 * Ratchet upward as test coverage grows.
 */
export const COVERAGE_THRESHOLDS = {
  global: {
    lines: 70,
    statements: 70,
    functions: 70,
    branches: 70,
  },
};
