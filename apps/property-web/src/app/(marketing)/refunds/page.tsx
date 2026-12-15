import type { Metadata } from 'next';
import React from 'react';
import { LegalPage, type LegalSection } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: { absolute: 'Refund & Cancellation Policy — Nexestate' },
  description: 'Draft refund and cancellation policy for Nexestate subscriptions.',
};

const sections: readonly LegalSection[] = [
  {
    id: 'current-status',
    title: '1. Current status',
    paragraphs: [
      'Nexestate does not currently collect subscription payments. This draft exists so the policy is ready before paid plans launch; it must not be treated as a promise of a refund or cancellation right until the placeholders are completed and the policy is reviewed.',
    ],
  },
  {
    id: 'paid-plans',
    title: '2. Paid plans when introduced',
    paragraphs: [
      `The plan, price, billing cycle, renewal terms and refund conditions will be shown in the product before any charge is made. The applicable refund window is: ${LEGAL.refundWindow}.`,
      `Payments, when enabled, will be handled by ${LEGAL.paymentProvider}. Nexestate does not store full card details.`,
    ],
  },
  {
    id: 'cancellation',
    title: '3. Cancellation',
    paragraphs: [
      'Cancellation mechanics, whether access continues until the end of a billing period, and any read-only export period: [TODO: define cancellation flow and effect on data access].',
      'You remain responsible for exporting records you need before access ends. Data retention after cancellation is described in the Data Retention & Security summary.',
    ],
  },
  {
    id: 'exceptions',
    title: '4. Duplicates, fraud and chargebacks',
    paragraphs: [
      `Duplicate charges, suspected fraud and payment disputes will be reviewed case by case. Contact us before opening a chargeback where possible so we can resolve the issue directly: ${LEGAL.supportEmail}.`,
    ],
  },
  {
    id: 'contact',
    title: '5. Contact',
    paragraphs: [
      `Refund and cancellation requests can be sent to ${LEGAL.grievanceEmail}, ${LEGAL.grievanceOfficer}, ${LEGAL.entityName}, ${LEGAL.registeredAddress}.`,
    ],
  },
];

export default function RefundsPage() {
  return (
    <LegalPage
      title="Refund & Cancellation Policy"
      summary={`Draft policy for ${LEGAL.entityName} subscriptions, published ahead of paid plans.`}
      sections={sections}
    />
  );
}
