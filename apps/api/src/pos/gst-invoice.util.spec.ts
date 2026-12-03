import { describe, expect, it } from 'vitest';
import type { SalesOrderItem } from '../common/types.js';
import {
  amountInWords,
  buildGstTaxSummary,
  indianFinancialYear,
} from './gst-invoice.util.js';

function item(overrides: Partial<SalesOrderItem> = {}): SalesOrderItem {
  return {
    id: 'item-1',
    salesOrderId: 'ord-1',
    productName: 'Test item',
    unitPricePaise: 10000,
    quantity: 1,
    totalPaise: 10000,
    taxPaise: 0,
    gstRateBps: 0,
    taxInclusive: true,
    hsnSacCode: null,
    ...overrides,
  };
}

describe('GST tax invoice utilities', () => {
  it('uses Indian financial years spanning April to March', () => {
    expect(indianFinancialYear(new Date('2026-04-01T00:00:00Z'))).toBe(
      '2026-27',
    );
    expect(indianFinancialYear(new Date('2027-03-31T12:00:00Z'))).toBe(
      '2026-27',
    );
    expect(indianFinancialYear(new Date('2027-04-01T00:00:00Z'))).toBe(
      '2027-28',
    );
  });

  it('groups HSN/rate slabs and splits intra-state tax into CGST and SGST', () => {
    const summary = buildGstTaxSummary(
      [
        item({
          hsnSacCode: '21069099',
          gstRateBps: 500,
          totalPaise: 10500,
          taxPaise: 500,
          taxInclusive: true,
        }),
        item({
          id: 'item-2',
          hsnSacCode: '21069099',
          gstRateBps: 500,
          totalPaise: 21000,
          taxPaise: 1000,
          taxInclusive: true,
        }),
        item({
          id: 'item-3',
          hsnSacCode: '996331',
          gstRateBps: 1200,
          totalPaise: 10000,
          taxPaise: 1200,
          taxInclusive: false,
        }),
      ],
      0,
    );

    expect(summary).toHaveLength(2);
    expect(summary[0]).toMatchObject({
      hsnSacCode: '21069099',
      gstRateBps: 500,
      taxableValueRupees: '300.00',
      cgstRupees: '7.50',
      sgstRupees: '7.50',
      igstRupees: '0.00',
      totalTaxRupees: '15.00',
    });
    expect(summary[1]).toMatchObject({
      hsnSacCode: '996331',
      taxableValueRupees: '100.00',
      cgstRupees: '6.00',
      sgstRupees: '6.00',
      igstRupees: '0.00',
    });
  });

  it('allocates a discount across slabs and keeps the final slab exact', () => {
    const summary = buildGstTaxSummary(
      [
        item({
          hsnSacCode: 'A',
          gstRateBps: 500,
          totalPaise: 10000,
          taxPaise: 476,
        }),
        item({
          id: 'item-2',
          hsnSacCode: 'B',
          gstRateBps: 1200,
          totalPaise: 10000,
          taxPaise: 1071,
        }),
      ],
      333,
    );
    expect(summary[0].taxableValueRupees).toBe('93.52');
    expect(summary[1].taxableValueRupees).toBe('87.68');
  });

  it('puts all tax under IGST for an inter-state supply', () => {
    const [line] = buildGstTaxSummary(
      [
        item({
          hsnSacCode: 'A',
          gstRateBps: 1200,
          totalPaise: 11200,
          taxPaise: 1200,
        }),
      ],
      0,
      true,
    );
    expect(line).toMatchObject({
      cgstRupees: '0.00',
      sgstRupees: '0.00',
      igstRupees: '12.00',
      totalTaxRupees: '12.00',
    });
  });

  it('includes a cashier tax adjustment as its own reconciling line', () => {
    const summary = buildGstTaxSummary(
      [
        item({
          hsnSacCode: 'A',
          gstRateBps: 500,
          totalPaise: 10500,
          taxPaise: 500,
        }),
      ],
      0,
      false,
      100,
    );
    expect(summary).toHaveLength(2);
    expect(summary[1]).toMatchObject({
      hsnSacCode: 'MANUAL',
      cgstRupees: '0.50',
      sgstRupees: '0.50',
      totalTaxRupees: '1.00',
    });
  });

  it('renders amounts in words using Indian lakh/crore grouping', () => {
    expect(amountInWords(21_500)).toBe('Two Hundred Fifteen Rupees Only');
    expect(amountInWords(100_000_000)).toBe('Ten Lakh Rupees Only');
    expect(amountInWords(1_50)).toBe('One Rupee and Fifty Paise Only');
  });
});
