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
  options: {
    posRows?: Array<Record<string, unknown>>;
    posReturnRows?: Array<Record<string, unknown>>;
    vendorBills?: Array<Record<string, unknown>>;
    orgOverrides?: Record<string, unknown>;
  } = {},
) {
  const client = {
    query: vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('FROM public.organizations')) {
        return {
          rows: [
            {
              organizationId: 'org-1',
              organizationName: 'Acme Properties & Retail',
              taxRegistrationNumber: '29AABCU9603R1ZJ',
              taxLegalName: 'Acme Holdings Pvt Ltd',
              taxAddress: '100 Main St',
              taxStateName: 'Karnataka',
              ...options.orgOverrides,
            },
          ],
        };
      }
      if (sql.includes('FROM public.sales_orders so')) {
        return {
          rows: options.posRows ?? [
            {
              orderId: 'ord-1',
              orderNumber: 'ORD-001',
              invoiceNumber: 'INV-2026-0001',
              orderDate: '2026-12-10',
              businessId: 'biz-1',
              businessName: 'Main Store',
              sellerGstin: '29AABCU9603R1ZJ',
              sellerState: 'Karnataka',
              customerName: 'B2B Buyer Co',
              customerGstin: '27AAACB1234C1ZF',
              customerState: 'Maharashtra',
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
        return { rows: options.posReturnRows ?? [] };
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
              tenantTaxId: '29AAACB5678D1ZL',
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
              tenantTaxId: '29AAACB5678D1ZL',
              leaseNumber: 'LSE-001',
              amountPaise: 5_400_000,
              tdsDeductedPaise: 500_000,
              paymentMethod: 'BANK_TRANSFER',
            },
          ],
        };
      }
      if (sql.includes('FROM public.vendor_bills')) {
        return { rows: options.vendorBills ?? [] };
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
  it('computes unified tax summary, ITC netting, and completeness checks cleanly', async () => {
    const { service, client } = setupMockAccounting({
      vendorBills: [
        {
          billNumber: 'VB-1',
          billDate: '2026-12-05',
          vendorName: 'Input Supplier',
          vendorGstin: '29AABCU9603R1ZJ',
          supplierStateName: 'Karnataka',
          category: 'SUPPLIES',
          subtotalPaise: 100_000,
          taxPaise: 18_000,
          cgstPaise: 9_000,
          sgstPaise: 9_000,
          igstPaise: 0,
          itcEligible: true,
          totalPaise: 118_000,
          paidPaise: 118_000,
          paymentStatus: 'PAID',
        },
      ],
    });

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    expect(summary.taxProfile.taxRegistrationNumber).toBe('29AABCU9603R1ZJ');
    expect(summary.totals.invoiceCount).toBe(2);
    expect(summary.totals.b2bCount).toBe(2);
    expect(summary.totals.taxablePaise).toBe(5_100_000);
    expect(summary.totals.cgstPaise).toBe(450_000);
    expect(summary.totals.sgstPaise).toBe(450_000);
    expect(summary.totals.igstPaise).toBe(18_000);
    expect(summary.totals.totalTaxPaise).toBe(918_000);
    expect(summary.itcNetting?.inputItc.totalPaise).toBe(18_000);
    expect(summary.itcNetting?.netCashPayable.totalPaise).toBe(900_000);
    expect(summary.completenessWarnings).toEqual([]);

    const financeSql = (
      client.query.mock.calls as Array<[string, ...unknown[]]>
    )
      .map(([sql]) => String(sql))
      .find((sql) => sql.includes('FROM public.finance_transactions ft'));
    expect(financeSql).toContain('ft.counterparty AS');
    expect(financeSql).toContain('ft.transfer_account_id');
    expect(financeSql).not.toContain('counterparty_name');
    expect(financeSql).not.toContain('transfer_to_account_id');
  });

  it('uses POS customerState for B2C inter-state place-of-supply and emits completeness warnings', async () => {
    const { service } = setupMockAccounting({
      orgOverrides: {
        taxRegistrationNumber: '29AABCU9603R1ZM', // invalid mod-36 check digit
      },
      posRows: [
        {
          orderId: 'ord-b2c-inter',
          orderNumber: 'ORD-010',
          invoiceNumber: 'INV-B2CL-01',
          orderDate: '2026-12-10',
          businessId: 'biz-1',
          businessName: 'Main Store',
          sellerGstin: '29AABCU9603R1ZJ',
          sellerState: 'Karnataka',
          customerName: 'Interstate Buyer',
          customerGstin: null,
          customerState: 'Tamil Nadu',
          hsnSacCode: '',
          gstRateBps: 1800,
          taxInclusive: true,
          lineTotalPaise: 11_800_000, // Rs 1,18,000 (> Rs 1,00,000 B2CL threshold)
          taxPaise: 1_800_000,
          orderDiscountPaise: 0,
          orderTotalPaise: 11_800_000,
        },
      ],
    });

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    // Inter-state IGST derived from buyer state name (no GSTIN required)
    expect(summary.totals.igstPaise).toBe(1_800_000);
    const warningCodes = (summary.completenessWarnings ?? []).map(
      (w) => w.code,
    );
    expect(warningCodes).toContain('INVALID_GSTIN_CHECK_DIGIT');
    expect(warningCodes).toContain('MISSING_HSN_SAC');

    const portal = (await service.buildGstr1Summary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      format: 'portal',
    })) as Record<string, unknown>;

    expect(portal.nexestateFormat).toBe('gstr1-portal-draft');
    expect(portal.fp).toBe('122026');
    expect(portal.gt).toBe(177000);
    expect(portal.cur_gt).toBe(177000);
    expect(Array.isArray(portal.b2b)).toBe(true);
    expect((portal.b2b as Array<{ ctin: string }>)[0]?.ctin).toBe(
      '29AAACB5678D1ZL',
    );
    expect((portal.b2cl as Array<{ pos: string }>)[0]?.pos).toBe('33');
    expect((portal.hsn as { data: unknown[] }).data.length).toBeGreaterThan(0);
  });

  it('allocates POS order discount pro-rata against gross across slab groups', async () => {
    const baseRow = {
      orderId: 'ord-1',
      orderNumber: 'ORD-001',
      invoiceNumber: 'INV-2026-0001',
      orderDate: '2026-12-10',
      businessId: 'biz-1',
      businessName: 'Main Store',
      sellerGstin: '29AABCU9603R1ZJ',
      sellerState: 'Karnataka',
      customerName: 'B2B Buyer Co',
      customerGstin: '27AAACB1234C1ZF',
      customerState: 'Maharashtra',
      taxInclusive: true,
    };
    const { service } = setupMockAccounting({
      posRows: [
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
      ],
    });

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    expect(summary.totals.grossPaise).toBe(108_001 + 5_900_000);
    expect(summary.totals.taxablePaise).toBe(100_000 + 5_000_000);
    expect(summary.totals.totalTaxPaise).toBe(18_000 + 900_000);
  });

  it('rejects in-memory export ranges longer than 366 days', async () => {
    const { service } = setupMockAccounting();
    await expect(
      service.getTaxSummary('org-1', {
        fromDate: '2026-01-01',
        toDate: '2027-06-01',
      }),
    ).rejects.toThrow(/366 days/);
  });

  it('streams multi-year ranges month-by-month as CSV and NDJSON with audit logging', async () => {
    const { service, db, audit } = setupMockAccounting({ posRows: [] });

    const { stream, contentType } = service.streamAccountingExport(
      'org-1',
      { fromDate: '2025-01-01', toDate: '2026-02-28', format: 'ndjson' },
      ownerUser,
    );
    expect(contentType).toContain('ndjson');

    const chunks: string[] = [];
    for await (const chunk of stream) {
      chunks.push(
        Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk),
      );
    }
    const lines = chunks
      .join('')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const summaryLine = lines.at(-1) as { type: string; chunkCount: number };
    expect(summaryLine.type).toBe('summary');
    expect(summaryLine.chunkCount).toBe(14);
    expect(db.tenantTransaction).toHaveBeenCalledTimes(14);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'accounting.pack_downloaded',
        metadata: expect.objectContaining({
          format: 'ndjson_stream',
          chunkCount: 14,
        }),
      }),
    );
  });

  it('reconciles POS round-off and credit note discount attribution', async () => {
    const { service } = setupMockAccounting({
      posRows: [
        {
          orderId: 'ord-1',
          orderNumber: 'ORD-001',
          invoiceNumber: 'INV-2026-0001',
          orderDate: '2026-12-10',
          businessId: 'biz-1',
          businessName: 'Main Store',
          sellerGstin: '29AABCU9603R1ZJ',
          sellerState: 'Karnataka',
          customerName: 'B2B Buyer Co',
          customerGstin: '27AAACB1234C1ZF',
          customerState: 'Maharashtra',
          hsnSacCode: '2106',
          gstRateBps: 1800,
          taxInclusive: true,
          lineTotalPaise: 118_000,
          taxPaise: 18_000,
          orderDiscountPaise: 10_000,
          orderTotalPaise: 107_970,
          roundOffPaise: -30,
        },
      ],
      posReturnRows: [
        {
          returnId: 'ret-1',
          creditNoteNumber: 'CN-0001',
          originalInvoiceNumber: 'INV-2026-0001',
          returnDate: '2026-12-15',
          businessId: 'biz-1',
          businessName: 'Main Store',
          sellerGstin: '29AABCU9603R1ZJ',
          sellerState: 'Karnataka',
          customerName: 'B2B Buyer Co',
          customerGstin: '27AAACB1234C1ZF',
          customerState: 'Maharashtra',
          hsnSacCode: '2106',
          gstRateBps: 1800,
          refundTotalPaise: 59_000,
          taxPaise: 9_000,
          orderDiscountPaise: 11_800,
          orderSubtotalPaise: 100_000,
          orderTaxPaise: 18_000,
        },
      ],
    });

    const summary = await service.getTaxSummary('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    expect(summary.totals.grossPaise).toBe(107_970 + 5_900_000 - 53_100);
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
