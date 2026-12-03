/** Stable codes returned in 403/401 bodies so the web app can render the right gate. */
export const TWO_FACTOR_REQUIRED = 'TWO_FACTOR_REQUIRED';
export const TWO_FACTOR_INVALID_CODE = 'TWO_FACTOR_INVALID_CODE';
export const TWO_FACTOR_LOCKED = 'TWO_FACTOR_LOCKED';

export const TWO_FACTOR_GRANT_HEADER = 'x-2fa-token';

export type TwoFactorFactorStatus =
  'pending' | 'enabled' | 'skipped' | 'disabled';

export interface TwoFactorState {
  enabled: boolean;
  pending: boolean;
  skipped: boolean;
  verified: boolean;
  enabledAt: string | null;
}
