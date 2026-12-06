import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Privacy Policy — Nexestate' },
  description: 'Draft policy describing how Nexestate handles personal information.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'scope',
    title: '1. Scope',
    paragraphs: [
      `This draft explains how ${LEGAL.entityName} processes information when you use Nexestate. It describes the current product behaviour; items marked [TODO] are not yet decided and must be completed before publication.`,
    ],
  },
  {
    id: 'what-we-process',
    title: '2. Information we process',
    paragraphs: [
      'We process the information needed to provide the service:',
    ],
    bullets: [
      'Account details held by Supabase Auth, such as email address and authentication identifiers.',
      'Organization membership, role and access scope used to authorize requests.',
      'Property, business, tenant, lease, rent, finance, lodge, dormitory and point-of-sale records that you enter.',
      'Request metadata needed to operate and secure the service, including IP address, user agent, route and a correlation identifier in server logs.',
      'When error monitoring is configured, diagnostic events from Sentry. Automatic collection of user identity, cookies, headers, request bodies and query parameters is disabled, and sensitive fields are scrubbed before sending.',
    ],
  },
  {
    id: 'purposes',
    title: '3. How and why we use it',
    paragraphs: [
      'Information is used to provide and secure the service, enforce workspace boundaries, investigate failures, meet legal obligations, and communicate about your account. We do not use it for advertising.',
      'Legal basis and purpose mapping for processing personal data: [TODO: confirm basis under applicable law, including the Digital Personal Data Protection Act and other relevant Indian law].',
    ],
  },
  {
    id: 'processors',
    title: '4. Processors and disclosure',
    paragraphs: [
      `We use Supabase for authentication and database storage, Vercel for hosting, and Sentry for error monitoring when configured. Additional processors for payments, transactional email and support will be listed here before launch: ${LEGAL.paymentProvider}, ${LEGAL.supportEmail}.`,
      'We do not sell personal information. We may disclose information where required by law or to protect the security and integrity of the service.',
    ],
  },
  {
    id: 'cookies',
    title: '5. Cookies and local state',
    paragraphs: [
      'The application uses essential session cookies to keep you signed in. It does not currently use advertising or analytics trackers. Any additional cookies will be listed here before they are introduced.',
    ],
  },
  {
    id: 'retention',
    title: '6. Retention and deletion',
    paragraphs: [
      `Retention periods by data category: ${LEGAL.retentionPeriods}.`,
      'You can request access, correction or deletion of your personal information by contacting us. Deletion may be limited where records must be retained for legal or accounting purposes.',
    ],
  },
  {
    id: 'security',
    title: '7. Security',
    paragraphs: [
      'Requests are authorized against a server-resolved organization boundary, database access uses a non-superuser role, and row-level security is applied where compatible with the connection model. Two-factor authentication and rate limiting are available.',
      'See our Data Retention & Security summary for more detail. No system is completely secure; please protect your credentials and report suspected misuse.',
    ],
  },
  {
    id: 'contact',
    title: '8. Changes and contact',
    paragraphs: [
      `For privacy questions or to exercise your rights, contact ${LEGAL.grievanceOfficer} at ${LEGAL.grievanceEmail}, ${LEGAL.entityName}, ${LEGAL.registeredAddress}. We will update this policy when our practices change and revise the date above.`,
    ],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      summary={`This draft explains how ${LEGAL.entityName} handles information you entrust to Nexestate.`}
      sections={sections}
    />
  );
}
