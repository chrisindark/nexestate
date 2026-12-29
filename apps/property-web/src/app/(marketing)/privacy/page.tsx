import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Privacy Policy — Nexestate' },
  description: 'Policy describing how Nexestate handles personal information.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'scope',
    title: '1. Scope',
    paragraphs: [
      `This policy explains how ${LEGAL.entityName} processes information when you use Nexestate. It applies to the free beta and describes the current product behaviour.`,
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
      'Property, business, tenant, lease, rent, finance, lodge, dormitory, document-vault and point-of-sale records that you enter.',
      'Support communications and transactional emails, including the email address, subject, message and any screenshot you submit through the support form.',
      'Request metadata needed to operate and secure the service, including IP address, user agent, route and a correlation identifier in server logs.',
      'Diagnostic events from Sentry error monitoring. Automatic collection of user identity, cookies, headers, request bodies and query parameters is disabled, and sensitive fields are scrubbed before sending.',
    ],
  },
  {
    id: 'purposes',
    title: '3. How and why we use it',
    paragraphs: [
      'Information is used to provide and secure the service, enforce workspace boundaries, investigate failures, meet legal obligations, and communicate about your account. We do not use it for advertising.',
      'We process account and workspace data to perform our agreement with you, to comply with legal obligations, and for our legitimate interests in securing, troubleshooting and improving the service. Where applicable law requires consent, we will ask for it and you can withdraw it at any time.',
    ],
  },
  {
    id: 'processors',
    title: '4. Processors and disclosure',
    paragraphs: [
      'We use Supabase for authentication, database storage and private file storage; Vercel for application hosting; Brevo for transactional email delivery; Sentry for error monitoring; and UptimeRobot for public uptime checks. These providers process data only as needed to deliver their respective services to us.',
      'We do not sell personal information. We may disclose information where required by law or to protect the security and integrity of the service. We will list any new processor that handles customer data on this page before it is used.',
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
      'Account and membership records are kept while your account is active. Workspace records are kept while the workspace is active and are deleted when a primary owner permanently deletes the workspace or when we process a verified deletion request.',
      'Audit logs are retained for 30 days by default on free workspaces; workspace owners may configure a shorter period, and internal or billing-exempt workspaces may retain audit logs for up to 365 days. Request logs and error monitoring events are kept only for their operational retention windows, and backups expire within 30 days.',
      'The Data Retention & Security page sets out the retention schedule by category. You can request access, correction or deletion of your personal information by contacting us. Deletion may be limited where records must be retained for legal or accounting purposes.',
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
      summary={`This policy explains how ${LEGAL.entityName} handles information you entrust to Nexestate.`}
      sections={sections}
    />
  );
}
