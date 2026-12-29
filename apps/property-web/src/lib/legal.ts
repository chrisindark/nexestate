/**
 * Single source for the public legal pages. These describe the current free
 * beta; paid-plan terms and payment-processor details are added post-beta.
 */
export const LEGAL = {
  entityName: 'Christopher Paul (sole proprietor), trading as Nexestate',
  registeredAddress: 'India (full postal address available on request)',
  jurisdiction: 'India',
  grievanceOfficer: 'Christopher Paul',
  grievanceEmail: 'chrisindark.notafraid@gmail.com',
  supportEmail: 'chrisindark.notafraid@gmail.com',
  effectiveDate: '24 December 2026',
  lastUpdated: '24 December 2026',
  betaNotice:
    'Nexestate is currently offered as a free beta. No subscription payments are collected during the beta; these policies describe current practices and will be updated before paid plans launch.',
} as const;

export const LEGAL_LINKS = [
  { href: '/terms', label: 'Terms of Service' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/refunds', label: 'Refund & Cancellation' },
  { href: '/security', label: 'Data Retention & Security' },
] as const;
