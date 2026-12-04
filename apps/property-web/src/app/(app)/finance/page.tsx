'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  ChevronDown,
  Download,
  IndianRupee,
  Landmark,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import type {
  Business,
  FinanceAccount,
  FinanceAccountType,
  FinanceCategory,
  FinanceCategoryKind,
  FinanceReconciliationReport,
  FinanceSummary,
  FinanceTransaction,
  FinanceTransactionType,
  Lease,
  Property,
  RentPaymentMethod,
} from '@/types';
import {
  correctFinanceTransaction,
  createFinanceAccount,
  createFinanceCategory,
  createFinanceTransaction,
  downloadFinanceCsv,
  fetchBusinesses,
  fetchFinanceAccounts,
  fetchFinanceCategories,
  fetchFinanceReconciliation,
  fetchFinanceSummary,
  fetchFinanceTransactions,
  fetchLeases,
  fetchProperties,
  formatPaise,
  reconcilePosOrderToFinance,
  reconcileRentPaymentToFinance,
  reconcileShopExpenseToFinance,
  reconcileLodgePaymentToFinance,
  reconcileDormPaymentToFinance,
  refundFinanceTransaction,
  reverseFinanceTransaction,
  rupeesToPaiseExact,
} from '@/lib/api';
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
  PageHeader,
  Select,
  Skeleton,
  TabBar,
  Textarea,
  useToast,
  type BadgeVariant,
} from '@/components/ui';

type FinanceTab = 'transactions' | 'summaries' | 'reconciliation';

const TX_TYPE_META: Record<FinanceTransactionType, { label: string; variant: BadgeVariant }> = {
  income: { label: 'Income', variant: 'success' },
  expense: { label: 'Expense', variant: 'danger' },
  transfer: { label: 'Transfer', variant: 'accent' },
  refund: { label: 'Refund', variant: 'warning' },
};

const TRANSFER_HINT =
  'Move money between your own accounts; it does not count as income or expense.';

function todayKolkataInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function currentMonthRangeKolkata(): { from: string; to: string } {
  const today = todayKolkataInput();
  const [yStr, mStr] = today.split('-');
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${yStr}-${mStr}-01`,
    to: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

function FinancePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const initialRange = useMemo(() => currentMonthRangeKolkata(), []);

  const [tab, setTab] = useState<FinanceTab>('transactions');
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [typeFilter, setTypeFilter] = useState<'all' | FinanceTransactionType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'posted' | 'reversed'>('all');
  const [propertyFilter, setPropertyFilter] = useState('');
  const [businessFilter, setBusinessFilter] = useState('');

  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [categories, setCategories] = useState<FinanceCategory[]>([]);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [reconciliation, setReconciliation] = useState<FinanceReconciliationReport | null>(null);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [leases, setLeases] = useState<Lease[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // New Transaction Modal
  const [isTxOpen, setIsTxOpen] = useState(false);
  const [txType, setTxType] = useState<'income' | 'expense' | 'transfer'>('expense');
  const [txDate, setTxDate] = useState(todayKolkataInput);
  const [txAccountId, setTxAccountId] = useState('');
  const [txTransferAccountId, setTxTransferAccountId] = useState('');
  const [txCategoryId, setTxCategoryId] = useState('');
  const [txAmountRupees, setTxAmountRupees] = useState('');
  const [txMethod, setTxMethod] = useState<RentPaymentMethod>('UPI');
  const [txCounterparty, setTxCounterparty] = useState('');
  const [txRef, setTxRef] = useState('');
  const [txAttachmentUrl, setTxAttachmentUrl] = useState('');
  const [txAttachmentName, setTxAttachmentName] = useState('');
  const [txPropertyId, setTxPropertyId] = useState('');
  const [txBusinessId, setTxBusinessId] = useState('');
  const [txLeaseId, setTxLeaseId] = useState('');
  const [txNotes, setTxNotes] = useState('');
  const [isSavingTx, setIsSavingTx] = useState(false);

  // Reverse Modal
  const [reverseTarget, setReverseTarget] = useState<FinanceTransaction | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [isReversing, setIsReversing] = useState(false);

  // Correct Modal
  const [correctTarget, setCorrectTarget] = useState<FinanceTransaction | null>(null);
  const [corrDate, setCorrDate] = useState('');
  const [corrAmountRupees, setCorrAmountRupees] = useState('');
  const [corrCategoryId, setCorrCategoryId] = useState('');
  const [corrAccountId, setCorrAccountId] = useState('');
  const [corrCounterparty, setCorrCounterparty] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [isCorrecting, setIsCorrecting] = useState(false);

  // Refund Modal
  const [refundTarget, setRefundTarget] = useState<FinanceTransaction | null>(null);
  const [refundAmountRupees, setRefundAmountRupees] = useState('');
  const [refundAccountId, setRefundAccountId] = useState('');
  const [refundMethod, setRefundMethod] = useState<RentPaymentMethod>('UPI');
  const [refundReason, setRefundReason] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);

  // New Account / Category Modals
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<FinanceAccountType>('bank');
  const [accOpeningRupees, setAccOpeningRupees] = useState('0');
  const [isSavingAcc, setIsSavingAcc] = useState(false);

  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<FinanceCategoryKind>('expense');
  const [isSavingCat, setIsSavingCat] = useState(false);

  // Reconcile Source Modal
  const [reconcileTarget, setReconcileTarget] = useState<{
    source: 'rent_payment' | 'pos_sale' | 'shop_expense' | 'lodge_payment' | 'dorm_payment';
    id: string;
    label: string;
    amountPaise: number;
  } | null>(null);
  const [reconcileAccountId, setReconcileAccountId] = useState('');
  const [isReconciling, setIsReconciling] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [
        accRows,
        catRows,
        sumData,
        recData,
        txRows,
        propRows,
        bizRows,
        leaseRows,
      ] = await Promise.all([
        fetchFinanceAccounts(),
        fetchFinanceCategories(),
        fetchFinanceSummary({ fromDate, toDate }),
        fetchFinanceReconciliation({ fromDate, toDate }).catch(() => null),
        fetchFinanceTransactions({
          fromDate,
          toDate,
          transactionType: typeFilter === 'all' ? undefined : typeFilter,
          status: statusFilter === 'all' ? undefined : statusFilter,
          propertyId: propertyFilter || undefined,
          businessId: businessFilter || undefined,
        }),
        fetchProperties().catch(() => [] as Property[]),
        fetchBusinesses().catch(() => [] as Business[]),
        fetchLeases({ status: 'active' }).catch(() => [] as Lease[]),
      ]);

      setAccounts(accRows);
      setCategories(catRows);
      setSummary(sumData);
      setReconciliation(recData);
      setTransactions(txRows);
      setProperties(propRows);
      setBusinesses(bizRows);
      setLeases(leaseRows);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to load finance data right now.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [fromDate, toDate, typeFilter, statusFilter, propertyFilter, businessFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openNewTransaction = useCallback(
    (initialType: 'income' | 'expense' | 'transfer' = 'expense') => {
      setTxType(initialType);
      setTxDate(todayKolkataInput());
      setTxAccountId(accounts[0]?.id || '');
      setTxTransferAccountId(accounts[1]?.id || '');
      const matchingCats = categories.filter(
        (c) => c.kind === (initialType === 'expense' ? 'expense' : 'income'),
      );
      setTxCategoryId(matchingCats[0]?.id || '');
      setTxAmountRupees('');
      setTxMethod('UPI');
      setTxCounterparty('');
      setTxRef('');
      setTxAttachmentUrl('');
      setTxAttachmentName('');
      setTxPropertyId('');
      setTxBusinessId('');
      setTxLeaseId('');
      setTxNotes('');
      setIsTxOpen(true);
    },
    [accounts, categories],
  );

  useEffect(() => {
    if (searchParams.get('new') === '1' && !isLoading && accounts.length > 0) {
      openNewTransaction('expense');
      router.replace('/finance');
    }
  }, [searchParams, isLoading, accounts.length, openNewTransaction, router]);

  const matchingTxCategories = useMemo(
    () =>
      categories.filter(
        (c) =>
          c.status === 'active' &&
          c.kind === (txType === 'expense' ? 'expense' : 'income'),
      ),
    [categories, txType],
  );

  useEffect(() => {
    if (txType !== 'transfer' && !matchingTxCategories.some((c) => c.id === txCategoryId)) {
      setTxCategoryId(matchingTxCategories[0]?.id || '');
    }
  }, [txType, matchingTxCategories, txCategoryId]);

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesToPaiseExact(txAmountRupees);
    if (Number.isNaN(amountPaise) || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive amount in ₹.');
      return;
    }

    setIsSavingTx(true);
    try {
      const created = await createFinanceTransaction({
        transactionDate: txDate,
        transactionType: txType,
        accountId: txAccountId,
        transferAccountId: txType === 'transfer' ? txTransferAccountId : undefined,
        categoryId: txType === 'transfer' ? undefined : txCategoryId,
        amountPaise,
        paymentMethod: txMethod,
        counterparty: txCounterparty.trim() || undefined,
        referenceNumber: txRef.trim() || undefined,
        attachmentUrl: txAttachmentUrl.trim() || undefined,
        attachmentName: txAttachmentName.trim() || undefined,
        propertyId: txPropertyId || undefined,
        businessId: txBusinessId || undefined,
        leaseId: txLeaseId || undefined,
        notes: txNotes.trim() || undefined,
      });
      toast.success('Transaction posted', `${created.transactionNumber} · ${formatPaise(created.amountPaise)}`);
      setIsTxOpen(false);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Failed to post transaction',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsSavingTx(false);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) return;
    setIsReversing(true);
    try {
      await reverseFinanceTransaction(reverseTarget.id, reverseReason.trim());
      toast.success('Transaction reversed', `${reverseTarget.transactionNumber} marked reversed.`);
      setReverseTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Reversal failed',
        err instanceof Error ? err.message : 'Unable to reverse transaction.',
      );
    } finally {
      setIsReversing(false);
    }
  };

  const handleCorrect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctTarget || !corrReason.trim()) return;
    const amountPaise = rupeesToPaiseExact(corrAmountRupees);
    if (Number.isNaN(amountPaise) || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive corrected amount in ₹.');
      return;
    }

    setIsCorrecting(true);
    try {
      const updated = await correctFinanceTransaction(correctTarget.id, {
        reason: corrReason.trim(),
        transactionDate: corrDate,
        accountId: corrAccountId,
        categoryId: correctTarget.transactionType === 'transfer' ? undefined : corrCategoryId,
        amountPaise,
        counterparty: corrCounterparty.trim() || null,
      });
      toast.success(
        'Correction posted',
        `${correctTarget.transactionNumber} superseded by ${updated.transactionNumber}.`,
      );
      setCorrectTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Correction failed',
        err instanceof Error ? err.message : 'Unable to correct transaction.',
      );
    } finally {
      setIsCorrecting(false);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget || !refundReason.trim()) return;
    const amountPaise = rupeesToPaiseExact(refundAmountRupees);
    if (Number.isNaN(amountPaise) || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive refund amount in ₹.');
      return;
    }

    setIsRefunding(true);
    try {
      const created = await refundFinanceTransaction(refundTarget.id, {
        amountPaise,
        reason: refundReason.trim(),
        accountId: refundAccountId || undefined,
        paymentMethod: refundMethod,
      });
      toast.success('Refund issued', `${created.transactionNumber} · ${formatPaise(created.amountPaise)}`);
      setRefundTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Refund failed',
        err instanceof Error ? err.message : 'Unable to record refund.',
      );
    } finally {
      setIsRefunding(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const openingPaise = rupeesToPaiseExact(accOpeningRupees || '0');
    if (Number.isNaN(openingPaise)) {
      toast.error('Invalid opening balance', 'Enter a valid INR amount.');
      return;
    }
    setIsSavingAcc(true);
    try {
      await createFinanceAccount({
        name: accName.trim(),
        accountType: accType,
        openingBalancePaise: openingPaise,
      });
      toast.success('Account added', accName.trim());
      setIsAccountOpen(false);
      setAccName('');
      setAccOpeningRupees('0');
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Failed to create account',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsSavingAcc(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingCat(true);
    try {
      await createFinanceCategory({ name: catName.trim(), kind: catKind });
      toast.success('Category added', catName.trim());
      setIsCategoryOpen(false);
      setCatName('');
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Failed to create category',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsSavingCat(false);
    }
  };

  const handleConfirmReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileTarget || !reconcileAccountId) return;
    setIsReconciling(true);
    try {
      if (reconcileTarget.source === 'rent_payment') {
        await reconcileRentPaymentToFinance(reconcileTarget.id, {
          accountId: reconcileAccountId,
        });
      } else if (reconcileTarget.source === 'pos_sale') {
        await reconcilePosOrderToFinance(reconcileTarget.id, {
          accountId: reconcileAccountId,
        });
      } else if (reconcileTarget.source === 'lodge_payment') {
        await reconcileLodgePaymentToFinance(reconcileTarget.id, {
          accountId: reconcileAccountId,
        });
      } else if (reconcileTarget.source === 'dorm_payment') {
        await reconcileDormPaymentToFinance(reconcileTarget.id, {
          accountId: reconcileAccountId,
        });
      } else {
        await reconcileShopExpenseToFinance(reconcileTarget.id, {
          accountId: reconcileAccountId,
        });
      }
      toast.success(
        'Reconciled to account',
        `${reconcileTarget.label} posted without double-counting P&L.`,
      );
      setReconcileTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Reconciliation failed',
        err instanceof Error ? err.message : 'Unable to reconcile record.',
      );
    } finally {
      setIsReconciling(false);
    }
  };

  const handleExportCsv = async () => {
    setIsExporting(true);
    try {
      const csv = await downloadFinanceCsv({
        fromDate,
        toDate,
        transactionType: typeFilter === 'all' ? undefined : typeFilter,
        status: statusFilter === 'all' ? undefined : statusFilter,
        propertyId: propertyFilter || undefined,
        businessId: businessFilter || undefined,
      });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `nexestate-finance-${fromDate}-to-${toDate}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success('CSV exported', `${fromDate} → ${toDate}`);
    } catch (err: unknown) {
      toast.error(
        'Export failed',
        err instanceof Error ? err.message : 'Unable to export CSV.',
      );
    } finally {
      setIsExporting(false);
    }
  };

  const unreconciledCount =
    (reconciliation?.rentPayments.unlinkedCount ?? 0) +
    (reconciliation?.posSales.unlinkedCount ?? 0) +
    (reconciliation?.shopExpenses.unlinkedCount ?? 0) +
    (reconciliation?.lodgePayments?.unlinkedCount ?? 0) +
    (reconciliation?.dormPayments?.unlinkedCount ?? 0);
  const unreconciledLabel = `${unreconciledCount} bill/payment link${
    unreconciledCount === 1 ? '' : 's'
  } ready to review`;

  const tabDescription =
    tab === 'transactions'
      ? 'Every posted income, expense, transfer and refund in the selected period.'
      : tab === 'summaries'
        ? 'Account balances and income/expense breakdowns by category, property and business.'
        : unreconciledCount > 0
          ? `${unreconciledLabel}. Link each one to an account without counting it twice.`
          : 'All bill/payment links for this period are reconciled.';

  return (
    <main
      id="main-content"
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <PageHeader
        title="Finance & Cash Flow"
        description="Income & expense register, financial accounts, property/business summaries, and rent reconciliation (India time, IST)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => openNewTransaction('expense')}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add income or expense</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={isExporting}
              onClick={handleExportCsv}
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Export CSV</span>
            </Button>
            <span className="inline-flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                title={TRANSFER_HINT}
                onClick={() => openNewTransaction('transfer')}
              >
                <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
                <span>Transfer</span>
              </Button>
              <InfoHint text={TRANSFER_HINT} label="About transfers" />
            </span>
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={loadData}>
            Retry
          </Button>
        </div>
      )}

      {/* Summary KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between gap-1 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                Operating income
                <InfoHint
                  text="Includes posted rent receipts, completed POS bills, lodge stays, and net manual ledger income."
                  label="About operating income"
                />
              </span>
              <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums">
              {formatPaise(summary.totalIncomePaise)}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Rent {formatPaise(summary.rentIncomePaise)} · POS{' '}
              {formatPaise(summary.posSalesIncomePaise)} · Lodge{' '}
              {formatPaise(summary.lodgeIncomePaise ?? 0)} · Dorm{' '}
              {formatPaise(summary.dormIncomePaise ?? 0)} · Direct{' '}
              {formatPaise(summary.directIncomePaise)}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between gap-1 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                Operating expenses
                <InfoHint
                  text="Expenses include shop expenses and posted finance expenses"
                  label="About operating expenses"
                />
              </span>
              <TrendingDown className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-rose-300 tabular-nums">
              {formatPaise(summary.totalExpensePaise)}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Ledger {formatPaise(summary.directExpensePaise)} · Shops{' '}
              {formatPaise(summary.shopExpensePaise)}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between gap-1 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                Net cash flow
                <InfoHint
                  text="Income minus expenses for the selected period"
                  label="About net cash flow"
                />
              </span>
              <IndianRupee className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            </div>
            <div
              className={`mt-2 text-xl sm:text-2xl font-bold tabular-nums ${
                summary.netCashFlowPaise >= 0 ? 'text-zinc-100' : 'text-rose-300'
              }`}
            >
              {formatPaise(summary.netCashFlowPaise)}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Transfers excluded: {formatPaise(summary.transfersPaise)}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between gap-1 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                Account balances
                <InfoHint
                  text="Money currently in your accounts"
                  label="About account balances"
                />
              </span>
              <Landmark className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-zinc-100 tabular-nums">
              {formatPaise(summary.totalAccountBalancePaise)}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Across {accounts.filter((a) => a.status === 'active').length} active account(s)
            </p>
          </Card>
        </div>
      )}

      {/* Deposits note */}
      {summary && (
        <Card padding="sm" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
          <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
            Deposits
            <InfoHint
              text="Refundable security deposits are held as a liability, not counted as operating income."
              label="About deposits"
            />
          </span>
          <span>
            Net delta:{' '}
            <span className="font-semibold text-zinc-200 tabular-nums">
              {formatPaise(summary.netDepositsPaise)}
            </span>{' '}
            (excluded from operating income)
          </span>
        </Card>
      )}

      {/* Collapsible Filter & sort row */}
      <Card padding="sm">
        <button
          type="button"
          onClick={() => setFiltersOpen((open) => !open)}
          aria-expanded={filtersOpen}
          aria-controls={filtersOpen ? 'finance-filters' : undefined}
          className="flex w-full flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <ArrowUpDown className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            Filter &amp; sort
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform ${
                filtersOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </span>
          <span className="text-xs text-zinc-400 tabular-nums">
            {fromDate} → {toDate}
          </span>
        </button>
        {filtersOpen && (
          <div
            id="finance-filters"
            className="mt-3 pt-3 border-t border-zinc-800/80 flex flex-wrap items-end gap-3"
          >
            <Field label="From (IST)">
              <DateInput

                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-40"
              />
            </Field>
            <Field label="To (IST)">
              <DateInput

                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-40"
              />
            </Field>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const r = currentMonthRangeKolkata();
                setFromDate(r.from);
                setToDate(r.to);
              }}
            >
              This month
            </Button>
            {tab === 'transactions' && (
              <>
                <Select
                  value={typeFilter}
                  onChange={(e) =>
                    setTypeFilter(e.target.value as 'all' | FinanceTransactionType)
                  }
                  aria-label="Filter by type"
                  className="w-36"
                >
                  <option value="all">All types</option>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                  <option value="transfer">Transfer</option>
                  <option value="refund">Refund</option>
                </Select>
                <Select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | 'posted' | 'reversed')
                  }
                  aria-label="Filter by status"
                  className="w-36"
                >
                  <option value="all">All statuses</option>
                  <option value="posted">Posted</option>
                  <option value="reversed">Reversed</option>
                </Select>
                <Select
                  value={propertyFilter}
                  onChange={(e) => setPropertyFilter(e.target.value)}
                  aria-label="Filter by property"
                  className="w-40"
                >
                  <option value="">All properties</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Select
                  value={businessFilter}
                  onChange={(e) => setBusinessFilter(e.target.value)}
                  aria-label="Filter by business"
                  className="w-40"
                >
                  <option value="">All businesses</option>
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </div>
        )}
      </Card>

      {/* Tabs (full width) */}
      <div className="space-y-2">
        <TabBar
          label="Finance sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'transactions', label: `Ledger (${transactions.length})` },
            { id: 'summaries', label: 'Accounts & P&L' },
            {
              id: 'reconciliation',
              label: `Reconciliation${unreconciledCount > 0 ? ` (${unreconciledCount})` : ''}`,
              title: unreconciledCount > 0 ? unreconciledLabel : undefined,
            },
          ]}
        />
        <p className="text-xs text-zinc-400">{tabDescription}</p>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'transactions' ? (
        transactions.length === 0 ? (
          <EmptyState
            icon={Landmark}
            title="No finance transactions in this period"
            description="The ledger lists every income, expense, transfer and refund in the selected period. Add an entry, or reconcile a posted rent receipt or POS sale, to get started."
            primaryAction={
              <Button
                variant="primary"
                size="lg"
                onClick={() => openNewTransaction('expense')}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add income or expense</span>
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {transactions.map((tx) => {
              const meta = TX_TYPE_META[tx.transactionType];
              return (
                <Card
                  key={tx.id}
                  padding="md"
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-zinc-400">
                        {tx.transactionNumber}
                      </span>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      <Badge variant={tx.status === 'posted' ? 'success' : 'neutral'}>
                        {tx.status}
                      </Badge>
                      {tx.sourceType !== 'manual' && (
                        <Badge variant="neutral">{tx.sourceType.replace('_', ' ')}</Badge>
                      )}
                      {tx.categoryName && <Badge variant="neutral">{tx.categoryName}</Badge>}
                    </div>

                    <div className="text-sm font-semibold text-zinc-100">
                      {tx.transactionType === 'transfer'
                        ? `${tx.accountName} → ${tx.transferAccountName}`
                        : tx.counterparty || tx.categoryName || tx.accountName}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                      <span className="font-mono">{tx.transactionDate}</span>
                      <span>Account: {tx.accountName}</span>
                      <span>{tx.paymentMethod}</span>
                      {tx.propertyName && <span>Property: {tx.propertyName}</span>}
                      {tx.businessName && <span>Business: {tx.businessName}</span>}
                      {tx.leaseNumber && <span>Lease: {tx.leaseNumber}</span>}
                      {tx.referenceNumber && <span>Ref: {tx.referenceNumber}</span>}
                      {(tx.attachmentName || tx.attachmentUrl) && (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <Paperclip className="w-3 h-3" aria-hidden="true" />
                          <span>{tx.attachmentName || 'Attachment'}</span>
                        </span>
                      )}
                    </div>
                    {tx.reversalReason && (
                      <p className="text-xs text-rose-300">
                        Reversed: {tx.reversalReason}
                      </p>
                    )}
                    {tx.notes && <p className="text-xs text-zinc-400">{tx.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
                    <div
                      className={`text-lg font-bold tabular-nums ${
                        tx.status === 'reversed'
                          ? 'text-zinc-500 line-through'
                          : tx.transactionType === 'income'
                            ? 'text-emerald-400'
                            : tx.transactionType === 'expense' ||
                                tx.transactionType === 'refund'
                              ? 'text-rose-300'
                              : 'text-zinc-100'
                      }`}
                    >
                      {tx.transactionType === 'expense' || tx.transactionType === 'refund'
                        ? `-${formatPaise(tx.amountPaise)}`
                        : formatPaise(tx.amountPaise)}
                    </div>

                    {tx.status === 'posted' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {tx.sourceType === 'manual' || tx.sourceType === 'correction' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setCorrectTarget(tx);
                              setCorrDate(tx.transactionDate);
                              setCorrAmountRupees((tx.amountPaise / 100).toFixed(2));
                              setCorrAccountId(tx.accountId);
                              setCorrCategoryId(tx.categoryId || '');
                              setCorrCounterparty(tx.counterparty || '');
                              setCorrReason('');
                            }}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Correct</span>
                          </Button>
                        ) : null}
                        {tx.transactionType === 'income' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setRefundTarget(tx);
                              setRefundAmountRupees((tx.amountPaise / 100).toFixed(2));
                              setRefundAccountId(tx.accountId);
                              setRefundMethod(tx.paymentMethod);
                              setRefundReason('');
                            }}
                          >
                            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Refund</span>
                          </Button>
                        )}
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setReverseTarget(tx);
                            setReverseReason('');
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reverse</span>
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : tab === 'summaries' ? (
        <div className="space-y-6">
          {/* Accounts & Categories */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card padding="md" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-zinc-100">
                  Financial accounts
                </h2>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsAccountOpen(true)}
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>New account</span>
                </Button>
              </div>
              <div className="space-y-2.5">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-100">{acc.name}</div>
                      <div className="text-xs text-zinc-400 uppercase">{acc.accountType}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-zinc-100 tabular-nums">
                        {formatPaise(acc.currentBalancePaise)}
                      </div>
                      <div className="text-[11px] text-zinc-500 tabular-nums">
                        Opening: {formatPaise(acc.openingBalancePaise)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card padding="md" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-zinc-100">
                  Category summary
                </h2>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsCategoryOpen(true)}
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>New category</span>
                </Button>
              </div>
              {summary && summary.byCategory.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  No posted income or expense categories in this period.
                </p>
              ) : (
                <div className="space-y-2">
                  {summary?.byCategory.map((c) => (
                    <div
                      key={c.categoryId}
                      className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant={c.kind === 'income' ? 'success' : 'danger'}>
                          {c.kind}
                        </Badge>
                        <span className="font-medium text-zinc-100">{c.categoryName}</span>
                      </div>
                      <span className="font-semibold text-zinc-100 tabular-nums">
                        {formatPaise(c.totalPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Property & Business Summaries */}
          {summary && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card padding="md" className="space-y-3">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-zinc-100">
                    Property cash flow
                  </h2>
                </div>
                {summary.byProperty.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    No property-allocated transactions or rent payments in this period.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {summary.byProperty.map((p) => (
                      <div
                        key={p.entityId}
                        className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-semibold text-zinc-100">{p.entityName}</span>
                        <div className="flex items-center gap-3 tabular-nums">
                          <span className="text-emerald-400">+{formatPaise(p.incomePaise)}</span>
                          <span className="text-rose-300">-{formatPaise(p.expensePaise)}</span>
                          <span className="font-bold text-zinc-100">
                            Net {formatPaise(p.netPaise)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card padding="md" className="space-y-3">
                <div className="flex items-center gap-2">
                  <ArrowUpDown className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-zinc-100">
                    Business cash flow
                  </h2>
                </div>
                {summary.byBusiness.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    No business-allocated transactions, POS sales, or shop expenses in this period.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {summary.byBusiness.map((b) => (
                      <div
                        key={b.entityId}
                        className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-semibold text-zinc-100">{b.entityName}</span>
                        <div className="flex items-center gap-3 tabular-nums">
                          <span className="text-emerald-400">+{formatPaise(b.incomePaise)}</span>
                          <span className="text-rose-300">-{formatPaise(b.expensePaise)}</span>
                          <span className="font-bold text-zinc-100">
                            Net {formatPaise(b.netPaise)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      ) : (
        /* Reconciliation Tab */
        <div className="space-y-6">
          <Card padding="md" className="border-emerald-500/25 bg-emerald-500/[0.03] space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Anti-Double-Counting Reconciliation Rules</span>
            </div>
            <p className="text-xs text-zinc-300">
              Posted Rent Receipts, completed POS Sales, and Shop Expenses are automatically
              included once in Operating Cash Flow. Posting a record here deposits/withdraws it on
              a specific Cash, Bank, or UPI account without counting the revenue or expense a second
              time. Reversed items and refundable security deposits are excluded from operating P&amp;L.
            </p>
          </Card>

          {reconciliation && (
            <>
              {/* Security Deposits Summary */}
              <Card padding="md" className="space-y-3">
                <h2 className="text-base font-semibold text-zinc-100">
                  Security deposits (non-operating liability)
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                    <div className="text-zinc-400">Received</div>
                    <div className="text-sm font-bold text-zinc-100 mt-1">
                      {formatPaise(reconciliation.deposits.receivedPaise)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                    <div className="text-zinc-400">Refunded</div>
                    <div className="text-sm font-bold text-zinc-100 mt-1">
                      {formatPaise(reconciliation.deposits.refundedPaise)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                    <div className="text-zinc-400">Deducted</div>
                    <div className="text-sm font-bold text-zinc-100 mt-1">
                      {formatPaise(reconciliation.deposits.deductedPaise)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                    <div className="text-zinc-400">Net held delta</div>
                    <div className="text-sm font-bold text-emerald-400 mt-1">
                      {formatPaise(reconciliation.deposits.netHeldPaise)}
                    </div>
                  </div>
                </div>
              </Card>

              {/* Rent Payments Reconciliation */}
              <Card padding="md" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-zinc-100">
                      Rent payment receipts
                    </h2>
                    <p className="text-xs text-zinc-400 tabular-nums">
                      Posted: {reconciliation.rentPayments.totalCount} (
                      {formatPaise(reconciliation.rentPayments.totalPaise)}) · Linked to accounts:{' '}
                      {reconciliation.rentPayments.linkedCount} · Unlinked:{' '}
                      {reconciliation.rentPayments.unlinkedCount}
                    </p>
                  </div>
                  {reconciliation.rentPayments.unlinkedCount === 0 && (
                    <Badge variant="success">
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                      All rent receipts reconciled
                    </Badge>
                  )}
                </div>
                {reconciliation.rentPayments.unlinkedItems.length > 0 && (
                  <div className="space-y-2">
                    {reconciliation.rentPayments.unlinkedItems.map((rp) => (
                      <div
                        key={rp.id}
                        className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <span className="font-mono text-zinc-300 font-semibold">
                            {rp.receiptNumber}
                          </span>{' '}
                          · <span className="text-zinc-100">{rp.tenantName}</span>
                          {rp.leaseNumber ? ` (${rp.leaseNumber})` : ''}
                          <div className="text-zinc-400 mt-0.5 font-mono">
                            {rp.paymentDate} · {rp.paymentMethod}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-emerald-400 tabular-nums">
                            {formatPaise(rp.amountPaise)}
                          </span>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setReconcileTarget({
                                source: 'rent_payment',
                                id: rp.id,
                                label: rp.receiptNumber,
                                amountPaise: rp.amountPaise,
                              });
                              setReconcileAccountId(accounts[0]?.id || '');
                            }}
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Post to account</span>
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* POS Sales & Shop Expenses Reconciliation */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card padding="md" className="space-y-3">
                  <div>
                    <h2 className="text-base font-semibold text-zinc-100">POS sales orders</h2>
                    <p className="text-xs text-zinc-400 tabular-nums">
                      Total: {reconciliation.posSales.totalCount} (
                      {formatPaise(reconciliation.posSales.totalPaise)}) · Unlinked:{' '}
                      {reconciliation.posSales.unlinkedCount}
                    </p>
                  </div>
                  {reconciliation.posSales.unlinkedItems.map((o) => (
                    <div
                      key={o.id}
                      className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-mono text-zinc-200">{o.orderNumber}</div>
                        <div className="text-zinc-400">
                          {o.businessName} · {o.orderDate}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-emerald-400 tabular-nums">
                          {formatPaise(o.totalPaise)}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setReconcileTarget({
                              source: 'pos_sale',
                              id: o.id,
                              label: o.orderNumber,
                              amountPaise: o.totalPaise,
                            });
                            setReconcileAccountId(accounts[0]?.id || '');
                          }}
                        >
                          Post
                        </Button>
                      </div>
                    </div>
                  ))}
                </Card>

                <Card padding="md" className="space-y-3">
                  <div>
                    <h2 className="text-base font-semibold text-zinc-100">
                      Shop register expenses
                    </h2>
                    <p className="text-xs text-zinc-400 tabular-nums">
                      Total: {reconciliation.shopExpenses.totalCount} (
                      {formatPaise(reconciliation.shopExpenses.totalPaise)}) · Unlinked:{' '}
                      {reconciliation.shopExpenses.unlinkedCount}
                    </p>
                  </div>
                  {reconciliation.shopExpenses.unlinkedItems.map((e) => (
                    <div
                      key={e.id}
                      className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="text-zinc-200 font-medium">{e.payee}</div>
                        <div className="text-zinc-400">
                          {e.businessName} · {e.expenseDate} · {e.category}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-rose-300 tabular-nums">
                          {formatPaise(e.amountPaise)}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setReconcileTarget({
                              source: 'shop_expense',
                              id: e.id,
                              label: `${e.payee} (${e.expenseDate})`,
                              amountPaise: e.amountPaise,
                            });
                            setReconcileAccountId(accounts[0]?.id || '');
                          }}
                        >
                          Post
                        </Button>
                      </div>
                    </div>
                  ))}
                </Card>
              </div>

              {/* Lodge Payments Reconciliation */}
              {reconciliation.lodgePayments && (
                <Card padding="md" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-zinc-100">
                        Lodge &amp; guesthouse receipts
                      </h2>
                      <p className="text-xs text-zinc-400 tabular-nums">
                        Posted: {reconciliation.lodgePayments.totalCount} (
                        {formatPaise(reconciliation.lodgePayments.totalPaise)}) · Linked:{' '}
                        {reconciliation.lodgePayments.linkedCount} · Unlinked:{' '}
                        {reconciliation.lodgePayments.unlinkedCount}
                      </p>
                    </div>
                    {reconciliation.lodgePayments.unlinkedCount === 0 && (
                      <Badge variant="success">
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                        All lodge receipts reconciled
                      </Badge>
                    )}
                  </div>
                  {reconciliation.lodgePayments.unlinkedItems.length > 0 && (
                    <div className="space-y-2">
                      {reconciliation.lodgePayments.unlinkedItems.map((lp) => (
                        <div
                          key={lp.id}
                          className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <span className="font-mono text-zinc-300 font-semibold">
                              {lp.receiptNumber}
                            </span>{' '}
                            · <span className="text-zinc-100">{lp.guestName}</span> (
                            {lp.roomIdentifier} · {lp.reservationNumber})
                            <div className="text-zinc-400 mt-0.5 font-mono">
                              {lp.paymentDate} · {lp.paymentMethod}
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-bold text-emerald-400 tabular-nums">
                              {formatPaise(lp.amountPaise)}
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setReconcileTarget({
                                  source: 'lodge_payment',
                                  id: lp.id,
                                  label: lp.receiptNumber,
                                  amountPaise: lp.amountPaise,
                                });
                                setReconcileAccountId(accounts[0]?.id || '');
                              }}
                            >
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Post to account</span>
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {/* Dormitory Collections Reconciliation */}
              {reconciliation.dormPayments && (
                <Card padding="md" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-zinc-100">
                        Dormitory fee collections
                      </h2>
                      <p className="text-xs text-zinc-400 tabular-nums">
                        Posted: {reconciliation.dormPayments.totalCount} (
                        {formatPaise(reconciliation.dormPayments.totalPaise)}) · Linked:{' '}
                        {reconciliation.dormPayments.linkedCount} · Unlinked:{' '}
                        {reconciliation.dormPayments.unlinkedCount}
                      </p>
                    </div>
                    {reconciliation.dormPayments.unlinkedCount === 0 && (
                      <Badge variant="success">
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                        All dormitory receipts reconciled
                      </Badge>
                    )}
                  </div>
                  {reconciliation.dormPayments.unlinkedItems.length > 0 && (
                    <div className="space-y-2">
                      {reconciliation.dormPayments.unlinkedItems.map((dp) => (
                        <div
                          key={dp.id}
                          className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <span className="font-mono text-zinc-300 font-semibold">
                              {dp.receiptNumber}
                            </span>{' '}
                            · <span className="text-zinc-100">{dp.residentName}</span> (
                            {dp.bedIdentifier} · {dp.allocationNumber})
                            <div className="text-zinc-400 mt-0.5 font-mono">
                              {dp.paymentDate} · {dp.paymentMethod}
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-bold text-emerald-400 tabular-nums">
                              {formatPaise(dp.amountPaise)}
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setReconcileTarget({
                                  source: 'dorm_payment',
                                  id: dp.id,
                                  label: dp.receiptNumber,
                                  amountPaise: dp.amountPaise,
                                });
                                setReconcileAccountId(accounts[0]?.id || '');
                              }}
                            >
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Post to account</span>
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </>
          )}
          {!reconciliation && (
            <Card padding="lg" className="text-center text-sm text-zinc-400">
              Organization-wide reconciliation is restricted to Workspace Owners and Organization Accountants. Your scoped transactions and Accounts &amp; P&amp;L tabs remain active.
            </Card>
          )}
        </div>
      )}

      {/* New Transaction Modal */}
      <Modal
        open={isTxOpen}
        onClose={() => setIsTxOpen(false)}
        title="Record finance transaction"
        description="Posted records are immutable; errors are corrected via auditable reversals or corrections."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsTxOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-fin-tx-form" variant="primary" loading={isSavingTx}>
              Post transaction
            </Button>
          </>
        }
      >
        <form id="create-fin-tx-form" onSubmit={handleSaveTransaction} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Type" required>
              <Select
                value={txType}
                onChange={(e) =>
                  setTxType(e.target.value as 'income' | 'expense' | 'transfer')
                }
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="transfer">Account Transfer</option>
              </Select>
            </Field>
            <Field label="Date (IST)" required>
              <DateInput

                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Amount (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={txAmountRupees}
                onChange={(e) => setTxAmountRupees(e.target.value)}
                placeholder="2500.00"
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={txType === 'transfer' ? 'From account' : 'Financial account'} required>
              <Select
                value={txAccountId}
                onChange={(e) => setTxAccountId(e.target.value)}
                required
              >
                {accounts
                  .filter((a) => a.status === 'active')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatPaise(a.currentBalancePaise)})
                    </option>
                  ))}
              </Select>
            </Field>
            {txType === 'transfer' ? (
              <Field label="To account" required>
                <Select
                  value={txTransferAccountId}
                  onChange={(e) => setTxTransferAccountId(e.target.value)}
                  required
                >
                  {accounts
                    .filter((a) => a.status === 'active' && a.id !== txAccountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </Select>
              </Field>
            ) : (
              <Field label="Category" required>
                <Select
                  value={txCategoryId}
                  onChange={(e) => setTxCategoryId(e.target.value)}
                  required
                >
                  {matchingTxCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Payment method">
              <Select
                value={txMethod}
                onChange={(e) => setTxMethod(e.target.value as RentPaymentMethod)}
              >
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CARD">Card</option>
                <option value="OTHER">Other</option>
              </Select>
            </Field>
            <Field label={txType === 'income' ? 'Payer / Source' : 'Payee'}>
              <Input
                value={txCounterparty}
                onChange={(e) => setTxCounterparty(e.target.value)}
                placeholder="BESCOM / Plumber / Vendor"
              />
            </Field>
            <Field label="Reference / UTR">
              <Input
                value={txRef}
                onChange={(e) => setTxRef(e.target.value)}
                placeholder="UTR / Bill No."
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Property allocation">
              <Select
                value={txPropertyId}
                onChange={(e) => setTxPropertyId(e.target.value)}
              >
                <option value="">None (org-wide)</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Business allocation">
              <Select
                value={txBusinessId}
                onChange={(e) => setTxBusinessId(e.target.value)}
              >
                <option value="">None</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Lease allocation">
              <Select value={txLeaseId} onChange={(e) => setTxLeaseId(e.target.value)}>
                <option value="">None</option>
                {leases.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.leaseNumber} — {l.tenantName}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Receipt / Attachment label">
              <Input
                value={txAttachmentName}
                onChange={(e) => setTxAttachmentName(e.target.value)}
                placeholder="Invoice-Nov-2026.pdf"
              />
            </Field>
            <Field label="Attachment URL / Ref">
              <Input
                value={txAttachmentUrl}
                onChange={(e) => setTxAttachmentUrl(e.target.value)}
                placeholder="https://... or drive ref"
              />
            </Field>
          </div>

          <Field label="Notes">
            <Textarea
              value={txNotes}
              onChange={(e) => setTxNotes(e.target.value)}
              placeholder="Optional description"
            />
          </Field>
        </form>
      </Modal>

      {/* Reverse Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={`Reverse ${reverseTarget?.transactionNumber || ''}`}
        description="Marks the posted transaction reversed while preserving the full audit trail."
        footer={
          <>
            <Button variant="ghost" onClick={() => setReverseTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="reverse-fin-form" variant="danger" loading={isReversing}>
              Confirm reversal
            </Button>
          </>
        }
      >
        <form id="reverse-fin-form" onSubmit={handleReverse} className="space-y-4">
          <Field label="Reason" required>
            <Textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Duplicate entry / bounced cheque / entered in error"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Correct Modal */}
      <Modal
        open={Boolean(correctTarget)}
        onClose={() => setCorrectTarget(null)}
        title={`Correct ${correctTarget?.transactionNumber || ''}`}
        description="Supersedes the original entry (marked reversed) and posts a new corrected audit record."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCorrectTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="correct-fin-form" variant="primary" loading={isCorrecting}>
              Post correction
            </Button>
          </>
        }
      >
        <form id="correct-fin-form" onSubmit={handleCorrect} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Corrected date (IST)" required>
              <DateInput

                value={corrDate}
                onChange={(e) => setCorrDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Corrected amount (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={corrAmountRupees}
                onChange={(e) => setCorrAmountRupees(e.target.value)}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Account">
              <Select
                value={corrAccountId}
                onChange={(e) => setCorrAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            {correctTarget?.transactionType !== 'transfer' && (
              <Field label="Category">
                <Select
                  value={corrCategoryId}
                  onChange={(e) => setCorrCategoryId(e.target.value)}
                >
                  {categories
                    .filter(
                      (c) =>
                        c.kind ===
                        (correctTarget?.transactionType === 'expense' ? 'expense' : 'income'),
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </Select>
              </Field>
            )}
          </div>
          <Field label="Counterparty">
            <Input
              value={corrCounterparty}
              onChange={(e) => setCorrCounterparty(e.target.value)}
            />
          </Field>
          <Field label="Reason for correction" required>
            <Textarea
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Explain why this entry is being corrected"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={`Refund ${refundTarget?.transactionNumber || ''}`}
        description="Creates an auditable refund entry linked to the original income receipt."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRefundTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="refund-fin-form" variant="primary" loading={isRefunding}>
              Issue refund
            </Button>
          </>
        }
      >
        <form id="refund-fin-form" onSubmit={handleRefund} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Refund amount (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={refundAmountRupees}
                onChange={(e) => setRefundAmountRupees(e.target.value)}
                required
              />
            </Field>
            <Field label="Paid from account">
              <Select
                value={refundAccountId}
                onChange={(e) => setRefundAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Refund method">
            <Select
              value={refundMethod}
              onChange={(e) => setRefundMethod(e.target.value as RentPaymentMethod)}
            >
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CASH">Cash</option>
            </Select>
          </Field>
          <Field label="Reason" required>
            <Textarea
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Overpayment refund / cancellation"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* New Account Modal */}
      <Modal
        open={isAccountOpen}
        onClose={() => setIsAccountOpen(false)}
        title="Add financial account"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsAccountOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-fin-acc-form" variant="primary" loading={isSavingAcc}>
              Create account
            </Button>
          </>
        }
      >
        <form id="new-fin-acc-form" onSubmit={handleCreateAccount} className="space-y-4">
          <Field label="Account name" required>
            <Input
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder="ICICI Property Current A/C"
              required
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Account type">
              <Select
                value={accType}
                onChange={(e) => setAccType(e.target.value as FinanceAccountType)}
              >
                <option value="bank">Bank Account</option>
                <option value="cash">Cash Drawer</option>
                <option value="upi">UPI Wallet</option>
                <option value="card_terminal">Card Terminal</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Opening balance (₹)">
              <Input
                type="number"
                step="0.01"
                value={accOpeningRupees}
                onChange={(e) => setAccOpeningRupees(e.target.value)}
              />
            </Field>
          </div>
        </form>
      </Modal>

      {/* New Category Modal */}
      <Modal
        open={isCategoryOpen}
        onClose={() => setIsCategoryOpen(false)}
        title="Add category"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsCategoryOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-fin-cat-form" variant="primary" loading={isSavingCat}>
              Create category
            </Button>
          </>
        }
      >
        <form id="new-fin-cat-form" onSubmit={handleCreateCategory} className="space-y-4">
          <Field label="Category name" required>
            <Input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Solar & Borewell Maintenance"
              required
            />
          </Field>
          <Field label="Kind">
            <Select
              value={catKind}
              onChange={(e) => setCatKind(e.target.value as FinanceCategoryKind)}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </Select>
          </Field>
        </form>
      </Modal>

      {/* Reconcile Source Modal */}
      <Modal
        open={Boolean(reconcileTarget)}
        onClose={() => setReconcileTarget(null)}
        title={`Post ${reconcileTarget?.label || ''} to account`}
        description="Updates your selected account balance without double-counting operating income or expenses."
        footer={
          <>
            <Button variant="ghost" onClick={() => setReconcileTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="reconcile-form" variant="primary" loading={isReconciling}>
              Confirm posting
            </Button>
          </>
        }
      >
        <form id="reconcile-form" onSubmit={handleConfirmReconcile} className="space-y-4">
          <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs flex justify-between">
            <span className="text-zinc-400">Amount</span>
            <span className="font-bold text-zinc-100 tabular-nums">
              {reconcileTarget ? formatPaise(reconcileTarget.amountPaise) : ''}
            </span>
          </div>
          <Field label="Target account" required>
            <Select
              value={reconcileAccountId}
              onChange={(e) => setReconcileAccountId(e.target.value)}
              required
            >
              {accounts
                .filter((a) => a.status === 'active')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatPaise(a.currentBalancePaise)})
                  </option>
                ))}
            </Select>
          </Field>
        </form>
      </Modal>
    </main>
  );
}

export default function FinancePage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      }
    >
      <FinancePageContent />
    </Suspense>
  );
}
