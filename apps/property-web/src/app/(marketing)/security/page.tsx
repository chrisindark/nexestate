import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Data Retention & Security — Nexestate' },
  description: 'Summary of Nexestate data retention and security practices.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'scope',
    title: '1. Scope',
    paragraphs: [
      `This summary describes the safeguards and retention practices for ${LEGAL.entityName}'s Nexestate service during the free beta. It is not a security certification, and practices will evolve as the product develops.`,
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
      'The current release is designed for one owner per workspace; staff roles and per-domain permissions are added only when that access model is introduced.',
    ],
  },
  {
    id: 'monitoring',
    title: '4. Monitoring and error reporting',
    paragraphs: [
      'Server logs carry correlation identifiers so a request can be traced across the API and web app. Query strings in logged paths are redacted for sensitive keys.',
      'Sentry error monitoring is enabled in production. Error events are scrubbed before sending: automatic collection of user identity, cookies, headers, request bodies and query parameters is disabled, and secret or financial field names are removed. No session replay is enabled. UptimeRobot only checks public app and health endpoints and does not receive workspace data.',
    ],
  },
  {
    id: 'retention',
    title: '5. Retention schedule',
    paragraphs: [
      'We apply the following retention periods by data category:',
    ],
    bullets: [
      'Account and membership records: kept while your account and workspace are active. When a primary owner permanently deletes a workspace, workspace records are removed from the active database and private storage; the Auth account is deleted if requested and no other workspace remains. Residual copies in backups expire within 30 days.',
      'Property, tenancy, finance, point-of-sale and document-vault records: kept while the workspace is active and deleted on workspace purge or a verified deletion request, including private storage files. Residual copies in backups expire within 30 days.',
      'Audit logs: retained for 30 days by default on free workspaces; workspace owners may configure a shorter period (minimum 7 days). Internal or billing-exempt workspaces may retain audit logs for up to 365 days. System-level audit events are kept up to 90 days.',
      'Request and server logs: kept only for the short operational log-retention window of our hosting provider (Vercel) for security and troubleshooting; we do not maintain a separate long-term request-log archive.',
      'Error monitoring events: retained within Sentry’s 30-day free-plan lookback and then aged out automatically.',
      'Backups: database dumps and Auth exports run every 6 hours locally while the backup host is awake, plus nightly encrypted off-site copies at 03:00 Asia/Kolkata. Local and off-site copies are retained for 30 days, and restore drills are run at least quarterly and after schema changes.',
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
      `For security questions or to report a vulnerability, contact ${LEGAL.supportEmail} or ${LEGAL.grievanceOfficer} at ${LEGAL.grievanceEmail}, ${LEGAL.entityName}, ${LEGAL.registeredAddress}. You can also use GitHub Private Vulnerability Reporting on the repository’s Security tab; please do not include secrets or personal data in a public issue. We aim to acknowledge security reports within 72 hours.`,
    ],
  },
];

export default function SecurityPage() {
  return (
    <LegalPage
      title="Data Retention & Security"
      summary={`This summary explains how ${LEGAL.entityName} protects and retains Nexestate data.`}
      sections={sections}
    />
  );
}
