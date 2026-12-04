export const IMPERSONATION_HEADER = 'x-impersonation-id';

/** Short-lived view-as sessions: 30 minutes, then the header stops working. */
export const IMPERSONATION_TTL_SECONDS = 30 * 60;
