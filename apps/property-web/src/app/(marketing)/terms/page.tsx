import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Terms of Service — Nexestate' },
  description: 'Draft terms governing use of the Nexestate service.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'about',
    title: '1. About this service',
    paragraphs: [
      'Nexestate is a property and business management service. It lets an owner record properties, buildings, floors and spaces, maintain businesses and tenant records, track leases and rent, record income and expenses, and operate lodge, dormitory and point-of-sale workflows.',
      'These terms are a draft for review. They are not legal advice and must not be treated as a final agreement until the placeholders are completed and the document has been reviewed by qualified counsel.',
    ],
  },
  {
    id: 'accounts',
    title: '2. Accounts and access',
    paragraphs: [
      'Access requires an account. Identity and organization membership are resolved on the server from verified authentication data and workspace membership; a client-supplied organization identifier is not treated as proof of access.',
      'The first release is designed for one owner per workspace. Optional two-factor authentication is available. Platform administrators may use time-limited, audited impersonation sessions to diagnose reported problems.',
    ],
    bullets: [
      'Keep your credentials and any two-factor recovery codes secure.',
      'You are responsible for activity performed with your account.',
      `Tell us at ${LEGAL.supportEmail} if you suspect unauthorized access.`,
    ],
  },
  {
    id: 'acceptable-use',
    title: '3. Acceptable use',
    paragraphs: [
      'Use the service only for lawful property and business management purposes. You must not attempt to access another organization’s data, bypass authorization or rate limits, interfere with the service, or upload unlawful content.',
      'You are responsible for the lawfulness of tenant, guest and other personal data you enter, and for any notices or consents required where you use it.',
    ],
  },
  {
    id: 'your-records',
    title: '4. Your records',
    paragraphs: [
      'You retain ownership of the records you enter. We process them only to provide, secure and support the service described in these terms. We do not sell your records.',
      'You are responsible for their accuracy and for exporting or backing up anything you need before ending use of the service.',
    ],
  },
  {
    id: 'processors',
    title: '5. Third-party services',
    paragraphs: [
      'The service uses Supabase for authentication and PostgreSQL storage, Vercel for hosting, and Sentry for error monitoring when it is configured. Error reporting is configured to disable automatic collection of user identity, cookies, headers and request bodies.',
      `Additional processors for payments, transactional email and support will be listed here before those features are released: ${LEGAL.paymentProvider}, ${LEGAL.supportEmail}.`,
    ],
  },
  {
    id: 'fees',
    title: '6. Fees, billing and cancellation',
    paragraphs: [
      `The service does not currently collect subscription payments. When paid plans are introduced, the applicable plan, price, billing cycle, renewal, cancellation and refund rules will be stated here and in the product before you are charged: ${LEGAL.refundWindow}.`,
    ],
  },
  {
    id: 'changes',
    title: '7. Availability and changes',
    paragraphs: [
      'The service is provided as-is during this early-release period; no specific uptime commitment is made. We may change these terms as the product develops and will give notice before material changes take effect: [TODO: notice period and method].',
    ],
  },
  {
    id: 'law',
    title: '8. Governing law and grievance contact',
    paragraphs: [
      `These terms are governed by the laws of ${LEGAL.jurisdiction}. For questions or grievances, contact ${LEGAL.grievanceOfficer} at ${LEGAL.grievanceEmail}, ${LEGAL.entityName}, ${LEGAL.registeredAddress}.`,
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      summary={`These draft terms explain the rules for using Nexestate, operated by ${LEGAL.entityName}.`}
      sections={sections}
    />
  );
}
