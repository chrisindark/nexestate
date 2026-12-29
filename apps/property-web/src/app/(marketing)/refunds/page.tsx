import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Refund & Cancellation Policy — Nexestate' },
  description: 'Refund and cancellation policy for the Nexestate free beta.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'current-status',
    title: '1. Current status: free beta',
    paragraphs: [
      'Nexestate does not currently collect subscription payments. The service is offered as a free beta, no paid plans are active, and we do not store payment card or bank details.',
      'Because no charges are made during the beta, no refund is due and no cancellation fee applies. If paid plans are introduced later, this policy will be updated before any charge is made.',
    ],
  },
  {
    id: 'paid-plans',
    title: '2. Paid plans when introduced',
    paragraphs: [
      'If we introduce paid plans, the applicable plan, price, billing cycle, renewal terms, cancellation procedure and refund conditions will be shown in the product before you agree to be charged.',
      'Any paid-plan terms, including the applicable refund window, will be published on this page and in the product before billing starts. Nothing in this free-beta policy creates a right to a refund for a paid plan that has not yet launched.',
    ],
  },
  {
    id: 'cancellation',
    title: '3. Ending use during the beta',
    paragraphs: [
      'You can stop using Nexestate at any time during the beta. A primary workspace owner can also export workspace data and permanently delete the workspace from the settings area; permanent deletion removes workspace data and private files from the active database and storage after the required confirmations.',
      'If you do not have access to the workspace settings or need help closing your account, contact us at the address below. You remain responsible for exporting records you need before access ends. Data retention after deletion is described in the Data Retention & Security summary.',
    ],
  },
  {
    id: 'exceptions',
    title: '4. Future billing disputes',
    paragraphs: [
      'The free beta does not collect payments, so billing disputes and chargebacks do not arise during the beta. For any future paid plan, duplicate charges, suspected fraud and payment disputes will be reviewed case by case, and you should contact us before opening a chargeback where possible.',
    ],
  },
  {
    id: 'contact',
    title: '5. Contact',
    paragraphs: [
      `Questions about this policy or a future billing matter can be sent to ${LEGAL.grievanceEmail}, ${LEGAL.grievanceOfficer}, ${LEGAL.entityName}, ${LEGAL.registeredAddress}.`,
    ],
  },
];

export default function RefundsPage() {
  return (
    <LegalPage
      title="Refund & Cancellation Policy"
      summary={`This policy explains billing, refunds and cancellation for ${LEGAL.entityName} during the free beta.`}
      sections={sections}
    />
  );
}
