'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  History,
  IndianRupee,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  Lease,
  RentCharge,
  RentChargeStatus,
  RentChargeType,
  RentPayment,
  RentPaymentMethod,
  RentSummary,
  Tenant,
} from '@/types';
import {
  addChargeAdjustment,
  allocateRentPayment,
  createManualCharge,
  fetchLeases,
  fetchRentCharge,
  fetchRentCharges,
  fetchRentPayments,
  fetchRentSummary,
  fetchTenants,
  formatPaise,
  generateRentCharges,
  recordRentPayment,
  reverseRentPayment,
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
  LinkButton,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
  type BadgeVariant,
} from '@/components/ui';

type ActiveTab = 'charges' | 'payments' | 'expiring';

const CHARGE_STATUS_META: Record<RentChargeStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: 'Pending', variant: 'warning' },
  partially_paid: { label: 'Partially paid', variant: 'accent' },
  paid: { label: 'Paid', variant: 'success' },
  waived: { label: 'Waived', variant: 'neutral' },
  void: { label: 'Void', variant: 'neutral' },
};

function todayKolkataInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysYmdClient(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function RentPageContent() {
  const searchParams = useSearchParams();
  const toast = useToast();

  const initialTenantFilter = searchParams.get('tenantId') || '';
  const initialLeaseFilter = searchParams.get('leaseId') || '';

  const [tab, setTab] = useState<ActiveTab>('charges');
  const [summary, setSummary] = useState<RentSummary | null>(null);
  const [charges, setCharges] = useState<RentCharge[]>([]);
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [leases, setLeases] = useState<Lease[]>([]);
  const [expiringLeases, setExpiringLeases] = useState<Lease[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chargeFilter, setChargeFilter] = useState<'all' | 'overdue' | 'upcoming'>('all');
  const [tenantFilter, setTenantFilter] = useState(initialTenantFilter);
  const [leaseFilter, setLeaseFilter] = useState(initialLeaseFilter);

  // Generate Charges Modal
  const [isGenOpen, setIsGenOpen] = useState(false);
  const [genLeaseId, setGenLeaseId] = useState('');
  const [genUpToDate, setGenUpToDate] = useState(todayKolkataInput);
  const [isGenerating, setIsGenerating] = useState(false);

  // Manual Charge Modal
  const [isManualOpen, setIsManualOpen] = useState(false);
  const [manualLeaseId, setManualLeaseId] = useState('');
  const [manualChargeType, setManualChargeType] = useState<RentChargeType>('utility');
  const [manualPeriodStart, setManualPeriodStart] = useState(todayKolkataInput);
  const [manualPeriodEnd, setManualPeriodEnd] = useState(todayKolkataInput);
  const [manualDueDate, setManualDueDate] = useState(todayKolkataInput);
  const [manualAmountRupees, setManualAmountRupees] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [isSavingManual, setIsSavingManual] = useState(false);

  // Charge Detail Modal
  const [detailCharge, setDetailCharge] = useState<RentCharge | null>(null);
  const [isChargeDetailLoading, setIsChargeDetailLoading] = useState(false);

  // Printable Receipt Modal
  const [receiptTarget, setReceiptTarget] = useState<RentPayment | null>(null);

  // Record Payment Modal
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [payTenantId, setPayTenantId] = useState('');
  const [payLeaseId, setPayLeaseId] = useState('');
  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payDate, setPayDate] = useState(todayKolkataInput);
  const [payMethod, setPayMethod] = useState<RentPaymentMethod>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payMode, setPayMode] = useState<'auto' | 'specific' | 'unallocated'>('auto');
  const [payChargeId, setPayChargeId] = useState('');
  const [isSavingPay, setIsSavingPay] = useState(false);

  // Adjustment Modal
  const [adjustTarget, setAdjustTarget] = useState<RentCharge | null>(null);
  const [adjType, setAdjType] = useState<'waiver' | 'discount' | 'late_fee' | 'correction'>(
    'discount',
  );
  const [adjAmountRupees, setAdjAmountRupees] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [isSavingAdj, setIsSavingAdj] = useState(false);

  // Reverse Payment Modal
  const [reverseTarget, setReverseTarget] = useState<RentPayment | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [isReversing, setIsReversing] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [sumData, chargeRows, paymentRows, tenantRows, leaseRows, expRows] =
        await Promise.all([
          fetchRentSummary(7),
          fetchRentCharges({
            tenantId: tenantFilter || undefined,
            leaseId: leaseFilter || undefined,
            overdueOnly: chargeFilter === 'overdue',
          }),
          fetchRentPayments({
            tenantId: tenantFilter || undefined,
            leaseId: leaseFilter || undefined,
          }),
          fetchTenants({ status: 'active' }),
          fetchLeases({ status: 'active' }),
          fetchLeases({ expiringWithinDays: 30 }),
        ]);

      setSummary(sumData);
      setCharges(chargeRows);
      setPayments(paymentRows);
      setTenants(tenantRows);
      setLeases(leaseRows);
      setExpiringLeases(expRows);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to load rent and arrears data.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [tenantFilter, leaseFilter, chargeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openPaymentForCharge = (c: RentCharge) => {
    setPayTenantId(c.tenantId);
    setPayLeaseId(c.leaseId);
    setPayChargeId(c.id);
    setPayMode('specific');
    setPayAmountRupees((c.balancePaise / 100).toFixed(2));
    setPayDate(todayKolkataInput());
    setPayMethod('UPI');
    setPayRef('');
    setPayNotes('');
    setIsPayOpen(true);
  };

  const openNewPayment = () => {
    const firstTenant = tenantFilter || tenants[0]?.id || '';
    setPayTenantId(firstTenant);
    setPayLeaseId(leaseFilter || '');
    setPayChargeId('');
    setPayMode('auto');
    setPayAmountRupees('');
    setPayDate(todayKolkataInput());
    setPayMethod('UPI');
    setPayRef('');
    setPayNotes('');
    setIsPayOpen(true);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsGenerating(true);
    try {
      const result = await generateRentCharges({
        leaseId: genLeaseId || undefined,
        upToDate: genUpToDate || undefined,
      });
      toast.success(
        'Rent bills updated',
        result.createdCount > 0
          ? `Created ${result.createdCount} new rent bill(s).`
          : 'All bills up to that date are already created.',
      );
      setIsGenOpen(false);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Generation failed',
        err instanceof Error ? err.message : 'Unable to create rent bills.',
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTenantId) {
      toast.error('Tenant required', 'Select a tenant first.');
      return;
    }
    const amountPaise = rupeesToPaiseExact(payAmountRupees);
    if (Number.isNaN(amountPaise) || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive payment amount in ₹.');
      return;
    }

    setIsSavingPay(true);
    try {
      const receipt = await recordRentPayment({
        tenantId: payTenantId,
        leaseId: payLeaseId || undefined,
        paymentDate: payDate,
        amountPaise,
        paymentMethod: payMethod,
        referenceNumber: payRef.trim() || undefined,
        notes: payNotes.trim() || undefined,
        autoAllocate: payMode === 'auto',
        allocations:
          payMode === 'specific' && payChargeId
            ? [{ chargeId: payChargeId, amountPaise }]
            : undefined,
      });
      toast.success(
        `Receipt ${receipt.receiptNumber} issued`,
        receipt.unallocatedPaise > 0
          ? `${formatPaise(receipt.allocatedPaise)} allocated, ${formatPaise(receipt.unallocatedPaise)} unallocated.`
          : `${formatPaise(receipt.amountPaise)} recorded.`,
      );
      setIsPayOpen(false);
      setTab('payments');
      setReceiptTarget(receipt);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Payment failed',
        err instanceof Error ? err.message : 'Unable to record payment.',
      );
    } finally {
      setIsSavingPay(false);
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const rawPaise = rupeesToPaiseExact(adjAmountRupees);
    if (Number.isNaN(rawPaise) || rawPaise === 0) {
      toast.error('Invalid amount', 'Enter a non-zero amount in ₹.');
      return;
    }

    const signedPaise =
      adjType === 'waiver' || adjType === 'discount'
        ? -Math.abs(rawPaise)
        : adjType === 'late_fee'
          ? Math.abs(rawPaise)
          : rawPaise;

    setIsSavingAdj(true);
    try {
      await addChargeAdjustment(adjustTarget.id, {
        adjustmentType: adjType,
        amountPaise: signedPaise,
        reason: adjReason.trim(),
      });
      toast.success('Adjustment recorded', adjustTarget.chargeNumber);
      setAdjustTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Adjustment failed',
        err instanceof Error ? err.message : 'Unable to save adjustment.',
      );
    } finally {
      setIsSavingAdj(false);
    }
  };

  const handleAutoAllocateUnallocated = async (payment: RentPayment) => {
    try {
      const updated = await allocateRentPayment(payment.id, { autoAllocate: true });
      toast.success(
        'Credit allocated',
        `${formatPaise(updated.allocatedPaise - payment.allocatedPaise)} applied to open charges.`,
      );
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Allocation failed',
        err instanceof Error ? err.message : 'Unable to allocate credit.',
      );
    }
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) return;
    setIsReversing(true);
    try {
      await reverseRentPayment(reverseTarget.id, reverseReason.trim());
      toast.success(
        `Receipt ${reverseTarget.receiptNumber} reversed`,
        'Charge balances restored cleanly.',
      );
      setReverseTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Reversal failed',
        err instanceof Error ? err.message : 'Unable to reverse payment.',
      );
    } finally {
      setIsReversing(false);
    }
  };

  const openChargeDetails = async (chargeId: string) => {
    setIsChargeDetailLoading(true);
    try {
      const full = await fetchRentCharge(chargeId);
      setDetailCharge(full);
    } catch (err: unknown) {
      toast.error(
        'Failed to load charge',
        err instanceof Error ? err.message : 'Unable to fetch charge details.',
      );
    } finally {
      setIsChargeDetailLoading(false);
    }
  };

  const handleCreateManualCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualLeaseId) {
      toast.error('Lease required', 'Select an active lease first.');
      return;
    }
    const baseAmountPaise = rupeesToPaiseExact(manualAmountRupees);
    if (Number.isNaN(baseAmountPaise) || baseAmountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive charge amount in ₹.');
      return;
    }
    if (manualPeriodEnd < manualPeriodStart) {
      toast.error('Invalid period', 'Period end date cannot be earlier than start date.');
      return;
    }

    setIsSavingManual(true);
    try {
      const created = await createManualCharge({
        leaseId: manualLeaseId,
        chargeType: manualChargeType,
        periodStart: manualPeriodStart,
        periodEnd: manualPeriodEnd,
        dueDate: manualDueDate,
        baseAmountPaise,
        notes: manualNotes.trim() || undefined,
      });
      toast.success('Charge created', `${created.chargeNumber} · ${formatPaise(created.netAmountPaise)}`);
      setIsManualOpen(false);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Failed to create charge',
        err instanceof Error ? err.message : 'Unable to create manual charge.',
      );
    } finally {
      setIsSavingManual(false);
    }
  };

  const visibleCharges = useMemo(() => {
    if (chargeFilter !== 'upcoming') return charges;
    const today = summary?.asOfDate ?? todayKolkataInput();
    const horizon = addDaysYmdClient(today, 7);
    return charges.filter(
      (c) =>
        (c.status === 'pending' || c.status === 'partially_paid') &&
        !c.isOverdue &&
        c.dueDate >= today &&
        c.dueDate <= horizon,
    );
  }, [charges, chargeFilter, summary?.asOfDate]);

  const tenantLeases = useMemo(
    () => leases.filter((l) => !payTenantId || l.tenantId === payTenantId),
    [leases, payTenantId],
  );

  const openTenantCharges = useMemo(
    () =>
      charges.filter(
        (c) =>
          (!payTenantId || c.tenantId === payTenantId) &&
          (c.status === 'pending' || c.status === 'partially_paid') &&
          c.balancePaise > 0,
      ),
    [charges, payTenantId],
  );

  return (
    <main
      id="main-content"
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <PageHeader
        title="Rent & Arrears"
        description={
          summary
            ? `Rent schedules, receipts, and overdue tracking as of ${summary.asOfDate} (${summary.timezone}).`
            : 'Rent schedules, receipts, and overdue tracking (Asia/Kolkata).'
        }
        actions={
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex flex-col items-end gap-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setGenLeaseId(leaseFilter || '');
                  setGenUpToDate(todayKolkataInput());
                  setIsGenOpen(true);
                }}
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                <span>Create monthly rent bills</span>
              </Button>
              <span className="text-[11px] text-zinc-400">Builds bills from lease terms</span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setManualLeaseId(leaseFilter || leases[0]?.id || '');
                  setManualChargeType('utility');
                  const today = todayKolkataInput();
                  setManualPeriodStart(today);
                  setManualPeriodEnd(today);
                  setManualDueDate(today);
                  setManualAmountRupees('');
                  setManualNotes('');
                  setIsManualOpen(true);
                }}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add one-off charge</span>
              </Button>
              <span className="text-[11px] text-zinc-400">For utilities, fees, or extras</span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Button variant="primary" size="sm" onClick={openNewPayment}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Receive rent payment</span>
              </Button>
              <span className="text-[11px] text-zinc-400">Record money received from a tenant</span>
            </div>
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

      {/* Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Total outstanding</span>
              <IndianRupee className="w-4 h-4 text-amber-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-zinc-100 tabular-nums">
              {formatPaise(summary.totalOutstandingPaise)}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Across {summary.activeLeasesCount} active lease(s)
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Overdue arrears</span>
              <AlertTriangle className="w-4 h-4 text-rose-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-rose-300 tabular-nums">
              {formatPaise(summary.totalOverduePaise)}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              {summary.overdueChargesCount} overdue charge(s)
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Upcoming (7d)</span>
              <CalendarClock className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-zinc-100 tabular-nums">
              {formatPaise(summary.upcomingDuePaise)}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              {summary.upcomingDueCount} due within 7 days
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Collected this month</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums">
              {formatPaise(summary.collectedThisMonthPaise)}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                Unallocated credit
                <InfoHint
                  label="About unallocated credit"
                  text="Money received that has not yet been matched to a rent bill."
                />
              </span>
              : {formatPaise(summary.unallocatedCreditPaise)}
            </p>
          </Card>
        </div>
      )}

      {/* Tabs + Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 w-fit">
          <button
            type="button"
            onClick={() => setTab('charges')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'charges'
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Charges ({charges.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('payments')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'payments'
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Receipts ({payments.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('expiring')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'expiring'
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Expiring leases ({expiringLeases.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
            aria-label="Filter by tenant"
            className="w-44"
          >
            <option value="">All tenants</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>

          {tab === 'charges' && (
            <div className="flex items-center gap-1.5">
              <Button
                variant={chargeFilter === 'overdue' ? 'danger' : 'secondary'}
                size="sm"
                onClick={() =>
                  setChargeFilter((prev) => (prev === 'overdue' ? 'all' : 'overdue'))
                }
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Overdue only</span>
              </Button>
              <Button
                variant={chargeFilter === 'upcoming' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() =>
                  setChargeFilter((prev) => (prev === 'upcoming' ? 'all' : 'upcoming'))
                }
              >
                <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upcoming (7d)</span>
              </Button>
            </div>
          )}

          {(tenantFilter || leaseFilter) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setTenantFilter('');
                setLeaseFilter('');
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      </div>

      {/* R3: plain-language guide to the tabs */}
      <p className="text-xs text-zinc-400">
        Charges are rent bills. Receipts are payments you have recorded.
      </p>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'charges' ? (
        visibleCharges.length === 0 ? (
          <EmptyState
            icon={IndianRupee}
            title="No rent bills found"
            description={
              leases.length === 0
                ? 'Create an active lease first, then generate rent schedules.'
                : chargeFilter !== 'all'
                  ? 'No charges match the selected due-status filter.'
                  : 'Click "Create monthly rent bills" to build bills reproducibly from your active lease terms.'
            }
            primaryAction={
              leases.length === 0 ? (
                <LinkButton href="/leases?new=1" variant="primary" size="lg">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Create a lease</span>
                </LinkButton>
              ) : chargeFilter !== 'all' ? (
                <Button variant="secondary" size="lg" onClick={() => setChargeFilter('all')}>
                  Show all charges
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => {
                    setGenLeaseId('');
                    setGenUpToDate(todayKolkataInput());
                    setIsGenOpen(true);
                  }}
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Create monthly rent bills</span>
                </Button>
              )
            }
          />
        ) : (
          <div className="space-y-3">
            {visibleCharges.map((c) => {
              const meta = CHARGE_STATUS_META[c.status];
              return (
                <Card
                  key={c.id}
                  padding="md"
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-zinc-400">
                        {c.chargeNumber}
                      </span>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      <Badge variant="neutral">{c.chargeType.replace('_', ' ')}</Badge>
                      {c.isOverdue && (
                        <Badge variant="danger">{c.daysOverdue}d overdue</Badge>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-zinc-100">
                      {c.tenantName} ·{' '}
                      <span className="text-zinc-400 font-normal">{c.leaseNumber}</span>
                    </div>
                    <div className="text-xs text-zinc-400 font-mono">
                      Period: {c.periodStart} → {c.periodEnd} · Due: {c.dueDate}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4 shrink-0">
                    <div className="text-xs space-y-0.5 lg:text-right tabular-nums">
                      <div className="text-zinc-400">
                        Net: <span className="text-zinc-200 font-medium">{formatPaise(c.netAmountPaise)}</span>
                        {c.adjustmentPaise !== 0 && (
                          <span className="ml-1 text-zinc-400">
                            (adj {formatPaise(c.adjustmentPaise)})
                          </span>
                        )}
                      </div>
                      <div className="text-zinc-400">
                        Paid: <span className="text-emerald-400">{formatPaise(c.paidAmountPaise)}</span> ·
                        Balance:{' '}
                        <span
                          className={
                            c.balancePaise > 0
                              ? 'text-amber-300 font-semibold'
                              : 'text-zinc-300'
                          }
                        >
                          {formatPaise(c.balancePaise)}
                        </span>
                      </div>
                    </div>

                    {c.status !== 'void' && (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openChargeDetails(c.id)}
                        >
                          <History className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Details</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setAdjustTarget(c);
                            setAdjType('discount');
                            setAdjAmountRupees('');
                            setAdjReason('');
                          }}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Adjust</span>
                        </Button>
                        {c.balancePaise > 0 && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => openPaymentForCharge(c)}
                          >
                            Collect
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : tab === 'payments' ? (
        payments.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No payment receipts yet"
            description="Record rent payments to issue receipts, allocate against charges, and track unallocated credits."
            primaryAction={
              <Button variant="primary" size="lg" onClick={openNewPayment}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Receive first payment</span>
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {payments.map((p) => (
              <Card
                key={p.id}
                padding="md"
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-zinc-300 font-semibold">
                      {p.receiptNumber}
                    </span>
                    <Badge variant={p.status === 'posted' ? 'success' : 'danger'}>
                      {p.status}
                    </Badge>
                    <Badge variant="neutral">{p.paymentMethod}</Badge>
                    {p.status === 'posted' && p.unallocatedPaise > 0 && (
                      <Badge variant="warning">
                        Unallocated {formatPaise(p.unallocatedPaise)}
                      </Badge>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-zinc-100">
                    {p.tenantName}
                    {p.leaseNumber && (
                      <span className="text-zinc-400 font-normal"> · {p.leaseNumber}</span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-400">
                    Date: <span className="font-mono">{p.paymentDate}</span>
                    {p.referenceNumber ? ` · Ref: ${p.referenceNumber}` : ''}
                    {p.reversalReason ? ` · Reversed: ${p.reversalReason}` : ''}
                  </div>
                  {p.allocations && p.allocations.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {p.allocations.map((a) => (
                        <span
                          key={a.id}
                          className="px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-300 font-mono"
                        >
                          {a.chargeNumber}: {formatPaise(a.amountPaise)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
                  <div className="text-lg font-bold text-zinc-100 tabular-nums">
                    {formatPaise(p.amountPaise)}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setReceiptTarget(p)}
                    >
                      <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Receipt</span>
                    </Button>
                    {p.status === 'posted' && (
                      <>
                        {p.unallocatedPaise > 0 && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleAutoAllocateUnallocated(p)}
                          >
                            Auto-allocate
                          </Button>
                        )}
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setReverseTarget(p);
                            setReverseReason('');
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reverse</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : expiringLeases.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No leases expiring in the next 30 days"
          description="Active leases with end dates in the upcoming 30 days (Asia/Kolkata) will appear here."
        />
      ) : (
        <div className="space-y-3">
          {expiringLeases.map((l) => (
            <Card
              key={l.id}
              padding="md"
              className="flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-zinc-400">{l.leaseNumber}</span>
                  <Badge variant="warning">Ends {l.endDate}</Badge>
                </div>
                <div className="text-sm font-semibold text-zinc-100">{l.tenantName}</div>
                <div className="text-xs text-zinc-400">
                  Rent: {formatPaise(l.monthlyRentPaise)}/mo
                </div>
              </div>
              <Link
                href="/leases"
                className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
              >
                Manage renewal →
              </Link>
            </Card>
          ))}
        </div>
      )}

      {/* Generate Charges Modal */}
      <Modal
        open={isGenOpen}
        onClose={() => setIsGenOpen(false)}
        title="Create monthly rent bills"
        description="Creates bills from your active lease terms up to the date you choose. Running it again will not duplicate bills already created."
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsGenOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="gen-charges-form" variant="primary" loading={isGenerating}>
              Create bills
            </Button>
          </>
        }
      >
        <form id="gen-charges-form" onSubmit={handleGenerate} className="space-y-4">
          <Field label="Lease scope">
            <Select value={genLeaseId} onChange={(e) => setGenLeaseId(e.target.value)}>
              <option value="">All active leases</option>
              {leases.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.leaseNumber} — {l.tenantName}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Generate bills up to this date"
            hint="Example: choose 30 Nov to create every bill due on or before 30 Nov."
          >
            <DateInput

              value={genUpToDate}
              onChange={(e) => setGenUpToDate(e.target.value)}
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={isPayOpen}
        onClose={() => setIsPayOpen(false)}
        title="Receive rent payment"
        description="Issues an immutable receipt. Overpayments are retained as unallocated tenant credit."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsPayOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="record-pay-form" variant="primary" loading={isSavingPay}>
              Issue receipt
            </Button>
          </>
        }
      >
        <form id="record-pay-form" onSubmit={handleRecordPayment} className="space-y-4">
          <p className="text-xs leading-relaxed text-zinc-400 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] px-3 py-2">
            Example: a tenant pays ₹25,000 by UPI on 5 Nov — record it here and a receipt is
            issued automatically.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Tenant" required>
              <Select
                value={payTenantId}
                onChange={(e) => {
                  setPayTenantId(e.target.value);
                  setPayLeaseId('');
                  setPayChargeId('');
                }}
                required
              >
                <option value="">Select tenant...</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Lease (optional)">
              <Select value={payLeaseId} onChange={(e) => setPayLeaseId(e.target.value)}>
                <option value="">Any / tenant-wide</option>
                {tenantLeases.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.leaseNumber}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Amount (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={payAmountRupees}
                onChange={(e) => setPayAmountRupees(e.target.value)}
                required
              />
            </Field>
            <Field label="Payment date" required>
              <DateInput

                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Method" required>
              <Select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as RentPaymentMethod)}
              >
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer (NEFT/IMPS)</option>
                <option value="CASH">Cash</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CARD">Card</option>
                <option value="OTHER">Other</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Allocation rule">
              <Select
                value={payMode}
                onChange={(e) =>
                  setPayMode(e.target.value as 'auto' | 'specific' | 'unallocated')
                }
              >
                <option value="auto">Auto-allocate oldest due first (FIFO)</option>
                <option value="specific">Allocate to a specific charge</option>
                <option value="unallocated">Keep as unallocated advance</option>
              </Select>
            </Field>
            {payMode === 'specific' && (
              <Field label="Target charge" required>
                <Select
                  value={payChargeId}
                  onChange={(e) => setPayChargeId(e.target.value)}
                  required
                >
                  <option value="">Select open charge...</option>
                  {openTenantCharges.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.chargeNumber} ({formatPaise(c.balancePaise)} due)
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Reference / UTR / Cheque No.">
              <Input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UTR123456789"
              />
            </Field>
            <Field label="Notes">
              <Input
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Optional note"
              />
            </Field>
          </div>
        </form>
      </Modal>

      {/* Adjustment Modal */}
      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={`Adjust ${adjustTarget?.chargeNumber || ''}`}
        description="Creates an auditable waiver, discount, late fee, or correction entry."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdjustTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="adjust-form" variant="primary" loading={isSavingAdj}>
              Apply adjustment
            </Button>
          </>
        }
      >
        <form id="adjust-form" onSubmit={handleSaveAdjustment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Adjustment type">
              <Select
                value={adjType}
                onChange={(e) =>
                  setAdjType(
                    e.target.value as 'waiver' | 'discount' | 'late_fee' | 'correction',
                  )
                }
              >
                <option value="discount">Discount (reduces due)</option>
                <option value="waiver">Waiver (reduces due)</option>
                <option value="late_fee">Late fee (increases due)</option>
                <option value="correction">Correction (+/-)</option>
              </Select>
            </Field>
            <Field label="Amount (₹)" required>
              <Input
                type="number"
                step="0.01"
                value={adjAmountRupees}
                onChange={(e) => setAdjAmountRupees(e.target.value)}
                placeholder="500.00"
                required
              />
            </Field>
          </div>
          <Field label="Reason" required>
            <Textarea
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Explain why this adjustment is being applied"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Reverse Payment Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={`Reverse ${reverseTarget?.receiptNumber || ''}`}
        description="Preserves the receipt for audit history and restores allocated charge balances."
        footer={
          <>
            <Button variant="ghost" onClick={() => setReverseTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="reverse-pay-form" variant="danger" loading={isReversing}>
              Confirm reversal
            </Button>
          </>
        }
      >
        <form id="reverse-pay-form" onSubmit={handleReversePayment} className="space-y-4">
          <Field label="Reason for reversal" required>
            <Textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Cheque bounced / wrong amount / duplicate entry"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Manual Charge Modal */}
      <Modal
        open={isManualOpen}
        onClose={() => setIsManualOpen(false)}
        title="Add one-off charge"
        description="Record a one-time bill — such as electricity, a late fee, or a deposit — against an active lease."
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsManualOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="manual-charge-form" variant="primary" loading={isSavingManual}>
              Create charge
            </Button>
          </>
        }
      >
        <form id="manual-charge-form" onSubmit={handleCreateManualCharge} className="space-y-4">
          <p className="text-xs leading-relaxed text-zinc-400 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] px-3 py-2">
            Use this for charges outside the regular monthly rent schedule. Monthly rent bills are
            created separately.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Lease" required>
              <Select
                value={manualLeaseId}
                onChange={(e) => setManualLeaseId(e.target.value)}
                required
              >
                <option value="">Select active lease...</option>
                {leases.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.leaseNumber} — {l.tenantName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Charge type" required>
              <Select
                value={manualChargeType}
                onChange={(e) => setManualChargeType(e.target.value as RentChargeType)}
              >
                <option value="utility">Utility (electricity/water)</option>
                <option value="late_fee">Late fee</option>
                <option value="deposit">Security deposit</option>
                <option value="other">Other</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Period start" required>
              <DateInput

                value={manualPeriodStart}
                onChange={(e) => setManualPeriodStart(e.target.value)}
                required
              />
            </Field>
            <Field label="Period end" required>
              <DateInput

                value={manualPeriodEnd}
                onChange={(e) => setManualPeriodEnd(e.target.value)}
                required
              />
            </Field>
            <Field label="Due date" required>
              <DateInput

                value={manualDueDate}
                onChange={(e) => setManualDueDate(e.target.value)}
                required
              />
            </Field>
          </div>
          <Field label="Amount (₹)" required>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={manualAmountRupees}
              onChange={(e) => setManualAmountRupees(e.target.value)}
              placeholder="1500.00"
              required
            />
          </Field>
          <Field label="Notes">
            <Textarea
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="Meter reading, late fee note, or description"
            />
          </Field>
        </form>
      </Modal>

      {/* Charge Details & Adjustment History Modal */}
      <Modal
        open={Boolean(detailCharge) || isChargeDetailLoading}
        onClose={() => setDetailCharge(null)}
        title={detailCharge ? `Charge ${detailCharge.chargeNumber}` : 'Loading charge...'}
        description={
          detailCharge
            ? `${detailCharge.tenantName || ''} · ${detailCharge.leaseNumber || ''}`
            : undefined
        }
        size="lg"
        footer={
          <Button variant="ghost" onClick={() => setDetailCharge(null)}>
            Close
          </Button>
        }
      >
        {isChargeDetailLoading || !detailCharge ? (
          <Skeleton className="h-40 rounded-xl" />
        ) : (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Base amount</div>
                <div className="text-sm font-bold text-zinc-100 mt-1 tabular-nums">
                  {formatPaise(detailCharge.baseAmountPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Adjustments</div>
                <div className="text-sm font-bold text-zinc-100 mt-1 tabular-nums">
                  {formatPaise(detailCharge.adjustmentPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Paid</div>
                <div className="text-sm font-bold text-emerald-400 mt-1 tabular-nums">
                  {formatPaise(detailCharge.paidAmountPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Balance due</div>
                <div className="text-sm font-bold text-amber-300 mt-1 tabular-nums">
                  {formatPaise(detailCharge.balancePaise)}
                </div>
              </div>
            </div>

            {detailCharge.notes && (
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-300">
                {detailCharge.notes}
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Audit adjustment history
              </h3>
              {(detailCharge.adjustments ?? []).length === 0 ? (
                <p className="text-zinc-400">No adjustments recorded on this charge.</p>
              ) : (
                <div className="space-y-2">
                  {detailCharge.adjustments!.map((adj) => (
                    <div
                      key={adj.id}
                      className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start justify-between gap-3"
                    >
                      <div>
                        <span className="capitalize font-semibold text-zinc-100">
                          {adj.adjustmentType.replace('_', ' ')}
                        </span>
                        <p className="text-zinc-400 mt-0.5">{adj.reason}</p>
                      </div>
                      <span className="font-mono font-semibold text-zinc-100 tabular-nums shrink-0">
                        {adj.amountPaise > 0 ? `+${formatPaise(adj.amountPaise)}` : formatPaise(adj.amountPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Printable Rent Receipt Modal */}
      <Modal
        open={Boolean(receiptTarget)}
        onClose={() => setReceiptTarget(null)}
        title="Rent receipt"
        description={receiptTarget ? `Receipt ${receiptTarget.receiptNumber}` : undefined}
        size="sm"
        dialogClassName="printable-receipt-dialog"
        footer={
          <div className="w-full flex items-center justify-between gap-2 print:hidden">
            <Button variant="secondary" size="md" onClick={() => setReceiptTarget(null)}>
              Done
            </Button>
            <Button variant="primary" size="md" onClick={() => window.print()}>
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>Print receipt</span>
            </Button>
          </div>
        }
      >
        {receiptTarget && (
          <div className="printable-receipt-sheet rounded-xl bg-white text-zinc-900 font-mono text-xs p-4 shadow-inner">
            <div className="text-center space-y-1 pb-3 border-b border-dashed border-zinc-400">
              <div className="font-bold text-base uppercase tracking-wider">
                Nexestate Rent Receipt
              </div>
              <div className="text-[11px] font-semibold text-zinc-800">
                Receipt No: {receiptTarget.receiptNumber}
              </div>
              <div className="text-[11px] text-zinc-600">
                Payment Date: {receiptTarget.paymentDate} (IST)
              </div>
              {receiptTarget.status === 'reversed' && (
                <div className="mt-1 inline-block px-2 py-0.5 bg-rose-100 text-rose-800 font-bold uppercase text-[10px] rounded">
                  REVERSED
                </div>
              )}
            </div>

            <div className="py-3 border-b border-dashed border-zinc-400 space-y-1 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-600">Tenant:</span>
                <span className="font-bold text-right">{receiptTarget.tenantName}</span>
              </div>
              {receiptTarget.leaseNumber && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-600">Lease:</span>
                  <span className="font-semibold">{receiptTarget.leaseNumber}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-zinc-600">Method:</span>
                <span className="font-semibold">{receiptTarget.paymentMethod}</span>
              </div>
              {receiptTarget.referenceNumber && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-600">Reference:</span>
                  <span>{receiptTarget.referenceNumber}</span>
                </div>
              )}
            </div>

            {receiptTarget.allocations && receiptTarget.allocations.length > 0 && (
              <div className="py-3 border-b border-dashed border-zinc-400 space-y-1.5">
                <div className="font-bold text-[11px] text-zinc-700">Allocated Charges</div>
                {receiptTarget.allocations.map((a) => (
                  <div key={a.id} className="flex justify-between gap-2 text-[11px] tabular-nums">
                    <span>
                      {a.chargeNumber}
                      {a.periodStart && a.periodEnd ? ` (${a.periodStart}..${a.periodEnd})` : ''}
                    </span>
                    <span className="font-semibold">{formatPaise(a.amountPaise)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="py-2.5 border-b border-dashed border-zinc-400 space-y-1 tabular-nums text-[11px]">
              <div className="flex justify-between font-bold text-sm text-zinc-950">
                <span>Amount Received:</span>
                <span>{formatPaise(receiptTarget.amountPaise)}</span>
              </div>
              <div className="flex justify-between text-zinc-700">
                <span>Allocated:</span>
                <span>{formatPaise(receiptTarget.allocatedPaise)}</span>
              </div>
              {receiptTarget.unallocatedPaise > 0 && (
                <div className="flex justify-between text-zinc-700">
                  <span>Unallocated Credit:</span>
                  <span>{formatPaise(receiptTarget.unallocatedPaise)}</span>
                </div>
              )}
            </div>

            {receiptTarget.status === 'reversed' && receiptTarget.reversalReason && (
              <div className="py-2 border-b border-dashed border-zinc-400 text-[11px] text-rose-800">
                Reversal reason: {receiptTarget.reversalReason}
              </div>
            )}

            <div className="text-center pt-3 text-[11px] text-zinc-600">
              Immutable payment record · Nexestate
            </div>
          </div>
        )}
      </Modal>
    </main>
  );
}

export default function RentPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      }
    >
      <RentPageContent />
    </Suspense>
  );
}
