import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { runSequentially } from '../common/async.util.js';
import { getTodayKolkata, toYmdString } from '../common/date.util.js';
import { paiseToRupees } from '../common/money.util.js';
import {
  extractGstinStateCode,
  isInterStateSupply,
  stateCodeFromName,
} from '../common/tax.util.js';
import type {
  AccountingRateSlabRow,
  AccountingTaxSummary,
  AccountingTaxTotals,
  OrganizationTaxProfile,
} from '../common/types.js';
import { buildXlsxBuffer } from '../common/xlsx.util.js';
import { DatabaseService } from '../database/database.service.js';
import { rowsToCsv } from '../exports/export-csv.util.js';
import { AccountingQueryDto } from './dto/accounting-query.dto.js';

interface PosItemAggRow {
  orderId: string;
  orderNumber: string;
  invoiceNumber: string | null;
  orderDate: string;
  businessId: string;
  businessName: string;
  sellerGstin: string | null;
  sellerState: string | null;
  customerName: string | null;
  customerGstin: string | null;
  hsnSacCode: string | null;
  gstRateBps: number;
  taxInclusive: boolean;
  lineTotalPaise: number;
  taxPaise: number;
  orderDiscountPaise: number;
  orderTotalPaise: number;
  roundOffPaise: number;
}

interface PosReturnAggRow {
  returnId: string;
  creditNoteNumber: string;
  originalInvoiceNumber: string | null;
  returnDate: string;
  businessId: string;
  businessName: string;
  sellerGstin: string | null;
  sellerState: string | null;
  customerName: string | null;
  customerGstin: string | null;
  hsnSacCode: string | null;
  gstRateBps: number;
  refundTotalPaise: number;
  taxPaise: number;
  orderDiscountPaise: number;
  orderSubtotalPaise: number;
  orderTaxPaise: number;
}

interface RentChargeTaxRow {
  id: string;
  chargeNumber: string;
  chargeType: string;
  periodStart: string;
  dueDate: string;
  leaseNumber: string;
  tenantName: string;
  tenantTaxId: string | null;
  tenantTaxState: string | null;
  sacCode: string | null;
  gstRateBps: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  netAmountPaise: number;
  tdsRateBps: number;
  tdsPaise: number;
  paidAmountPaise: number;
  status: string;
}

interface RentPaymentTdsRow {
  id: string;
  receiptNumber: string;
  paymentDate: string;
  tenantName: string;
  tenantTaxId: string | null;
  leaseNumber: string | null;
  amountPaise: number;
  tdsDeductedPaise: number;
  paymentMethod: string;
}

interface LodgeChargeTaxRow {
  id: string;
  reservationNumber: string;
  chargeDate: string;
  chargeType: string;
  description: string;
  guestName: string;
  guestTaxId: string | null;
  guestTaxState: string | null;
  sacCode: string | null;
  gstRateBps: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

interface DormChargeTaxRow {
  id: string;
  chargeNumber: string;
  chargeType: string;
  periodStart: string;
  allocationNumber: string;
  residentName: string;
  sacCode: string | null;
  gstRateBps: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  netAmountPaise: number;
  status: string;
}

interface FinanceLedgerExportRow {
  transactionNumber: string;
  transactionDate: string;
  transactionType: string;
  sourceType: string;
  categoryName: string | null;
  accountName: string | null;
  transferAccountName: string | null;
  amountPaise: number;
  paymentMethod: string | null;
  counterpartyName: string | null;
  referenceNumber: string | null;
  propertyName: string | null;
  businessName: string | null;
  leaseNumber: string | null;
  notes: string | null;
}

interface VendorBillExportRow {
  billNumber: string;
  billDate: string;
  vendorName: string;
  vendorGstin: string | null;
  category: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  paidPaise: number;
  paymentStatus: string;
}

interface UnifiedInvoiceRow {
  sourceModule: 'pos' | 'rent' | 'lodge' | 'dormitory';
  supplyCategory: 'b2b' | 'b2c' | 'credit_note';
  date: string;
  documentType: string;
  documentNumber: string;
  partyName: string;
  partyTaxId: string;
  placeOfSupply: string;
  hsnSacCode: string | null;
  gstRateBps: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  grossPaise: number;
  tdsPaise: number;
  status: string;
}

function defaultPeriodRange(): { fromDate: string; toDate: string } {
  const today = getTodayKolkata();
  return {
    fromDate: `${today.slice(0, 7)}-01`,
    toDate: today,
  };
}

/**
 * Split `total` across buckets pro-rata by weight. Rounding remainder goes
 * to the last bucket so shares always sum to `total` (clamped per bucket).
 */
function allocateProRata(total: number, weights: number[]): number[] {
  const weightSum = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (total <= 0 || weightSum <= 0) return weights.map(() => 0);
  const shares: number[] = [];
  let allocated = 0;
  weights.forEach((weight, index) => {
    const isLast = index === weights.length - 1;
    const raw = isLast
      ? total - allocated
      : Math.round((total * Math.max(0, weight)) / weightSum);
    const share = Math.max(0, Math.min(raw, Math.max(0, weight)));
    shares.push(share);
    allocated += share;
  });
  return shares;
}

/** 2-digit GST state code for place-of-supply: GSTIN prefix, else mapped state name, else ''. */
function placeOfSupplyCode(
  taxId: string | null | undefined,
  stateName?: string | null,
  fallbackStateName?: string | null,
): string {
  return (
    extractGstinStateCode(taxId) ??
    stateCodeFromName(stateName) ??
    stateCodeFromName(fallbackStateName) ??
    ''
  );
}

@Injectable()
export class AccountingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private resolveDateRange(query?: AccountingQueryDto): {
    fromDate: string;
    toDate: string;
    businessId?: string;
  } {
    const defaults = defaultPeriodRange();
    const fromDate = query?.fromDate ?? defaults.fromDate;
    const toDate = query?.toDate ?? defaults.toDate;
    if (fromDate > toDate) {
      throw new BadRequestException('fromDate cannot be later than toDate.');
    }
    const fromMs = Date.parse(`${fromDate}T00:00:00Z`);
    const toMs = Date.parse(`${toDate}T00:00:00Z`);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
      throw new BadRequestException(
        'fromDate and toDate must be valid YYYY-MM-DD dates.',
      );
    }
    // One fiscal year per request: packs load the full period into memory.
    if (Math.round((toMs - fromMs) / 86_400_000) > 366) {
      throw new BadRequestException(
        'Accounting exports are limited to 366 days per request. Split larger periods into separate exports.',
      );
    }
    return {
      fromDate,
      toDate,
      businessId: query?.businessId,
    };
  }

  private async collectDataset(orgId: string, query?: AccountingQueryDto) {
    const { fromDate, toDate, businessId } = this.resolveDateRange(query);

    const data = await this.db.tenantTransaction(orgId, async (client) => {
      const orgRes = await client.query<{
        organizationId: string;
        organizationName: string;
        taxRegistrationNumber: string | null;
        taxLegalName: string | null;
        taxAddress: string | null;
        taxStateName: string | null;
      }>(
        `SELECT
          id AS "organizationId",
          name AS "organizationName",
          tax_registration_number AS "taxRegistrationNumber",
          tax_legal_name AS "taxLegalName",
          tax_address AS "taxAddress",
          tax_state_name AS "taxStateName"
         FROM public.organizations
         WHERE id = $1
         LIMIT 1;`,
        [orgId],
      );
      const [
        posRowsRes,
        posReturnRes,
        rentChargeRes,
        rentPaymentRes,
        lodgeChargeRes,
        dormChargeRes,
        financeRes,
        vendorBillRes,
      ] = await runSequentially([
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              so.id AS "orderId",
              so.order_number AS "orderNumber",
              so.invoice_number AS "invoiceNumber",
              TO_CHAR(so.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS "orderDate",
              so.business_id AS "businessId",
              b.name AS "businessName",
              b.gstin AS "sellerGstin",
              b.state_name AS "sellerState",
              c.name AS "customerName",
              c.gstin AS "customerGstin",
              COALESCE(soi.hsn_sac_code, '') AS "hsnSacCode",
              COALESCE(soi.gst_rate_bps, 0)::int AS "gstRateBps",
              COALESCE(soi.tax_inclusive, TRUE) AS "taxInclusive",
              COALESCE(SUM(soi.total_paise), 0)::bigint AS "lineTotalPaise",
              COALESCE(SUM(soi.tax_paise), 0)::bigint AS "taxPaise",
              COALESCE(so.discount_paise, 0)::bigint AS "orderDiscountPaise",
              COALESCE(so.total_paise, 0)::bigint AS "orderTotalPaise",
              COALESCE(so.round_off_paise, 0)::bigint AS "roundOffPaise"
             FROM public.sales_orders so
             JOIN public.businesses b ON b.id = so.business_id
             LEFT JOIN public.pos_customers c ON c.id = so.customer_id
             LEFT JOIN public.sales_order_items soi ON soi.sales_order_id = so.id
             WHERE so.organization_id = $1
               AND so.status = 'COMPLETED'
               AND COALESCE(so.document_type, 'TAX_INVOICE') = 'TAX_INVOICE'
               AND (so.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date
               ${businessId ? 'AND so.business_id = $4' : ''}
             GROUP BY so.id, b.id, c.id, soi.hsn_sac_code, soi.gst_rate_bps, soi.tax_inclusive
             ORDER BY so.created_at ASC, so.id ASC;`,
            businessId
              ? [orgId, fromDate, toDate, businessId]
              : [orgId, fromDate, toDate],
          ),
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              sr.id AS "returnId",
              sr.credit_note_number AS "creditNoteNumber",
              so.invoice_number AS "originalInvoiceNumber",
              TO_CHAR(sr.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS "returnDate",
              sr.business_id AS "businessId",
              b.name AS "businessName",
              b.gstin AS "sellerGstin",
              b.state_name AS "sellerState",
              c.name AS "customerName",
              c.gstin AS "customerGstin",
              COALESCE(soi.hsn_sac_code, '') AS "hsnSacCode",
              COALESCE(soi.gst_rate_bps, 0)::int AS "gstRateBps",
              COALESCE(SUM(sri.refund_total_paise), 0)::bigint AS "refundTotalPaise",
              COALESCE(SUM(sri.tax_paise), 0)::bigint AS "taxPaise",
              COALESCE(so.discount_paise, 0)::bigint AS "orderDiscountPaise",
              COALESCE(so.subtotal_paise, 0)::bigint AS "orderSubtotalPaise",
              COALESCE(so.tax_paise, 0)::bigint AS "orderTaxPaise"
             FROM public.sales_returns sr
             JOIN public.sales_orders so ON so.id = sr.sales_order_id
             JOIN public.businesses b ON b.id = sr.business_id
             LEFT JOIN public.pos_customers c ON c.id = so.customer_id
             LEFT JOIN public.sales_return_items sri ON sri.sales_return_id = sr.id
             LEFT JOIN public.sales_order_items soi ON soi.id = sri.sales_order_item_id
             WHERE sr.organization_id = $1
               AND sr.status = 'COMPLETED'
               AND (sr.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date
               ${businessId ? 'AND sr.business_id = $4' : ''}
             GROUP BY sr.id, so.invoice_number, b.id, c.id, soi.hsn_sac_code, soi.gst_rate_bps
             ORDER BY sr.created_at ASC, sr.id ASC;`,
            businessId
              ? [orgId, fromDate, toDate, businessId]
              : [orgId, fromDate, toDate],
          ),
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              rc.id,
              rc.charge_number AS "chargeNumber",
              rc.charge_type AS "chargeType",
              rc.period_start AS "periodStart",
              rc.due_date AS "dueDate",
              l.lease_number AS "leaseNumber",
              t.name AS "tenantName",
              t.tax_id AS "tenantTaxId",
              t.tax_state_name AS "tenantTaxState",
              rc.sac_code AS "sacCode",
              rc.gst_rate_bps AS "gstRateBps",
              rc.taxable_paise AS "taxablePaise",
              rc.cgst_paise AS "cgstPaise",
              rc.sgst_paise AS "sgstPaise",
              rc.igst_paise AS "igstPaise",
              rc.tax_paise AS "taxPaise",
              rc.net_amount_paise AS "netAmountPaise",
              rc.tds_rate_bps AS "tdsRateBps",
              rc.tds_paise AS "tdsPaise",
              rc.paid_amount_paise AS "paidAmountPaise",
              rc.status
             FROM public.rent_charges rc
             JOIN public.leases l ON l.id = rc.lease_id
             JOIN public.tenants t ON t.id = rc.tenant_id
             WHERE rc.organization_id = $1
               AND rc.status NOT IN ('void', 'waived')
               AND rc.period_start BETWEEN $2::date AND $3::date
               AND $4::boolean = TRUE
             ORDER BY rc.period_start ASC, rc.charge_number ASC;`,
            [orgId, fromDate, toDate, !businessId],
          ),
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              rp.id,
              rp.receipt_number AS "receiptNumber",
              rp.payment_date AS "paymentDate",
              t.name AS "tenantName",
              t.tax_id AS "tenantTaxId",
              l.lease_number AS "leaseNumber",
              rp.amount_paise AS "amountPaise",
              rp.tds_deducted_paise AS "tdsDeductedPaise",
              rp.payment_method AS "paymentMethod"
             FROM public.rent_payments rp
             JOIN public.tenants t ON t.id = rp.tenant_id
             LEFT JOIN public.leases l ON l.id = rp.lease_id
             WHERE rp.organization_id = $1
               AND rp.status = 'posted'
               AND rp.payment_date BETWEEN $2::date AND $3::date
               AND $4::boolean = TRUE
             ORDER BY rp.payment_date ASC, rp.receipt_number ASC;`,
            [orgId, fromDate, toDate, !businessId],
          ),
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              lc.id,
              lr.reservation_number AS "reservationNumber",
              lc.charge_date AS "chargeDate",
              lc.charge_type AS "chargeType",
              lc.description,
              lg.name AS "guestName",
              lg.tax_id AS "guestTaxId",
              lg.tax_state_name AS "guestTaxState",
              lc.sac_code AS "sacCode",
              lc.gst_rate_bps AS "gstRateBps",
              lc.taxable_paise AS "taxablePaise",
              lc.cgst_paise AS "cgstPaise",
              lc.sgst_paise AS "sgstPaise",
              lc.igst_paise AS "igstPaise",
              lc.tax_paise AS "taxPaise",
              lc.total_paise AS "totalPaise"
             FROM public.lodge_charges lc
             JOIN public.lodge_reservations lr ON lr.id = lc.reservation_id
             JOIN public.lodge_guests lg ON lg.id = lc.guest_id
             WHERE lc.organization_id = $1
               AND lc.status = 'posted'
               AND lc.total_paise > 0
               AND lc.charge_date BETWEEN $2::date AND $3::date
               AND $4::boolean = TRUE
             ORDER BY lc.charge_date ASC, lc.created_at ASC;`,
            [orgId, fromDate, toDate, !businessId],
          ),
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              dc.id,
              dc.charge_number AS "chargeNumber",
              dc.charge_type AS "chargeType",
              dc.period_start AS "periodStart",
              da.allocation_number AS "allocationNumber",
              dr.name AS "residentName",
              dc.sac_code AS "sacCode",
              dc.gst_rate_bps AS "gstRateBps",
              dc.taxable_paise AS "taxablePaise",
              dc.cgst_paise AS "cgstPaise",
              dc.sgst_paise AS "sgstPaise",
              dc.igst_paise AS "igstPaise",
              dc.tax_paise AS "taxPaise",
              dc.net_amount_paise AS "netAmountPaise",
              dc.status
             FROM public.dorm_fee_charges dc
             JOIN public.dorm_allocations da ON da.id = dc.allocation_id
             JOIN public.dorm_residents dr ON dr.id = dc.resident_id
             WHERE dc.organization_id = $1
               AND dc.status NOT IN ('void', 'waived')
               AND dc.net_amount_paise > 0
               AND dc.period_start BETWEEN $2::date AND $3::date
               AND $4::boolean = TRUE
             ORDER BY dc.period_start ASC, dc.charge_number ASC;`,
            [orgId, fromDate, toDate, !businessId],
          ),
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              ft.transaction_number AS "transactionNumber",
              ft.transaction_date AS "transactionDate",
              ft.transaction_type AS "transactionType",
              ft.source_type AS "sourceType",
              fc.name AS "categoryName",
              fa.name AS "accountName",
              ta.name AS "transferAccountName",
              ft.amount_paise AS "amountPaise",
              ft.payment_method AS "paymentMethod",
              ft.counterparty_name AS "counterpartyName",
              ft.reference_number AS "referenceNumber",
              p.name AS "propertyName",
              b.name AS "businessName",
              l.lease_number AS "leaseNumber",
              ft.notes
             FROM public.finance_transactions ft
             LEFT JOIN public.finance_categories fc ON fc.id = ft.category_id
             LEFT JOIN public.finance_accounts fa ON fa.id = ft.account_id
             LEFT JOIN public.finance_accounts ta ON ta.id = ft.transfer_to_account_id
             LEFT JOIN public.properties p ON p.id = ft.property_id
             LEFT JOIN public.businesses b ON b.id = ft.business_id
             LEFT JOIN public.leases l ON l.id = ft.lease_id
             WHERE ft.organization_id = $1
               AND ft.status = 'posted'
               AND ft.transaction_date BETWEEN $2::date AND $3::date
               ${businessId ? 'AND ft.business_id = $4' : ''}
             ORDER BY ft.transaction_date ASC, ft.created_at ASC;`,
            businessId
              ? [orgId, fromDate, toDate, businessId]
              : [orgId, fromDate, toDate],
          ),
        () =>
          client.query<Record<string, unknown>>(
            `SELECT
              bill_number AS "billNumber",
              bill_date AS "billDate",
              vendor_name AS "vendorName",
              vendor_gstin AS "vendorGstin",
              category,
              subtotal_paise AS "subtotalPaise",
              tax_paise AS "taxPaise",
              total_paise AS "totalPaise",
              paid_paise AS "paidPaise",
              payment_status AS "paymentStatus"
             FROM public.vendor_bills
             WHERE organization_id = $1
               AND payment_status != 'VOIDED'
               AND bill_date BETWEEN $2::date AND $3::date
               ${businessId ? 'AND business_id = $4' : ''}
             ORDER BY bill_date ASC, created_at ASC;`,
            businessId
              ? [orgId, fromDate, toDate, businessId]
              : [orgId, fromDate, toDate],
          ),
      ]);

      const orgRow = orgRes.rows[0];
      const taxProfile: OrganizationTaxProfile = {
        organizationId: orgRow?.organizationId ?? orgId,
        organizationName: orgRow?.organizationName ?? 'Workspace',
        taxRegistrationNumber: orgRow?.taxRegistrationNumber ?? null,
        taxLegalName: orgRow?.taxLegalName ?? null,
        taxAddress: orgRow?.taxAddress ?? null,
        taxStateName: orgRow?.taxStateName ?? null,
      };

      const posRows: PosItemAggRow[] = posRowsRes.rows.map((r) => ({
        orderId: String(r.orderId),
        orderNumber: String(r.orderNumber),
        invoiceNumber: (r.invoiceNumber as string | null) ?? null,
        orderDate: (r.orderDate as string | null) ?? '',
        businessId: String(r.businessId),
        businessName: String(r.businessName),
        sellerGstin: (r.sellerGstin as string | null) ?? null,
        sellerState: (r.sellerState as string | null) ?? null,
        customerName: (r.customerName as string | null) ?? null,
        customerGstin: (r.customerGstin as string | null) ?? null,
        hsnSacCode: (r.hsnSacCode as string) || null,
        gstRateBps: Number(r.gstRateBps ?? 0),
        taxInclusive: Boolean(r.taxInclusive ?? true),
        lineTotalPaise: Number(r.lineTotalPaise ?? 0),
        taxPaise: Number(r.taxPaise ?? 0),
        orderDiscountPaise: Number(r.orderDiscountPaise ?? 0),
        orderTotalPaise: Number(r.orderTotalPaise ?? 0),
        roundOffPaise: Number(r.roundOffPaise ?? 0),
      }));

      const posReturnRows: PosReturnAggRow[] = posReturnRes.rows.map((r) => ({
        returnId: String(r.returnId),
        creditNoteNumber: String(r.creditNoteNumber),
        originalInvoiceNumber:
          (r.originalInvoiceNumber as string | null) ?? null,
        returnDate: (r.returnDate as string | null) ?? '',
        businessId: String(r.businessId),
        businessName: String(r.businessName),
        sellerGstin: (r.sellerGstin as string | null) ?? null,
        sellerState: (r.sellerState as string | null) ?? null,
        customerName: (r.customerName as string | null) ?? null,
        customerGstin: (r.customerGstin as string | null) ?? null,
        hsnSacCode: (r.hsnSacCode as string) || null,
        gstRateBps: Number(r.gstRateBps ?? 0),
        refundTotalPaise: Number(r.refundTotalPaise ?? 0),
        taxPaise: Number(r.taxPaise ?? 0),
        orderDiscountPaise: Number(r.orderDiscountPaise ?? 0),
        orderSubtotalPaise: Number(r.orderSubtotalPaise ?? 0),
        orderTaxPaise: Number(r.orderTaxPaise ?? 0),
      }));

      const rentCharges: RentChargeTaxRow[] = rentChargeRes.rows.map((r) => ({
        id: String(r.id),
        chargeNumber: String(r.chargeNumber),
        chargeType: String(r.chargeType),
        periodStart: toYmdString(r.periodStart as string | Date) ?? '',
        dueDate: toYmdString(r.dueDate as string | Date) ?? '',
        leaseNumber: String(r.leaseNumber),
        tenantName: String(r.tenantName),
        tenantTaxId: (r.tenantTaxId as string | null) ?? null,
        tenantTaxState: (r.tenantTaxState as string | null) ?? null,
        sacCode: (r.sacCode as string | null) ?? null,
        gstRateBps: Number(r.gstRateBps ?? 0),
        taxablePaise: Number(r.taxablePaise ?? 0),
        cgstPaise: Number(r.cgstPaise ?? 0),
        sgstPaise: Number(r.sgstPaise ?? 0),
        igstPaise: Number(r.igstPaise ?? 0),
        taxPaise: Number(r.taxPaise ?? 0),
        netAmountPaise: Number(r.netAmountPaise ?? 0),
        tdsRateBps: Number(r.tdsRateBps ?? 0),
        tdsPaise: Number(r.tdsPaise ?? 0),
        paidAmountPaise: Number(r.paidAmountPaise ?? 0),
        status: String(r.status),
      }));

      const rentPayments: RentPaymentTdsRow[] = rentPaymentRes.rows.map(
        (r) => ({
          id: String(r.id),
          receiptNumber: String(r.receiptNumber),
          paymentDate: toYmdString(r.paymentDate as string | Date) ?? '',
          tenantName: String(r.tenantName),
          tenantTaxId: (r.tenantTaxId as string | null) ?? null,
          leaseNumber: (r.leaseNumber as string | null) ?? null,
          amountPaise: Number(r.amountPaise ?? 0),
          tdsDeductedPaise: Number(r.tdsDeductedPaise ?? 0),
          paymentMethod: String(r.paymentMethod),
        }),
      );

      const lodgeCharges: LodgeChargeTaxRow[] = lodgeChargeRes.rows.map(
        (r) => ({
          id: String(r.id),
          reservationNumber: String(r.reservationNumber),
          chargeDate: toYmdString(r.chargeDate as string | Date) ?? '',
          chargeType: String(r.chargeType),
          description: String(r.description),
          guestName: String(r.guestName),
          guestTaxId: (r.guestTaxId as string | null) ?? null,
          guestTaxState: (r.guestTaxState as string | null) ?? null,
          sacCode: (r.sacCode as string | null) ?? null,
          gstRateBps: Number(r.gstRateBps ?? 0),
          taxablePaise: Number(r.taxablePaise ?? 0),
          cgstPaise: Number(r.cgstPaise ?? 0),
          sgstPaise: Number(r.sgstPaise ?? 0),
          igstPaise: Number(r.igstPaise ?? 0),
          taxPaise: Number(r.taxPaise ?? 0),
          totalPaise: Number(r.totalPaise ?? 0),
        }),
      );

      const dormCharges: DormChargeTaxRow[] = dormChargeRes.rows.map((r) => ({
        id: String(r.id),
        chargeNumber: String(r.chargeNumber),
        chargeType: String(r.chargeType),
        periodStart: toYmdString(r.periodStart as string | Date) ?? '',
        allocationNumber: String(r.allocationNumber),
        residentName: String(r.residentName),
        sacCode: (r.sacCode as string | null) ?? null,
        gstRateBps: Number(r.gstRateBps ?? 0),
        taxablePaise: Number(r.taxablePaise ?? 0),
        cgstPaise: Number(r.cgstPaise ?? 0),
        sgstPaise: Number(r.sgstPaise ?? 0),
        igstPaise: Number(r.igstPaise ?? 0),
        taxPaise: Number(r.taxPaise ?? 0),
        netAmountPaise: Number(r.netAmountPaise ?? 0),
        status: String(r.status),
      }));

      const financeRows: FinanceLedgerExportRow[] = financeRes.rows.map(
        (r) => ({
          transactionNumber: String(r.transactionNumber),
          transactionDate:
            toYmdString(r.transactionDate as string | Date) ?? '',
          transactionType: String(r.transactionType),
          sourceType: String(r.sourceType),
          categoryName: (r.categoryName as string | null) ?? null,
          accountName: (r.accountName as string | null) ?? null,
          transferAccountName: (r.transferAccountName as string | null) ?? null,
          amountPaise: Number(r.amountPaise ?? 0),
          paymentMethod: (r.paymentMethod as string | null) ?? null,
          counterpartyName: (r.counterpartyName as string | null) ?? null,
          referenceNumber: (r.referenceNumber as string | null) ?? null,
          propertyName: (r.propertyName as string | null) ?? null,
          businessName: (r.businessName as string | null) ?? null,
          leaseNumber: (r.leaseNumber as string | null) ?? null,
          notes: (r.notes as string | null) ?? null,
        }),
      );

      const vendorBills: VendorBillExportRow[] = vendorBillRes.rows.map(
        (r) => ({
          billNumber: String(r.billNumber),
          billDate: toYmdString(r.billDate as string | Date) ?? '',
          vendorName: String(r.vendorName),
          vendorGstin: (r.vendorGstin as string | null) ?? null,
          category: String(r.category),
          subtotalPaise: Number(r.subtotalPaise ?? 0),
          taxPaise: Number(r.taxPaise ?? 0),
          totalPaise: Number(r.totalPaise ?? 0),
          paidPaise: Number(r.paidPaise ?? 0),
          paymentStatus: String(r.paymentStatus),
        }),
      );

      return {
        fromDate,
        toDate,
        taxProfile,
        posRows,
        posReturnRows,
        rentCharges,
        rentPayments,
        lodgeCharges,
        dormCharges,
        financeRows,
        vendorBills,
      };
    });

    const invoices: UnifiedInvoiceRow[] = [];

    // 1. POS sales orders grouped per order+HSN+rate slab
    const posGroups = data.posRows.map((r) => {
      const interState = isInterStateSupply({
        supplierState: r.sellerState ?? data.taxProfile.taxStateName,
        supplierTaxId: r.sellerGstin ?? data.taxProfile.taxRegistrationNumber,
        recipientTaxId: r.customerGstin,
      });
      // For POS line items stored with tax_paise already computed, reconstruct taxable cleanly
      const gross = Math.max(0, r.lineTotalPaise);
      const tax = Math.max(0, r.taxPaise);
      const taxable =
        r.taxInclusive === false ? gross : Math.max(0, gross - tax);
      return { r, interState, taxable, tax, groupGrossPre: taxable + tax };
    });
    // POS deducts the order-level discount from the invoice total AFTER tax
    // (pos.service), leaving line taxable/tax pre-discount. Allocate the
    // discount pro-rata across the order's slab groups against gross only,
    // so pack gross reconciles to invoice totals while taxable/tax stay on
    // the basis POS used to compute them. The order's round-off lands on its
    // first group.
    const posGroupDiscountShare = Array.from(
      { length: posGroups.length },
      () => 0,
    );
    const posGroupRoundOff = Array.from({ length: posGroups.length }, () => 0);
    const posOrderIndexes = new Map<string, number[]>();
    posGroups.forEach((g, idx) => {
      const indexes = posOrderIndexes.get(g.r.orderId) ?? [];
      indexes.push(idx);
      posOrderIndexes.set(g.r.orderId, indexes);
    });
    for (const indexes of posOrderIndexes.values()) {
      const firstGroup = posGroups[indexes[0]!]!;
      const shares = allocateProRata(
        Math.max(0, firstGroup.r.orderDiscountPaise),
        indexes.map((i) => posGroups[i]!.groupGrossPre),
      );
      indexes.forEach((groupIndex, k) => {
        posGroupDiscountShare[groupIndex] = shares[k]!;
      });
      posGroupRoundOff[indexes[0]!] = firstGroup.r.roundOffPaise;
    }
    for (const [
      groupIndex,
      { r, interState, taxable, tax, groupGrossPre },
    ] of posGroups.entries()) {
      const supplyCategory = r.customerGstin ? 'b2b' : 'b2c';
      const cgst = interState ? 0 : Math.round(tax / 2);
      const sgst = interState ? 0 : tax - cgst;
      const igst = interState ? tax : 0;
      const discountShare = posGroupDiscountShare[groupIndex]!;
      const roundOffShare = posGroupRoundOff[groupIndex]!;
      invoices.push({
        sourceModule: 'pos',
        supplyCategory,
        date: r.orderDate,
        documentType: 'TAX_INVOICE',
        documentNumber: r.invoiceNumber || r.orderNumber,
        partyName: r.customerName || 'Walk-in Customer',
        partyTaxId: r.customerGstin ?? '',
        placeOfSupply: placeOfSupplyCode(
          r.customerGstin,
          null,
          r.sellerState ?? data.taxProfile.taxStateName,
        ),
        hsnSacCode: r.hsnSacCode,
        gstRateBps: r.gstRateBps,
        taxablePaise: taxable,
        cgstPaise: cgst,
        sgstPaise: sgst,
        igstPaise: igst,
        totalTaxPaise: tax,
        grossPaise: groupGrossPre - discountShare + roundOffShare,
        tdsPaise: 0,
        status: 'COMPLETED',
      });
    }

    // 2. POS credit notes (negative contribution to net output tax). The
    // original order's discount is attributed pro-rata by refunded share of
    // the original gross, mirroring the sales-side allocation above.
    const returnGroups = data.posReturnRows.map((r) => {
      const interState = isInterStateSupply({
        supplierState: r.sellerState ?? data.taxProfile.taxStateName,
        supplierTaxId: r.sellerGstin ?? data.taxProfile.taxRegistrationNumber,
        recipientTaxId: r.customerGstin,
      });
      const refundGross = Math.max(0, r.refundTotalPaise);
      const refundTax = Math.max(0, r.taxPaise);
      const refundTaxable = Math.max(0, refundGross - refundTax);
      return {
        r,
        interState,
        refundTaxable,
        refundTax,
        groupGrossPre: refundTaxable + refundTax,
      };
    });
    const returnGroupDiscountShare = Array.from(
      { length: returnGroups.length },
      () => 0,
    );
    const returnIndexesByReturn = new Map<string, number[]>();
    returnGroups.forEach((g, idx) => {
      const indexes = returnIndexesByReturn.get(g.r.returnId) ?? [];
      indexes.push(idx);
      returnIndexesByReturn.set(g.r.returnId, indexes);
    });
    for (const indexes of returnIndexesByReturn.values()) {
      const firstGroup = returnGroups[indexes[0]!]!;
      const originalGrossPre = Math.max(
        0,
        firstGroup.r.orderSubtotalPaise + firstGroup.r.orderTaxPaise,
      );
      const returnGrossPre = indexes.reduce(
        (sum, i) => sum + returnGroups[i]!.groupGrossPre,
        0,
      );
      const orderDiscount = Math.max(0, firstGroup.r.orderDiscountPaise);
      const attributable =
        orderDiscount > 0 && originalGrossPre > 0
          ? Math.max(
              0,
              Math.min(
                Math.round((orderDiscount * returnGrossPre) / originalGrossPre),
                orderDiscount,
                returnGrossPre,
              ),
            )
          : 0;
      const shares = allocateProRata(
        attributable,
        indexes.map((i) => returnGroups[i]!.groupGrossPre),
      );
      indexes.forEach((groupIndex, k) => {
        returnGroupDiscountShare[groupIndex] = shares[k]!;
      });
    }
    for (const [
      groupIndex,
      { r, interState, refundTaxable, refundTax, groupGrossPre },
    ] of returnGroups.entries()) {
      const cgst = interState ? 0 : Math.round(refundTax / 2);
      const sgst = interState ? 0 : refundTax - cgst;
      const igst = interState ? refundTax : 0;
      invoices.push({
        sourceModule: 'pos',
        supplyCategory: 'credit_note',
        date: r.returnDate,
        documentType: 'CREDIT_NOTE',
        documentNumber: r.creditNoteNumber,
        partyName: r.customerName || 'Walk-in Customer',
        partyTaxId: r.customerGstin ?? '',
        placeOfSupply: placeOfSupplyCode(
          r.customerGstin,
          null,
          r.sellerState ?? data.taxProfile.taxStateName,
        ),
        hsnSacCode: r.hsnSacCode,
        gstRateBps: r.gstRateBps,
        taxablePaise: -refundTaxable,
        cgstPaise: -cgst,
        sgstPaise: -sgst,
        igstPaise: -igst,
        totalTaxPaise: -refundTax,
        grossPaise: -(groupGrossPre - returnGroupDiscountShare[groupIndex]!),
        tdsPaise: 0,
        status: 'COMPLETED',
      });
    }

    // 3. Rent charges (commercial & residential)
    for (const rc of data.rentCharges) {
      const supplyCategory = rc.tenantTaxId ? 'b2b' : 'b2c';
      invoices.push({
        sourceModule: 'rent',
        supplyCategory,
        date: rc.periodStart,
        documentType: 'RENT_INVOICE',
        documentNumber: rc.chargeNumber,
        partyName: rc.tenantName,
        partyTaxId: rc.tenantTaxId ?? '',
        placeOfSupply: placeOfSupplyCode(
          rc.tenantTaxId,
          rc.tenantTaxState,
          data.taxProfile.taxStateName,
        ),
        hsnSacCode: rc.sacCode,
        gstRateBps: rc.gstRateBps,
        taxablePaise: rc.taxablePaise,
        cgstPaise: rc.cgstPaise,
        sgstPaise: rc.sgstPaise,
        igstPaise: rc.igstPaise,
        totalTaxPaise: rc.taxPaise,
        grossPaise: rc.netAmountPaise,
        tdsPaise: rc.tdsPaise,
        status: rc.status.toUpperCase(),
      });
    }

    // 4. Lodge charges
    for (const lc of data.lodgeCharges) {
      const supplyCategory = lc.guestTaxId ? 'b2b' : 'b2c';
      invoices.push({
        sourceModule: 'lodge',
        supplyCategory,
        date: lc.chargeDate,
        documentType: 'LODGE_FOLIO',
        documentNumber: `${lc.reservationNumber} / ${lc.chargeType}`,
        partyName: lc.guestName,
        partyTaxId: lc.guestTaxId ?? '',
        placeOfSupply: placeOfSupplyCode(
          lc.guestTaxId,
          lc.guestTaxState,
          data.taxProfile.taxStateName,
        ),
        hsnSacCode: lc.sacCode,
        gstRateBps: lc.gstRateBps,
        taxablePaise: lc.taxablePaise,
        cgstPaise: lc.cgstPaise,
        sgstPaise: lc.sgstPaise,
        igstPaise: lc.igstPaise,
        totalTaxPaise: lc.taxPaise,
        grossPaise: lc.totalPaise,
        tdsPaise: 0,
        status: 'POSTED',
      });
    }

    // 5. Dormitory fee charges
    for (const dc of data.dormCharges) {
      invoices.push({
        sourceModule: 'dormitory',
        supplyCategory: 'b2c',
        date: dc.periodStart,
        documentType: 'DORM_INVOICE',
        documentNumber: dc.chargeNumber,
        partyName: dc.residentName,
        partyTaxId: '',
        placeOfSupply: placeOfSupplyCode(
          null,
          null,
          data.taxProfile.taxStateName,
        ),
        hsnSacCode: dc.sacCode,
        gstRateBps: dc.gstRateBps,
        taxablePaise: dc.taxablePaise,
        cgstPaise: dc.cgstPaise,
        sgstPaise: dc.sgstPaise,
        igstPaise: dc.igstPaise,
        totalTaxPaise: dc.taxPaise,
        grossPaise: dc.netAmountPaise,
        tdsPaise: 0,
        status: dc.status.toUpperCase(),
      });
    }

    // Aggregate slabs & totals
    const slabMap = new Map<string, AccountingRateSlabRow>();
    const docSets = new Map<string, Set<string>>();

    for (const inv of invoices) {
      const key = `${inv.sourceModule}|${inv.supplyCategory}|${inv.hsnSacCode ?? ''}|${inv.gstRateBps}`;
      let slab = slabMap.get(key);
      if (!slab) {
        slab = {
          sourceModule: inv.sourceModule,
          supplyCategory: inv.supplyCategory,
          hsnSacCode: inv.hsnSacCode,
          gstRateBps: inv.gstRateBps,
          invoiceCount: 0,
          taxablePaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalTaxPaise: 0,
          grossPaise: 0,
        };
        slabMap.set(key, slab);
        docSets.set(key, new Set());
      }
      docSets.get(key)!.add(`${inv.documentType}:${inv.documentNumber}`);
      slab.invoiceCount = docSets.get(key)!.size;
      slab.taxablePaise += inv.taxablePaise;
      slab.cgstPaise += inv.cgstPaise;
      slab.sgstPaise += inv.sgstPaise;
      slab.igstPaise += inv.igstPaise;
      slab.totalTaxPaise += inv.totalTaxPaise;
      slab.grossPaise += inv.grossPaise;
    }

    const b2bDocs = new Set<string>();
    const b2cDocs = new Set<string>();
    const cnDocs = new Set<string>();
    const allDocs = new Set<string>();

    let taxablePaise = 0;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    let totalTaxPaise = 0;
    let grossPaise = 0;
    let expectedTdsPaise = 0;

    for (const inv of invoices) {
      const docKey = `${inv.sourceModule}:${inv.documentType}:${inv.documentNumber}`;
      allDocs.add(docKey);
      if (inv.supplyCategory === 'b2b') b2bDocs.add(docKey);
      else if (inv.supplyCategory === 'credit_note') cnDocs.add(docKey);
      else b2cDocs.add(docKey);

      taxablePaise += inv.taxablePaise;
      cgstPaise += inv.cgstPaise;
      sgstPaise += inv.sgstPaise;
      igstPaise += inv.igstPaise;
      totalTaxPaise += inv.totalTaxPaise;
      grossPaise += inv.grossPaise;
      expectedTdsPaise += inv.tdsPaise;
    }

    const tdsDeductedPaise = data.rentPayments.reduce(
      (sum, p) => sum + p.tdsDeductedPaise,
      0,
    );
    const financeIncomePaise = data.financeRows
      .filter((r) => r.transactionType === 'income')
      .reduce((sum, r) => sum + r.amountPaise, 0);
    const financeExpensePaise = data.financeRows
      .filter((r) => r.transactionType === 'expense')
      .reduce((sum, r) => sum + r.amountPaise, 0);
    const vendorBillsTotalPaise = data.vendorBills.reduce(
      (sum, b) => sum + b.totalPaise,
      0,
    );

    const totals: AccountingTaxTotals = {
      invoiceCount: allDocs.size,
      b2bCount: b2bDocs.size,
      b2cCount: b2cDocs.size,
      creditNoteCount: cnDocs.size,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      totalTaxPaise,
      grossPaise,
      expectedTdsPaise,
      tdsDeductedPaise,
      financeIncomePaise,
      financeExpensePaise,
      vendorBillsTotalPaise,
    };

    const slabs = [...slabMap.values()].sort((a, b) => {
      if (a.sourceModule !== b.sourceModule) {
        return a.sourceModule.localeCompare(b.sourceModule);
      }
      if (a.supplyCategory !== b.supplyCategory) {
        return a.supplyCategory.localeCompare(b.supplyCategory);
      }
      return b.gstRateBps - a.gstRateBps;
    });

    return {
      ...data,
      invoices,
      slabs,
      totals,
    };
  }

  async getTaxSummary(
    orgId: string,
    query?: AccountingQueryDto,
  ): Promise<AccountingTaxSummary> {
    const dataset = await this.collectDataset(orgId, query);
    return {
      fromDate: dataset.fromDate,
      toDate: dataset.toDate,
      taxProfile: dataset.taxProfile,
      totals: dataset.totals,
      slabs: dataset.slabs,
    };
  }

  async buildGstr1Summary(orgId: string, query?: AccountingQueryDto) {
    const dataset = await this.collectDataset(orgId, query);

    const b2b = dataset.invoices
      .filter((inv) => inv.supplyCategory === 'b2b')
      .map((inv) => ({
        ctin: inv.partyTaxId,
        partyName: inv.partyName,
        sourceModule: inv.sourceModule,
        inum: inv.documentNumber,
        idt: inv.date,
        pos: inv.placeOfSupply,
        hsnSacCode: inv.hsnSacCode,
        rt: Number((inv.gstRateBps / 100).toFixed(2)),
        txval: paiseToRupees(inv.taxablePaise),
        camt: paiseToRupees(inv.cgstPaise),
        samt: paiseToRupees(inv.sgstPaise),
        iamt: paiseToRupees(inv.igstPaise),
        val: paiseToRupees(inv.grossPaise),
      }));

    const b2csMap = new Map<
      string,
      {
        pos: string;
        rt: number;
        taxablePaise: number;
        cgstPaise: number;
        sgstPaise: number;
        igstPaise: number;
        grossPaise: number;
      }
    >();

    for (const inv of dataset.invoices.filter(
      (i) => i.supplyCategory === 'b2c',
    )) {
      const rt = Number((inv.gstRateBps / 100).toFixed(2));
      const key = `${inv.placeOfSupply}|${rt}`;
      let entry = b2csMap.get(key);
      if (!entry) {
        entry = {
          pos: inv.placeOfSupply,
          rt,
          taxablePaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          grossPaise: 0,
        };
        b2csMap.set(key, entry);
      }
      entry.taxablePaise += inv.taxablePaise;
      entry.cgstPaise += inv.cgstPaise;
      entry.sgstPaise += inv.sgstPaise;
      entry.igstPaise += inv.igstPaise;
      entry.grossPaise += inv.grossPaise;
    }

    const b2cs = [...b2csMap.values()].map((e) => ({
      sply_ty: e.igstPaise > 0 ? 'INTER' : 'INTRA',
      pos: e.pos,
      rt: e.rt,
      txval: paiseToRupees(e.taxablePaise),
      camt: paiseToRupees(e.cgstPaise),
      samt: paiseToRupees(e.sgstPaise),
      iamt: paiseToRupees(e.igstPaise),
      val: paiseToRupees(e.grossPaise),
    }));

    const cdnr = dataset.invoices
      .filter((i) => i.supplyCategory === 'credit_note')
      .map((inv) => ({
        nt_num: inv.documentNumber,
        nt_dt: inv.date,
        ntty: 'C',
        ctin: inv.partyTaxId || null,
        partyName: inv.partyName,
        rt: Number((inv.gstRateBps / 100).toFixed(2)),
        txval: paiseToRupees(Math.abs(inv.taxablePaise)),
        camt: paiseToRupees(Math.abs(inv.cgstPaise)),
        samt: paiseToRupees(Math.abs(inv.sgstPaise)),
        iamt: paiseToRupees(Math.abs(inv.igstPaise)),
        val: paiseToRupees(Math.abs(inv.grossPaise)),
      }));

    const hsnMap = new Map<
      string,
      {
        hsnSacCode: string;
        gstRateBps: number;
        taxablePaise: number;
        cgstPaise: number;
        sgstPaise: number;
        igstPaise: number;
        totalTaxPaise: number;
        grossPaise: number;
      }
    >();
    for (const slab of dataset.slabs) {
      const key = `${slab.hsnSacCode ?? 'UNSPECIFIED'}|${slab.gstRateBps}`;
      let cur = hsnMap.get(key);
      if (!cur) {
        cur = {
          hsnSacCode: slab.hsnSacCode ?? 'UNSPECIFIED',
          gstRateBps: slab.gstRateBps,
          taxablePaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalTaxPaise: 0,
          grossPaise: 0,
        };
        hsnMap.set(key, cur);
      }
      cur.taxablePaise += slab.taxablePaise;
      cur.cgstPaise += slab.cgstPaise;
      cur.sgstPaise += slab.sgstPaise;
      cur.igstPaise += slab.igstPaise;
      cur.totalTaxPaise += slab.totalTaxPaise;
      cur.grossPaise += slab.grossPaise;
    }

    return {
      gstin: dataset.taxProfile.taxRegistrationNumber,
      legalName:
        dataset.taxProfile.taxLegalName ?? dataset.taxProfile.organizationName,
      stateName: dataset.taxProfile.taxStateName,
      fromDate: dataset.fromDate,
      toDate: dataset.toDate,
      totals: {
        taxableValue: paiseToRupees(dataset.totals.taxablePaise),
        cgst: paiseToRupees(dataset.totals.cgstPaise),
        sgst: paiseToRupees(dataset.totals.sgstPaise),
        igst: paiseToRupees(dataset.totals.igstPaise),
        totalTax: paiseToRupees(dataset.totals.totalTaxPaise),
        grossValue: paiseToRupees(dataset.totals.grossPaise),
      },
      b2b,
      b2cs,
      cdnr,
      hsnSummary: [...hsnMap.values()].map((h) => ({
        hsn_sc: h.hsnSacCode,
        rt: Number((h.gstRateBps / 100).toFixed(2)),
        txval: paiseToRupees(h.taxablePaise),
        camt: paiseToRupees(h.cgstPaise),
        samt: paiseToRupees(h.sgstPaise),
        iamt: paiseToRupees(h.igstPaise),
        tot_tax: paiseToRupees(h.totalTaxPaise),
        val: paiseToRupees(h.grossPaise),
      })),
    };
  }

  async exportAccountantPack(
    orgId: string,
    query: AccountingQueryDto & { format?: 'xlsx' | 'csv' },
    actor?: AuthenticatedUser | null,
  ): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
    const format = query.format ?? 'xlsx';
    const dataset = await this.collectDataset(orgId, query);
    const baseName = `nexestate-accountant-pack-${dataset.fromDate}-to-${dataset.toDate}`;

    await this.audit.record({
      category: 'export',
      action: 'accounting.pack_downloaded',
      organizationId: orgId,
      user: actor ?? null,
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        format,
        fromDate: dataset.fromDate,
        toDate: dataset.toDate,
        businessId: query.businessId ?? null,
        invoiceCount: dataset.totals.invoiceCount,
      },
    });

    if (format === 'csv') {
      const csvRows = dataset.invoices.map((inv) => ({
        Module: inv.sourceModule.toUpperCase(),
        Category: inv.supplyCategory.toUpperCase(),
        Date: inv.date,
        'Doc Type': inv.documentType,
        'Doc Number': inv.documentNumber,
        'Party Name': inv.partyName,
        'Party Tax ID': inv.partyTaxId,
        'Place of Supply': inv.placeOfSupply,
        'HSN/SAC': inv.hsnSacCode ?? '',
        'Tax Rate (%)': (inv.gstRateBps / 100).toFixed(2),
        'Taxable Value (INR)': paiseToRupees(inv.taxablePaise),
        'CGST (INR)': paiseToRupees(inv.cgstPaise),
        'SGST (INR)': paiseToRupees(inv.sgstPaise),
        'IGST (INR)': paiseToRupees(inv.igstPaise),
        'Total Tax (INR)': paiseToRupees(inv.totalTaxPaise),
        'Gross Total (INR)': paiseToRupees(inv.grossPaise),
        'Expected TDS (INR)': paiseToRupees(inv.tdsPaise),
        Status: inv.status,
      }));
      const csvText =
        csvRows.length > 0
          ? rowsToCsv(csvRows)
          : 'Module,Category,Date,Doc Type,Doc Number,Party Name,Party Tax ID,Place of Supply,HSN/SAC,Tax Rate (%),Taxable Value (INR),CGST (INR),SGST (INR),IGST (INR),Total Tax (INR),Gross Total (INR),Expected TDS (INR),Status\r\n';
      return {
        filename: `${baseName}.csv`,
        contentType: 'text/csv; charset=utf-8',
        buffer: Buffer.from(csvText, 'utf8'),
      };
    }

    const buffer = buildXlsxBuffer([
      {
        name: 'Summary',
        headers: ['Metric', 'Value'],
        rows: [
          ['Workspace Name', dataset.taxProfile.organizationName],
          [
            'Legal Tax Name',
            dataset.taxProfile.taxLegalName ??
              dataset.taxProfile.organizationName,
          ],
          [
            'Tax Registration / GSTIN',
            dataset.taxProfile.taxRegistrationNumber ?? '',
          ],
          ['Registered State', dataset.taxProfile.taxStateName ?? ''],
          ['Period From', dataset.fromDate],
          ['Period To', dataset.toDate],
          ['Total Documents', dataset.totals.invoiceCount],
          ['B2B Invoices', dataset.totals.b2bCount],
          ['B2C Invoices', dataset.totals.b2cCount],
          ['Credit Notes', dataset.totals.creditNoteCount],
          ['Taxable Value (INR)', paiseToRupees(dataset.totals.taxablePaise)],
          ['Output CGST (INR)', paiseToRupees(dataset.totals.cgstPaise)],
          ['Output SGST (INR)', paiseToRupees(dataset.totals.sgstPaise)],
          ['Output IGST (INR)', paiseToRupees(dataset.totals.igstPaise)],
          [
            'Total Output Tax (INR)',
            paiseToRupees(dataset.totals.totalTaxPaise),
          ],
          [
            'Gross Billed Value (INR)',
            paiseToRupees(dataset.totals.grossPaise),
          ],
          [
            'Expected Rent TDS (INR)',
            paiseToRupees(dataset.totals.expectedTdsPaise),
          ],
          [
            'TDS Withheld Recorded (INR)',
            paiseToRupees(dataset.totals.tdsDeductedPaise),
          ],
          [
            'Posted Finance Income (INR)',
            paiseToRupees(dataset.totals.financeIncomePaise),
          ],
          [
            'Posted Finance Expense (INR)',
            paiseToRupees(dataset.totals.financeExpensePaise),
          ],
          [
            'Vendor Bills Total (INR)',
            paiseToRupees(dataset.totals.vendorBillsTotalPaise),
          ],
        ],
      },
      {
        name: 'Tax_Invoices',
        headers: [
          'Module',
          'Category',
          'Date',
          'Doc Type',
          'Doc Number',
          'Party Name',
          'Party Tax ID',
          'Place of Supply',
          'HSN/SAC',
          'Tax Rate (%)',
          'Taxable Value (INR)',
          'CGST (INR)',
          'SGST (INR)',
          'IGST (INR)',
          'Total Tax (INR)',
          'Gross Total (INR)',
          'Expected TDS (INR)',
          'Status',
        ],
        rows: dataset.invoices.map((inv) => [
          inv.sourceModule.toUpperCase(),
          inv.supplyCategory.toUpperCase(),
          inv.date,
          inv.documentType,
          inv.documentNumber,
          inv.partyName,
          inv.partyTaxId,
          inv.placeOfSupply,
          inv.hsnSacCode ?? '',
          (inv.gstRateBps / 100).toFixed(2),
          paiseToRupees(inv.taxablePaise),
          paiseToRupees(inv.cgstPaise),
          paiseToRupees(inv.sgstPaise),
          paiseToRupees(inv.igstPaise),
          paiseToRupees(inv.totalTaxPaise),
          paiseToRupees(inv.grossPaise),
          paiseToRupees(inv.tdsPaise),
          inv.status,
        ]),
      },
      {
        name: 'HSN_SAC_Summary',
        headers: [
          'Module',
          'Category',
          'HSN/SAC',
          'Tax Rate (%)',
          'Documents',
          'Taxable Value (INR)',
          'CGST (INR)',
          'SGST (INR)',
          'IGST (INR)',
          'Total Tax (INR)',
          'Gross Total (INR)',
        ],
        rows: dataset.slabs.map((s) => [
          s.sourceModule.toUpperCase(),
          s.supplyCategory.toUpperCase(),
          s.hsnSacCode ?? '',
          (s.gstRateBps / 100).toFixed(2),
          s.invoiceCount,
          paiseToRupees(s.taxablePaise),
          paiseToRupees(s.cgstPaise),
          paiseToRupees(s.sgstPaise),
          paiseToRupees(s.igstPaise),
          paiseToRupees(s.totalTaxPaise),
          paiseToRupees(s.grossPaise),
        ]),
      },
      {
        name: 'TDS_Register',
        headers: [
          'Entry Type',
          'Date',
          'Reference',
          'Tenant',
          'Tenant Tax ID',
          'Lease',
          'TDS Rate (%)',
          'Expected TDS (INR)',
          'Cash Received (INR)',
          'TDS Deducted (INR)',
          'Payment Method',
        ],
        rows: [
          ...dataset.rentCharges
            .filter((rc) => rc.tdsPaise > 0)
            .map((rc) => [
              'BILLED_CHARGE',
              rc.periodStart,
              rc.chargeNumber,
              rc.tenantName,
              rc.tenantTaxId ?? '',
              rc.leaseNumber,
              (rc.tdsRateBps / 100).toFixed(2),
              paiseToRupees(rc.tdsPaise),
              '0.00',
              '0.00',
              '',
            ]),
          ...dataset.rentPayments
            .filter((rp) => rp.tdsDeductedPaise > 0)
            .map((rp) => [
              'PAYMENT_RECEIPT',
              rp.paymentDate,
              rp.receiptNumber,
              rp.tenantName,
              rp.tenantTaxId ?? '',
              rp.leaseNumber ?? '',
              '',
              '0.00',
              paiseToRupees(rp.amountPaise),
              paiseToRupees(rp.tdsDeductedPaise),
              rp.paymentMethod,
            ]),
        ],
      },
      {
        name: 'Finance_Ledger',
        headers: [
          'Date',
          'Voucher Number',
          'Type',
          'Source',
          'Category',
          'Account',
          'Transfer To',
          'Amount (INR)',
          'Method',
          'Counterparty',
          'Property',
          'Business',
          'Lease',
          'Reference',
          'Notes',
        ],
        rows: dataset.financeRows.map((ft) => [
          ft.transactionDate,
          ft.transactionNumber,
          ft.transactionType.toUpperCase(),
          ft.sourceType,
          ft.categoryName ?? '',
          ft.accountName ?? '',
          ft.transferAccountName ?? '',
          paiseToRupees(ft.amountPaise),
          ft.paymentMethod ?? '',
          ft.counterpartyName ?? '',
          ft.propertyName ?? '',
          ft.businessName ?? '',
          ft.leaseNumber ?? '',
          ft.referenceNumber ?? '',
          ft.notes ?? '',
        ]),
      },
      {
        name: 'Vendor_Bills',
        headers: [
          'Bill Date',
          'Bill Number',
          'Vendor',
          'Vendor Tax ID',
          'Category',
          'Subtotal (INR)',
          'Tax (INR)',
          'Total (INR)',
          'Paid (INR)',
          'Status',
        ],
        rows: dataset.vendorBills.map((vb) => [
          vb.billDate,
          vb.billNumber,
          vb.vendorName,
          vb.vendorGstin ?? '',
          vb.category,
          paiseToRupees(vb.subtotalPaise),
          paiseToRupees(vb.taxPaise),
          paiseToRupees(vb.totalPaise),
          paiseToRupees(vb.paidPaise),
          vb.paymentStatus,
        ]),
      },
    ]);

    return {
      filename: `${baseName}.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    };
  }
}
