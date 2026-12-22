'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleHelp,
  FileText,
  Paperclip,
  Plus,
  Receipt,
  X,
} from 'lucide-react';
import type {
  Business,
  DayEndReconciliation,
  ExpenseCategory,
  PosShift,
  ShopExpense,
  VendorBill,
} from '@nexestate/types';
import {
  createExpense,
  createVendorBill,
  fetchDayEndReconciliation,
  fetchExpenses,
  fetchVendorBills,
  formatPaise,
  recordVendorBillPayment,
  rupeesToPaiseExact,
  updateVendorBillPaymentState,
} from '@nexestate/api-client';
import { getTodayBusinessDate } from '../lib/date';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  InfoHint,
  DateInput,
  Input,
  Modal,
  Select,
  Skeleton,
  useToast,
} from '@nexestate/ui';
import { EntityDocumentsModal } from './EntityDocumentsModal';

export interface ExpensesViewProps {
  business: Business;
  helpHref?: string;
  activeShift?: PosShift | null;
  onOpenShift?: () => void;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  PACKAGING: 'Packaging',
  RAW_INGREDIENTS: 'Raw ingredients',
  SUPPLIES: 'Supplies',
  TRANSPORT: 'Transport',
  UTILITIES: 'Utilities',
  MAINTENANCE: 'Maintenance',
  OTHER: 'Other',
};

export function ExpensesView({
  business,
  helpHref = '/help',
  activeShift,
  onOpenShift,
}: ExpensesViewProps) {
  const toast = useToast();
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayBusinessDate());
  const [expenses, setExpenses] = useState<ShopExpense[]>([]);
  const [reconciliation, setReconciliation] =
    useState<DayEndReconciliation | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Form State
  const [category, setCategory] = useState<ExpenseCategory>('PACKAGING');
  const [amountRupees, setAmountRupees] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI'>('CASH');
  const [payee, setPayee] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const [openingFloatRupees, setOpeningFloatRupees] = useState<string>('0');
  const [actualCashRupees, setActualCashRupees] = useState<string>('');

  // Vendor Bills (Partial Settlements & Open Dues)
  const [vendorBills, setVendorBills] = useState<VendorBill[]>([]);
  const [isNewBillOpen, setIsNewBillOpen] = useState(false);
  const [vbNumber, setVbNumber] = useState('');
  const [vbVendor, setVbVendor] = useState('');
  const [vbVendorGstin, setVbVendorGstin] = useState('');
  const [vbSupplierState, setVbSupplierState] = useState('');
  const [vbSubtotalRupees, setVbSubtotalRupees] = useState('');
  const [vbCgstRupees, setVbCgstRupees] = useState('');
  const [vbSgstRupees, setVbSgstRupees] = useState('');
  const [vbIgstRupees, setVbIgstRupees] = useState('');
  const [vbItcEligible, setVbItcEligible] = useState(true);
  const [vbAutoRoundOff, setVbAutoRoundOff] = useState(true);
  const [vbCreating, setVbCreating] = useState(false);
  const [payBillTarget, setPayBillTarget] = useState<VendorBill | null>(null);
  const [payBillRupees, setPayBillRupees] = useState('');
  const [payBillMethod, setPayBillMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [payBillPending, setPayBillPending] = useState(false);
  const [payBillSaving, setPayBillSaving] = useState(false);
  const [vaultModalTarget, setVaultModalTarget] = useState<{
    entityType: 'expense_receipt' | 'vendor_bill';
    entityId: string;
    title: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const floatVal = parseFloat(openingFloatRupees) || 0;
      const [expData, reconData, billsData] = await Promise.all([
        fetchExpenses(business.id, selectedDate),
        fetchDayEndReconciliation(business.id, selectedDate, floatVal),
        fetchVendorBills(business.id).catch(() => [] as VendorBill[]),
      ]);
      setExpenses(expData);
      setReconciliation(reconData);
      setVendorBills(billsData);
    } catch (err: unknown) {
      console.error('Error loading expenses:', err);
    } finally {
      setIsLoading(false);
    }
  }, [business.id, selectedDate, openingFloatRupees]);

  useEffect(() => {
    let active = true;
    const floatVal = parseFloat(openingFloatRupees) || 0;
    Promise.all([
      fetchExpenses(business.id, selectedDate),
      fetchDayEndReconciliation(business.id, selectedDate, floatVal),
      fetchVendorBills(business.id).catch(() => [] as VendorBill[]),
    ])
      .then(([expData, reconData, billsData]) => {
        if (!active) return;
        setExpenses(expData);
        setReconciliation(reconData);
        setVendorBills(billsData);
        setIsLoading(false);
      })
      .catch((err) => {
        console.error('Error loading expenses:', err);
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [business.id, selectedDate, openingFloatRupees]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmt = parseFloat(amountRupees);
    if (Number.isNaN(parsedAmt) || parsedAmt <= 0) {
      toast.error('Enter a valid amount greater than ₹0');
      return;
    }

    setIsSubmitting(true);
    try {
      await createExpense(business.id, {
        expenseDate: selectedDate,
        category,
        amountPaise: Math.round(parsedAmt * 100),
        paymentMode,
        payee: payee.trim(),
        notes: notes.trim() || undefined,
      });

      setAmountRupees('');
      setPayee('');
      setNotes('');
      toast.success('Expense recorded');
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save expense';
      toast.error('Could not save expense', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasActualCashInput = actualCashRupees.trim() !== '';
  const actualCashPaise = Math.round((parseFloat(actualCashRupees) || 0) * 100);
  const cashDifferencePaise = reconciliation
    ? actualCashPaise - reconciliation.expectedCashInDrawerPaise
    : 0;

  return (
    <div className="space-y-6">
      {/* Date Filter Banner */}
      <Card
        padding="sm"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div>
          <h2 className="text-base font-semibold text-zinc-100">
            Daily expenses &amp; cash reconciliation
          </h2>
          <p className="text-xs text-zinc-400">
            Log daily payouts and verify closing drawer cash for {business.name}.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="expense-date" className="text-xs font-medium text-zinc-400">
            Date:
          </label>
          <DateInput
            id="expense-date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value || getTodayBusinessDate())}
            className="w-auto min-h-10 py-1.5 text-xs font-mono"
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Entry Form + Day-End Cash */}
        <div className="lg:col-span-5 space-y-6">
          <Card padding="md" className="space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100">Record expense</h3>
              <span className="text-xs font-mono text-zinc-400 tabular-nums">
                {selectedDate}
              </span>
            </div>

            <form onSubmit={handleAddExpense} className="space-y-4">
              <Field label="Category" required>
                <Select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                >
                  <option value="PACKAGING">Packaging (pouches, boxes, carry bags)</option>
                  <option value="RAW_INGREDIENTS">Raw ingredients (produce, dairy, spices)</option>
                  <option value="SUPPLIES">Supplies (ice, cleaning, consumables)</option>
                  <option value="TRANSPORT">Transport &amp; cartage</option>
                  <option value="UTILITIES">Utilities (gas, electricity)</option>
                  <option value="MAINTENANCE">Maintenance &amp; repairs</option>
                  <option value="OTHER">Other</option>
                </Select>
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Amount (₹)" required>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 text-sm">
                      ₹
                    </span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="150.00"
                      value={amountRupees}
                      onChange={(e) => setAmountRupees(e.target.value)}
                      className="pl-8 font-mono tabular-nums font-semibold"
                    />
                  </div>
                </Field>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-zinc-300">
                    Paid via <span className="text-rose-400" aria-hidden="true">*</span>
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['CASH', 'UPI'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={paymentMode === mode}
                        onClick={() => setPaymentMode(mode)}
                        className={`min-h-11 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          paymentMode === mode
                            ? 'bg-emerald-600 text-white border-emerald-500/40'
                            : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:bg-zinc-900'
                        }`}
                      >
                        {mode === 'CASH' ? 'Cash' : 'UPI'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <Field label="Paid to (vendor or payee)" required>
                <Input
                  type="text"
                  required
                  placeholder="e.g. Balaji Packaging"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                />
              </Field>

              <Field label="Notes (optional)">
                <Input
                  type="text"
                  placeholder="e.g. 10 bundles carry bags"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </Field>

              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={isSubmitting}
                className="w-full"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{isSubmitting ? 'Saving...' : 'Record expense'}</span>
              </Button>
            </form>
          </Card>

          {/* Day-End Cash Reconciliation */}
          {reconciliation && (
            <Card padding="md" className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-800">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Day-end cash reconciliation
                    </h3>
                    <InfoHint
                      label="What is reconciliation?"
                      text="Reconciliation compares the cash you expect from bills and expenses with the cash you actually counted in the drawer at the end of the day."
                    />
                  </div>
                  <p className="text-xs text-zinc-400">
                    Compare expected drawer balance against counted cash ·{' '}
                    <Link
                      href={helpHref}
                      className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:text-emerald-300 hover:underline"
                    >
                      <CircleHelp className="w-3 h-3" aria-hidden="true" />
                      What is reconciliation?
                    </Link>
                  </p>
                </div>
                <Badge variant="neutral" className="font-mono tabular-nums">
                  {reconciliation.date}
                </Badge>
              </div>

              {(activeShift !== undefined || onOpenShift) && (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    {activeShift ? (
                      <span className="text-zinc-200">
                        Active shift <strong>{activeShift.shiftNumber}</strong> · Expected drawer{' '}
                        <span className="font-semibold text-emerald-300 tabular-nums">
                          {formatPaise(activeShift.expectedCashPaise)}
                        </span>
                      </span>
                    ) : activeShift === undefined ? (
                      <span className="text-zinc-400">
                        Loading shift status…
                      </span>
                    ) : (
                      <span className="text-zinc-400">
                        No counter shift is currently open for {business.name}.
                      </span>
                    )}
                  </div>
                  {onOpenShift && activeShift !== undefined && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={onOpenShift}
                    >
                      {activeShift ? 'Close / Reconcile Shift' : 'Open Shift'}
                    </Button>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5 space-y-2.5">
                <Field
                  label="Starting drawer float (₹)"
                  hint="Cash you started with before the first sale of the day."
                >
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 text-sm">
                      ₹
                    </span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={openingFloatRupees}
                      onChange={(e) => setOpeningFloatRupees(e.target.value)}
                      className="pl-8 font-mono tabular-nums min-h-10"
                    />
                  </div>
                </Field>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[0, 500, 1000, 2000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setOpeningFloatRupees(preset.toString())}
                      className="min-h-8 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 font-mono tabular-nums transition-colors cursor-pointer"
                    >
                      {preset === 0 ? '₹0' : `₹${preset}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 text-xs divide-y divide-zinc-800/70 tabular-nums">
                <div className="flex justify-between items-center pt-1 text-zinc-400">
                  <span>Cash sales ({reconciliation.totalSalesCount} bills)</span>
                  <span className="font-mono font-semibold text-emerald-400">
                    +{reconciliation.summaryFormatted.cashSales}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 text-zinc-400">
                  <span>Cash expenses ({reconciliation.totalExpenseCount} items)</span>
                  <span className="font-mono font-semibold text-rose-400">
                    -{reconciliation.summaryFormatted.cashExpenses}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2">
                  <span className="font-medium text-zinc-200">Net cash today</span>
                  <Badge
                    variant={
                      reconciliation.netCashTodayPaise >= 0 ? 'success' : 'danger'
                    }
                    className="font-mono"
                  >
                    {reconciliation.summaryFormatted.netCashToday}
                  </Badge>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 flex items-center justify-between gap-2">
                <div>
                  <span className="block text-xs font-medium text-zinc-300">
                    Expected in drawer
                  </span>
                  <span className="block text-xs text-zinc-400 tabular-nums">
                    Float {reconciliation.summaryFormatted.openingCash} + Net{' '}
                    {reconciliation.summaryFormatted.netCashToday}
                  </span>
                </div>
                <span className="text-lg font-bold font-mono text-emerald-400 tabular-nums">
                  {reconciliation.summaryFormatted.expectedCashInDrawer}
                </span>
              </div>

              <div className="space-y-3 pt-2 border-t border-zinc-800">
                <Field label="Actual cash counted in drawer (₹)">
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 text-sm">
                      ₹
                    </span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Enter physical cash count..."
                      value={actualCashRupees}
                      onChange={(e) => setActualCashRupees(e.target.value)}
                      className="pl-8 font-mono tabular-nums"
                    />
                  </div>
                </Field>

                {hasActualCashInput && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                      cashDifferencePaise === 0
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                        : cashDifferencePaise > 0
                          ? 'bg-amber-500/10 text-amber-200 border-amber-500/30'
                          : 'bg-rose-500/10 text-rose-200 border-rose-500/30'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {cashDifferencePaise === 0 ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {cashDifferencePaise === 0
                          ? 'Exact balance — zero discrepancy'
                          : cashDifferencePaise > 0
                            ? 'Cash surplus'
                            : 'Cash shortage'}
                      </span>
                    </span>
                    <span className="font-mono font-bold tabular-nums">
                      {cashDifferencePaise === 0
                        ? '₹0.00'
                        : formatPaise(Math.abs(cashDifferencePaise))}
                    </span>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>

        {/* Right Column: Expense Ledger */}
        <Card padding="md" className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Expenses for {selectedDate}
              </h3>
              <p className="text-xs text-zinc-400 tabular-nums">
                {expenses.length} {expenses.length === 1 ? 'entry' : 'entries'}
              </p>
            </div>
            <div className="text-right text-xs">
              <span className="text-zinc-400">Total spent: </span>
              <span className="font-mono font-bold text-rose-400 tabular-nums">
                {formatPaise(expenses.reduce((sum, e) => sum + e.amountPaise, 0))}
              </span>
            </div>
          </div>

          {isLoading ? (
            <Skeleton className="h-48 rounded-xl" />
          ) : expenses.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="No expenses recorded for this date"
              description="Use the form to log cash or UPI expenses for this business."
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-900/80 text-zinc-400 border-b border-zinc-800 font-medium">
                    <tr>
                      <th scope="col" className="py-2.5 px-3">Category</th>
                      <th scope="col" className="py-2.5 px-3">Payee</th>
                      <th scope="col" className="py-2.5 px-3">Notes</th>
                      <th scope="col" className="py-2.5 px-3">Mode</th>
                      <th scope="col" className="py-2.5 px-3 text-right">Amount</th>
                      <th scope="col" className="py-2.5 px-3 text-right">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                    {expenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-zinc-900/40">
                        <td className="py-2.5 px-3">
                          <Badge variant="neutral">
                            {CATEGORY_LABELS[exp.category] || exp.category}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-zinc-100">
                          {exp.payee}
                        </td>
                        <td className="py-2.5 px-3 text-zinc-400">
                          {exp.notes || '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant={exp.paymentMode === 'CASH' ? 'warning' : 'accent'}
                          >
                            {exp.paymentMode === 'CASH' ? 'Cash' : 'UPI'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-400 tabular-nums">
                          -{formatPaise(exp.amountPaise)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Receipt documents for ${exp.payee}`}
                            onClick={() =>
                              setVaultModalTarget({
                                entityType: 'expense_receipt',
                                entityId: exp.id,
                                title: `Receipt · ${exp.payee}`,
                              })
                            }
                          >
                            <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Docs</span>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="grid grid-cols-1 gap-2.5 md:hidden">
                {expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-100 truncate">
                          {exp.payee}
                        </p>
                        {exp.notes && (
                          <p className="text-zinc-400 mt-0.5">{exp.notes}</p>
                        )}
                      </div>
                      <span className="font-mono font-semibold text-rose-400 tabular-nums shrink-0">
                        -{formatPaise(exp.amountPaise)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="neutral">
                        {CATEGORY_LABELS[exp.category] || exp.category}
                      </Badge>
                      <Badge
                        variant={exp.paymentMode === 'CASH' ? 'warning' : 'accent'}
                      >
                        {exp.paymentMode === 'CASH' ? 'Cash' : 'UPI'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Vendor Bills (Open Dues & Partial Settlements) */}
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-zinc-100 inline-flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Vendor Bills &amp; Partial Settlements</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Track supplier invoices with open balances (UNPAID / PARTIALLY PAID) and async digital settlements.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setIsNewBillOpen(true)}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Vendor Bill</span>
          </Button>
        </div>

        {vendorBills.length === 0 ? (
          <p className="text-xs text-zinc-400">
            No vendor bills recorded yet for {business.name}.
          </p>
        ) : (
          <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60 text-xs">
            {vendorBills.map((vb) => (
              <div key={vb.id} className="p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-zinc-100">
                      {vb.billNumber}
                    </span>
                    <span className="text-zinc-300">{vb.vendorName}</span>
                    <Badge
                      variant={
                        vb.paymentStatus === 'PAID'
                          ? 'success'
                          : vb.paymentStatus === 'PARTIALLY_PAID'
                            ? 'warning'
                            : 'danger'
                      }
                    >
                      {vb.paymentStatus.replace('_', ' ')}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-zinc-400">
                      Paid {formatPaise(vb.paidPaise)} / {formatPaise(vb.totalPaise)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Invoice documents for bill ${vb.billNumber} (${vb.vendorName})`}
                      onClick={() =>
                        setVaultModalTarget({
                          entityType: 'vendor_bill',
                          entityId: vb.id,
                          title: `Invoice Copy · ${vb.billNumber} (${vb.vendorName})`,
                        })
                      }
                    >
                      <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Docs</span>
                    </Button>
                    {vb.amountDuePaise > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setPayBillTarget(vb);
                          setPayBillRupees((vb.amountDuePaise / 100).toFixed(2));
                          setPayBillMethod('CASH');
                          setPayBillPending(false);
                        }}
                      >
                        Pay Due ({formatPaise(vb.amountDuePaise)})
                      </Button>
                    )}
                  </div>
                </div>
                {vb.payments && vb.payments.some((p) => p.paymentState === 'PENDING') && (
                  <div className="flex flex-wrap gap-2">
                    {vb.payments
                      .filter((p) => p.paymentState === 'PENDING')
                      .map((p) => (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[11px]"
                        >
                          <span>
                            Pending {p.paymentMethod} {formatPaise(p.amountPaise)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void updateVendorBillPaymentState(vb.id, p.id, {
                                paymentState: 'CAPTURED',
                              }).then(loadData)
                            }
                            className="inline-flex items-center gap-0.5 text-emerald-400 font-semibold hover:underline cursor-pointer"
                          >
                            <Check className="w-3 h-3" aria-hidden="true" />
                            Capture
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateVendorBillPaymentState(vb.id, p.id, {
                                paymentState: 'FAILED',
                              }).then(loadData)
                            }
                            className="inline-flex items-center gap-0.5 text-rose-400 font-semibold hover:underline cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                            Fail
                          </button>
                        </span>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={isNewBillOpen}
        onClose={() => setIsNewBillOpen(false)}
        title="Add Vendor Bill"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setIsNewBillOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="new-vendor-bill-form"
              variant="primary"
              loading={vbCreating}
            >
              Save Vendor Bill
            </Button>
          </>
        }
      >
        <form
          id="new-vendor-bill-form"
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const paise = rupeesToPaiseExact(vbSubtotalRupees || '0');
            const cgstPaise = vbCgstRupees.trim()
              ? rupeesToPaiseExact(vbCgstRupees.trim())
              : 0;
            const sgstPaise = vbSgstRupees.trim()
              ? rupeesToPaiseExact(vbSgstRupees.trim())
              : 0;
            const igstPaise = vbIgstRupees.trim()
              ? rupeesToPaiseExact(vbIgstRupees.trim())
              : 0;
            if (!vbNumber.trim() || !vbVendor.trim() || Number.isNaN(paise) || paise <= 0) {
              toast.error('Enter bill number, vendor name, and valid amount.');
              return;
            }
            if (
              Number.isNaN(cgstPaise) ||
              Number.isNaN(sgstPaise) ||
              Number.isNaN(igstPaise) ||
              cgstPaise < 0 ||
              sgstPaise < 0 ||
              igstPaise < 0
            ) {
              toast.error('GST tax amounts must be zero or positive.');
              return;
            }
            const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
            setVbCreating(true);
            try {
              await createVendorBill(business.id, {
                billNumber: vbNumber.trim(),
                vendorName: vbVendor.trim(),
                vendorGstin: vbVendorGstin.trim().toUpperCase() || undefined,
                supplierStateName: vbSupplierState.trim() || undefined,
                billDate: selectedDate,
                subtotalPaise: paise,
                taxPaise: totalTaxPaise > 0 ? totalTaxPaise : undefined,
                cgstPaise: cgstPaise > 0 ? cgstPaise : undefined,
                sgstPaise: sgstPaise > 0 ? sgstPaise : undefined,
                igstPaise: igstPaise > 0 ? igstPaise : undefined,
                itcEligible: vbItcEligible,
                autoRoundOff: vbAutoRoundOff,
              });
              setVbNumber('');
              setVbVendor('');
              setVbVendorGstin('');
              setVbSupplierState('');
              setVbSubtotalRupees('');
              setVbCgstRupees('');
              setVbSgstRupees('');
              setVbIgstRupees('');
              setVbItcEligible(true);
              setIsNewBillOpen(false);
              toast.success('Vendor bill recorded');
              await loadData();
            } catch (err: unknown) {
              toast.error(
                'Could not save vendor bill',
                err instanceof Error ? err.message : 'Request failed.',
              );
            } finally {
              setVbCreating(false);
            }
          }}
        >
          <Field label="Supplier Invoice / Bill #" required>
            <Input
              value={vbNumber}
              onChange={(e) => setVbNumber(e.target.value)}
              placeholder="SUP-2026-101"
              required
            />
          </Field>
          <Field label="Vendor / Supplier Name" required>
            <Input
              value={vbVendor}
              onChange={(e) => setVbVendor(e.target.value)}
              placeholder="Metro Wholesale"
              required
            />
          </Field>
          <Field label="Taxable Amount / Subtotal (₹)" required>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={vbSubtotalRupees}
              onChange={(e) => setVbSubtotalRupees(e.target.value)}
              placeholder="2500.00"
              required
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Vendor GSTIN (optional)">
              <Input
                value={vbVendorGstin}
                onChange={(e) => setVbVendorGstin(e.target.value.toUpperCase())}
                placeholder="15-char GSTIN"
                maxLength={15}
                className="font-mono uppercase"
              />
            </Field>
            <Field label="Supplier State (optional)">
              <Input
                value={vbSupplierState}
                onChange={(e) => setVbSupplierState(e.target.value)}
                placeholder="e.g. Karnataka"
                maxLength={64}
              />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="CGST (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={vbCgstRupees}
                onChange={(e) => setVbCgstRupees(e.target.value)}
                placeholder="0.00"
              />
            </Field>
            <Field label="SGST (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={vbSgstRupees}
                onChange={(e) => setVbSgstRupees(e.target.value)}
                placeholder="0.00"
              />
            </Field>
            <Field label="IGST (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={vbIgstRupees}
                onChange={(e) => setVbIgstRupees(e.target.value)}
                placeholder="0.00"
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={vbItcEligible}
              onChange={(e) => setVbItcEligible(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
            />
            <span>Eligible for Input Tax Credit (ITC)</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={vbAutoRoundOff}
              onChange={(e) => setVbAutoRoundOff(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
            />
            <span>Round off bill total to nearest ₹1</span>
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(payBillTarget)}
        onClose={() => setPayBillTarget(null)}
        title={`Pay Vendor Bill · ${payBillTarget?.billNumber || ''}`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayBillTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="pay-vendor-bill-form"
              variant="primary"
              loading={payBillSaving}
            >
              Record Settlement
            </Button>
          </>
        }
      >
        <form
          id="pay-vendor-bill-form"
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payBillTarget) return;
            const amt = rupeesToPaiseExact(payBillRupees || '0');
            if (Number.isNaN(amt) || amt <= 0) {
              toast.error('Enter a positive payment amount.');
              return;
            }
            setPayBillSaving(true);
            try {
              await recordVendorBillPayment(payBillTarget.id, {
                amountPaise: amt,
                paymentMethod: payBillMethod,
                paymentState:
                  payBillMethod !== 'CASH' && payBillPending ? 'PENDING' : 'CAPTURED',
                paymentDate: selectedDate,
              });
              setPayBillTarget(null);
              toast.success('Vendor payment recorded');
              await loadData();
            } catch (err: unknown) {
              toast.error(
                'Payment failed',
                err instanceof Error ? err.message : 'Request failed.',
              );
            } finally {
              setPayBillSaving(false);
            }
          }}
        >
          <Field label="Settlement Amount (₹)" required>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={payBillRupees}
              onChange={(e) => setPayBillRupees(e.target.value)}
              required
            />
          </Field>
          <Field label="Payment Mode">
            <Select
              value={payBillMethod}
              onChange={(e) =>
                setPayBillMethod(
                  e.target.value as 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER',
                )
              }
            >
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </Select>
          </Field>
          {payBillMethod !== 'CASH' && (
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={payBillPending}
                onChange={(e) => setPayBillPending(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>Save as PENDING (awaiting bank/UPI confirmation)</span>
            </label>
          )}
        </form>
      </Modal>

      <EntityDocumentsModal
        open={Boolean(vaultModalTarget)}
        title={vaultModalTarget?.title ?? 'Receipt / Bill Copy'}
        entityType={vaultModalTarget?.entityType ?? 'expense_receipt'}
        entityId={vaultModalTarget?.entityId ?? ''}
        defaultCategory="bill_receipt"
        onClose={() => setVaultModalTarget(null)}
      />
    </div>
  );
}
