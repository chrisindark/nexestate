/** Stable codes returned in 403 bodies so the web app can render the right gate screen. */
export const ACCOUNT_PENDING_APPROVAL = 'ACCOUNT_PENDING_APPROVAL';
export const ACCOUNT_REVOKED = 'ACCOUNT_REVOKED';

export type AccountApprovalStatus = 'pending' | 'approved' | 'revoked';
