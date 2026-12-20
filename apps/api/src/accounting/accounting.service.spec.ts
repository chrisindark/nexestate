import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import { AccountingService } from './accounting.service.js';

const ownerUser: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Workspace Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setupMockAccounting(
  posRowsOverride?: Array<Record<string, unknown>>,
  posReturnRowsOverride?: Array<Record<string, unknown>>,
) {
  const client = {
    query: vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('FROM public.organizations')) {
        return {
          rows: [
            {
              organizationId: 'org-1',
              organizationName: 'Acme Properties & Retail',
              taxRegistrationNumber: '29AABCU9603R1ZM',
              taxLegalName: 'Acme Holdings Pvt Ltd',
              taxAddress: '100 Main St',
              taxStateName: 'Karnataka',
            },
          ],
        };
      }
      if (sql.includes('FROM public.sales_orders so')) {
        return {
          rows: posRowsOverride ?? [
            {
              orderId: 'ord-1',
              orderNumber: 'ORD-001',
              invoiceNumber: 'INV-2026-0001',
              orderDate: '2026-12-10',
              businessId: 'biz-1',
              businessName: 'Main Store',
              sellerGstin: '29AABCU9603R1ZM',
              sellerState: 'Karnataka',
              customerName: 'B2B Buyer Co',
              customerGstin: '27AAACB1234C1Z5',
              hsnSacCode: '2106',
              gstRateBps: 1800,
              taxInclusive: true,
              lineTotalPaise: 118_000,
              taxPaise: 18_000,
              orderDiscountPaise: 0,
              orderTotalPaise: 118_000,
            },
          ],
        };
      }
      if (sql.includes('FROM public.sales_returns sr')) {
        return { rows: posReturnRowsOverride ?? [] };
      }
      if (sql.includes('FROM public.rent_charges rc')) {
        return {
          rows: [
            {
              id: 'chg-1',
              chargeNumber: 'CHG-202612-0001',
              chargeType: 'rent',
              periodStart: '2026-12-01',
              dueDate: '2026-12-05',
              leaseNumber: 'LSE-001',
              tenantName: 'Retail Corp',
              tenantTaxId: '29AAACB5678D1Z2',
              tenantTaxState: 'Karnataka',
              sacCode: '997212',
              gstRateBps: 1800,
              taxablePaise: 5_000_000,
              cgstPaise: 450_000,
              sgstPaise: 450_000,
              igstPaise: 0,
              taxPaise: 900_000,
              netAmountPaise: 5_900_000,
              tdsRateBps: 1000,
              tdsPaise: 500_000,
              paidAmountPaise: 5_900_000,
              status: 'paid',
            },
          ],
        };
      }
      if (sql.includes('FROM public.rent_payments rp')) {
        return {
          rows: [
            {
              id: 'pay-1',
              receiptNumber: 'RCPT-202612-0001',
              paymentDate: '2026-12-05',
              tenantName: 'Retail Corp',
              tenantTaxId: '29AAACB5678D1Z2',
              leaseNumber: 'LSE-001',
              amountPaise: 5_400_000,
              tdsDeductedPaise: 500_000,
              paymentMethod: 'BANK_TRANSFER',
            },
          ],
        };
      }
      return { rows: [] };
    }),
  };

  const db = {
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };

  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  };

  const service = new AccountingService(
    db as unknown as DatabaseService,
    audit as unknown as AuditService,
  );
  return { service, db, client, audit };
}

describe('AccountingService', () => {
  it('computes unified tax summary across POS inter-state IGST and commercial lease CGST/SGST + TDS', async () => {
    const { service } = setupMockAccounting();

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    expect(summary.taxProfile.taxRegistrationNumber).toBe('29AABCU9603R1ZM');
    expect(summary.totals.invoiceCount).toBe(2);
    expect(summary.totals.b2bCount).toBe(2);
    expect(summary.totals.taxablePaise).toBe(5_100_000);
    expect(summary.totals.cgstPaise).toBe(450_000);
    expect(summary.totals.sgstPaise).toBe(450_000);
    expect(summary.totals.igstPaise).toBe(18_000);
    expect(summary.totals.totalTaxPaise).toBe(918_000);
    expect(summary.totals.expectedTdsPaise).toBe(500_000);
    expect(summary.totals.tdsDeductedPaise).toBe(500_000);
    expect(summary.slabs).toHaveLength(2);
  });

  it('allocates POS order discount pro-rata against gross across slab groups', async () => {
    const baseRow = {
      orderId: 'ord-1',
      orderNumber: 'ORD-001',
      invoiceNumber: 'INV-2026-0001',
      orderDate: '2026-12-10',
      businessId: 'biz-1',
      businessName: 'Main Store',
      sellerGstin: '29AABCU9603R1ZM',
      sellerState: 'Karnataka',
      customerName: 'B2B Buyer Co',
      customerGstin: '27AAACB1234C1Z5',
      taxInclusive: true,
    };
    // Two slab groups on one discounted order: gross must reconcile to the
    // invoice total (118000 - 9999) while taxable/tax stay pre-discount.
    const { service } = setupMockAccounting([
      {
        ...baseRow,
        hsnSacCode: '2106',
        gstRateBps: 1800,
        lineTotalPaise: 59_000,
        taxPaise: 9_000,
        orderDiscountPaise: 9_999,
        orderTotalPaise: 108_001,
      },
      {
        ...baseRow,
        hsnSacCode: '2107',
        gstRateBps: 1800,
        lineTotalPaise: 59_000,
        taxPaise: 9_000,
        orderDiscountPaise: 9_999,
        orderTotalPaise: 108_001,
      },
    ]);

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    // POS gross 108001 (after discount) + rent charge gross 5900000.
    expect(summary.totals.grossPaise).toBe(108_001 + 5_900_000);
    // Taxable/tax unchanged by the discount (POS computes tax pre-discount):
    // POS taxable 50000+50000, rent taxable 5000000.
    expect(summary.totals.taxablePaise).toBe(100_000 + 5_000_000);
    expect(summary.totals.totalTaxPaise).toBe(18_000 + 900_000);
  });

  it('rejects export ranges longer than 366 days', async () => {
    const { service } = setupMockAccounting();
    await expect(
      service.getTaxSummary('org-1', {
        fromDate: '2026-01-01',
        toDate: '2027-06-01',
      }),
    ).rejects.toThrow(/366 days/);
  });

  it('reconciles POS round-off into gross', async () => {
    const { service } = setupMockAccounting([
      {
        orderId: 'ord-1',
        orderNumber: 'ORD-001',
        invoiceNumber: 'INV-2026-0001',
        orderDate: '2026-12-10',
        businessId: 'biz-1',
        businessName: 'Main Store',
        sellerGstin: '29AABCU9603R1ZM',
        sellerState: 'Karnataka',
        customerName: 'B2B Buyer Co',
        customerGstin: '27AAACB1234C1Z5',
        hsnSacCode: '2106',
        gstRateBps: 1800,
        taxInclusive: true,
        lineTotalPaise: 118_000,
        taxPaise: 18_000,
        orderDiscountPaise: 10_000,
        orderTotalPaise: 107_970,
        roundOffPaise: -30,
      },
    ]);

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    // POS gross 118000 - 10000 discount - 30 round-off, plus rent 5900000.
    expect(summary.totals.grossPaise).toBe(107_970 + 5_900_000);
  });

  it('attributes original order discount to POS credit notes', async () => {
    const { service } = setupMockAccounting(undefined, [
      {
        returnId: 'ret-1',
        creditNoteNumber: 'CN-0001',
        originalInvoiceNumber: 'INV-2026-0001',
        returnDate: '2026-12-15',
        businessId: 'biz-1',
        businessName: 'Main Store',
        sellerGstin: '29AABCU9603R1ZM',
        sellerState: 'Karnataka',
        customerName: 'B2B Buyer Co',
        customerGstin: '27AAACB1234C1Z5',
        hsnSacCode: '2106',
        gstRateBps: 1800,
        refundTotalPaise: 59_000,
        taxPaise: 9_000,
        orderDiscountPaise: 11_800,
        orderSubtotalPaise: 100_000,
        orderTaxPaise: 18_000,
      },
    ]);

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    // Credit gross = -(59000 - attributable discount 5900) = -53100;
    // totals = POS sale 118000 + rent 5900000 - 53100.
    expect(summary.totals.grossPaise).toBe(118_000 + 5_900_000 - 53_100);
    expect(summary.totals.creditNoteCount).toBe(1);
    expect(summary.totals.taxablePaise).toBe(100_000 + 5_000_000 - 50_000);
  });

  it('rejects inverted date ranges and builds XLSX/CSV accountant packs with audit trail', async () => {
    const { service, audit } = setupMockAccounting();

    await expect(
      service.getTaxSummary('org-1', {
        fromDate: '2026-12-31',
        toDate: '2026-12-01',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const xlsx = await service.exportAccountantPack(
      'org-1',
      { fromDate: '2026-12-01', toDate: '2026-12-31', format: 'xlsx' },
      ownerUser,
    );
    expect(xlsx.filename).toBe(
      'nexestate-accountant-pack-2026-12-01-to-2026-12-31.xlsx',
    );
    expect(xlsx.contentType).toContain('spreadsheetml');
    // Standard PKZIP header bytes
    expect(xlsx.buffer.subarray(0, 2).toString('utf8')).toBe('PK');

    const csv = await service.exportAccountantPack(
      'org-1',
      { fromDate: '2026-12-01', toDate: '2026-12-31', format: 'csv' },
      ownerUser,
    );
    const csvText = csv.buffer.toString('utf8');
    expect(csvText).toContain('INV-2026-0001');
    expect(csvText).toContain('CHG-202612-0001');
    expect(audit.record).toHaveBeenCalledTimes(2);
  });
});
