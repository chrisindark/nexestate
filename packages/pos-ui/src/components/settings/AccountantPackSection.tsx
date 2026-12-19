'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileJson,
  FileSpreadsheet,
  RefreshCw,
} from 'lucide-react';
import type { AccountingTaxSummary } from '@nexestate/types';
import {
  downloadAccountingPack,
  fetchAccountingGstr1Json,
  fetchAccountingTaxSummary,
  formatPaise,
} from '@nexestate/api-client';
import { useAuth } from '@nexestate/auth';
import {
  Badge,
  Button,
  Card,
  DateInput,
  Field,
  Skeleton,
  useToast,
} from '@nexestate/ui';
import { getTodayBusinessDate } from '../../lib/date';

export interface AccountantPackSectionProps {
  businessId?: string;
  compact?: boolean;
}

export function AccountantPackSection({
  businessId,
  compact = false,
}: AccountantPackSectionProps) {
  const { profile } = useAuth();
  const toast = useToast();

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [summary, setSummary] = useState<AccountingTaxSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<'xlsx' | 'csv' | 'json' | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const canAccess =
    !profile?.role ||
    profile.role === 'owner' ||
    Boolean(profile?.isPrimaryOwner) ||
    Boolean(
      profile?.scopes?.some(
        (s) =>
          s.module === 'finance' ||
          (s.module === 'pos' && s.accessLevel === 'manage'),
      ),
    );

  useEffect(() => {
    const today = getTodayBusinessDate();
    setFromDate((prev) => prev || `${today.slice(0, 7)}-01`);
    setToDate((prev) => prev || today);
  }, []);

  const load = useCallback(async () => {
    if (!canAccess) {
      setLoading(false);
      return;
    }
    if (!fromDate || !toDate) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAccountingTaxSummary({
        fromDate,
        toDate,
        businessId,
      });
      setSummary(data);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load tax summary for this date range.',
      );
    } finally {
      setLoading(false);
    }
  }, [canAccess, fromDate, toDate, businessId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canAccess) return null;

  const handleDownload = async (format: 'xlsx' | 'csv' | 'json') => {
    setDownloading(format);
    try {
      if (format === 'json') {
        const json = await fetchAccountingGstr1Json({
          fromDate,
          toDate,
          businessId,
        });
        const blob = new Blob([JSON.stringify(json, null, 2)], {
          type: 'application/json;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `nexestate-tax-return-${fromDate}-to-${toDate}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        toast.success('Tax return JSON downloaded');
      } else {
        await downloadAccountingPack({
          fromDate,
          toDate,
          businessId,
          format,
        });
        toast.success(
          format === 'xlsx'
            ? 'Excel accountant pack (.xlsx) downloaded'
            : 'Tax invoice register (.csv) downloaded',
        );
      }
    } catch (err: unknown) {
      toast.error(
        'Export failed',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Card padding={compact ? 'md' : 'lg'} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <FileSpreadsheet
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Tax Summary &amp; Accountant Export Pack
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Unified output tax (CGST / SGST / IGST), HSN/SAC slabs, commercial
              rent TDS withholding, finance daybook, and vendor bills in Excel
              (.xlsx), CSV, or JSON return format.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From">
            <DateInput
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-40"
            />
          </Field>
          <Field label="To">
            <DateInput
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-40"
            />
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={downloading === 'xlsx'}
            disabled={loading || downloading !== null}
            onClick={() => void handleDownload('xlsx')}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Accountant Pack (.xlsx)</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={downloading === 'csv'}
            disabled={loading || downloading !== null}
            onClick={() => void handleDownload('csv')}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tax Register (.csv)</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={downloading === 'json'}
            disabled={loading || downloading !== null}
            onClick={() => void handleDownload('json')}
          >
            <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tax Return (.json)</span>
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <Skeleton className="h-24 w-full" />
      ) : summary ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">
                Taxable Sales &amp; Rent
              </div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-zinc-100">
                {formatPaise(summary.totals.taxablePaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                {summary.totals.invoiceCount} doc(s) · {summary.totals.b2bCount} B2B ·{' '}
                {summary.totals.b2cCount} B2C
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">
                Output Tax Total
              </div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-emerald-300">
                {formatPaise(summary.totals.totalTaxPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                CGST {formatPaise(summary.totals.cgstPaise)} · SGST{' '}
                {formatPaise(summary.totals.sgstPaise)} · IGST{' '}
                {formatPaise(summary.totals.igstPaise)}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">
                Rent Withholding (TDS)
              </div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-amber-300">
                {formatPaise(summary.totals.tdsDeductedPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                Expected: {formatPaise(summary.totals.expectedTdsPaise)}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">
                Gross Billed Value
              </div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-zinc-100">
                {formatPaise(summary.totals.grossPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                Vendor bills: {formatPaise(summary.totals.vendorBillsTotalPaise)}
              </div>
            </div>
          </div>

          {summary.slabs.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/40">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 bg-zinc-900/60 text-[11px] uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="px-3 py-2">Module</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">HSN/SAC</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Docs</th>
                    <th className="px-3 py-2 text-right">Taxable</th>
                    <th className="px-3 py-2 text-right">Tax</th>
                    <th className="px-3 py-2 text-right">Gross</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {summary.slabs.map((s, idx) => (
                    <tr
                      key={`${s.sourceModule}-${s.supplyCategory}-${s.hsnSacCode ?? 'none'}-${s.gstRateBps}-${idx}`}
                      className="text-zinc-200"
                    >
                      <td className="px-3 py-2 uppercase font-medium">
                        {s.sourceModule}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          variant={
                            s.supplyCategory === 'b2b'
                              ? 'accent'
                              : s.supplyCategory === 'credit_note'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {s.supplyCategory.toUpperCase()}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-zinc-400">
                        {s.hsnSacCode || '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {(s.gstRateBps / 100).toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {s.invoiceCount}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatPaise(s.taxablePaise)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-300">
                        {formatPaise(s.totalTaxPaise)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">
                        {formatPaise(s.grossPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 py-5 text-center text-xs text-zinc-400">
              No posted tax invoices, rent charges, or hospitality folios found in{' '}
              <span className="font-mono text-zinc-300">
                {summary.fromDate}
              </span>{' '}
              –{' '}
              <span className="font-mono text-zinc-300">{summary.toDate}</span>.
            </div>
          )}
        </div>
      ) : null}
    </Card>
  );
}
