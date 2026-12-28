import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Terms of Service — Nexestate' },
  description: 'Terms governing use of the Nexestate free beta service.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'about',
    title: '1. About this service',
    paragraphs: [
      'Nexestate is a property and business management service. It lets an owner record properties, buildings, floors and spaces, maintain businesses and tenant records, track leases and rent, record income and expenses, and operate lodge, dormitory and point-of-sale workflows.',
      `Nexestate is operated by ${LEGAL.entityName}. The service is currently offered as a free beta. These terms govern your use of the beta and will be updated before any paid plans are introduced.`,
    ],
  },
  {
    id: 'accounts',
    title: '2. Accounts and access',
    paragraphs: [
      'Access requires an account. Identity and organization membership are resolved on the server from verified authentication data and workspace membership; a client-supplied organization identifier is not treated as proof of access.',
      'New accounts are approved before access is granted. The first release is designed for one owner per workspace. Optional two-factor authentication is available. Platform administrators may use time-limited, audited impersonation sessions to diagnose reported problems.',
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
      'You are responsible for the lawfulness of tenant, guest and other personal data you enter, and for any notices or consents required where you use it. You must not upload payment card data or other sensitive financial credentials to the service during the free beta.',
    ],
  },
  {
    id: 'your-records',
    title: '4. Your records',
    paragraphs: [
      'You retain ownership of the records you enter. We process them only to provide, secure and support the service described in these terms. We do not sell your records.',
      'Workspace owners can request a full data export and permanently delete a workspace from the settings area. You are responsible for exporting anything you need before ending use of the service. Deletion and retention timelines are described in the Data Retention & Security summary.',
    ],
  },
  {
    id: 'processors',
    title: '5. Third-party services',
    paragraphs: [
      'The service uses Supabase for authentication, PostgreSQL storage and private file storage; Vercel for application hosting; Brevo for transactional email; Sentry for error monitoring; and UptimeRobot for public uptime checks. Error reporting is configured to disable automatic collection of user identity, cookies, headers and request bodies.',
      'These providers may process data on our behalf as described in the Privacy Policy. We will update this section before adding a new processor that handles customer data.',
    ],
  },
  {
    id: 'fees',
    title: '6. Free beta, fees and cancellation',
    paragraphs: [
      'Nexestate is free to use during the beta and does not collect subscription payments, billing details or payment card information. No refund or cancellation fee applies during the beta because no charges are made.',
      'If we introduce paid plans after the beta, the applicable plan, price, billing cycle, renewal, cancellation and refund terms will be published in the product and agreed with you before any charge is made. Cancellation steps during the beta are described in the Refund & Cancellation Policy.',
    ],
  },
  {
    id: 'changes',
    title: '7. Availability, changes and beta termination',
    paragraphs: [
      'The service is provided as-is during the free beta; no specific uptime or repair-time commitment is made. Features, usage limits and integrations may change or be discontinued as the product develops, and we may suspend or end beta access for misuse, security risk or operational reasons.',
      'We may update these terms as the product develops. For material changes we will give at least 14 days’ notice by email to the address on your account or by an in-product notice, and changes take effect on the stated effective date. If you do not agree to an update, you should stop using the service, export your records and delete your workspace.',
    ],
  },
  {
    id: 'law',
    title: '8. Governing law and grievance contact',
    paragraphs: [
      `These terms are governed by the laws of ${LEGAL.jurisdiction}. For questions, grievances or notices, contact ${LEGAL.grievanceOfficer} at ${LEGAL.grievanceEmail}, ${LEGAL.entityName}, ${LEGAL.registeredAddress}.`,
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      summary={`These terms explain the rules for using the Nexestate free beta, operated by ${LEGAL.entityName}.`}
      sections={sections}
    />
  );
}
