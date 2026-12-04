import { describe, expect, it } from 'vitest';
import {
  formatRecoveryCodesFile,
  RECOVERY_CODES_FILENAME,
} from '../lib/two-factor-recovery';

describe('formatRecoveryCodesFile', () => {
  it('writes a numbered, self-describing file for download', () => {
    const text = formatRecoveryCodesFile(['A1B2C3D4E5', 'F6G7H8I9J0']);

    expect(text).toContain('Nexestate recovery codes');
    expect(text).toContain('Each code works once. Keep this file private.');
    expect(text).toContain('1. A1B2C3D4E5');
    expect(text).toContain('2. F6G7H8I9J0');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('produces a fixed filename so saved copies are easy to find', () => {
    expect(RECOVERY_CODES_FILENAME).toBe('nexestate-recovery-codes.txt');
  });
});
