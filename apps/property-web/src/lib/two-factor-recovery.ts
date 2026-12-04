export const RECOVERY_CODES_FILENAME = 'nexestate-recovery-codes.txt';

export function formatRecoveryCodesFile(codes: string[]): string {
  return [
    'Nexestate recovery codes',
    'Each code works once. Keep this file private.',
    '',
    ...codes.map((code, index) => `${index + 1}. ${code}`),
    '',
  ].join('\n');
}
