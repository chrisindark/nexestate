import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Business, PosShift, PrintableReceipt } from '@nexestate/types';
import {
  buildDrawerKickBytes,
  buildEscPosReceiptBytes,
  ESC_POS_DRAWER_KICK_BYTES,
  isValidBridgeUrl,
  PosToolbar,
  PrintableReceiptModal,
} from '@nexestate/pos-ui';

const SAMPLE_RECEIPT: PrintableReceipt = {
  orderId: 'ord-1',
  shopName: 'Kaveri Mart',
  businessType: 'retail_fmcg',
  spaceIdentifier: 'Shop',
  orderNumber: 'INV-20261216-0001',
  invoiceNumber: 'KA/26-27/0001',
  createdAtFormatted: '16 Dec 2026, 4:30 pm',
  items: [
    {
      productName: 'Basmati Rice 5kg',
      quantity: 1,
      unitPriceRupees: '550.00',
      totalRupees: '550.00',
    },
  ],
  subtotalRupees: '550.00',
  taxRupees: '27.50',
  discountRupees: '0.00',
  totalRupees: '550.00',
  paymentMethod: 'CASH',
  cashTenderedRupees: '600.00',
  changeReturnedRupees: '50.00',
  isTaxInvoice: true,
  sellerGstin: '29AABCU9603R1ZM',
  sellerAddress: 'MG Road, Bengaluru',
  placeOfSupply: 'Karnataka',
  cgstRupees: '13.75',
  sgstRupees: '13.75',
  igstRupees: '0.00',
  taxSummary: [],
  amountInWords: 'Five Hundred Fifty Rupees Only',
  printCount: 2,
  isDuplicate: true,
};

describe('Slice 2E ESC/POS printer seam, DUPLICATE receipts, and persisted shifts UI', () => {
  it('encodes ESC/POS drawer kick and DUPLICATE thermal bytes cleanly', () => {
    const kick = buildDrawerKickBytes();
    expect(Array.from(kick)).toEqual([0x1b, 0x70, 0x00, 0x19, 0xfa]);

    const firstPrintBytes = buildEscPosReceiptBytes(
      { ...SAMPLE_RECEIPT, printCount: 1, isDuplicate: false },
      { paperWidthMm: 80, printCount: 1, isDuplicate: false, kickDrawer: false },
    );
    const firstText = new TextDecoder().decode(firstPrintBytes);
    expect(firstText).toContain('KAVERI MART');
    expect(firstText).toContain('Basmati Rice 5kg');
    expect(firstText).not.toContain('DUPLICATE COPY');

    const reprintBytes = buildEscPosReceiptBytes(SAMPLE_RECEIPT, {
      paperWidthMm: 80,
      printCount: 2,
      isDuplicate: true,
      kickDrawer: true,
    });
    const reprintText = new TextDecoder().decode(reprintBytes);
    expect(reprintText).toContain('*** DUPLICATE COPY #2 ***');
    expect(
      Array.from(reprintBytes.slice(-ESC_POS_DRAWER_KICK_BYTES.length)),
    ).toEqual(Array.from(ESC_POS_DRAWER_KICK_BYTES));
  });

  it('renders DUPLICATE watermark in PrintableReceiptModal and Shift status in PosToolbar', () => {
    const modalHtml = renderToStaticMarkup(
      <PrintableReceiptModal
        receipt={SAMPLE_RECEIPT}
        businessId="biz-1"
        onClose={vi.fn()}
      />,
    );
    expect(modalHtml).toContain('DUPLICATE');
    expect(modalHtml).toContain('Copy #2');

    const businesses: Business[] = [
      {
        id: 'biz-1',
        organizationId: 'org-1',
        name: 'Kaveri Mart',
        businessType: 'retail_fmcg',
        status: 'active',
        assignedSpaces: [],
      },
    ];
    const activeShift: PosShift = {
      id: 'shf-1',
      businessId: 'biz-1',
      organizationId: 'org-1',
      shiftNumber: 'SH-20261216-001',
      terminalLabel: 'DEFAULT',
      openingFloatPaise: 100000,
      expectedCashPaise: 410000,
      cashSalesPaise: 310000,
      upiSalesPaise: 0,
      cardSalesPaise: 0,
      creditSalesPaise: 0,
      cashCollectionsPaise: 0,
      cashRefundsPaise: 0,
      cashExpensesPaise: 0,
      cashVendorPaymentsPaise: 0,
      status: 'OPEN',
      openedAt: '2026-12-16T04:00:00.000Z',
    };

    const openHtml = renderToStaticMarkup(
      <PosToolbar
        businesses={businesses}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        activeShift={activeShift}
        onOpenShift={vi.fn()}
      />,
    );
    expect(openHtml).toContain('Shift Open');
    expect(openHtml).toContain('4,100.00');

    const closedHtml = renderToStaticMarkup(
      <PosToolbar
        businesses={businesses}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        activeShift={null}
        onOpenShift={vi.fn()}
      />,
    );
    expect(closedHtml).toContain('Open Shift');
  });

  it('prints GST breakup and HSN summary in invoice view, aggregate tax in receipt view', () => {
    const receipt: PrintableReceipt = {
      ...SAMPLE_RECEIPT,
      printCount: 1,
      isDuplicate: false,
      taxSummary: [
        {
          hsnSacCode: '1006',
          gstRateBps: 500,
          taxableValueRupees: '523.81',
          cgstRupees: '13.10',
          sgstRupees: '13.10',
          igstRupees: '0.00',
          totalTaxRupees: '26.20',
        },
      ],
    };
    const invoiceText = new TextDecoder().decode(
      buildEscPosReceiptBytes(receipt, { paperWidthMm: 80, view: 'invoice' }),
    );
    expect(invoiceText).toContain('Place of supply: Karnataka');
    expect(invoiceText).toContain('CGST');
    expect(invoiceText).toContain('SGST');
    expect(invoiceText).toContain('HSN-wise tax summary');
    expect(invoiceText).toContain('1006');
    expect(invoiceText).toContain('Five Hundred Fifty Rupees Only');

    const receiptText = new TextDecoder().decode(
      buildEscPosReceiptBytes(receipt, { paperWidthMm: 80, view: 'receipt' }),
    );
    expect(receiptText).toContain('Tax / GST');
    expect(receiptText).not.toContain('HSN-wise tax summary');
    expect(receiptText).not.toContain('Place of supply');
  });

  it('wraps instead of clipping long invoice numbers on 58mm paper', () => {
    const text = new TextDecoder().decode(
      buildEscPosReceiptBytes(
        {
          ...SAMPLE_RECEIPT,
          invoiceNumber: 'KA/2026-27/00012345',
          printCount: 1,
          isDuplicate: false,
        },
        { paperWidthMm: 58 },
      ),
    );
    expect(text).toContain('KA/2026-27/00012345');
  });

  it('only accepts loopback bridge URLs without credentials', () => {
    expect(isValidBridgeUrl('http://127.0.0.1:9100/print')).toBe(true);
    expect(isValidBridgeUrl('http://localhost:9100/print')).toBe(true);
    expect(isValidBridgeUrl('https://printer.example.com/print')).toBe(false);
    expect(isValidBridgeUrl('http://192.168.1.50:9100/print')).toBe(false);
    expect(isValidBridgeUrl('http://user:pass@127.0.0.1:9100/print')).toBe(
      false,
    );
    expect(isValidBridgeUrl('not a url')).toBe(false);
  });
});
