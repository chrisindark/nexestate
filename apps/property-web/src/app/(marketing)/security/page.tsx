import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Data Retention & Security — Nexestate' },
  description: 'Draft summary of Nexestate data retention and security practices.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'scope',
    title: '1. Scope',
    paragraphs: [
      `This draft summary describes the safeguards and retention practices for ${LEGAL.entityName}'s Nexestate service. It is not a certification and must be reviewed before publication.`,
    ],
  },
  {
    id: 'isolation',
    title: '2. Workspace isolation',
    paragraphs: [
      'Every protected request is authorized against a server-resolved organization membership. Database queries run through a service that sets the tenant context inside a transaction, using a non-superuser application role. Row-level security policies are applied as defence in depth where compatible with the connection pooler.',
      'Client-supplied organization identifiers are never treated as proof of access, and cross-organization access attempts are tested.',
    ],
  },
  {
    id: 'access',
    title: '3. Authentication and access control',
    paragraphs: [
      'Sign-in uses Supabase Auth. Optional TOTP two-factor authentication with backup codes is available. API requests are rate limited, and platform-administrator impersonation is time-bounded and audited.',
      'The first release is owner-only; staff roles and per-domain permissions will be added only when that access model is introduced.',
    ],
  },
  {
    id: 'monitoring',
    title: '4. Monitoring and error reporting',
    paragraphs: [
      'Server logs carry correlation identifiers so a request can be traced across the API and web app. Query strings in logged paths are redacted for sensitive keys.',
      'When Sentry is configured, error events are scrubbed before sending: automatic collection of user identity, cookies, headers, request bodies and query parameters is disabled, and secret or financial field names are removed. No session replay is enabled.',
    ],
  },
  {
    id: 'retention',
    title: '5. Retention schedule',
    paragraphs: [
      `Retention periods by data category: ${LEGAL.retentionPeriods}.`,
    ],
    bullets: [
      'Account and membership records: [TODO: period after account closure].',
      'Property, tenancy and finance records: [TODO: period, including statutory requirements].',
      'Request and audit logs: [TODO: period].',
      'Error monitoring events: [TODO: Sentry retention setting].',
      'Backups: [TODO: schedule and restore-test cadence].',
    ],
  },
  {
    id: 'responsibilities',
    title: '6. Your responsibilities',
    paragraphs: [
      'Use strong, unique credentials, enable two-factor authentication where available, protect exported data, and notify us promptly of suspected unauthorized access.',
    ],
  },
  {
    id: 'contact',
    title: '7. Contact',
    paragraphs: [
      `For security questions or to report a vulnerability, contact ${LEGAL.supportEmail} or ${LEGAL.grievanceOfficer} at ${LEGAL.grievanceEmail}, ${LEGAL.entityName}, ${LEGAL.registeredAddress}.`,
    ],
  },
];

export default function SecurityPage() {
  return (
    <LegalPage
      title="Data Retention & Security"
      summary={`Draft summary of how ${LEGAL.entityName} protects and retains Nexestate data.`}
      sections={sections}
    />
  );
}
