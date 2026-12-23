'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Ban,
  Calendar,
  DoorOpen,
  FileText,
  FolderLock,
  History,
  IndianRupee,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  Lease,
  LeaseAuditAction,
  LeaseBillingFrequency,
  LeaseBillingTiming,
  LeaseStatus,
  LeaseType,
  Space,
  Tenant,
} from '@/types';
import {
  EntityDocumentsModal,
  NotificationActionButtons,
} from '@nexestate/pos-ui';
import {
  activateLease,
  createLease,
  expireLease,
  fetchLease,
  fetchLeases,
  fetchSpaces,
  fetchTenants,
  formatPaise,
  recordLeaseDeposit,
  renewLease,
  rupeesToPaiseExact,
  terminateLease,
  updateLease,
  voidLease,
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
  useConfirm,
  useToast,
  type BadgeVariant,
} from '@/components/ui';

const LEASE_STATUS_META: Record<LeaseStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: 'Draft', variant: 'neutral' },
  active: { label: 'Active', variant: 'success' },
  expired: { label: 'Expired', variant: 'warning' },
  terminated: { label: 'Terminated', variant: 'danger' },
  renewed: { label: 'Renewed', variant: 'accent' },
  void: { label: 'Voided', variant: 'neutral' },
};

const AUDIT_ACTION_META: Record<LeaseAuditAction, { label: string; variant: BadgeVariant }> = {
  created: { label: 'Created', variant: 'accent' },
  updated: { label: 'Edited', variant: 'warning' },
  activated: { label: 'Activated', variant: 'success' },
  expired: { label: 'Expired', variant: 'warning' },
  terminated: { label: 'Terminated', variant: 'danger' },
  renewed: { label: 'Renewed', variant: 'accent' },
  voided: { label: 'Voided', variant: 'danger' },
  deposit_recorded: { label: 'Deposit txn', variant: 'neutral' },
};

const AUDIT_FIELD_LABELS: Record<string, string> = {
  tenantId: 'Tenant',
  leaseType: 'Category',
  status: 'Status',
  startDate: 'Start date',
  endDate: 'End date',
  spaceIds: 'Spaces',
  monthlyRentPaise: 'Monthly rent',
  securityDepositPaise: 'Security deposit',
  depositPaidPaise: 'Deposit held',
  billingFrequency: 'Billing frequency',
  dueDay: 'Due day',
  billingTiming: 'Billing timing',
  gracePeriodDays: 'Grace period',
  escalationPercentBps: 'Escalation',
  notes: 'Notes',
  terminationDate: 'Termination date',
  previousLeaseId: 'Previous lease',
  renewedToLeaseId: 'Renewed to lease',
  depositTransactionType: 'Deposit type',
  depositTransactionAmountPaise: 'Deposit amount',
};

function formatAuditTimestamp(value: string): string {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(dt);
}

function todayKolkataInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function LeasesPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();

  const [leases, setLeases] = useState<Lease[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [availableSpaces, setAvailableSpaces] = useState<Space[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | LeaseStatus>('active');
  const [expiringOnly, setExpiringOnly] = useState(false);

  // Create Lease Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [tenantId, setTenantId] = useState('');
  const [leaseType, setLeaseType] = useState<LeaseType>('residential');
  const [leaseInitialStatus, setLeaseInitialStatus] = useState<'active' | 'draft'>('active');
  const [selectedSpaceIds, setSelectedSpaceIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(todayKolkataInput);
  const [endDate, setEndDate] = useState('');
  const [monthlyRentRupees, setMonthlyRentRupees] = useState('');
  const [securityDepositRupees, setSecurityDepositRupees] = useState('0');
  const [depositPaidRupees, setDepositPaidRupees] = useState('0');
  const [billingFrequency, setBillingFrequency] =
    useState<LeaseBillingFrequency>('monthly');
  const [dueDay, setDueDay] = useState('5');
  const [billingTiming, setBillingTiming] = useState<LeaseBillingTiming>('prepaid');
  const [gracePeriodDays, setGracePeriodDays] = useState('0');
  const [sacCode, setSacCode] = useState('997212');
  const [gstRatePercent, setGstRatePercent] = useState('0');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [tdsRatePercent, setTdsRatePercent] = useState('0');
  const [leaseNotes, setLeaseNotes] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Detail / History / Actions Modal
  const [detailLease, setDetailLease] = useState<Lease | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  // Update Lease / Terms Modal
  const [editTermsLease, setEditTermsLease] = useState<Lease | null>(null);
  const [editTenantId, setEditTenantId] = useState('');
  const [editLeaseType, setEditLeaseType] = useState<LeaseType>('residential');
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editSpaceIds, setEditSpaceIds] = useState<string[]>([]);
  const [editRentRupees, setEditRentRupees] = useState('');
  const [editDepositRupees, setEditDepositRupees] = useState('');
  const [editDueDay, setEditDueDay] = useState('5');
  const [editGracePeriodDays, setEditGracePeriodDays] = useState('0');
  const [editFrequency, setEditFrequency] = useState<LeaseBillingFrequency>('monthly');
  const [editBillingTiming, setEditBillingTiming] =
    useState<LeaseBillingTiming>('prepaid');
  const [editSacCode, setEditSacCode] = useState('997212');
  const [editGstRatePercent, setEditGstRatePercent] = useState('0');
  const [editTaxInclusive, setEditTaxInclusive] = useState(false);
  const [editTdsRatePercent, setEditTdsRatePercent] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isUpdatingTerms, setIsUpdatingTerms] = useState(false);

  // Void Modal (soft delete)
  const [voidTarget, setVoidTarget] = useState<Lease | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [docsLease, setDocsLease] = useState<Lease | null>(null);

  // Renew Modal
  const [renewTarget, setRenewTarget] = useState<Lease | null>(null);
  const [renewStartDate, setRenewStartDate] = useState(todayKolkataInput);
  const [renewEndDate, setRenewEndDate] = useState('');
  const [renewRentRupees, setRenewRentRupees] = useState('');
  const [renewNotes, setRenewNotes] = useState('');
  const [isRenewing, setIsRenewing] = useState(false);

  // Terminate Modal
  const [terminateTarget, setTerminateTarget] = useState<Lease | null>(null);
  const [terminationDate, setTerminationDate] = useState(todayKolkataInput);
  const [terminationReason, setTerminationReason] = useState('');
  const [isTerminating, setIsTerminating] = useState(false);

  // Deposit Modal
  const [depositTarget, setDepositTarget] = useState<Lease | null>(null);
  const [depositTxType, setDepositTxType] = useState<'received' | 'refunded' | 'deducted'>(
    'received',
  );
  const [depositAmountRupees, setDepositAmountRupees] = useState('');
  const [depositMethod, setDepositMethod] = useState<'UPI' | 'CASH' | 'BANK_TRANSFER'>('UPI');
  const [depositRef, setDepositRef] = useState('');
  const [isSavingDeposit, setIsSavingDeposit] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [leaseRows, tenantRows, spaceRows] = await Promise.all([
        fetchLeases({
          status: statusFilter === 'all' ? undefined : statusFilter,
          expiringWithinDays: expiringOnly ? 30 : undefined,
        }),
        fetchTenants({ status: 'active' }),
        fetchSpaces(),
      ]);
      const eligibleSpaces = spaceRows.filter(
        (sp) =>
          sp.status !== 'inactive' &&
          sp.status !== 'maintenance' &&
          !sp.activeLease &&
          !sp.accommodationLink &&
          sp.spaceType !== 'accommodation' &&
          sp.spaceType !== 'lodge_room' &&
          sp.spaceType !== 'dorm_bed',
      );
      setLeases(leaseRows);
      setTenants(tenantRows);
      setAvailableSpaces(eligibleSpaces);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load leases right now.');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, expiringOnly]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateModal = useCallback(() => {
    setTenantId(tenants[0]?.id || '');
    setLeaseType('residential');
    setLeaseInitialStatus('active');
    setSelectedSpaceIds([]);
    setStartDate(todayKolkataInput());
    setEndDate('');
    setMonthlyRentRupees('');
    setSecurityDepositRupees('0');
    setDepositPaidRupees('0');
    setBillingFrequency('monthly');
    setDueDay('5');
    setGracePeriodDays('0');
    setSacCode('997212');
    setGstRatePercent('0');
    setTaxInclusive(false);
    setTdsRatePercent('0');
    setLeaseNotes('');
    setCreateError(null);
    setIsCreateOpen(true);
  }, [tenants]);

  useEffect(() => {
    if (searchParams.get('new') === '1' && !isLoading) {
      openCreateModal();
      router.replace('/leases');
    }
    if (searchParams.get('expiring') === '1') {
      setExpiringOnly(true);
    }
  }, [searchParams, isLoading, openCreateModal, router]);

  const openDetailModal = async (leaseId: string) => {
    setIsDetailLoading(true);
    try {
      const full = await fetchLease(leaseId);
      setDetailLease(full);
    } catch (err: unknown) {
      toast.error(
        'Failed to load lease',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsDetailLoading(false);
    }
  };

  const toggleSpace = (spaceId: string) => {
    setSelectedSpaceIds((prev) =>
      prev.includes(spaceId) ? prev.filter((id) => id !== spaceId) : [...prev, spaceId],
    );
  };

  const handleCreateLease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId) {
      setCreateError('Please select a tenant.');
      return;
    }
    if (selectedSpaceIds.length === 0) {
      setCreateError('Select at least one available space for this lease.');
      return;
    }
    const rentPaise = rupeesToPaiseExact(monthlyRentRupees);
    const depositPaise = rupeesToPaiseExact(securityDepositRupees || '0');
    const paidPaise = rupeesToPaiseExact(depositPaidRupees || '0');
    if (Number.isNaN(rentPaise) || rentPaise < 0) {
      setCreateError('Enter a valid monthly rent in ₹.');
      return;
    }
    if (Number.isNaN(depositPaise) || Number.isNaN(paidPaise)) {
      setCreateError('Enter valid deposit amounts in ₹.');
      return;
    }

    setIsCreating(true);
    setCreateError(null);
    try {
      await createLease({
        tenantId,
        leaseType,
        status: leaseInitialStatus,
        spaceIds: selectedSpaceIds,
        startDate,
        endDate: endDate || undefined,
        monthlyRentPaise: rentPaise,
        securityDepositPaise: depositPaise,
        depositPaidPaise: paidPaise,
        billingFrequency,
        dueDay: Number.parseInt(dueDay, 10) || 5,
        billingTiming,
        gracePeriodDays: Number.parseInt(gracePeriodDays, 10) || 0,
        sacCode: sacCode.trim() || undefined,
        gstRateBps: Math.round((Number.parseFloat(gstRatePercent || '0') || 0) * 100),
        taxInclusive,
        tdsRateBps: Math.round((Number.parseFloat(tdsRatePercent || '0') || 0) * 100),
        notes: leaseNotes.trim() || undefined,
      });
      toast.success(
        leaseInitialStatus === 'draft' ? 'Draft lease saved' : 'Lease created',
        leaseInitialStatus === 'draft'
          ? 'Spaces remain available until you activate the lease.'
          : 'Allocated spaces marked as occupied.',
      );
      setIsCreateOpen(false);
      await loadData();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create lease.');
    } finally {
      setIsCreating(false);
    }
  };

  const openEditTerms = (lease: Lease) => {
    setEditTermsLease(lease);
    setEditTenantId(lease.tenantId);
    setEditLeaseType(lease.leaseType);
    setEditStartDate(lease.startDate);
    setEditEndDate(lease.endDate || '');
    setEditSpaceIds(
      (lease.spaces ?? []).filter((s) => s.status === 'active').map((s) => s.spaceId),
    );
    setEditRentRupees((lease.monthlyRentPaise / 100).toFixed(2));
    setEditDepositRupees((lease.securityDepositPaise / 100).toFixed(2));
    setEditDueDay(String(lease.dueDay));
    setEditGracePeriodDays(String(lease.gracePeriodDays));
    setEditFrequency(lease.billingFrequency);
    setEditBillingTiming(lease.billingTiming ?? 'prepaid');
    setEditSacCode(lease.sacCode ?? '997212');
    setEditGstRatePercent(String(((lease.gstRateBps ?? 0) / 100)));
    setEditTaxInclusive(Boolean(lease.taxInclusive));
    setEditTdsRatePercent(String(((lease.tdsRateBps ?? 0) / 100)));
    setEditNotes(lease.notes || '');
    setEditReason('');
    setEditError(null);
  };

  const toggleEditSpace = (spaceId: string) => {
    setEditSpaceIds((prev) =>
      prev.includes(spaceId) ? prev.filter((id) => id !== spaceId) : [...prev, spaceId],
    );
  };

  const editableSpaceOptions = useMemo(() => {
    if (!editTermsLease) return [];
    const byId = new Map<
      string,
      {
        id: string;
        identifier: string;
        displayName: string;
        subtitle: string;
        assignedBusinessName?: string;
      }
    >();
    for (const sp of editTermsLease.spaces ?? []) {
      if (sp.status === 'active') {
        byId.set(sp.spaceId, {
          id: sp.spaceId,
          identifier: sp.identifier,
          displayName: sp.displayName,
          subtitle: [sp.propertyName, sp.buildingName, sp.floorName].filter(Boolean).join(' · '),
        });
      }
    }
    for (const sp of availableSpaces) {
      const existingEntry = byId.get(sp.id);
      if (!existingEntry) {
        byId.set(sp.id, {
          id: sp.id,
          identifier: sp.identifier,
          displayName: sp.displayName,
          subtitle: [sp.propertyName, sp.buildingName, sp.floorName].filter(Boolean).join(' · '),
          assignedBusinessName: sp.assignedBusiness?.name,
        });
      } else if (sp.assignedBusiness?.name) {
        existingEntry.assignedBusinessName = sp.assignedBusiness.name;
      }
    }
    return Array.from(byId.values()).sort((a, b) => a.identifier.localeCompare(b.identifier));
  }, [editTermsLease, availableSpaces]);

  const formatAuditValue = useCallback(
    (field: string, value: unknown): string => {
      if (value === null || value === undefined || value === '') return '—';
      if (
        field === 'monthlyRentPaise' ||
        field === 'securityDepositPaise' ||
        field === 'depositPaidPaise' ||
        field === 'depositTransactionAmountPaise'
      ) {
        return formatPaise(Number(value));
      }
      if (field === 'tenantId') {
        const match = tenants.find((t) => t.id === value);
        return match ? match.name : String(value);
      }
      if (field === 'spaceIds' && Array.isArray(value)) {
        if (value.length === 0) return 'None';
        return value
          .map((id) => {
            const fromLease = detailLease?.spaces?.find((s) => s.spaceId === id);
            const fromAvail = availableSpaces.find((s) => s.id === id);
            return fromLease?.identifier || fromAvail?.identifier || String(id);
          })
          .join(', ');
      }
      if (field === 'gracePeriodDays') return `${String(value)}d`;
      return String(value);
    },
    [tenants, detailLease, availableSpaces],
  );

  const handleUpdateTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTermsLease) return;
    const rentPaise = rupeesToPaiseExact(editRentRupees);
    const depositPaise = rupeesToPaiseExact(editDepositRupees || '0');
    if (Number.isNaN(rentPaise) || rentPaise < 0 || Number.isNaN(depositPaise) || depositPaise < 0) {
      setEditError('Please enter valid INR amounts for rent and deposit.');
      return;
    }
    if (editTermsLease.canEditIdentity && editSpaceIds.length === 0) {
      setEditError('Select at least one space for this lease.');
      return;
    }

    setIsUpdatingTerms(true);
    setEditError(null);
    try {
      const payload: Parameters<typeof updateLease>[1] = {
        leaseType: editLeaseType,
        monthlyRentPaise: rentPaise,
        securityDepositPaise: depositPaise,
        dueDay: Number.parseInt(editDueDay, 10) || editTermsLease.dueDay,
        gracePeriodDays: Number.parseInt(editGracePeriodDays, 10) || 0,
        billingFrequency: editFrequency,
        billingTiming: editBillingTiming,
        sacCode: editSacCode.trim() || undefined,
        gstRateBps: Math.round((Number.parseFloat(editGstRatePercent || '0') || 0) * 100),
        taxInclusive: editTaxInclusive,
        tdsRateBps: Math.round((Number.parseFloat(editTdsRatePercent || '0') || 0) * 100),
        endDate: editEndDate || null,
        notes: editNotes.trim() || null,
        changeReason: editReason.trim() || 'Lease updated',
      };
      if (editTermsLease.canEditIdentity) {
        payload.tenantId = editTenantId;
        payload.startDate = editStartDate;
        payload.spaceIds = editSpaceIds;
      }

      const updated = await updateLease(editTermsLease.id, payload);
      toast.success(
        'Lease updated',
        editTermsLease.canEditIdentity
          ? 'Changes saved and recorded in the audit ledger.'
          : 'Previous terms preserved in lease history and audit ledger.',
      );
      setEditTermsLease(null);
      if (detailLease?.id === updated.id) setDetailLease(updated);
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to update lease.';
      setEditError(msg);
      toast.error('Update failed', msg);
    } finally {
      setIsUpdatingTerms(false);
    }
  };

  const handleVoidLease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || !voidReason.trim()) return;
    setIsVoiding(true);
    try {
      await voidLease(voidTarget.id, { reason: voidReason.trim() });
      toast.success(
        'Lease voided',
        'Spaces returned to available and void action recorded in the audit ledger.',
      );
      setVoidTarget(null);
      setDetailLease(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Void failed',
        err instanceof Error ? err.message : 'Unable to void lease.',
      );
    } finally {
      setIsVoiding(false);
    }
  };

  const handleRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;
    const rentPaise = rupeesToPaiseExact(renewRentRupees);
    if (Number.isNaN(rentPaise) || rentPaise < 0) {
      toast.error('Invalid rent', 'Enter a valid monthly rent in ₹.');
      return;
    }
    setIsRenewing(true);
    try {
      await renewLease(renewTarget.id, {
        startDate: renewStartDate,
        endDate: renewEndDate || undefined,
        monthlyRentPaise: rentPaise,
        notes: renewNotes.trim() || undefined,
      });
      toast.success('Lease renewed', 'New active lease linked to previous agreement.');
      setRenewTarget(null);
      setDetailLease(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Renewal failed',
        err instanceof Error ? err.message : 'Unable to renew lease.',
      );
    } finally {
      setIsRenewing(false);
    }
  };

  const handleActivateLease = async (lease: Lease) => {
    try {
      const updated = await activateLease(lease.id);
      toast.success('Lease activated', `${updated.leaseNumber} is now active.`);
      if (detailLease?.id === updated.id) setDetailLease(updated);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Activation failed',
        err instanceof Error ? err.message : 'Unable to activate lease.',
      );
    }
  };

  const handleExpireLease = async (lease: Lease) => {
    const ok = await confirm({
      title: `Mark ${lease.leaseNumber} as expired?`,
      description:
        'Marking a lease expired releases its spaces back to available while preserving all historical charges and receipts. You can renew it afterward.',
      confirmLabel: 'Mark expired',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      const updated = await expireLease(lease.id);
      toast.success('Lease marked expired', 'Allocated spaces released.');
      if (detailLease?.id === updated.id) setDetailLease(updated);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Failed to expire lease',
        err instanceof Error ? err.message : 'Unable to mark lease expired.',
      );
    }
  };

  const handleTerminate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!terminateTarget || !terminationReason.trim()) return;
    setIsTerminating(true);
    try {
      await terminateLease(terminateTarget.id, {
        terminationDate,
        terminationReason: terminationReason.trim(),
      });
      toast.success('Lease terminated', 'Allocated spaces returned to available.');
      setTerminateTarget(null);
      setDetailLease(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Termination failed',
        err instanceof Error ? err.message : 'Unable to terminate lease.',
      );
    } finally {
      setIsTerminating(false);
    }
  };

  const handleRecordDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositTarget) return;
    const amountPaise = rupeesToPaiseExact(depositAmountRupees);
    if (Number.isNaN(amountPaise) || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive deposit amount.');
      return;
    }
    setIsSavingDeposit(true);
    try {
      const updated = await recordLeaseDeposit(depositTarget.id, {
        transactionType: depositTxType,
        amountPaise,
        paymentMethod: depositMethod,
        referenceNumber: depositRef.trim() || undefined,
      });
      toast.success('Deposit updated', `${depositTxType} ${formatPaise(amountPaise)}`);
      setDepositTarget(null);
      if (detailLease?.id === updated.id) setDetailLease(updated);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Deposit failed',
        err instanceof Error ? err.message : 'Unable to update deposit.',
      );
    } finally {
      setIsSavingDeposit(false);
    }
  };

  const activeTotalMonthlyRent = useMemo(
    () =>
      leases
        .filter((l) => l.status === 'active')
        .reduce((sum, l) => sum + l.monthlyRentPaise, 0),
    [leases],
  );

  return (
    <main
      id="main-content"
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <PageHeader
        title="Leases"
        description="Residential and commercial tenancy agreements, space allocations, deposits, and renewals."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <LinkButton href="/rent" variant="secondary" size="sm">
              <IndianRupee className="w-4 h-4" aria-hidden="true" />
              <span>Rent &amp; Arrears</span>
            </LinkButton>
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New lease</span>
            </Button>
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

      {/* Filter Bar + Active Monthly Rent Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | LeaseStatus)}
            aria-label="Filter leases by status"
            className="w-44"
          >
            <option value="all">All non-void statuses</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="expired">Expired</option>
            <option value="renewed">Renewed</option>
            <option value="terminated">Terminated</option>
            <option value="void">Voided</option>
          </Select>
          <Button
            variant={expiringOnly ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setExpiringOnly((v) => !v)}
          >
            <Calendar className="w-4 h-4" aria-hidden="true" />
            <span>Expiring soon (30 days)</span>
          </Button>
        </div>

        <div className="text-xs text-zinc-400">
          <span className="inline-flex items-center gap-1">
            Active contracted rent
            <InfoHint
              label="About active contracted rent"
              text="The total monthly rent agreed across all active leases — what you expect to collect each month, before payments or adjustments."
            />
          </span>
          :{' '}
          <span className="text-sm font-semibold text-emerald-400 tabular-nums">
            {formatPaise(activeTotalMonthlyRent)}/mo
          </span>
        </div>
      </div>

      {/* LE4: status legend */}
      <p className="text-xs leading-relaxed text-zinc-400">
        <span className="font-medium text-zinc-300">Draft</span> = saved, spaces still available ·{' '}
        <span className="font-medium text-zinc-300">Active</span> = currently renting ·{' '}
        <span className="font-medium text-zinc-300">Expired</span> = term ended, spaces released ·{' '}
        <span className="font-medium text-zinc-300">Renewed</span> = new agreement started ·{' '}
        <span className="font-medium text-zinc-300">Terminated</span> = ended early ·{' '}
        <span className="font-medium text-zinc-300">Voided</span> = cancelled before billing, spaces released.
      </p>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : leases.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No leases found"
          description={
            tenants.length === 0 && availableSpaces.length === 0
              ? 'Add a tenant and a space first, then link them together with a lease to derive rent schedules.'
              : tenants.length === 0
                ? 'Add a tenant first, then link them to one or more available spaces with a lease.'
                : availableSpaces.length === 0
                  ? 'Add a space first under Properties, then link it to a tenant with a lease.'
                  : 'Create a lease to link a tenant to one or more spaces and derive rent schedules.'
          }
          primaryAction={
            tenants.length === 0 ? (
              <LinkButton href="/tenants?new=1" variant="primary" size="lg">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add a tenant first</span>
              </LinkButton>
            ) : (
              <Button variant="primary" size="lg" onClick={openCreateModal}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Create first lease</span>
              </Button>
            )
          }
          secondaryAction={
            availableSpaces.length === 0 ? (
              <LinkButton href="/properties" variant="secondary" size="lg">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add a space first</span>
              </LinkButton>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {leases.map((lease) => {
            const meta = LEASE_STATUS_META[lease.status];
            return (
              <Card
                key={lease.id}
                padding="md"
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-zinc-700 transition-colors"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-zinc-400">
                      {lease.leaseNumber}
                    </span>
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                    <Badge variant="neutral">{lease.leaseType}</Badge>
                    <Badge variant="neutral">{lease.billingFrequency}</Badge>
                    <Badge variant="neutral">{lease.billingTiming ?? 'prepaid'}</Badge>
                  </div>

                  <div>
                    <h2 className="text-base font-semibold text-zinc-100">
                      {lease.tenantName || 'Tenant'}
                    </h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Term: <span className="font-mono">{lease.startDate}</span> →{' '}
                      <span className="font-mono">{lease.endDate || 'Open-ended'}</span> · Due
                      day {lease.dueDay}
                      {lease.gracePeriodDays > 0 ? ` (+${lease.gracePeriodDays}d grace)` : ''}
                    </p>
                  </div>

                  {lease.spaces && lease.spaces.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {lease.spaces.map((sp) => (
                        <span
                          key={sp.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300"
                        >
                          <DoorOpen className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                          <span>
                            {sp.identifier}
                            {sp.propertyName ? ` · ${sp.propertyName}` : ''}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap lg:flex-col items-start lg:items-end justify-between gap-3 shrink-0">
                  <div className="lg:text-right">
                    <div className="text-lg font-bold text-zinc-100 tabular-nums">
                      {formatPaise(lease.monthlyRentPaise)}
                      <span className="text-xs font-normal text-zinc-400"> /mo</span>
                    </div>
                    <div className="text-xs text-zinc-400 tabular-nums">
                      Deposit held: {formatPaise(lease.depositPaidPaise)} /{' '}
                      {formatPaise(lease.securityDepositPaise)}
                    </div>
                    {(lease.outstandingPaise ?? 0) > 0 && (
                      <Link
                        href={`/rent?leaseId=${lease.id}`}
                        className="inline-block mt-1 text-xs font-semibold text-amber-300 hover:text-amber-200 tabular-nums"
                      >
                        Outstanding: {formatPaise(lease.outstandingPaise ?? 0)}
                      </Link>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Lease documents for ${lease.leaseNumber}`}
                      onClick={() => setDocsLease(lease)}
                    >
                      <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>Docs</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openDetailModal(lease.id)}
                    >
                      <History className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Details &amp; history</span>
                    </Button>
                    {lease.status === 'draft' && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleActivateLease(lease)}
                      >
                        Activate
                      </Button>
                    )}
                    {(lease.status === 'draft' ||
                      lease.status === 'active' ||
                      lease.status === 'expired') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditTerms(lease)}
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{lease.canEditIdentity ? 'Edit' : 'Edit terms'}</span>
                      </Button>
                    )}
                    {lease.canVoid && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setVoidTarget(lease);
                          setVoidReason('');
                        }}
                      >
                        <Ban className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                        <span className="text-rose-300">Void</span>
                      </Button>
                    )}
                    {(lease.status === 'active' || lease.status === 'expired') && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setRenewTarget(lease);
                          setRenewStartDate(todayKolkataInput());
                          setRenewEndDate('');
                          setRenewRentRupees((lease.monthlyRentPaise / 100).toFixed(2));
                          setRenewNotes('');
                        }}
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Renew</span>
                      </Button>
                    )}
                    {lease.status === 'active' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setTerminateTarget(lease);
                          setTerminationDate(todayKolkataInput());
                          setTerminationReason('');
                        }}
                      >
                        <XCircle className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                        <span className="text-rose-300">Terminate</span>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Lease Modal */}
      <Modal
        open={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create lease"
        description="Link a tenant to one or more available spaces and configure rent terms."
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-lease-form" variant="primary" loading={isCreating}>
              Create lease
            </Button>
          </>
        }
      >
        <form id="create-lease-form" onSubmit={handleCreateLease} className="space-y-4">
          {createError && (
            <div
              role="alert"
              className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs"
            >
              {createError}
            </div>
          )}

          {/* Who & where */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Who &amp; where
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Tenant" required>
                <Select value={tenantId} onChange={(e) => setTenantId(e.target.value)} required>
                  <option value="">Select tenant...</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.tenantType})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Lease category" required>
                <Select
                  value={leaseType}
                  onChange={(e) => setLeaseType(e.target.value as LeaseType)}
                >
                  <option value="residential">Residential</option>
                  <option value="commercial">Commercial</option>
                </Select>
              </Field>
              <Field label="Initial status">
                <Select
                  value={leaseInitialStatus}
                  onChange={(e) => setLeaseInitialStatus(e.target.value as 'active' | 'draft')}
                >
                  <option value="active">Active (occupies spaces)</option>
                  <option value="draft">Draft (save without occupying)</option>
                </Select>
              </Field>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Allocate spaces <span className="text-rose-400">*</span>
              </label>
              {availableSpaces.length === 0 ? (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
                  No unleased spaces right now. Add spaces under Properties or release an active lease.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto p-1">
                  {availableSpaces.map((sp) => {
                    const checked = selectedSpaceIds.includes(sp.id);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => toggleSpace(sp.id)}
                        className={`text-left p-2.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                          checked
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <div className="font-semibold flex flex-wrap items-center justify-between gap-1.5">
                          <span>
                            {sp.identifier} — {sp.displayName}
                          </span>
                          {sp.assignedBusiness && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Business: {sp.assignedBusiness.name}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {sp.propertyName} · {sp.buildingName} · {sp.floorName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Rent & deposit */}
          <section className="space-y-3 border-t border-zinc-800/80 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Rent &amp; deposit
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Monthly rent (₹)" required>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={monthlyRentRupees}
                  onChange={(e) => setMonthlyRentRupees(e.target.value)}
                  placeholder="25000.00"
                  required
                />
              </Field>
              <Field label="Security deposit (₹)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={securityDepositRupees}
                  onChange={(e) => setSecurityDepositRupees(e.target.value)}
                />
              </Field>
              <Field label="Deposit paid now (₹)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={depositPaidRupees}
                  onChange={(e) => setDepositPaidRupees(e.target.value)}
                />
              </Field>
            </div>
          </section>

          {/* Billing dates */}
          <section className="space-y-3 border-t border-zinc-800/80 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Billing dates
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label="Start date"
                required
                hint="Stored as YYYY-MM-DD in workspace time."
              >
                <DateInput

                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                />
              </Field>
              <Field label="End date (optional)">
                <DateInput

                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Field label="Billing frequency">
                <Select
                  value={billingFrequency}
                  onChange={(e) => setBillingFrequency(e.target.value as LeaseBillingFrequency)}
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                </Select>
              </Field>
              <Field
                label="Due day of month (1-31)"
                hint="Prepaid: due on the 5th of the period month. Postpaid: due on the 5th of the following month. Clamps to month-end (e.g. Feb 28/29)."
              >
                <Input
                  type="number"
                  min="1"
                  max="31"
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                />
              </Field>
              <Field
                label="Billing timing"
                hint="Prepaid = pay during the month of use. Postpaid = pay after the month of use ends."
              >
                <Select
                  value={billingTiming}
                  onChange={(e) => setBillingTiming(e.target.value as LeaseBillingTiming)}
                >
                  <option value="prepaid">Prepaid (in period month)</option>
                  <option value="postpaid">Postpaid (following month)</option>
                </Select>
              </Field>
              <Field
                label="Grace period (days)"
                hint="Grace period 3 = no penalty until the 8th."
              >
                <Input
                  type="number"
                  min="0"
                  max="90"
                  value={gracePeriodDays}
                  onChange={(e) => setGracePeriodDays(e.target.value)}
                />
              </Field>
            </div>
          </section>

          {/* Tax & Withholding (Commercial Leases) */}
          <section className="space-y-3 border-t border-zinc-800/80 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Tax &amp; Withholding (Optional)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Tax / GST Rate (%)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={gstRatePercent}
                  onChange={(e) => setGstRatePercent(e.target.value)}
                />
              </Field>
              <Field label="SAC / Service Code">
                <Input
                  value={sacCode}
                  onChange={(e) => setSacCode(e.target.value.toUpperCase())}
                  placeholder="997212"
                  maxLength={16}
                />
              </Field>
              <Field label="Withholding / TDS (%)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={tdsRatePercent}
                  onChange={(e) => setTdsRatePercent(e.target.value)}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={taxInclusive}
                onChange={(e) => setTaxInclusive(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>Rent amount includes Tax / GST (reverse-compute taxable base)</span>
            </label>
          </section>

          {/* Notes */}
          <section className="space-y-3 border-t border-zinc-800/80 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Notes
            </h3>
            <Field label="Notes">
              <Textarea
                value={leaseNotes}
                onChange={(e) => setLeaseNotes(e.target.value)}
                placeholder="Notice period, electricity meter notes, maintenance clauses..."
              />
            </Field>
          </section>
        </form>
      </Modal>

      {/* Detail & History Modal */}
      <Modal
        open={Boolean(detailLease) || isDetailLoading}
        onClose={() => setDetailLease(null)}
        title={detailLease ? `Lease ${detailLease.leaseNumber}` : 'Loading lease...'}
        description={detailLease ? `${detailLease.tenantName || ''} · ${detailLease.leaseType}` : undefined}
        size="xl"
        footer={
          detailLease ? (
            <>
              {detailLease.status !== 'void' && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setDepositTarget(detailLease);
                    setDepositAmountRupees('');
                    setDepositRef('');
                  }}
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Deposit txn</span>
                </Button>
              )}
              {(detailLease.status === 'draft' ||
                detailLease.status === 'active' ||
                detailLease.status === 'expired') && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openEditTerms(detailLease)}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{detailLease.canEditIdentity ? 'Edit lease' : 'Edit terms'}</span>
                </Button>
              )}
              {detailLease.canVoid && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setVoidTarget(detailLease);
                    setVoidReason('');
                  }}
                >
                  <Ban className="w-4 h-4" aria-hidden="true" />
                  <span>Void lease</span>
                </Button>
              )}
              {detailLease.status === 'draft' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleActivateLease(detailLease)}
                >
                  Activate lease
                </Button>
              )}
              {detailLease.status === 'active' && (
                <>
                  {detailLease.endDate && (
                    <NotificationActionButtons
                      triggerType="lease_expiry"
                      entityId={detailLease.id}
                      whatsAppLabel="Expiry alert"
                    />
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleExpireLease(detailLease)}
                  >
                    Mark expired
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setTerminateTarget(detailLease);
                      setTerminationDate(todayKolkataInput());
                      setTerminationReason('');
                    }}
                  >
                    <XCircle className="w-4 h-4" aria-hidden="true" />
                    <span>Terminate lease</span>
                  </Button>
                </>
              )}
              <Button variant="ghost" size="sm" onClick={() => setDetailLease(null)}>
                Close
              </Button>
            </>
          ) : null
        }
      >
        {isDetailLoading || !detailLease ? (
          <Skeleton className="h-48 rounded-xl" />
        ) : (
          <div className="space-y-5 text-xs">
            {detailLease.status === 'void' && (
              <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 space-y-1">
                <div className="font-semibold">This lease was voided</div>
                {detailLease.voidReason && (
                  <p className="text-rose-200/90">Reason: {detailLease.voidReason}</p>
                )}
                {detailLease.voidedAt && (
                  <p className="text-[11px] text-rose-300/80">
                    Voided on {formatAuditTimestamp(detailLease.voidedAt)}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Monthly rent</div>
                <div className="text-sm font-bold text-zinc-100 mt-1 tabular-nums">
                  {formatPaise(detailLease.monthlyRentPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Deposit held</div>
                <div className="text-sm font-bold text-zinc-100 mt-1 tabular-nums">
                  {formatPaise(detailLease.depositPaidPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Billing</div>
                <div className="text-sm font-semibold text-zinc-100 mt-1 capitalize">
                  {detailLease.billingFrequency} · Day {detailLease.dueDay} ·{' '}
                  {detailLease.billingTiming ?? 'prepaid'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Outstanding</div>
                <div className="text-sm font-bold text-amber-300 mt-1 tabular-nums">
                  {formatPaise(detailLease.outstandingPaise ?? 0)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Term history
              </h3>
              <div className="space-y-2">
                {(detailLease.termHistory ?? []).map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-xl bg-zinc-950 border border-zinc-800/80 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-zinc-100 tabular-nums">
                        {formatPaise(h.monthlyRentPaise)}/mo
                      </span>{' '}
                      <span className="text-zinc-400">
                        ({h.billingFrequency}, due day {h.dueDay},{' '}
                        {h.billingTiming ?? 'prepaid'})
                      </span>
                      {(h.changeReason || h.changedByName || h.changedBy) && (
                        <p className="text-zinc-400 mt-0.5">
                          {h.changeReason || 'Terms updated'}
                          {h.changedByName || h.changedBy
                            ? ` · by ${h.changedByName || h.changedBy}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <div className="font-mono text-zinc-400">
                      {h.effectiveFrom} → {h.effectiveTo || 'Present'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {(detailLease.depositTransactions ?? []).length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Security deposit ledger
                </h3>
                <div className="space-y-1.5">
                  {detailLease.depositTransactions!.map((d) => (
                    <div
                      key={d.id}
                      className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/80 flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="capitalize font-medium text-zinc-200">
                          {d.transactionType}
                        </span>{' '}
                        <span className="text-zinc-400">
                          via {d.paymentMethod}
                          {d.referenceNumber ? ` · ${d.referenceNumber}` : ''}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="font-semibold text-zinc-100 tabular-nums">
                          {formatPaise(d.amountPaise)}
                        </span>
                        <span className="ml-2 font-mono text-zinc-400">
                          {d.transactionDate}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Audit &amp; edit ledger
              </h3>
              {(detailLease.auditLogs ?? []).length === 0 ? (
                <p className="text-zinc-500">No audit entries recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {(detailLease.auditLogs ?? []).map((entry) => {
                    const actionMeta = AUDIT_ACTION_META[entry.action];
                    const actorLabel =
                      entry.actorName || entry.actorEmail || entry.actorUserId || 'System';
                    const diffEntries = Object.entries(entry.changes ?? {});
                    return (
                      <div
                        key={entry.id}
                        className="p-3 rounded-xl bg-zinc-950 border border-zinc-800/80 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={actionMeta.variant}>{actionMeta.label}</Badge>
                            <span className="font-medium text-zinc-200">{actorLabel}</span>
                          </div>
                          <span className="text-[11px] font-mono text-zinc-400">
                            {formatAuditTimestamp(entry.createdAt)}
                          </span>
                        </div>
                        {entry.reason && (
                          <p className="text-zinc-300">{entry.reason}</p>
                        )}
                        {diffEntries.length > 0 && (
                          <div className="pt-1 border-t border-zinc-800/70 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                            {diffEntries.map(([field, diff]) => (
                              <div key={field} className="text-zinc-400">
                                <span className="text-zinc-300 font-medium">
                                  {AUDIT_FIELD_LABELS[field] || field}:
                                </span>{' '}
                                {diff.from !== null && diff.from !== undefined ? (
                                  <>
                                    <span className="line-through text-zinc-500">
                                      {formatAuditValue(field, diff.from)}
                                    </span>{' '}
                                    →{' '}
                                  </>
                                ) : null}
                                <span className="text-zinc-100">
                                  {formatAuditValue(field, diff.to)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Lease / Terms Modal */}
      <Modal
        open={Boolean(editTermsLease)}
        onClose={() => setEditTermsLease(null)}
        title={
          editTermsLease?.canEditIdentity
            ? `Edit ${editTermsLease.leaseNumber}`
            : `Edit terms · ${editTermsLease?.leaseNumber || ''}`
        }
        description={
          editTermsLease?.canEditIdentity
            ? 'No charges or payments exist yet, so all lease details can be corrected. Every edit is logged in the audit ledger.'
            : 'Previous terms are preserved in lease term history and every change is logged in the audit ledger.'
        }
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditTermsLease(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-terms-form"
              variant="primary"
              loading={isUpdatingTerms}
            >
              Save changes
            </Button>
          </>
        }
      >
        <form id="edit-terms-form" onSubmit={handleUpdateTerms} className="space-y-4">
          {editError && (
            <div
              role="alert"
              className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs"
            >
              {editError}
            </div>
          )}

          {editTermsLease && !editTermsLease.canEditIdentity && (
            <div
              role="note"
              className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs"
            >
              Tenant, start date, and spaces are locked while active rent charges, posted
              receipts, or held deposits exist on this lease. Reverse posted receipts and void
              unpaid charges under Rent &amp; Arrears (and refund any held deposit) to unlock
              full editing or voiding, or terminate this lease and create a new one.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Tenant" required>
              <Select
                value={editTenantId}
                onChange={(e) => setEditTenantId(e.target.value)}
                disabled={!editTermsLease?.canEditIdentity}
                required
              >
                <option value="">Select tenant...</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.tenantType})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Lease category" required>
              <Select
                value={editLeaseType}
                onChange={(e) => setEditLeaseType(e.target.value as LeaseType)}
              >
                <option value="residential">Residential</option>
                <option value="commercial">Commercial</option>
              </Select>
            </Field>
            <Field label="Start date" required>
              <DateInput
                value={editStartDate}
                onChange={(e) => setEditStartDate(e.target.value)}
                disabled={!editTermsLease?.canEditIdentity}
                required
              />
            </Field>
          </div>

          {editTermsLease?.canEditIdentity && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Allocated spaces <span className="text-rose-400">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-1">
                {editableSpaceOptions.map((sp) => {
                  const checked = editSpaceIds.includes(sp.id);
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => toggleEditSpace(sp.id)}
                      className={`text-left p-2.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                        checked
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="font-semibold flex flex-wrap items-center justify-between gap-1.5">
                        <span>
                          {sp.identifier} — {sp.displayName}
                        </span>
                        {sp.assignedBusinessName && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Business: {sp.assignedBusinessName}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">{sp.subtitle}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Monthly rent (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editRentRupees}
                onChange={(e) => setEditRentRupees(e.target.value)}
                required
              />
            </Field>
            <Field label="Security deposit (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editDepositRupees}
                onChange={(e) => setEditDepositRupees(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <Field label="Frequency">
              <Select
                value={editFrequency}
                onChange={(e) => setEditFrequency(e.target.value as LeaseBillingFrequency)}
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </Select>
            </Field>
            <Field label="Due day">
              <Input
                type="number"
                min="1"
                max="31"
                value={editDueDay}
                onChange={(e) => setEditDueDay(e.target.value)}
              />
            </Field>
            <Field label="Billing timing">
              <Select
                value={editBillingTiming}
                onChange={(e) =>
                  setEditBillingTiming(e.target.value as LeaseBillingTiming)
                }
              >
                <option value="prepaid">Prepaid (in period month)</option>
                <option value="postpaid">Postpaid (following month)</option>
              </Select>
            </Field>
            <Field label="Grace period (days)">
              <Input
                type="number"
                min="0"
                max="90"
                value={editGracePeriodDays}
                onChange={(e) => setEditGracePeriodDays(e.target.value)}
              />
            </Field>
            <Field label="End date">
              <DateInput
                value={editEndDate}
                onChange={(e) => setEditEndDate(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Tax / GST Rate (%)">
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={editGstRatePercent}
                onChange={(e) => setEditGstRatePercent(e.target.value)}
              />
            </Field>
            <Field label="SAC / Service Code">
              <Input
                value={editSacCode}
                onChange={(e) => setEditSacCode(e.target.value.toUpperCase())}
                maxLength={16}
              />
            </Field>
            <Field label="Withholding / TDS (%)">
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={editTdsRatePercent}
                onChange={(e) => setEditTdsRatePercent(e.target.value)}
              />
            </Field>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={editTaxInclusive}
              onChange={(e) => setEditTaxInclusive(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
            />
            <span>Rent amount includes Tax / GST</span>
          </label>

          <Field label="Notes">
            <Textarea
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Notice period, electricity meter notes, maintenance clauses..."
            />
          </Field>

          <Field label="Reason for change">
            <Input
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Correction / annual escalation / revised terms"
            />
          </Field>
        </form>
      </Modal>

      {/* Void Lease Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={`Void ${voidTarget?.leaseNumber || ''}`}
        description="Soft-deletes this lease, returns allocated spaces to available, and records the action in the audit ledger."
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="void-lease-form"
              variant="danger"
              loading={isVoiding}
            >
              Void lease
            </Button>
          </>
        }
      >
        <form id="void-lease-form" onSubmit={handleVoidLease} className="space-y-4">
          <Field label="Reason for voiding" required>
            <Textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Created in error — wrong tenant or space selected"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Renew Lease Modal */}
      <Modal
        open={Boolean(renewTarget)}
        onClose={() => setRenewTarget(null)}
        title={`Renew ${renewTarget?.leaseNumber || ''}`}
        description="Creates a new active lease linked to the previous agreement while preserving historical records."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenewTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="renew-lease-form" variant="primary" loading={isRenewing}>
              Confirm renewal
            </Button>
          </>
        }
      >
        <form id="renew-lease-form" onSubmit={handleRenew} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Renewal start date" required>
              <DateInput

                value={renewStartDate}
                onChange={(e) => setRenewStartDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Renewal end date">
              <DateInput

                value={renewEndDate}
                onChange={(e) => setRenewEndDate(e.target.value)}
              />
            </Field>
          </div>
          <Field label="New monthly rent (₹)" required>
            <Input
              type="number"
              step="0.01"
              value={renewRentRupees}
              onChange={(e) => setRenewRentRupees(e.target.value)}
              required
            />
          </Field>
          <Field label="Notes">
            <Textarea
              value={renewNotes}
              onChange={(e) => setRenewNotes(e.target.value)}
              placeholder="Renewal notes"
            />
          </Field>
        </form>
      </Modal>

      {/* Terminate Lease Modal */}
      <Modal
        open={Boolean(terminateTarget)}
        onClose={() => setTerminateTarget(null)}
        title={`Terminate ${terminateTarget?.leaseNumber || ''}`}
        description="Marks this lease terminated and returns allocated spaces to available."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTerminateTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="terminate-lease-form"
              variant="danger"
              loading={isTerminating}
            >
              Terminate lease
            </Button>
          </>
        }
      >
        <form id="terminate-lease-form" onSubmit={handleTerminate} className="space-y-4">
          <Field label="Termination date" required>
            <DateInput

              value={terminationDate}
              onChange={(e) => setTerminationDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Reason" required>
            <Textarea
              value={terminationReason}
              onChange={(e) => setTerminationReason(e.target.value)}
              placeholder="Notice served / mutual exit / relocation"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Deposit Transaction Modal */}
      <Modal
        open={Boolean(depositTarget)}
        onClose={() => setDepositTarget(null)}
        title="Record deposit transaction"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDepositTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="deposit-form"
              variant="primary"
              loading={isSavingDeposit}
            >
              Save transaction
            </Button>
          </>
        }
      >
        <form id="deposit-form" onSubmit={handleRecordDeposit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Transaction type">
              <Select
                value={depositTxType}
                onChange={(e) =>
                  setDepositTxType(e.target.value as 'received' | 'refunded' | 'deducted')
                }
              >
                <option value="received">Received from tenant</option>
                <option value="refunded">Refunded to tenant</option>
                <option value="deducted">Deducted for damages/dues</option>
              </Select>
            </Field>
            <Field label="Amount (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={depositAmountRupees}
                onChange={(e) => setDepositAmountRupees(e.target.value)}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Payment mode">
              <Select
                value={depositMethod}
                onChange={(e) =>
                  setDepositMethod(e.target.value as 'UPI' | 'CASH' | 'BANK_TRANSFER')
                }
              >
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
              </Select>
            </Field>
            <Field label="Reference number">
              <Input
                value={depositRef}
                onChange={(e) => setDepositRef(e.target.value)}
                placeholder="UTR / Receipt ref"
              />
            </Field>
          </div>
        </form>
      </Modal>

      <EntityDocumentsModal
        open={Boolean(docsLease)}
        title={`Signed Agreement & Annexures · ${docsLease?.tenantName ?? ''}`}
        entityType="lease"
        entityId={docsLease?.id ?? ''}
        defaultCategory="signed_agreement"
        onClose={() => setDocsLease(null)}
      />
    </main>
  );
}

export default function LeasesPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      }
    >
      <LeasesPageContent />
    </Suspense>
  );
}
