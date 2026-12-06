/**
 * Single source for the legal draft placeholders. Every value here must be
 * replaced and the pages reviewed by qualified counsel before launch.
 */
export const LEGAL = {
  entityName: '[TODO: registered legal entity name]',
  registeredAddress: '[TODO: registered address]',
  jurisdiction: '[TODO: jurisdiction and governing law]',
  grievanceOfficer: '[TODO: grievance officer name]',
  grievanceEmail: '[TODO: grievance officer email]',
  supportEmail: '[TODO: support email]',
  effectiveDate: '[TODO: effective date]',
  lastUpdated: '[TODO: last updated date]',
  refundWindow: '[TODO: refund window and conditions]',
  paymentProvider: '[TODO: payment provider]',
  retentionPeriods: '[TODO: retention period per data category]',
} as const;

export const LEGAL_LINKS = [
  { href: '/terms', label: 'Terms of Service' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/refunds', label: 'Refund & Cancellation' },
  { href: '/security', label: 'Data Retention & Security' },
] as const;
