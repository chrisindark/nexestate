import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Business, PrintableReceipt } from '@/types';
import {
  PosToolbar,
  PrintableReceiptModal,
  buildSplitPaymentsPayload,
  type SplitLegInput,
} from '@nexestate/pos-ui';

describe('Slice 2D split tenders, round-off, estimate docs & customer Udhaar UI', () => {
  it('renders Customers & Udhaar toolbar trigger cleanly', () => {
    const business: Business = {
      id: 'biz-1',
      organizationId: 'org-1',
      name: 'Indiranagar Kirana',
      businessType: 'retail_fmcg',
      status: 'active',
      assignedSpaces: [],
    };

    const html = renderToStaticMarkup(
      <PosToolbar
        businesses={[business]}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        onOpenCustomers={vi.fn()}
      />,
    );

    expect(html).toContain('Customers &amp; Udhaar');
  });

  it('renders Estimate / Non-Tax Bill, Round-off, Split tenders, and Balance Due on PrintableReceiptModal', () => {
    const receipt: PrintableReceipt = {
      shopName: 'Indiranagar Kirana',
      businessType: 'retail_fmcg',
      spaceIdentifier: 'Shop',
      orderNumber: 'ORD-202',
      invoiceNumber: 'EST-TAB1-2026-27-000001',
      documentType: 'ESTIMATE',
      documentTitle: 'Estimate / Non-Tax Bill',
      terminalPrefix: 'TAB1',
      isTaxInvoice: false,
      status: 'COMPLETED',
      createdAtFormatted: '15 Dec 2026, 05:30 PM',
      customerName: 'Ramesh Traders',
      customerPhone: '9876543210',
      sellerGstin: '29AABCU9603R1ZM',
      sellerAddress: '100 Feet Road, Bengaluru 560038',
      placeOfSupply: 'Karnataka',
      subtotalRupees: '149.55',
      taxRupees: '0.00',
      discountRupees: '0.00',
      roundOffRupees: '0.45',
      totalRupees: '150.00',
      paidRupees: '100.00',
      amountDueRupees: '50.00',
      paymentStatus: 'PARTIALLY_PAID',
      paymentMethod: 'SPLIT',
      payments: [
        { paymentMethod: 'CASH', amountRupees: '50.00', paymentState: 'CAPTURED' },
        { paymentMethod: 'ADVANCE', amountRupees: '50.00', paymentState: 'CAPTURED' },
        { paymentMethod: 'UPI', amountRupees: '50.00', paymentState: 'PENDING' },
      ],
      cgstRupees: '0.00',
      sgstRupees: '0.00',
      igstRupees: '0.00',
      taxSummary: [],
      amountInWords: 'One Hundred Fifty Rupees Only',
      items: [],
    };

    const html = renderToStaticMarkup(
      <PrintableReceiptModal receipt={receipt} onClose={vi.fn()} />,
    );

    expect(html).toContain('Estimate / Non-Tax Bill');
    expect(html).toContain('EST-TAB1-2026-27-000001');
    expect(html).toContain('Ramesh Traders');
    expect(html).toContain('Round-off:');
    expect(html).toContain('Balance due:');
    expect(html).toContain('₹50.00');
    expect(html).toContain('UPI ₹50.00 [PENDING]');
  });
});

describe('buildSplitPaymentsPayload (split tender state logic)', () => {
  const leg = (overrides: Partial<SplitLegInput>): SplitLegInput => ({
    paymentMethod: 'CASH',
    amountRupees: '50.00',
    isPending: false,
    externalReference: '',
    ...overrides,
  });

  it('builds cash (with tendered change) + pending UPI legs summing to the bill', () => {
    const result = buildSplitPaymentsPayload(
      [
        leg({ paymentMethod: 'CASH', amountRupees: '50.00', tenderedRupees: '100.00' }),
        leg({
          paymentMethod: 'UPI',
          amountRupees: '50.00',
          isPending: true,
          externalReference: '  UTR-PENDING-1  ',
        }),
      ],
      10000,
    );

    expect(result).toEqual({
      ok: true,
      payments: [
        { paymentMethod: 'CASH', amountPaise: 5000, tenderedPaise: 10000 },
        {
          paymentMethod: 'UPI',
          amountPaise: 5000,
          paymentState: 'PENDING',
          externalReference: 'UTR-PENDING-1',
        },
      ],
    });
  });

  it('defaults blank cash tendered to the leg amount and CAPTURED for non-pending digital legs', () => {
    const result = buildSplitPaymentsPayload(
      [
        leg({ paymentMethod: 'CASH', amountRupees: '30.00', tenderedRupees: '   ' }),
        leg({ paymentMethod: 'CARD', amountRupees: '20.00' }),
      ],
      5000,
    );

    expect(result).toEqual({
      ok: true,
      payments: [
        { paymentMethod: 'CASH', amountPaise: 3000, tenderedPaise: 3000 },
        { paymentMethod: 'CARD', amountPaise: 2000, paymentState: 'CAPTURED' },
      ],
    });
  });

  it('rejects cash tendered below the cash leg amount', () => {
    const result = buildSplitPaymentsPayload(
      [leg({ paymentMethod: 'CASH', amountRupees: '50.00', tenderedRupees: '40.00' })],
      5000,
    );

    expect(result).toEqual({
      ok: false,
      error: 'Cash tendered must be at least the cash leg amount.',
    });
  });

  it('rejects a non-positive leg amount', () => {
    const result = buildSplitPaymentsPayload(
      [leg({ paymentMethod: 'UPI', amountRupees: '0.00' })],
      0,
    );

    expect(result).toEqual({
      ok: false,
      error: 'Every split tender leg must have a positive amount.',
    });
  });

  it('rejects legs that do not sum to the bill total', () => {
    const result = buildSplitPaymentsPayload(
      [leg({ paymentMethod: 'CASH', amountRupees: '40.00' })],
      5000,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('must match bill total');
    }
  });
});
