'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Bed,
  CheckCircle2,
  DoorClosed,
  DoorOpen,
  Eye,
  FolderLock,
  History,
  IndianRupee,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  Business,
  DormAllocation,
  DormAllocationAuditAction,
  DormAllocationStatus,
  DormBed,
  DormBedType,
  DormBillingCycle,
  DormFeeChargeType,
  DormGenderPolicy,
  DormHousekeepingStatus,
  DormOperationalStatus,
  DormResident,
  DormRoom,
  DormSettlementPreview,
  DormitorySummary,
  FinanceAccount,
  RentPaymentMethod,
  Space,
} from '@/types';
import {
  EntityDocumentsModal,
  HospitalityOfflineSyncPill,
  NotificationActionButtons,
  QuickGuestModal,
  RevealIdModal,
  enqueueDormAllocation,
  isLikelyNetworkError,
  readHospitalityCache,
  saveHospitalitySyncMeta,
  writeHospitalityCache,
} from '@nexestate/pos-ui';
import {
  addDormFeeCharge,
  cancelDormAllocation,
  configureDormBed,
  configureDormRoom,
  createDormAllocation,
  createDormResident,
  extendDormAllocation,
  getDormSettlementPreview,
  fetchAvailableDormBeds,
  fetchBusinesses,
  fetchDormAllocations,
  fetchDormAllocation,
  fetchDormBeds,
  fetchDormResidents,
  fetchDormRooms,
  fetchDormitorySummary,
  fetchFinanceAccounts,
  fetchUnconfiguredDormRooms,
  deleteDormBed,
  deleteDormRoom,
  formatPaise,
  moveInDormAllocation,
  moveOutDormAllocation,
  recordDormDeposit,
  recordDormPayment,
  revealDormResidentId,
  reverseDormPayment,
  revertMoveInDormAllocation,
  rupeesToPaiseExact,
  transferDormBed,
  updateDormAllocation,
  updateDormBed,
  updateDormRoom,
  voidDormFeeCharge,
} from '@/lib/api';
import { useAuth } from '@/context/auth-context';
import {
  formatChargeTaxSummary,
  formatHospitalityAuditDiffs,
} from '@/lib/hospitality-display';
import { useTabParam } from '@/lib/use-tab-param';
import { hasModuleAccess } from '@/lib/workspace-access';
import {
  Badge,
  Button,
  Card,
  DateInput,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchablePicker,
  Select,
  Skeleton,
  TabBar,
  Textarea,
  useConfirm,
  useToast,
  type BadgeVariant,
} from '@/components/ui';

const DORM_TABS = ['allocations', 'beds', 'residents'] as const;
type DormTab = (typeof DORM_TABS)[number];

const ALLOC_STATUS_META: Record<DormAllocationStatus, { label: string; variant: BadgeVariant }> = {
  reserved: { label: 'Reserved', variant: 'accent' },
  active: { label: 'Active', variant: 'success' },
  checked_out: { label: 'Moved out', variant: 'neutral' },
  transferred: { label: 'Transferred', variant: 'warning' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
};

const DORM_AUDIT_ACTION_META: Record<
  DormAllocationAuditAction,
  { label: string; variant: BadgeVariant }
> = {
  created: { label: 'Created', variant: 'accent' },
  updated: { label: 'Amended', variant: 'warning' },
  moved_in: { label: 'Moved in', variant: 'success' },
  move_in_reverted: { label: 'Move-in reverted', variant: 'danger' },
  extended: { label: 'Extended', variant: 'accent' },
  transferred: { label: 'Transferred', variant: 'warning' },
  moved_out: { label: 'Moved out', variant: 'neutral' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  charge_added: { label: 'Charge added', variant: 'neutral' },
  charge_voided: { label: 'Charge voided', variant: 'danger' },
  payment_recorded: { label: 'Payment recorded', variant: 'success' },
  payment_reversed: { label: 'Payment reversed', variant: 'danger' },
  deposit_recorded: { label: 'Deposit recorded', variant: 'accent' },
};

function formatAuditTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function todayKolkataInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysYmdInput(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

function inclusiveDaysBetween(start: string, end: string): number {
  if (!start || !end) return 0;
  const [sy, sm, sd] = start.split('-').map((n) => Number.parseInt(n, 10));
  const [ey, em, ed] = end.split('-').map((n) => Number.parseInt(n, 10));
  return (
    Math.floor((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000) +
    1
  );
}

function allocationOverdueDays(
  endDate: string | null | undefined,
  status: DormAllocationStatus,
): number {
  if (status !== 'active' || !endDate) return 0;
  const today = todayKolkataInput();
  if (endDate >= today) return 0;
  return inclusiveDaysBetween(endDate, today) - 1;
}

function defaultBedRateForCycle(bed: DormBed, cycle: DormBillingCycle): number {
  if (cycle === 'daily') {
    if (bed.dailyFeePaise > 0) return bed.dailyFeePaise;
    return bed.monthlyFeePaise > 0
      ? Math.max(1, Math.round(bed.monthlyFeePaise / 30))
      : 0;
  }
  if (cycle === 'weekly') {
    if (bed.weeklyFeePaise > 0) return bed.weeklyFeePaise;
    if (bed.dailyFeePaise > 0) return bed.dailyFeePaise * 7;
    return bed.monthlyFeePaise > 0
      ? Math.max(1, Math.round((bed.monthlyFeePaise * 7) / 30))
      : 0;
  }
  return bed.monthlyFeePaise;
}

function bedRateSummary(bed: DormBed): string {
  const parts: string[] = [];
  if (bed.monthlyFeePaise > 0) parts.push(`${formatPaise(bed.monthlyFeePaise)}/mo`);
  if (bed.weeklyFeePaise > 0) parts.push(`${formatPaise(bed.weeklyFeePaise)}/wk`);
  if (bed.dailyFeePaise > 0) parts.push(`${formatPaise(bed.dailyFeePaise)}/day`);
  return parts.join(' · ') || 'No rate set';
}

function DormitoryPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const { profile } = useAuth();
  const canManageDorm = hasModuleAccess(profile, 'dormitory', 'manage');
  const canManageDormAllocation = (allocation: DormAllocation | null | undefined) =>
    hasModuleAccess(
      profile,
      'dormitory',
      'manage',
      allocation
        ? { businessId: allocation.businessId, propertyId: allocation.propertyId }
        : undefined,
    );

  const [tab, setTab] = useTabParam<DormTab>('tab', DORM_TABS, 'allocations');
  const [statusFilter, setStatusFilter] = useState<'all' | DormAllocationStatus>('all');
  const [residentSearch, setResidentSearch] = useState('');

  const [summary, setSummary] = useState<DormitorySummary | null>(null);
  const [beds, setBeds] = useState<DormBed[]>([]);
  const [rooms, setRooms] = useState<DormRoom[]>([]);
  const [unconfiguredSpaces, setUnconfiguredSpaces] = useState<Space[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [residents, setResidents] = useState<DormResident[]>([]);
  const [allocations, setAllocations] = useState<DormAllocation[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Bed availability filter
  const [availStart, setAvailStart] = useState(todayKolkataInput);
  const [availEnd, setAvailEnd] = useState('');
  const [availableBedIds, setAvailableBedIds] = useState<Set<string> | null>(null);

  // Configure Room Modal
  const [isRoomOpen, setIsRoomOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<DormRoom | null>(null);
  const [roomMode, setRoomMode] = useState<'standalone' | 'space'>('standalone');
  const [roomSpaceId, setRoomSpaceId] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomBusinessId, setRoomBusinessId] = useState('');
  const [roomGender, setRoomGender] = useState<DormGenderPolicy>('mixed');
  const [roomOpStatus, setRoomOpStatus] = useState<DormOperationalStatus>('available');
  const [roomHkStatus, setRoomHkStatus] = useState<DormHousekeepingStatus>('clean');
  const [roomNotes, setRoomNotes] = useState('');
  const [isSavingRoom, setIsSavingRoom] = useState(false);

  // Configure Bed Modal
  const [isBedOpen, setIsBedOpen] = useState(false);
  const [editingBed, setEditingBed] = useState<DormBed | null>(null);
  const [bedRoomId, setBedRoomId] = useState('');
  const [bedIdentifier, setBedIdentifier] = useState('');
  const [bedName, setBedName] = useState('');
  const [bedType, setBedType] = useState<DormBedType>('single');
  const [bedGender, setBedGender] = useState<DormGenderPolicy>('mixed');
  const [bedMonthlyRupees, setBedMonthlyRupees] = useState('5000');
  const [bedWeeklyRupees, setBedWeeklyRupees] = useState('0');
  const [bedDailyRupees, setBedDailyRupees] = useState('0');
  const [bedDepositRupees, setBedDepositRupees] = useState('5000');
  const [isSavingBed, setIsSavingBed] = useState(false);

  // New Resident Modal
  const [isResOpen, setIsResOpen] = useState(false);
  const [rName, setRName] = useState('');
  const [rPhone, setRPhone] = useState('');
  const [rGuardian, setRGuardian] = useState('');
  const [rIdNumber, setRIdNumber] = useState('');
  const [rAddress, setRAddress] = useState('');
  const [isSavingRes, setIsSavingRes] = useState(false);

  // New Allocation Modal
  const [isAllocOpen, setIsAllocOpen] = useState(false);
  const [alBedId, setAlBedId] = useState('');
  const [alResidentId, setAlResidentId] = useState('');
  const [alStartDate, setAlStartDate] = useState(todayKolkataInput);
  const [alEndDate, setAlEndDate] = useState('');
  const [alCycle, setAlCycle] = useState<DormBillingCycle>('monthly');
  const [alFeeRupees, setAlFeeRupees] = useState('');
  const [alDepositPaidRupees, setAlDepositPaidRupees] = useState('0');
  const [alGstPercent, setAlGstPercent] = useState('0');
  const [alSacCode, setAlSacCode] = useState('996311');
  const [alTaxInclusive, setAlTaxInclusive] = useState(false);
  const [alStatus, setAlStatus] = useState<'active' | 'reserved'>('active');
  const [isSavingAlloc, setIsSavingAlloc] = useState(false);

  // Transfer Modal
  const [transferTarget, setTransferTarget] = useState<DormAllocation | null>(null);
  const [trBedId, setTrBedId] = useState('');
  const [trDate, setTrDate] = useState(todayKolkataInput);
  const [trReason, setTrReason] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);

  // Edit Allocation Modal
  const [editAllocTarget, setEditAllocTarget] = useState<DormAllocation | null>(null);
  const [editBedId, setEditBedId] = useState('');
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editCycle, setEditCycle] = useState<DormBillingCycle>('monthly');
  const [editFeeRupees, setEditFeeRupees] = useState('');
  const [editDepositRupees, setEditDepositRupees] = useState('0');
  const [editDueDay, setEditDueDay] = useState('5');
  const [editGstPercent, setEditGstPercent] = useState('0');
  const [editSacCode, setEditSacCode] = useState('');
  const [editTaxInclusive, setEditTaxInclusive] = useState(false);
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [isUpdatingAlloc, setIsUpdatingAlloc] = useState(false);

  // Revert Move-In Modal
  const [revertTarget, setRevertTarget] = useState<DormAllocation | null>(null);
  const [revertReason, setRevertReason] = useState('');
  const [isRevertingMoveIn, setIsRevertingMoveIn] = useState(false);

  // Void Fee Charge Modal
  const [voidTarget, setVoidTarget] = useState<{ id: string; chargeNumber: string } | null>(
    null,
  );
  const [voidReason, setVoidReason] = useState('');
  const [isVoidingCharge, setIsVoidingCharge] = useState(false);
  const canManageEditAlloc = canManageDormAllocation(editAllocTarget);

  // Resident ID Documents Modal
  const [docsResidentTarget, setDocsResidentTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Fast flow: quick-add resident, floor/bed grid, reveal ID
  const [quickResidentOpen, setQuickResidentOpen] = useState(false);
  const [bedsViewMode, setBedsViewMode] = useState<'list' | 'grid'>('list');
  const [bedFloorFilter, setBedFloorFilter] = useState('');
  const [bedSearch, setBedSearch] = useState('');
  const [alFloorFilter, setAlFloorFilter] = useState('');
  const [revealResidentTarget, setRevealResidentTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Ledger Modal
  const [ledgerAlloc, setLedgerAlloc] = useState<DormAllocation | null>(null);
  const [chgType, setChgType] = useState<DormFeeChargeType>('bed_fee');
  const [chgPeriodStart, setChgPeriodStart] = useState(todayKolkataInput);
  const [chgPeriodEnd, setChgPeriodEnd] = useState(todayKolkataInput);
  const [chgDueDate, setChgDueDate] = useState(todayKolkataInput);
  const [chgAmountRupees, setChgAmountRupees] = useState('');
  const [chgReplacesId, setChgReplacesId] = useState<string | null>(null);
  const [isAddingCharge, setIsAddingCharge] = useState(false);

  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<RentPaymentMethod>('UPI');
  const [payAccountId, setPayAccountId] = useState('');
  const [isRecordingPay, setIsRecordingPay] = useState(false);

  const [depType, setDepType] = useState<'received' | 'refunded' | 'deducted'>('received');
  const [depAmountRupees, setDepAmountRupees] = useState('');
  const [isRecordingDep, setIsRecordingDep] = useState(false);

  // Extend Stay Modal
  const [extendTarget, setExtendTarget] = useState<DormAllocation | null>(null);
  const [extendEndDate, setExtendEndDate] = useState('');
  const [extendOpenEnded, setExtendOpenEnded] = useState(false);
  const [extendNotes, setExtendNotes] = useState('');
  const [isExtending, setIsExtending] = useState(false);

  // Move-out Settlement Modal
  const [moveOutTarget, setMoveOutTarget] = useState<DormAllocation | null>(null);
  const [moveOutDate, setMoveOutDate] = useState(todayKolkataInput);
  const [moveOutPreview, setMoveOutPreview] =
    useState<DormSettlementPreview | null>(null);
  const [moveOutLoading, setMoveOutLoading] = useState(false);
  const [moveOutAllowBalance, setMoveOutAllowBalance] = useState(false);
  const [isMovingOut, setIsMovingOut] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [sumData, bedRows, roomRows, unconfRows, bizRows, resRows, allocRows, accRows] = await Promise.all([
        fetchDormitorySummary(),
        fetchDormBeds(),
        fetchDormRooms(),
        fetchUnconfiguredDormRooms().catch(() => [] as Space[]),
        fetchBusinesses().catch(() => [] as Business[]),
        fetchDormResidents(residentSearch || undefined),
        fetchDormAllocations({
          status: statusFilter === 'all' ? undefined : statusFilter,
        }),
        fetchFinanceAccounts().catch(() => [] as FinanceAccount[]),
      ]);
      setSummary(sumData);
      setBeds(bedRows);
      setRooms(roomRows);
      setUnconfiguredSpaces(unconfRows);
      setBusinesses(bizRows);
      setResidents(resRows);
      setAllocations(allocRows);
      setFinanceAccounts(accRows.filter((a) => a.status === 'active'));
      void writeHospitalityCache('dorm:beds', bedRows);
      void writeHospitalityCache('dorm:rooms', roomRows);
      void writeHospitalityCache('dorm:residents', resRows);
      void writeHospitalityCache('dorm:allocations', allocRows);
      void saveHospitalitySyncMeta('dorm:syncedAt', new Date().toISOString());
    } catch (err: unknown) {
      if (isLikelyNetworkError(err)) {
        const [cBeds, cRooms, cRes, cAllocs] = await Promise.all([
          readHospitalityCache<DormBed[]>('dorm:beds'),
          readHospitalityCache<DormRoom[]>('dorm:rooms'),
          readHospitalityCache<DormResident[]>('dorm:residents'),
          readHospitalityCache<DormAllocation[]>('dorm:allocations'),
        ]);
        if (cBeds || cRooms || cRes || cAllocs) {
          if (cBeds) setBeds(cBeds);
          if (cRooms) setRooms(cRooms);
          if (cRes) setResidents(cRes);
          if (cAllocs) setAllocations(cAllocs);
          setError('Offline mode: showing cached dormitory snapshot. New allocations will queue for sync.');
        } else {
          setError(err instanceof Error ? err.message : 'Unable to load dormitory data.');
        }
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load dormitory data.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [residentSearch, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAddRoomModal = useCallback(() => {
    const hasSpaces = unconfiguredSpaces.length > 0;
    setEditingRoom(null);
    setRoomMode(hasSpaces ? 'space' : 'standalone');
    setRoomSpaceId(hasSpaces ? unconfiguredSpaces[0].id : '');
    setRoomNumber('');
    setRoomName('');
    setRoomBusinessId(
      businesses.find((b) => b.businessType === 'dormitory')?.id || businesses[0]?.id || '',
    );
    setRoomGender('mixed');
    setRoomOpStatus('available');
    setRoomHkStatus('clean');
    setRoomNotes('');
    setIsRoomOpen(true);
  }, [unconfiguredSpaces, businesses]);

  const openEditRoomModal = useCallback((room: DormRoom) => {
    setEditingRoom(room);
    setRoomMode(room.spaceId ? 'space' : 'standalone');
    setRoomSpaceId(room.spaceId || unconfiguredSpaces[0]?.id || '');
    setRoomNumber(room.roomNumber || '');
    setRoomName(room.roomName || '');
    setRoomBusinessId(room.businessId || '');
    setRoomGender(room.genderPolicy);
    setRoomOpStatus(room.operationalStatus);
    setRoomHkStatus(room.housekeepingStatus);
    setRoomNotes(room.notes || '');
    setIsRoomOpen(true);
  }, [unconfiguredSpaces]);

  const roomSpaceOptions = useMemo(() => {
    const list = [...unconfiguredSpaces];
    if (
      editingRoom?.spaceId &&
      !list.some((sp) => sp.id === editingRoom.spaceId)
    ) {
      list.unshift({
        id: editingRoom.spaceId,
        organizationId: editingRoom.organizationId,
        floorId: editingRoom.floorId || '',
        identifier: editingRoom.spaceIdentifier || editingRoom.roomLabel,
        displayName: editingRoom.spaceDisplayName || editingRoom.roomLabel,
        spaceType: 'accommodation',
        status: 'available',
        propertyName: editingRoom.propertyName || undefined,
        createdAt: editingRoom.createdAt,
        updatedAt: editingRoom.updatedAt,
      });
    }
    return list;
  }, [unconfiguredSpaces, editingRoom]);

  const openAddBedModal = useCallback((roomId?: string) => {
    if (rooms.length === 0) {
      openAddRoomModal();
      return;
    }
    const targetRoomId =
      roomId && rooms.some((r) => r.id === roomId) ? roomId : rooms[0].id;
    const targetRoom = rooms.find((r) => r.id === targetRoomId);
    setEditingBed(null);
    setBedRoomId(targetRoomId);
    setBedIdentifier('');
    setBedName('');
    setBedType('single');
    setBedGender(targetRoom?.genderPolicy || 'mixed');
    setBedMonthlyRupees('5000');
    setBedWeeklyRupees('0');
    setBedDailyRupees('0');
    setBedDepositRupees('5000');
    setIsBedOpen(true);
  }, [rooms, openAddRoomModal]);

  const openEditBedModal = useCallback((bed: DormBed) => {
    setEditingBed(bed);
    setBedRoomId(bed.dormRoomId);
    setBedIdentifier(bed.bedIdentifier || '');
    setBedName(bed.bedName || '');
    setBedType(bed.bedType);
    setBedGender(bed.genderPolicy);
    setBedMonthlyRupees((bed.monthlyFeePaise / 100).toFixed(2));
    setBedWeeklyRupees((bed.weeklyFeePaise / 100).toFixed(2));
    setBedDailyRupees((bed.dailyFeePaise / 100).toFixed(2));
    setBedDepositRupees((bed.securityDepositPaise / 100).toFixed(2));
    setIsBedOpen(true);
  }, []);

  const openNewAllocation = useCallback(
    (prefillBedId?: string) => {
      const targetBed =
        (prefillBedId ? beds.find((b) => b.id === prefillBedId) : undefined) ??
        beds.find((b) => b.isSellable && b.operationalStatus === 'available') ??
        beds[0];
      setAlBedId(targetBed?.id || '');
      setAlFeeRupees(
        targetBed ? (defaultBedRateForCycle(targetBed, 'monthly') / 100).toFixed(2) : '',
      );
      setAlDepositPaidRupees(targetBed ? (targetBed.securityDepositPaise / 100).toFixed(2) : '0');
      setAlResidentId(residents[0]?.id || '');
      setAlFloorFilter('');
      setAlStartDate(todayKolkataInput());
      setAlEndDate('');
      setAlCycle('monthly');
      setAlStatus('active');
      setIsAllocOpen(true);
    },
    [beds, residents],
  );

  const bedFloorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of beds) {
      const key = b.floorId || 'unassigned';
      if (!map.has(key)) {
        map.set(
          key,
          [b.buildingName, b.floorName || 'Unassigned Floor']
            .filter(Boolean)
            .join(' · '),
        );
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [beds]);

  const visibleBeds = useMemo(() => {
    if (!availableBedIds) return beds;
    return beds.filter((b) => availableBedIds.has(b.id));
  }, [beds, availableBedIds]);

  const filteredBeds = useMemo(() => {
    const q = bedSearch.trim().toLowerCase();
    return visibleBeds.filter((b) => {
      if (bedFloorFilter && (b.floorId || 'unassigned') !== bedFloorFilter) {
        return false;
      }
      if (!q) return true;
      return `${b.spaceIdentifier} ${b.bedIdentifier ?? ''} ${b.roomLabel} ${b.floorName ?? ''} ${b.buildingName ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [visibleBeds, bedFloorFilter, bedSearch]);

  const groupedBedsByFloor = useMemo(() => {
    const map = new Map<
      string,
      { label: string; beds: DormBed[]; cleanVacant: number; dirty: number; occupied: number }
    >();
    for (const b of filteredBeds) {
      const key = b.floorId || 'unassigned';
      const label = [b.propertyName, b.buildingName, b.floorName || 'Unassigned Floor']
        .filter(Boolean)
        .join(' · ');
      const group = map.get(key) ?? {
        label,
        beds: [],
        cleanVacant: 0,
        dirty: 0,
        occupied: 0,
      };
      group.beds.push(b);
      if (b.operationalStatus === 'occupied') group.occupied += 1;
      else if (b.housekeepingStatus === 'dirty') group.dirty += 1;
      else if (
        b.isSellable &&
        b.operationalStatus !== 'maintenance' &&
        b.housekeepingStatus === 'clean'
      ) {
        group.cleanVacant += 1;
      }
      map.set(key, group);
    }
    return Array.from(map.entries()).map(([key, value]) => ({ key, ...value }));
  }, [filteredBeds]);

  useEffect(() => {
    if (searchParams.get('new') === '1' && !isLoading) {
      if (beds.length > 0 && residents.length > 0) {
        openNewAllocation();
      } else if (beds.length === 0) {
        openAddBedModal();
      } else {
        setIsResOpen(true);
      }
      const params = new URLSearchParams(searchParams.toString());
      params.delete('new');
      const query = params.toString();
      router.replace(query ? `/dormitory?${query}` : '/dormitory', { scroll: false });
    }
  }, [searchParams, isLoading, beds.length, residents.length, openAddBedModal, openNewAllocation, router]);

  const openLedger = async (id: string) => {
    try {
      const detail = await fetchDormAllocation(id);
      setLedgerAlloc(detail);
      setPayAmountRupees(
        detail.balanceDuePaise > 0 ? (detail.balanceDuePaise / 100).toFixed(2) : '',
      );
      setPayAccountId(financeAccounts[0]?.id || '');
      setChgAmountRupees('');
      setChgReplacesId(null);
      setDepAmountRupees('');
    } catch (err: unknown) {
      toast.error('Unable to open ledger', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const avail = await fetchAvailableDormBeds(availStart, availEnd || undefined);
      setAvailableBedIds(new Set(avail.map((b) => b.id)));
      toast.success('Availability checked', `${avail.length} bed(s) available.`);
    } catch (err: unknown) {
      toast.error('Check failed', err instanceof Error ? err.message : 'Invalid dates.');
    }
  };

  const handleConfigureRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roomMode === 'standalone' && !roomNumber.trim()) {
      toast.error('Room number required', 'Enter a room number or identifier.');
      return;
    }
    if (roomMode === 'space' && !roomSpaceId) {
      toast.error('Space required', 'Select a property space for this room.');
      return;
    }
    setIsSavingRoom(true);
    try {
      const payload = {
        spaceId: roomMode === 'space' ? roomSpaceId : null,
        businessId: roomBusinessId || null,
        roomNumber: roomMode === 'standalone' ? roomNumber.trim() : null,
        roomName: roomName.trim() || null,
        genderPolicy: roomGender,
        operationalStatus: roomOpStatus,
        housekeepingStatus: roomHkStatus,
        notes: roomNotes.trim() || null,
      };
      if (editingRoom) {
        await updateDormRoom(editingRoom.id, payload);
        toast.success('Room updated', 'Dormitory room saved.');
      } else {
        await configureDormRoom({
          ...payload,
          spaceId: payload.spaceId || undefined,
          businessId: payload.businessId || undefined,
          roomNumber: payload.roomNumber || undefined,
          roomName: payload.roomName || undefined,
          notes: payload.notes || undefined,
        });
        toast.success('Room added', 'Add beds to this room to start allocating residents.');
      }
      setIsRoomOpen(false);
      setEditingRoom(null);
      setTab('beds');
      await loadData();
    } catch (err: unknown) {
      toast.error(
        editingRoom ? 'Failed to update room' : 'Failed to add room',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsSavingRoom(false);
    }
  };

  const handleDeleteRoom = async (room: DormRoom) => {
    const ok = await confirm({
      title: `Delete room "${room.roomLabel}"?`,
      description:
        'This removes the dormitory room and releases its linked space. Rooms that still contain beds cannot be deleted.',
      confirmLabel: 'Delete room',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteDormRoom(room.id);
      toast.success('Room deleted', 'Linked space released back to available.');
      await loadData();
    } catch (err: unknown) {
      toast.error('Delete failed', err instanceof Error ? err.message : 'Unable to delete room.');
    }
  };

  const handleConfigureBed = async (e: React.FormEvent) => {
    e.preventDefault();
    const monthlyPaise = rupeesToPaiseExact(bedMonthlyRupees || '0');
    const weeklyPaise = rupeesToPaiseExact(bedWeeklyRupees || '0');
    const dailyPaise = rupeesToPaiseExact(bedDailyRupees || '0');
    const depPaise = rupeesToPaiseExact(bedDepositRupees || '0');
    if (
      Number.isNaN(monthlyPaise) ||
      monthlyPaise < 0 ||
      Number.isNaN(weeklyPaise) ||
      weeklyPaise < 0 ||
      Number.isNaN(dailyPaise) ||
      dailyPaise < 0
    ) {
      toast.error('Invalid fee', 'Enter non-negative INR fee amounts.');
      return;
    }
    if (!bedRoomId) {
      toast.error('Dormitory room required', 'Create or select a dormitory room first.');
      return;
    }
    if (!bedIdentifier.trim()) {
      toast.error('Bed identifier required', 'Enter a bed code such as B-01.');
      return;
    }
    setIsSavingBed(true);
    try {
      if (editingBed) {
        await updateDormBed(editingBed.id, {
          dormRoomId: bedRoomId,
          bedIdentifier: bedIdentifier.trim(),
          bedName: bedName.trim() || null,
          bedType,
          genderPolicy: bedGender,
          monthlyFeePaise: monthlyPaise,
          weeklyFeePaise: weeklyPaise,
          dailyFeePaise: dailyPaise,
          securityDepositPaise: Number.isNaN(depPaise) ? 0 : depPaise,
        });
        toast.success('Bed updated', 'Bed details saved.');
      } else {
        await configureDormBed({
          dormRoomId: bedRoomId,
          bedIdentifier: bedIdentifier.trim(),
          bedName: bedName.trim() || undefined,
          bedType,
          genderPolicy: bedGender,
          monthlyFeePaise: monthlyPaise,
          weeklyFeePaise: weeklyPaise,
          dailyFeePaise: dailyPaise,
          securityDepositPaise: Number.isNaN(depPaise) ? 0 : depPaise,
        });
        toast.success('Bed added', 'Bed added to Dormitory inventory.');
      }
      setIsBedOpen(false);
      setEditingBed(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        editingBed ? 'Failed to update bed' : 'Failed to add bed',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsSavingBed(false);
    }
  };

  const handleDeleteBed = async (bed: DormBed) => {
    const ok = await confirm({
      title: `Delete bed "${bed.bedIdentifier || bed.spaceIdentifier}"?`,
      description:
        'This removes the bed from its dormitory room. Beds with allocation history cannot be deleted.',
      confirmLabel: 'Delete bed',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteDormBed(bed.id);
      toast.success('Bed deleted');
      await loadData();
    } catch (err: unknown) {
      toast.error('Delete failed', err instanceof Error ? err.message : 'Unable to delete bed.');
    }
  };

  const handleCreateResident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rName.trim()) return;
    setIsSavingRes(true);
    try {
      const created = await createDormResident({
        name: rName.trim(),
        phone: rPhone.trim() || undefined,
        guardianOrOrg: rGuardian.trim() || undefined,
        idProofNumber: rIdNumber.trim() || undefined,
        permanentAddress: rAddress.trim() || undefined,
      });
      toast.success('Resident added', created.name);
      setIsResOpen(false);
      setRName('');
      setRPhone('');
      setRGuardian('');
      setRIdNumber('');
      setRAddress('');
      await loadData();
    } catch (err: unknown) {
      toast.error('Failed to add resident', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsSavingRes(false);
    }
  };

  const handleCreateAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const feePaise = alFeeRupees ? rupeesToPaiseExact(alFeeRupees) : undefined;
    const depPaidPaise = rupeesToPaiseExact(alDepositPaidRupees || '0');
    setIsSavingAlloc(true);
    const idempotencyKey =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? `idem-dalc-${crypto.randomUUID().slice(0, 12)}`
        : undefined;
    const payload = {
      bedId: alBedId,
      residentId: alResidentId,
      startDate: alStartDate,
      endDate: alEndDate || undefined,
      billingCycle: alCycle,
      feeAmountPaise: feePaise,
      depositPaidPaise: Number.isNaN(depPaidPaise) ? 0 : depPaidPaise,
      sacCode: alSacCode.trim() || undefined,
      gstRateBps: Math.round((Number.parseFloat(alGstPercent || '0') || 0) * 100),
      taxInclusive: alTaxInclusive,
      status: alStatus,
      clientIdempotencyKey: idempotencyKey,
    };
    try {
      const created = await createDormAllocation(payload);
      toast.success('Bed allocated', created.allocationNumber);
      setIsAllocOpen(false);
      await loadData();
    } catch (err: unknown) {
      if (isLikelyNetworkError(err)) {
        const bed = beds.find((b) => b.id === alBedId);
        const resObj = residents.find((r) => r.id === alResidentId);
        const queued = await enqueueDormAllocation(
          payload,
          `${bed?.spaceIdentifier ?? 'Bed'} · ${resObj?.name ?? 'Resident'} (${alStartDate})`,
          alResidentId.startsWith('offline-dres-') ? alResidentId : null,
        );
        toast.success(
          'Allocation queued offline',
          `${queued.provisionalRef} will sync automatically when online.`,
        );
        setIsAllocOpen(false);
      } else {
        toast.error('Allocation failed', err instanceof Error ? err.message : 'Unable to allocate bed.');
      }
    } finally {
      setIsSavingAlloc(false);
    }
  };

  const openExtendAllocation = (al: DormAllocation) => {
    setExtendTarget(al);
    setExtendEndDate(
      addDaysYmdInput(al.endDate || todayKolkataInput(), 1),
    );
    setExtendOpenEnded(!al.endDate);
    setExtendNotes('');
  };

  const handleExtendAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget) return;
    setIsExtending(true);
    try {
      const updated = await extendDormAllocation(extendTarget.id, {
        openEnded: extendOpenEnded || undefined,
        endDate: extendOpenEnded ? undefined : extendEndDate,
        notes: extendNotes.trim() || undefined,
      });
      toast.success('Stay extended', updated.endDate ? `New end date ${updated.endDate}` : 'Marked open-ended');
      if (ledgerAlloc?.id === updated.id) setLedgerAlloc(updated);
      setExtendTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Extension failed', err instanceof Error ? err.message : 'Unable to extend stay.');
    } finally {
      setIsExtending(false);
    }
  };

  const loadMoveOutPreview = async (al: DormAllocation, date: string) => {
    setMoveOutLoading(true);
    try {
      const preview = await getDormSettlementPreview(al.id, date);
      setMoveOutPreview(preview);
    } catch (err: unknown) {
      toast.error(
        'Unable to load settlement',
        err instanceof Error ? err.message : 'Request failed.',
      );
      setMoveOutPreview(null);
    } finally {
      setMoveOutLoading(false);
    }
  };

  const openMoveOutModal = (al: DormAllocation) => {
    const date = todayKolkataInput();
    setMoveOutTarget(al);
    setMoveOutDate(date);
    setMoveOutAllowBalance(false);
    setMoveOutPreview(null);
    void loadMoveOutPreview(al, date);
  };

  const handleConfirmMoveOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveOutTarget) return;
    setIsMovingOut(true);
    try {
      const updated = await moveOutDormAllocation(moveOutTarget.id, {
        moveOutDate,
        allowOutstandingBalance: moveOutAllowBalance,
        markDirty: true,
      });
      toast.success('Resident moved out', `${updated.allocationNumber} · Bed marked dirty.`);
      if (ledgerAlloc?.id === updated.id) setLedgerAlloc(updated);
      setMoveOutTarget(null);
      setMoveOutPreview(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Move-out failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsMovingOut(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !trBedId || !trReason.trim()) return;
    setIsTransferring(true);
    try {
      const created = await transferDormBed(transferTarget.id, {
        targetBedId: trBedId,
        transferDate: trDate,
        reason: trReason.trim(),
      });
      toast.success('Resident transferred', `New allocation ${created.allocationNumber}`);
      setTransferTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Transfer failed', err instanceof Error ? err.message : 'Unable to transfer bed.');
    } finally {
      setIsTransferring(false);
    }
  };

  const openEditAllocation = (al: DormAllocation) => {
    setEditAllocTarget(al);
    setEditBedId(al.bedId);
    setEditStartDate(al.startDate);
    setEditEndDate(al.endDate ?? '');
    setEditCycle(al.billingCycle);
    setEditFeeRupees((al.feeAmountPaise / 100).toFixed(2));
    setEditDepositRupees((al.securityDepositPaise / 100).toFixed(2));
    setEditDueDay(String(al.dueDay));
    setEditGstPercent(String((al.gstRateBps ?? 0) / 100));
    setEditSacCode(al.sacCode ?? '');
    setEditTaxInclusive(Boolean(al.taxInclusive));
    setEditNotes(al.notes ?? '');
    setEditReason('');
  };

  const handleUpdateAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAllocTarget) return;
    const feePaise = rupeesToPaiseExact(editFeeRupees || '0');
    const depPaise = rupeesToPaiseExact(editDepositRupees || '0');
    if (Number.isNaN(feePaise) || feePaise < 0) {
      toast.error('Invalid fee amount', 'Enter a valid INR amount.');
      return;
    }
    if (Number.isNaN(depPaise) || depPaise < 0) {
      toast.error('Invalid deposit amount', 'Enter a valid INR amount.');
      return;
    }
    const heldDepositPaise = editAllocTarget.depositPaidPaise ?? 0;
    if (
      canManageDormAllocation(editAllocTarget) &&
      depPaise !== editAllocTarget.securityDepositPaise &&
      depPaise < heldDepositPaise
    ) {
      toast.error(
        'Deposit below held amount',
        `${formatPaise(heldDepositPaise)} is currently held. Record a refund or deduction in the deposit ledger first.`,
      );
      return;
    }
    const nextEnd = editEndDate.trim() || null;
    const nextDueDay = Number.parseInt(editDueDay, 10) || 5;
    const nextGstBps = Math.round((Number.parseFloat(editGstPercent || '0') || 0) * 100);
    const nextSacCode = editSacCode.trim().toUpperCase() || null;

    const sensitiveChanged =
      editBedId !== editAllocTarget.bedId ||
      editStartDate !== editAllocTarget.startDate ||
      nextEnd !== (editAllocTarget.endDate ?? null) ||
      editCycle !== editAllocTarget.billingCycle ||
      feePaise !== editAllocTarget.feeAmountPaise ||
      depPaise !== editAllocTarget.securityDepositPaise ||
      nextDueDay !== editAllocTarget.dueDay ||
      nextGstBps !== (editAllocTarget.gstRateBps ?? 0) ||
      nextSacCode !== (editAllocTarget.sacCode ?? null) ||
      editTaxInclusive !== Boolean(editAllocTarget.taxInclusive);

    if (sensitiveChanged && editReason.trim().length < 5) {
      toast.error(
        'Reason required',
        'Provide a clear reason (min 5 characters) for bed, date, fee, deposit, cycle, or GST changes.',
      );
      return;
    }

    setIsUpdatingAlloc(true);
    try {
      const payload: Parameters<typeof updateDormAllocation>[1] = {
        notes: editNotes.trim() || null,
        reason: editReason.trim() || undefined,
      };
      if (canManageDormAllocation(editAllocTarget)) {
        payload.bedId = editBedId;
        payload.startDate = editStartDate;
        payload.endDate = nextEnd;
        payload.billingCycle = editCycle;
        payload.feeAmountPaise = feePaise;
        payload.securityDepositPaise = depPaise;
        payload.dueDay = nextDueDay;
        payload.sacCode = nextSacCode;
        payload.gstRateBps = nextGstBps;
        payload.taxInclusive = editTaxInclusive;
      }
      const updated = await updateDormAllocation(editAllocTarget.id, payload);
      toast.success(
        'Allocation updated',
        sensitiveChanged
          ? `${updated.allocationNumber} · Changes logged in audit trail.`
          : updated.allocationNumber,
      );
      if (ledgerAlloc?.id === updated.id) setLedgerAlloc(updated);
      setEditAllocTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to update allocation.');
    } finally {
      setIsUpdatingAlloc(false);
    }
  };

  const handleRevertMoveIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revertTarget) return;
    if (revertReason.trim().length < 5) {
      toast.error('Reason required', 'Enter at least 5 characters explaining why move-in is reverted.');
      return;
    }
    setIsRevertingMoveIn(true);
    try {
      const updated = await revertMoveInDormAllocation(revertTarget.id, revertReason.trim());
      toast.success(
        'Move-in reverted',
        `${updated.allocationNumber} returned to reserved. Audit log preserved.`,
      );
      if (ledgerAlloc?.id === updated.id) setLedgerAlloc(updated);
      setRevertTarget(null);
      setRevertReason('');
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Cannot revert move-in',
        err instanceof Error ? err.message : 'Unable to revert move-in.',
      );
    } finally {
      setIsRevertingMoveIn(false);
    }
  };

  const openVoidCharge = (chargeId: string, chargeNumber: string) => {
    setVoidTarget({ id: chargeId, chargeNumber });
    setVoidReason('');
  };

  const handleVoidCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    const reason = voidReason.trim();
    if (reason.length < 5) {
      toast.error('Reason required', 'Enter at least 5 characters explaining why this charge is voided.');
      return;
    }
    setIsVoidingCharge(true);
    try {
      const updated = await voidDormFeeCharge(voidTarget.id, reason);
      setLedgerAlloc(updated);
      toast.success('Charge voided', voidTarget.chargeNumber);
      setVoidTarget(null);
      setVoidReason('');
      await loadData();
    } catch (err: unknown) {
      toast.error('Void failed', err instanceof Error ? err.message : 'Unable to void charge.');
    } finally {
      setIsVoidingCharge(false);
    }
  };

  const handleAction = async (
    action: 'move_in' | 'move_out' | 'cancel',
    id: string,
    allocMeta?: DormAllocation,
  ) => {
    try {
      let updated: DormAllocation;
      if (action === 'move_in') {
        if (allocMeta?.missingResidentId) {
          const proceed = await confirm({
            title: 'Resident ID missing — move in anyway?',
            description:
              'By law, every staying resident should have ID proof details or an uploaded ID scan stored securely in the vault. You can still proceed now and upload IDs immediately from the Resident IDs button.',
            confirmLabel: 'Move in anyway',
            variant: 'danger',
          });
          if (!proceed) return;
        }
        updated = await moveInDormAllocation(id);
        toast.success('Resident moved in', updated.allocationNumber);
      } else if (action === 'move_out') {
        updated = await moveOutDormAllocation(id, { markDirty: true });
        toast.success('Resident moved out', `${updated.allocationNumber} · Bed marked dirty.`);
      } else {
        updated = await cancelDormAllocation(id, 'Cancelled from dormitory view');
        toast.success('Reservation cancelled', updated.allocationNumber);
      }
      if (ledgerAlloc?.id === id) setLedgerAlloc(updated);
      await loadData();
    } catch (err: unknown) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleBedQuickUpdate = async (
    bedId: string,
    patch: {
      housekeepingStatus?: DormHousekeepingStatus;
      operationalStatus?: DormOperationalStatus;
    },
  ) => {
    try {
      await updateDormBed(bedId, patch);
      toast.success('Bed status updated');
      await loadData();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerAlloc) return;
    const basePaise = rupeesToPaiseExact(chgAmountRupees);
    if (Number.isNaN(basePaise) || basePaise === 0) {
      toast.error('Invalid amount', 'Enter a non-zero INR amount.');
      return;
    }
    setIsAddingCharge(true);
    try {
      const updated = await addDormFeeCharge(ledgerAlloc.id, {
        chargeType: chgType,
        periodStart: chgPeriodStart,
        periodEnd: chgPeriodEnd,
        dueDate: chgDueDate,
        baseAmountPaise: basePaise,
        replacesChargeId: chgReplacesId ?? undefined,
      });
      setLedgerAlloc(updated);
      setChgAmountRupees('');
      setChgReplacesId(null);
      toast.success('Fee charge posted');
      await loadData();
    } catch (err: unknown) {
      toast.error('Charge failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsAddingCharge(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerAlloc) return;
    const amtPaise = rupeesToPaiseExact(payAmountRupees);
    if (Number.isNaN(amtPaise) || amtPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive INR amount.');
      return;
    }
    setIsRecordingPay(true);
    try {
      const updated = await recordDormPayment(ledgerAlloc.id, {
        amountPaise: amtPaise,
        paymentMethod: payMethod,
        financeAccountId: payAccountId || undefined,
      });
      setLedgerAlloc(updated);
      setPayAmountRupees(
        updated.balanceDuePaise > 0 ? (updated.balanceDuePaise / 100).toFixed(2) : '',
      );
      toast.success(
        'Collection recorded',
        payAccountId ? 'Posted & reconciled to Finance.' : 'Posted to allocation ledger.',
      );
      await loadData();
    } catch (err: unknown) {
      toast.error('Collection failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsRecordingPay(false);
    }
  };

  const handleReversePayment = async (paymentId: string) => {
    try {
      const updated = await reverseDormPayment(paymentId, 'Reversed from dormitory ledger');
      setLedgerAlloc(updated);
      toast.success('Collection reversed', 'Linked Finance entry (if any) also reversed.');
      await loadData();
    } catch (err: unknown) {
      toast.error('Reversal failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleRecordDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerAlloc) return;
    const amtPaise = rupeesToPaiseExact(depAmountRupees);
    if (Number.isNaN(amtPaise) || amtPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive INR amount.');
      return;
    }
    setIsRecordingDep(true);
    try {
      const updated = await recordDormDeposit(ledgerAlloc.id, {
        transactionType: depType,
        amountPaise: amtPaise,
      });
      setLedgerAlloc(updated);
      setDepAmountRupees('');
      toast.success('Deposit updated');
      await loadData();
    } catch (err: unknown) {
      toast.error('Deposit failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsRecordingDep(false);
    }
  };

  const selectedAllocBed = beds.find((b) => b.id === alBedId);
  const allocStayDays =
    alStartDate && alEndDate ? inclusiveDaysBetween(alStartDate, alEndDate) : 0;
  const allocUnits =
    alCycle === 'daily'
      ? Math.max(1, allocStayDays || 1)
      : alCycle === 'weekly'
        ? Math.max(1, Math.ceil((allocStayDays || 7) / 7))
        : 1;
  const allocRatePaise = Number.parseFloat(alFeeRupees || '0');
  const allocEstimatedPaise =
    Number.isFinite(allocRatePaise) && allocRatePaise > 0
      ? Math.round(allocRatePaise * 100) * allocUnits
      : 0;

  return (
    <main
      id="main-content"
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <PageHeader
        title="Dormitory & Hostel Beds"
        description="Manage bed inventory, resident allocations, transfers with full history, fee schedules, deposits, and Finance reconciliation."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <HospitalityOfflineSyncPill onSynced={loadData} />
            <Button
              variant="primary"
              size="sm"
              disabled={beds.length === 0}
              onClick={() => openNewAllocation()}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Allocate bed</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setIsResOpen(true)}>
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>Add resident</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={openAddRoomModal}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>
                {unconfiguredSpaces.length > 0
                  ? `Add room (${unconfiguredSpaces.length} spaces)`
                  : 'Add room'}
              </span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openAddBedModal()}>
              <Bed className="w-4 h-4" aria-hidden="true" />
              <span>Add bed</span>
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

      {/* Summary KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Bed occupancy</span>
              <Bed className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-zinc-100 tabular-nums">
              {summary.occupiedBeds} / {summary.sellableBeds}{' '}
              <span className="text-sm font-medium text-emerald-400">
                ({summary.occupancyPercent}%)
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Vacant: {summary.availableBeds} · Maintenance: {summary.maintenanceBeds}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Active residents</span>
              <Users className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-zinc-100 tabular-nums">
              {summary.activeResidentsCount}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Reserved beds: {summary.reservedAllocationsCount} · Dirty: {summary.dirtyBeds}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Due fees</span>
              <AlertCircle className="w-4 h-4 text-amber-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-amber-300 tabular-nums">
              {formatPaise(summary.totalDueFeesPaise)}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Overdue: {formatPaise(summary.overdueFeesPaise)}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Collected this month</span>
              <IndianRupee className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums">
              {formatPaise(summary.collectedThisMonthPaise)}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Deposits held: {formatPaise(summary.depositsHeldPaise)}
            </p>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          label="Dormitory sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'allocations', label: `Allocations (${allocations.length})` },
            { id: 'beds', label: `Beds & Vacancy (${beds.length})` },
            { id: 'residents', label: `Residents (${residents.length})` },
          ]}
        />

        {tab === 'allocations' && (
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DormAllocationStatus)}
            aria-label="Filter allocation status"
            className="w-40"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="reserved">Reserved</option>
            <option value="transferred">Transferred</option>
            <option value="checked_out">Moved out</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'allocations' ? (
        beds.length === 0 ? (
          <EmptyState
            icon={Bed}
            title={rooms.length === 0 ? 'No dormitory rooms configured yet' : 'No beds in your dormitory rooms yet'}
            description={
              rooms.length === 0
                ? 'Create a dormitory room linked to a physical space (or standalone), then add beds inside it.'
                : 'Add beds to a dormitory room with identifiers, bunk type, and monthly or daily fees.'
            }
            primaryAction={
              rooms.length === 0 ? (
                <Button variant="primary" size="lg" onClick={openAddRoomModal}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add your first room</span>
                </Button>
              ) : (
                <Button variant="primary" size="lg" onClick={() => openAddBedModal()}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add your first bed</span>
                </Button>
              )
            }
            secondaryAction={
              rooms.length > 0 ? (
                <Button variant="secondary" size="lg" onClick={() => setTab('beds')}>
                  <Pencil className="w-4 h-4" aria-hidden="true" />
                  <span>Edit rooms</span>
                </Button>
              ) : undefined
            }
          />
        ) : allocations.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No bed allocations match this filter"
            description="Register a resident and allocate them to an available dormitory bed."
            primaryAction={
              residents.length > 0 ? (
                <Button variant="primary" size="lg" onClick={() => openNewAllocation()}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Allocate bed</span>
                </Button>
              ) : (
                <Button variant="primary" size="lg" onClick={() => setIsResOpen(true)}>
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Add first resident</span>
                </Button>
              )
            }
          />
        ) : (
          <div className="space-y-3">
            {allocations.map((al) => {
              const meta = ALLOC_STATUS_META[al.status];
              const overdueDays = allocationOverdueDays(al.endDate, al.status);
              const endsToday =
                al.status === 'active' &&
                Boolean(al.endDate) &&
                al.endDate === todayKolkataInput();
              return (
                <Card
                  key={al.id}
                  padding="md"
                  className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-6"
                >
                  <div className="min-w-0 flex-1 space-y-1.5 max-h-44 overflow-y-auto overscroll-contain pr-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-zinc-400">
                        {al.allocationNumber}
                      </span>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      <Badge variant="neutral">
                        {al.bedIdentifier} · {al.roomLabel}
                      </Badge>
                      {al.previousAllocationId && (
                        <Badge variant="accent">Transferred in</Badge>
                      )}
                      {overdueDays > 0 && (
                        <Badge variant="danger">Overdue {overdueDays}d</Badge>
                      )}
                      {endsToday && <Badge variant="warning">Ends today</Badge>}
                      {(al.status === 'reserved' || al.status === 'active') &&
                        al.missingResidentId && (
                          <Badge variant="warning">
                            <AlertTriangle className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                            ID missing
                          </Badge>
                        )}
                    </div>
                    <div className="text-sm font-semibold text-zinc-100">
                      {al.residentName}
                      {al.residentPhone ? (
                        <span className="ml-2 text-xs font-normal text-zinc-400">
                          {al.residentPhone}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                      <span className="font-mono">
                        {al.startDate} → {al.endDate || 'Ongoing'}
                      </span>
                      <span>{al.propertyName || 'Standalone dorm'}</span>
                      <span className="tabular-nums">
                        {formatPaise(al.feeAmountPaise)} / {al.billingCycle}
                      </span>
                      <span className="tabular-nums">
                        Deposit held: {formatPaise(al.depositPaidPaise)}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col gap-3 border-t border-zinc-800/80 pt-3 lg:sticky lg:right-0 lg:top-4 lg:w-80 lg:self-start lg:justify-center lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0 xl:w-[22rem]">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 tabular-nums lg:justify-end lg:text-right">
                      <div
                        className={`text-sm font-bold ${
                          al.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                        }`}
                      >
                        Due: {formatPaise(al.balanceDuePaise)}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Charged {formatPaise(al.totalChargesPaise)} · Paid{' '}
                        {formatPaise(al.totalPaymentsPaise)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!al.residentId}
                        aria-label={`Resident ID documents for ${al.residentName || al.allocationNumber}`}
                        onClick={() =>
                          setDocsResidentTarget({
                            id: al.residentId,
                            name: al.residentName || al.allocationNumber,
                          })
                        }
                      >
                        <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span>IDs</span>
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => openLedger(al.id)}>
                        <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Ledger</span>
                      </Button>
                      {al.status === 'active' && al.endDate && (
                        <NotificationActionButtons
                          triggerType="dorm_stay_end_reminder"
                          entityId={al.id}
                          whatsAppLabel="Stay reminder (WA)"
                        />
                      )}
                      {(al.status === 'active' || al.status === 'reserved') && al.endDate && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openExtendAllocation(al)}
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Extend</span>
                        </Button>
                      )}
                      {al.status === 'reserved' && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleAction('move_in', al.id, al)}
                          >
                            <DoorOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Move in</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditAllocation(al)}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleAction('cancel', al.id)}
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Cancel</span>
                          </Button>
                        </>
                      )}
                      {al.status === 'active' && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditAllocation(al)}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          {canManageDormAllocation(al) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setRevertTarget(al);
                                setRevertReason('');
                              }}
                            >
                              <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                              <span>Revert move-in</span>
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setTransferTarget(al);
                              const altBed = beds.find(
                                (b) =>
                                  b.id !== al.bedId &&
                                  b.isSellable &&
                                  b.operationalStatus === 'available',
                              );
                              setTrBedId(altBed?.id || '');
                              setTrDate(todayKolkataInput());
                              setTrReason('');
                            }}
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Transfer</span>
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => openMoveOutModal(al)}
                          >
                            <DoorClosed className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Move out</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : tab === 'beds' ? (
        <div className="space-y-6">
          <Card padding="sm" className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Floor">
                <Select
                  value={bedFloorFilter}
                  onChange={(e) => setBedFloorFilter(e.target.value)}
                  className="w-44"
                >
                  <option value="">All floors</option>
                  {bedFloorOptions.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      {fl.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Search">
                <Input
                  value={bedSearch}
                  onChange={(e) => setBedSearch(e.target.value)}
                  placeholder="Bed #, room, floor..."
                  className="w-44"
                />
              </Field>
            </div>
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setBedsViewMode('list')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs ${
                  bedsViewMode === 'list'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setBedsViewMode('grid')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs ${
                  bedsViewMode === 'grid'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Floor grid</span>
              </button>
            </div>
          </Card>

          {bedsViewMode === 'grid' ? (
            <div className="space-y-4">
              {groupedBedsByFloor.map((group) => (
                <Card key={group.key} padding="md" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">{group.label}</h3>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <Badge variant="success">{group.cleanVacant} clean vacant</Badge>
                      {group.dirty > 0 && <Badge variant="warning">{group.dirty} dirty</Badge>}
                      <Badge variant="accent">{group.occupied} occupied</Badge>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
                    {group.beds.map((b) => {
                      const isOccupied = b.operationalStatus === 'occupied';
                      const isMaint =
                        b.operationalStatus === 'maintenance' ||
                        b.housekeepingStatus === 'out_of_order';
                      const isDirty = b.housekeepingStatus === 'dirty';
                      const tileCls = isMaint
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                        : isOccupied
                          ? 'border-zinc-700 bg-zinc-900 text-zinc-400'
                          : isDirty
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                            : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20';
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            if (!isOccupied && !isMaint) {
                              openNewAllocation(b.id);
                            } else if (isDirty) {
                              void handleBedQuickUpdate(b.id, { housekeepingStatus: 'clean' });
                            }
                          }}
                          className={`rounded-xl border p-2 text-left transition ${tileCls}`}
                          title={`${b.spaceIdentifier} · ${b.roomLabel} · ${bedRateSummary(b)}`}
                        >
                          <div className="font-mono text-xs font-bold truncate">
                            {b.spaceIdentifier}
                          </div>
                          <div className="text-[10px] opacity-80 truncate">
                            {isOccupied
                              ? b.activeResidentName || 'Occupied'
                              : isMaint
                                ? 'OOO/Maint'
                                : isDirty
                                  ? 'Dirty'
                                  : b.roomLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Dormitory rooms ({rooms.length})
                  </h2>
                  <Button variant="secondary" size="sm" onClick={openAddRoomModal}>
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add room</span>
                  </Button>
                </div>
                {rooms.length === 0 ? (
                  <Card padding="md" className="text-xs text-zinc-400">
                    No dormitory rooms yet. Create a room linked to an accommodation space (or a
                    standalone room), then add beds inside it.
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {rooms.map((room) => (
                      <Card key={room.id} padding="md" className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-zinc-100 truncate">
                              {room.roomLabel}
                            </div>
                            <div className="text-xs text-zinc-400">
                              {[
                                room.propertyName || 'Standalone',
                                room.spaceIdentifier && room.spaceIdentifier !== room.roomLabel
                                  ? room.spaceIdentifier
                                  : null,
                                room.genderPolicy,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                          <Badge variant="accent">{room.bedCount} bed(s)</Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800/80">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openAddBedModal(room.id)}
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Add bed</span>
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => openEditRoomModal(room)}>
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          <Button variant="danger" size="sm" onClick={() => handleDeleteRoom(room)}>
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Delete</span>
                          </Button>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </div>

              <Card padding="sm" className="flex flex-wrap items-end gap-3">
                <Field label="Start date">
                  <DateInput
                    value={availStart}
                    onChange={(e) => setAvailStart(e.target.value)}
                    className="w-40"
                  />
                </Field>
                <Field label="End date (optional)">
                  <DateInput
                    value={availEnd}
                    onChange={(e) => setAvailEnd(e.target.value)}
                    className="w-40"
                  />
                </Field>
                <Button variant="secondary" size="sm" onClick={handleCheckAvailability}>
                  Check vacant beds
                </Button>
                {availableBedIds && (
                  <Button variant="ghost" size="sm" onClick={() => setAvailableBedIds(null)}>
                    Show all beds
                  </Button>
                )}
              </Card>

              {beds.length === 0 && rooms.length > 0 && (
                <Card padding="md" className="text-xs text-zinc-400">
                  Rooms are ready. Add beds to them to start tracking vacancies and
                  allocating residents — room details can still be edited above.
                </Card>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredBeds.map((b) => (
                  <Card key={b.id} padding="md" className="space-y-3 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-zinc-100">
                            {b.bedIdentifier || b.spaceIdentifier} · {b.roomLabel}
                          </div>
                          <div className="text-xs text-zinc-400">
                            {[b.propertyName || 'Standalone', b.bedType.replace('_', ' '), b.genderPolicy].join(' · ')}
                          </div>
                        </div>
                        <Badge
                          variant={
                            b.operationalStatus === 'occupied'
                              ? 'accent'
                              : b.operationalStatus === 'maintenance'
                                ? 'danger'
                                : 'success'
                          }
                        >
                          {b.operationalStatus}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge
                          variant={
                            b.housekeepingStatus === 'clean'
                              ? 'success'
                              : b.housekeepingStatus === 'dirty'
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {b.housekeepingStatus}
                        </Badge>
                        <span className="font-semibold text-zinc-200 tabular-nums">
                          {bedRateSummary(b)}
                        </span>
                        <span className="text-zinc-400 tabular-nums">
                          Dep {formatPaise(b.securityDepositPaise)}
                        </span>
                      </div>

                      {b.activeResidentName && (
                        <div className="text-xs text-emerald-300">
                          Resident: {b.activeResidentName}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800/80">
                      {b.housekeepingStatus !== 'clean' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleBedQuickUpdate(b.id, { housekeepingStatus: 'clean' })}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Mark clean</span>
                        </Button>
                      )}
                      {b.housekeepingStatus === 'clean' && b.operationalStatus !== 'occupied' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleBedQuickUpdate(b.id, { housekeepingStatus: 'dirty' })}
                        >
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Mark dirty</span>
                        </Button>
                      )}
                      {b.operationalStatus !== 'occupied' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            handleBedQuickUpdate(b.id, {
                              operationalStatus:
                                b.operationalStatus === 'maintenance' ? 'available' : 'maintenance',
                            })
                          }
                        >
                          <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {b.operationalStatus === 'maintenance' ? 'End maintenance' : 'Maintenance'}
                          </span>
                        </Button>
                      )}
                      <Button variant="secondary" size="sm" onClick={() => openEditBedModal(b)}>
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => handleDeleteBed(b)}>
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <Input
            value={residentSearch}
            onChange={(e) => setResidentSearch(e.target.value)}
            placeholder="Search resident by name, phone, or ID..."
            className="max-w-sm"
          />
          {residents.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No residents recorded yet"
              description="Add a resident profile to allocate dormitory beds and collect fees."
              primaryAction={
                <Button variant="primary" size="lg" onClick={() => setIsResOpen(true)}>
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Add first resident</span>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {residents.map((r) => (
                <Card key={r.id} padding="md" className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-zinc-100">{r.name}</span>
                    <Badge variant={r.activeBedIdentifier ? 'success' : 'neutral'}>
                      {r.activeBedIdentifier || `${r.totalAllocationsCount ?? 0} stays`}
                    </Badge>
                  </div>
                  {r.phone && <div className="text-xs text-zinc-400">{r.phone}</div>}
                  {r.guardianOrOrg && (
                    <div className="text-xs text-zinc-400">{r.guardianOrOrg}</div>
                  )}
                  {(r.idProofMasked || r.idProofNumber) && (
                    <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                      <span className="font-mono">
                        {r.idProofType || 'ID'}: {r.idProofMasked || r.idProofNumber}
                      </span>
                      {canManageDorm && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setRevealResidentTarget({ id: r.id, name: r.name })
                          }
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reveal</span>
                        </Button>
                      )}
                    </div>
                  )}
                  <div className="pt-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setDocsResidentTarget({ id: r.id, name: r.name })
                      }
                    >
                      <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>ID documents</span>
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Configure Dormitory Room Modal */}
      <Modal
        open={isRoomOpen}
        onClose={() => {
          setIsRoomOpen(false);
          setEditingRoom(null);
        }}
        title={editingRoom ? 'Edit dormitory room' : 'Configure dormitory room'}
        description={
          editingRoom
            ? 'Update room details, reassign or unlink its physical space, or change the owning business.'
            : 'Create a dormitory room linked to an accommodation space, or as a standalone room.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsRoomOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="cfg-dorm-room" variant="primary" loading={isSavingRoom}>
              {editingRoom ? 'Save changes' : 'Save room'}
            </Button>
          </>
        }
      >
        <form id="cfg-dorm-room" onSubmit={handleConfigureRoom} className="space-y-4">
          {(roomSpaceOptions.length > 0 || editingRoom?.spaceId) && (
            <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-1">
              <button
                type="button"
                onClick={() => setRoomMode('standalone')}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  roomMode === 'standalone'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Standalone room
              </button>
              <button
                type="button"
                onClick={() => setRoomMode('space')}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  roomMode === 'space'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Link property space ({roomSpaceOptions.length})
              </button>
            </div>
          )}

          {roomMode === 'space' && roomSpaceOptions.length > 0 ? (
            <Field
              label="Space"
              required
              hint="Physical room space. Its identifier is shown unless you set a room label."
            >
              <Select
                value={roomSpaceId}
                onChange={(e) => setRoomSpaceId(e.target.value)}
                required
              >
                {roomSpaceOptions.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.propertyName} — {sp.identifier} ({sp.displayName})
                    {editingRoom?.spaceId === sp.id ? ' · current' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="Room number" required>
              <Input
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                placeholder="e.g. 101 / Hall A"
                required
              />
            </Field>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label="Room label"
              hint={
                roomMode === 'space'
                  ? 'Optional friendly name shown in room and bed lists.'
                  : undefined
              }
            >
              <Input
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="e.g. Hall A / Boys Dorm"
              />
            </Field>
            {businesses.length > 0 && (
              <Field label="Dormitory / Business (optional)">
                <Select
                  value={roomBusinessId}
                  onChange={(e) => setRoomBusinessId(e.target.value)}
                >
                  <option value="">Workspace-wide / Unassigned</option>
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Policy">
              <Select
                value={roomGender}
                onChange={(e) => setRoomGender(e.target.value as DormGenderPolicy)}
              >
                <option value="mixed">Mixed</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </Select>
            </Field>
            <Field label="Operational status">
              <Select
                value={roomOpStatus}
                onChange={(e) => setRoomOpStatus(e.target.value as DormOperationalStatus)}
              >
                <option value="available">Available</option>
                <option value="occupied">Occupied</option>
                <option value="maintenance">Maintenance</option>
              </Select>
            </Field>
            <Field label="Housekeeping">
              <Select
                value={roomHkStatus}
                onChange={(e) => setRoomHkStatus(e.target.value as DormHousekeepingStatus)}
              >
                <option value="clean">Clean</option>
                <option value="dirty">Dirty</option>
                <option value="out_of_order">Out of order</option>
              </Select>
            </Field>
          </div>

          <Field label="Notes">
            <Textarea
              value={roomNotes}
              onChange={(e) => setRoomNotes(e.target.value)}
              placeholder="e.g. Attached bath, 6 beds, ground floor"
            />
          </Field>
        </form>
      </Modal>

      {/* Configure Bed Modal */}
      <Modal
        open={isBedOpen}
        onClose={() => {
          setIsBedOpen(false);
          setEditingBed(null);
        }}
        title={editingBed ? 'Edit dormitory bed' : 'Configure dormitory bed'}
        description="Beds belong to a dormitory room. Fees and bunk type apply per bed."
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsBedOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="cfg-dorm-bed" variant="primary" loading={isSavingBed}>
              {editingBed ? 'Save changes' : 'Save bed'}
            </Button>
          </>
        }
      >
        <form id="cfg-dorm-bed" onSubmit={handleConfigureBed} className="space-y-4">
          <Field label="Dormitory room" required>
            <Select
              value={bedRoomId}
              onChange={(e) => setBedRoomId(e.target.value)}
              required
            >
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.roomLabel}
                  {room.propertyName ? ` — ${room.propertyName}` : ''}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Bed code / identifier" required>
              <Input
                value={bedIdentifier}
                onChange={(e) => setBedIdentifier(e.target.value)}
                placeholder="e.g. B-01"
                required
              />
            </Field>
            <Field label="Bed label">
              <Input
                value={bedName}
                onChange={(e) => setBedName(e.target.value)}
                placeholder="e.g. Lower Bunk near Window"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Bed type">
              <Select value={bedType} onChange={(e) => setBedType(e.target.value as DormBedType)}>
                <option value="single">Single</option>
                <option value="lower_bunk">Lower bunk</option>
                <option value="upper_bunk">Upper bunk</option>
              </Select>
            </Field>
            <Field label="Policy">
              <Select
                value={bedGender}
                onChange={(e) => setBedGender(e.target.value as DormGenderPolicy)}
              >
                <option value="mixed">Mixed</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Monthly fee (₹)" hint="Long-term stays">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={bedMonthlyRupees}
                onChange={(e) => setBedMonthlyRupees(e.target.value)}
              />
            </Field>
            <Field label="Weekly fee (₹)" hint="Week-long stays">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={bedWeeklyRupees}
                onChange={(e) => setBedWeeklyRupees(e.target.value)}
              />
            </Field>
            <Field label="Daily fee (₹)" hint="Temporary / nightly">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={bedDailyRupees}
                onChange={(e) => setBedDailyRupees(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Security deposit (₹)">
            <Input
              type="number"
              step="0.01"
              min="0"
              value={bedDepositRupees}
              onChange={(e) => setBedDepositRupees(e.target.value)}
            />
          </Field>
        </form>
      </Modal>

      {/* New Resident Modal */}
      <Modal
        open={isResOpen}
        onClose={() => setIsResOpen(false)}
        title="Add dormitory resident"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsResOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-dorm-res" variant="primary" loading={isSavingRes}>
              Save resident
            </Button>
          </>
        }
      >
        <form id="new-dorm-res" onSubmit={handleCreateResident} className="space-y-4">
          <Field label="Full name" required>
            <Input value={rName} onChange={(e) => setRName(e.target.value)} required />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Phone">
              <Input value={rPhone} onChange={(e) => setRPhone(e.target.value)} placeholder="+91..." />
            </Field>
            <Field label="College / Employer / Guardian">
              <Input value={rGuardian} onChange={(e) => setRGuardian(e.target.value)} />
            </Field>
          </div>
          <Field label="ID Proof Number">
            <Input value={rIdNumber} onChange={(e) => setRIdNumber(e.target.value)} />
          </Field>
          <Field label="Permanent address">
            <Textarea value={rAddress} onChange={(e) => setRAddress(e.target.value)} />
          </Field>
        </form>
      </Modal>

      {/* New Allocation Modal */}
      <Modal
        open={isAllocOpen}
        onClose={() => setIsAllocOpen(false)}
        title="Allocate dormitory bed"
        description="Conflicting active or reserved allocations on the same bed are automatically blocked."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsAllocOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-dorm-alloc" variant="primary" loading={isSavingAlloc}>
              Confirm allocation
            </Button>
          </>
        }
      >
        <form id="new-dorm-alloc" onSubmit={handleCreateAllocation} className="space-y-4">
          {bedFloorOptions.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAlFloorFilter('')}
                className={`rounded-full px-2.5 py-1 text-[11px] border ${
                  !alFloorFilter
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                All floors
              </button>
              {bedFloorOptions.map((fl) => (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => setAlFloorFilter(fl.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] border ${
                    alFloorFilter === fl.id
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {fl.label}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Bed" required>
              <SearchablePicker
                value={alBedId}
                onChange={(id) => {
                  setAlBedId(id);
                  const found = beds.find((b) => b.id === id);
                  if (found) {
                    setAlFeeRupees(
                      (defaultBedRateForCycle(found, alCycle) / 100).toFixed(2),
                    );
                    setAlDepositPaidRupees((found.securityDepositPaise / 100).toFixed(2));
                  }
                }}
                placeholder="Search bed #, room, floor..."
                ariaLabel="Select dormitory bed"
                options={beds
                  .filter(
                    (b) => !alFloorFilter || (b.floorId || 'unassigned') === alFloorFilter,
                  )
                  .map((b) => ({
                    value: b.id,
                    label: `${b.spaceIdentifier} (${b.roomLabel})`,
                    sublabel: [b.floorName, bedRateSummary(b), b.genderPolicy]
                      .filter(Boolean)
                      .join(' · '),
                    badge:
                      b.operationalStatus === 'occupied'
                        ? 'Occupied'
                        : b.housekeepingStatus,
                    searchText: `${b.buildingName ?? ''} ${b.floorName ?? ''} ${b.bedIdentifier ?? ''}`,
                  }))}
              />
            </Field>
            <Field label="Resident" required>
              <SearchablePicker
                value={alResidentId}
                onChange={setAlResidentId}
                placeholder="Search resident by name, phone, last 4 ID..."
                ariaLabel="Select resident"
                onCreateNew={() => setQuickResidentOpen(true)}
                createNewLabel="New resident"
                options={residents.map((r) => ({
                  value: r.id,
                  label: r.name,
                  sublabel: [r.phone, r.idProofMasked || r.idProofNumber]
                    .filter(Boolean)
                    .join(' · '),
                  badge: r.hasIdProof ? r.idProofType || 'ID' : 'No ID',
                  searchText: r.idProofLast4 ?? '',
                }))}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Field label="Start date" required>
              <DateInput
                value={alStartDate}
                onChange={(e) => setAlStartDate(e.target.value)}
                required
              />
            </Field>
            <Field label="End date (optional)" hint="Blank = ongoing stay">
              <DateInput value={alEndDate} onChange={(e) => setAlEndDate(e.target.value)} />
            </Field>
            <Field label="Duration (days)" hint="For temporary bookings">
              <Input
                type="number"
                min="1"
                step="1"
                placeholder="Ongoing"
                value={allocStayDays > 0 ? String(allocStayDays) : ''}
                onChange={(e) => {
                  const days = Number.parseInt(e.target.value, 10);
                  if (!days || days < 1) {
                    setAlEndDate('');
                    return;
                  }
                  setAlEndDate(addDaysYmdInput(alStartDate || todayKolkataInput(), days - 1));
                }}
              />
            </Field>
            <Field label="Status">
              <Select
                value={alStatus}
                onChange={(e) => setAlStatus(e.target.value as 'active' | 'reserved')}
              >
                <option value="active">Active (Move in now)</option>
                <option value="reserved">Reserved (Upcoming)</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Billing cycle">
              <Select
                value={alCycle}
                onChange={(e) => {
                  const cycle = e.target.value as DormBillingCycle;
                  setAlCycle(cycle);
                  const found = beds.find((b) => b.id === alBedId) ?? selectedAllocBed;
                  if (found) {
                    setAlFeeRupees(
                      (defaultBedRateForCycle(found, cycle) / 100).toFixed(2),
                    );
                  }
                }}
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="daily">Daily</option>
              </Select>
            </Field>
            <Field label={`Fee per ${alCycle} (₹)`} required>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={alFeeRupees}
                onChange={(e) => setAlFeeRupees(e.target.value)}
                required
              />
            </Field>
            <Field label="Deposit collected (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={alDepositPaidRupees}
                onChange={(e) => setAlDepositPaidRupees(e.target.value)}
              />
            </Field>
          </div>
          {allocStayDays > 0 && (
            <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200">
              {allocStayDays} day(s)
              {alCycle !== 'monthly'
                ? ` · ${allocUnits} ${alCycle === 'daily' ? 'day' : 'week'}(s) · estimated initial charge ${formatPaise(allocEstimatedPaise)}`
                : ` · initial charge ${formatPaise(allocEstimatedPaise)}`}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <Field label="Tax / GST Rate (%)">
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={alGstPercent}
                onChange={(e) => setAlGstPercent(e.target.value)}
              />
            </Field>
            <Field label="SAC Code">
              <Input
                value={alSacCode}
                onChange={(e) => setAlSacCode(e.target.value.toUpperCase())}
                maxLength={16}
              />
            </Field>
            <label className="flex items-center gap-2 text-xs text-zinc-300 pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={alTaxInclusive}
                onChange={(e) => setAlTaxInclusive(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>Fee includes tax</span>
            </label>
          </div>
        </form>
      </Modal>

      {/* Transfer Bed Modal */}
      <Modal
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title={`Transfer ${transferTarget?.residentName || ''}`}
        description="Closes the current bed allocation as 'transferred' and preserves full resident & fee history."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTransferTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="transfer-dorm-form" variant="primary" loading={isTransferring}>
              Confirm transfer
            </Button>
          </>
        }
      >
        <form id="transfer-dorm-form" onSubmit={handleTransfer} className="space-y-4">
          <Field label="Target bed" required>
            <Select value={trBedId} onChange={(e) => setTrBedId(e.target.value)} required>
              <option value="">Select vacant bed...</option>
              {beds
                .filter(
                  (b) =>
                    b.id !== transferTarget?.bedId &&
                    b.isSellable &&
                    b.operationalStatus === 'available',
                )
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.spaceIdentifier} ({b.roomLabel}) — {bedRateSummary(b)}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Transfer date" required>
            <DateInput value={trDate} onChange={(e) => setTrDate(e.target.value)} required />
          </Field>
          <Field label="Reason" required>
            <Textarea
              value={trReason}
              onChange={(e) => setTrReason(e.target.value)}
              placeholder="Upper bunk swap / maintenance / resident request"
              required
            />
          </Field>
        </form>
      </Modal>

      {/* Allocation Ledger Modal */}
      <Modal
        open={Boolean(ledgerAlloc)}
        onClose={() => setLedgerAlloc(null)}
        title={`Bed Ledger · ${ledgerAlloc?.allocationNumber || ''}`}
        description={
          ledgerAlloc
            ? `${ledgerAlloc.residentName} · ${ledgerAlloc.bedIdentifier} (${ledgerAlloc.roomLabel})`
            : ''
        }
        size="lg"
      >
        {ledgerAlloc && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 gap-3 tabular-nums sm:grid-cols-3">
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Fee due</div>
                <div
                  className={`text-sm font-bold mt-1 ${
                    ledgerAlloc.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatPaise(ledgerAlloc.balanceDuePaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Collected</div>
                <div className="text-sm font-bold text-emerald-400 mt-1">
                  {formatPaise(ledgerAlloc.totalPaymentsPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Deposit held</div>
                <div className="text-sm font-bold text-zinc-100 mt-1">
                  {formatPaise(ledgerAlloc.depositPaidPaise)}
                </div>
              </div>
            </div>

            {/* Quick actions inside ledger */}
            {(ledgerAlloc.status === 'reserved' || ledgerAlloc.status === 'active') && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setDocsResidentTarget({
                      id: ledgerAlloc.residentId,
                      name: ledgerAlloc.residentName || ledgerAlloc.allocationNumber,
                    })
                  }
                >
                  <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Resident IDs</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openEditAllocation(ledgerAlloc)}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit allocation</span>
                </Button>
                {ledgerAlloc.status === 'active' && canManageDormAllocation(ledgerAlloc) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRevertTarget(ledgerAlloc);
                      setRevertReason('');
                    }}
                  >
                    <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                    <span>Revert move-in</span>
                  </Button>
                )}
              </div>
            )}

            {/* Fee charges */}
            {(() => {
              const allCharges = ledgerAlloc.charges ?? [];
              const activeCharges = allCharges.filter((c) => c.status !== 'void');
              const voidedCharges = allCharges.filter((c) => c.status === 'void');
              const prefillRepost = (c: (typeof allCharges)[number]) => {
                setChgType(c.chargeType);
                setChgPeriodStart(c.periodStart);
                setChgPeriodEnd(c.periodEnd);
                setChgDueDate(c.dueDate);
                setChgAmountRupees((c.baseAmountPaise / 100).toFixed(2));
                setChgReplacesId(c.id);
              };
              return (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Fee charges ({activeCharges.length})
                  </h3>
                  {activeCharges.length === 0 ? (
                    <p className="text-zinc-500">No active fee charges.</p>
                  ) : (
                    activeCharges.map((c) => {
                      const taxSummary = formatChargeTaxSummary(c);
                      return (
                        <div
                          key={c.id}
                          className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-mono text-zinc-200">
                              {c.chargeNumber} · {c.chargeType} ({c.status})
                              {c.replacesChargeId && (
                                <Badge variant="warning" className="ml-2">
                                  Amended
                                </Badge>
                              )}
                            </div>
                            <div className="text-zinc-500">
                              {c.periodStart} → {c.periodEnd} · Due {c.dueDate}
                            </div>
                            {taxSummary && (
                              <div className="text-zinc-400 text-[11px] tabular-nums">
                                {taxSummary}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {c.balancePaise > 0 && (
                              <NotificationActionButtons
                                triggerType="dorm_fee_due"
                                entityId={c.id}
                                whatsAppLabel="Remind"
                              />
                            )}
                            {canManageDormAllocation(ledgerAlloc) &&
                              c.status !== 'waived' &&
                              c.paidAmountPaise === 0 && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openVoidCharge(c.id, c.chargeNumber)}
                                >
                                  Void
                                </Button>
                              )}
                            <div className="text-right tabular-nums">
                              <div className="font-semibold text-zinc-100">
                                {formatPaise(c.netAmountPaise)}
                              </div>
                              <div className="text-zinc-400">
                                Bal: {formatPaise(c.balancePaise)}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {voidedCharges.length > 0 && (
                    <details className="rounded-xl border border-zinc-800/70 bg-zinc-950/50 p-2">
                      <summary className="cursor-pointer select-none text-[11px] font-medium text-zinc-400">
                        Voided charges ({voidedCharges.length})
                      </summary>
                      <div className="mt-2 space-y-1.5">
                        {voidedCharges.map((c) => {
                          const taxSummary = formatChargeTaxSummary(c);
                          return (
                            <div
                              key={c.id}
                              className="p-2 rounded-lg bg-zinc-950/80 border border-zinc-800/60 flex items-start justify-between gap-2"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="font-mono line-through text-zinc-500">
                                  {c.chargeNumber} · {c.chargeType} (void)
                                </div>
                                <div className="text-zinc-500 text-[11px]">
                                  {c.periodStart} → {c.periodEnd} · Due {c.dueDate}
                                  {c.voidedAt ? ` · ${formatAuditTimestamp(c.voidedAt)}` : ''}
                                </div>
                                {c.voidReason && (
                                  <div className="text-zinc-500 text-[11px]">
                                    Reason: {c.voidReason}
                                  </div>
                                )}
                                {taxSummary && (
                                  <div className="text-zinc-600 text-[11px] tabular-nums">
                                    {taxSummary}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right tabular-nums">
                                  <div className="font-semibold line-through text-zinc-500">
                                    {formatPaise(c.netAmountPaise)}
                                  </div>
                                </div>
                                {canManageDormAllocation(ledgerAlloc) &&
                                  ledgerAlloc.status !== 'cancelled' && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => prefillRepost(c)}
                                    >
                                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                      <span>Repost</span>
                                    </Button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}

                  {chgReplacesId && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                      <span>
                        Reposting replacement for voided charge{' '}
                        <span className="font-mono">{chgReplacesId}</span>
                      </span>
                      <button
                        type="button"
                        className="underline hover:text-amber-100"
                        onClick={() => setChgReplacesId(null)}
                      >
                        Clear
                      </button>
                    </div>
                  )}

                  <form onSubmit={handleAddCharge} className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2">
                    <Select
                      value={chgType}
                      onChange={(e) => setChgType(e.target.value as DormFeeChargeType)}
                    >
                      <option value="bed_fee">Bed fee</option>
                      <option value="prorated_fee">Prorated bed fee</option>
                      <option value="mess_utility">Mess / Utility</option>
                      <option value="late_fee">Late fee</option>
                      <option value="discount">Discount</option>
                      <option value="other">Other</option>
                    </Select>
                    <DateInput
                      value={chgPeriodStart}
                      onChange={(e) => setChgPeriodStart(e.target.value)}
                    />
                    <DateInput
                      value={chgPeriodEnd}
                      onChange={(e) => setChgPeriodEnd(e.target.value)}
                    />
                    <Input
                      type="number"
                      step="0.01"
                      value={chgAmountRupees}
                      onChange={(e) => {
                        setChgAmountRupees(e.target.value);
                        setChgDueDate(chgPeriodStart);
                      }}
                      placeholder="Amount ₹"
                      required
                    />
                    <Button type="submit" variant="secondary" size="sm" loading={isAddingCharge}>
                      {chgReplacesId ? 'Post replacement' : 'Add charge'}
                    </Button>
                  </form>
                </div>
              );
            })()}

            {/* Fee payments */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100">Fee collections</h3>
              {(ledgerAlloc.payments ?? []).map((p) => (
                <div
                  key={p.id}
                  className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono text-zinc-200">{p.receiptNumber}</div>
                    <div className="text-zinc-500">
                      {p.paymentDate} · {p.paymentMethod} · {p.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold tabular-nums ${
                        p.status === 'reversed' ? 'line-through text-zinc-500' : 'text-emerald-400'
                      }`}
                    >
                      {formatPaise(p.amountPaise)}
                    </span>
                    {p.status === 'posted' && (
                      <Button variant="ghost" size="sm" onClick={() => handleReversePayment(p.id)}>
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Reverse</span>
                      </Button>
                    )}
                  </div>
                </div>
              ))}

              <form onSubmit={handleRecordPayment} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={payAmountRupees}
                  onChange={(e) => setPayAmountRupees(e.target.value)}
                  placeholder="Amount ₹"
                  required
                />
                <Select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as RentPaymentMethod)}
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CARD">Card</option>
                </Select>
                <Select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
                  <option value="">Reconcile to Finance later</option>
                  {financeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Post to {a.name}
                    </option>
                  ))}
                </Select>
                <Button type="submit" variant="primary" size="sm" loading={isRecordingPay}>
                  Record collection
                </Button>
              </form>
            </div>

            {/* Deposits */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100">
                Security deposit (non-operating liability)
              </h3>
              <form onSubmit={handleRecordDeposit} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Select
                  value={depType}
                  onChange={(e) =>
                    setDepType(e.target.value as 'received' | 'refunded' | 'deducted')
                  }
                >
                  <option value="received">Receive deposit</option>
                  <option value="refunded">Refund deposit</option>
                  <option value="deducted">Deduct for damages</option>
                </Select>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={depAmountRupees}
                  onChange={(e) => setDepAmountRupees(e.target.value)}
                  placeholder="Deposit ₹"
                  required
                />
                <Button type="submit" variant="secondary" size="sm" loading={isRecordingDep}>
                  Record deposit
                </Button>
              </form>
            </div>

            {/* Activity & Audit Trail */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <History className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                <span>Activity &amp; audit trail</span>
              </h3>
              {(ledgerAlloc.auditLogs ?? []).length === 0 ? (
                <p className="text-zinc-500">No audit entries recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {(ledgerAlloc.auditLogs ?? []).map((entry) => {
                    const meta = DORM_AUDIT_ACTION_META[entry.action] ?? {
                      label: entry.action,
                      variant: 'neutral' as BadgeVariant,
                    };
                    const chargeAdj = entry.changes?.chargeAdjustment as
                      | { oldTotalPaise?: number; newTotalPaise?: number; deltaPaise?: number }
                      | undefined;
                    const fieldDiffs = formatHospitalityAuditDiffs(entry.changes, {
                      bed: (bid) => {
                        const found = beds.find((b) => b.id === bid);
                        return found
                          ? `${found.bedIdentifier} (${found.roomLabel})`
                          : bid;
                      },
                    });
                    return (
                      <div
                        key={entry.id}
                        className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/80 space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant={meta.variant}>{meta.label}</Badge>
                            <span className="text-zinc-300">
                              {entry.actorName || entry.actorEmail || entry.actorUserId || 'System'}
                            </span>
                          </div>
                          <span className="text-zinc-500 font-mono text-[11px]">
                            {formatAuditTimestamp(entry.createdAt)}
                          </span>
                        </div>
                        {entry.reason && (
                          <div className="text-zinc-400">Reason: {entry.reason}</div>
                        )}
                        {fieldDiffs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {fieldDiffs.map((d) => (
                              <span
                                key={d.key}
                                className="rounded-md bg-zinc-900 border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 tabular-nums"
                              >
                                <span className="text-zinc-500">{d.label}:</span>{' '}
                                <span className="text-zinc-400">{d.before}</span> →{' '}
                                <span className="text-zinc-100 font-medium">{d.after}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {chargeAdj && (
                          <div className="text-amber-300/90 tabular-nums text-[11px]">
                            Bed fee voided &amp; reposted:{' '}
                            {formatPaise(chargeAdj.oldTotalPaise ?? 0)} →{' '}
                            {formatPaise(chargeAdj.newTotalPaise ?? 0)} (delta{' '}
                            {formatPaise(chargeAdj.deltaPaise ?? 0)})
                          </div>
                        )}
                        {entry.action === 'move_in_reverted' &&
                          typeof entry.changes?.previousCheckedInAt === 'string' && (
                            <div className="text-zinc-500 text-[11px]">
                              Original move-in:{' '}
                              {formatAuditTimestamp(entry.changes.previousCheckedInAt)}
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

      {/* Extend Stay Modal */}
      <Modal
        open={Boolean(extendTarget)}
        onClose={() => setExtendTarget(null)}
        title={`Extend stay · ${extendTarget?.allocationNumber || ''}`}
        description={
          extendTarget
            ? `${extendTarget.residentName} · current end ${extendTarget.endDate || 'Ongoing'}`
            : ''
        }
      >
        <form onSubmit={handleExtendAllocation} className="space-y-4">
          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={extendOpenEnded}
              onChange={(e) => setExtendOpenEnded(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
            />
            <span>Keep open-ended (no fixed end date)</span>
          </label>
          {!extendOpenEnded && (
            <Field label="New end date" required>
              <DateInput
                value={extendEndDate}
                onChange={(e) => setExtendEndDate(e.target.value)}
                required
              />
            </Field>
          )}
          <Field label="Notes">
            <Textarea value={extendNotes} onChange={(e) => setExtendNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setExtendTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={isExtending}>
              Extend stay
            </Button>
          </div>
        </form>
      </Modal>

      {/* Move-out Settlement Modal */}
      <Modal
        open={Boolean(moveOutTarget)}
        onClose={() => setMoveOutTarget(null)}
        title={`Move out · ${moveOutTarget?.allocationNumber || ''}`}
        description={
          moveOutTarget
            ? `${moveOutTarget.residentName} · ${moveOutTarget.bedIdentifier} (${moveOutTarget.roomLabel})`
            : ''
        }
      >
        <form onSubmit={handleConfirmMoveOut} className="space-y-4 text-xs">
          <Field label="Move-out date" required>
            <DateInput
              value={moveOutDate}
              onChange={(e) => {
                const next = e.target.value;
                setMoveOutDate(next);
                setMoveOutAllowBalance(false);
                if (moveOutTarget && next) void loadMoveOutPreview(moveOutTarget, next);
              }}
              required
            />
          </Field>
          {moveOutLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : moveOutPreview ? (
            <>
              <div className="grid grid-cols-3 gap-3 tabular-nums">
                <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-zinc-400">Total charges</div>
                  <div className="mt-1 text-sm font-bold text-zinc-100">
                    {formatPaise(moveOutPreview.totalChargesPaise)}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-zinc-400">Paid</div>
                  <div className="mt-1 text-sm font-bold text-emerald-400">
                    {formatPaise(moveOutPreview.totalPaymentsPaise)}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-zinc-400">Balance due</div>
                  <div
                    className={`mt-1 text-sm font-bold ${
                      moveOutPreview.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                    }`}
                  >
                    {formatPaise(moveOutPreview.balanceDuePaise)}
                  </div>
                </div>
              </div>
              {moveOutPreview.additionalChargePaise > 0 && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200">
                  {moveOutPreview.uncoveredDays} uncovered day(s) will add{' '}
                  {formatPaise(moveOutPreview.additionalChargePaise)} to the ledger.
                </p>
              )}
              {moveOutPreview.balanceDuePaise > 0 && (
                <label className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
                  <input
                    type="checkbox"
                    checked={moveOutAllowBalance}
                    onChange={(e) => setMoveOutAllowBalance(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                  />
                  <span>Move out with {formatPaise(moveOutPreview.balanceDuePaise)} balance due</span>
                </label>
              )}
            </>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMoveOutTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isMovingOut}
              disabled={
                !moveOutPreview ||
                (moveOutPreview.balanceDuePaise > 0 && !moveOutAllowBalance)
              }
            >
              Confirm move out
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Allocation Modal */}
      <Modal
        open={Boolean(editAllocTarget)}
        onClose={() => setEditAllocTarget(null)}
        title={`Edit allocation · ${editAllocTarget?.allocationNumber || ''}`}
        description={
          canManageEditAlloc
            ? 'Changes to bed, dates, billing cycle, fee, due day, or GST void pending system-generated bed fee charges and repost amended charges with full audit history. Partially/fully paid charges must be reversed first; manually added charges are preserved. Deposit amendments are audited and cannot reduce the agreed deposit below the amount currently held.'
            : 'Front-desk staff can update notes. Managers/owners are required to modify bed, dates, cycle, fee, deposit, due day, or GST.'
        }
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditAllocTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="edit-dorm-alloc" variant="primary" loading={isUpdatingAlloc}>
              Save changes
            </Button>
          </>
        }
      >
        <form id="edit-dorm-alloc" onSubmit={handleUpdateAllocation} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Bed">
              <Select
                value={editBedId}
                onChange={(e) => setEditBedId(e.target.value)}
                disabled={!canManageEditAlloc}
              >
                {beds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bedIdentifier} ({b.roomLabel}) — {bedRateSummary(b)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Billing cycle">
              <Select
                value={editCycle}
                onChange={(e) => setEditCycle(e.target.value as DormBillingCycle)}
                disabled={!canManageEditAlloc}
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="daily">Daily</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Start date">
              <DateInput
                value={editStartDate}
                onChange={(e) => setEditStartDate(e.target.value)}
                disabled={!canManageEditAlloc}
              />
            </Field>
            <Field label="End date (blank = ongoing)">
              <DateInput
                value={editEndDate}
                onChange={(e) => setEditEndDate(e.target.value)}
                disabled={!canManageEditAlloc}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Fee amount (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editFeeRupees}
                onChange={(e) => setEditFeeRupees(e.target.value)}
                disabled={!canManageEditAlloc}
              />
            </Field>
            <Field
              label="Security deposit (₹)"
              hint={`Held: ${formatPaise(editAllocTarget?.depositPaidPaise ?? 0)} · Cannot go below held amount; refund or deduct via deposit ledger first. Changes are audited.`}
            >
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editDepositRupees}
                onChange={(e) => setEditDepositRupees(e.target.value)}
                disabled={!canManageEditAlloc}
              />
            </Field>
            <Field label="Due day (1-31)">
              <Input
                type="number"
                min="1"
                max="31"
                value={editDueDay}
                onChange={(e) => setEditDueDay(e.target.value)}
                disabled={!canManageEditAlloc}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <Field label="Tax / GST Rate (%)">
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={editGstPercent}
                onChange={(e) => setEditGstPercent(e.target.value)}
                disabled={!canManageEditAlloc}
              />
            </Field>
            <Field label="SAC Code">
              <Input
                value={editSacCode}
                onChange={(e) => setEditSacCode(e.target.value.toUpperCase())}
                maxLength={16}
                disabled={!canManageEditAlloc}
              />
            </Field>
            <label className="flex items-center gap-2 text-xs text-zinc-300 pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editTaxInclusive}
                onChange={(e) => setEditTaxInclusive(e.target.checked)}
                disabled={!canManageEditAlloc}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>Fee includes tax</span>
            </label>
          </div>
          <Field label="Notes">
            <Textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
          </Field>
          {canManageEditAlloc && (
            <Field
              label="Reason for amendment"
              hint="Required (min 5 characters) whenever bed, dates, cycle, fee, deposit, due day, or GST changes. Logged permanently in the audit trail."
            >
              <Textarea
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g. Corrected wrong monthly fee or start date"
              />
            </Field>
          )}
        </form>
      </Modal>

      {/* Revert Move-In Modal */}
      <Modal
        open={Boolean(revertTarget)}
        onClose={() => setRevertTarget(null)}
        title={`Revert move-in · ${revertTarget?.allocationNumber || ''}`}
        description="Returns this allocation to Reserved and releases the bed back to Available without marking it dirty. Original move-in timestamp is preserved in the audit trail."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevertTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="revert-dorm-movein"
              variant="danger"
              loading={isRevertingMoveIn}
            >
              Confirm revert move-in
            </Button>
          </>
        }
      >
        <form id="revert-dorm-movein" onSubmit={handleRevertMoveIn} className="space-y-4">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            Blocked if any fee charges, payments, or deposit transactions were recorded after
            move-in — void or reverse those first so no money movement can be hidden.
          </div>
          <Field label="Reason for reverting move-in" required>
            <Textarea
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
              placeholder="e.g. Clicked move-in on wrong bed; resident has not arrived"
              required
              minLength={5}
            />
          </Field>
        </form>
      </Modal>

      {/* Void Fee Charge Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={`Void fee charge · ${voidTarget?.chargeNumber || ''}`}
        description="This marks the charge void (never deleted) and records your user ID, timestamp, and reason in the audit trail. Charges with applied payments must have those payments reversed first."
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="void-dorm-charge"
              variant="danger"
              loading={isVoidingCharge}
            >
              Confirm void charge
            </Button>
          </>
        }
      >
        <form id="void-dorm-charge" onSubmit={handleVoidCharge} className="space-y-4">
          <Field label="Reason for voiding charge" required>
            <Textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="e.g. Duplicate charge posted in error"
              required
              minLength={5}
            />
          </Field>
        </form>
      </Modal>

      <EntityDocumentsModal
        open={Boolean(docsResidentTarget)}
        title={`Resident ID · ${docsResidentTarget?.name ?? ''}`}
        entityType="dorm_resident_id"
        entityId={docsResidentTarget?.id ?? ''}
        defaultCategory="aadhaar_kyc"
        onClose={() => setDocsResidentTarget(null)}
      />

      <QuickGuestModal
        open={quickResidentOpen}
        onClose={() => setQuickResidentOpen(false)}
        mode="dormitory"
        existingRecords={residents}
        onCreated={(record) => {
          const res = record as DormResident;
          setResidents((prev) => [res, ...prev.filter((r) => r.id !== res.id)]);
          setAlResidentId(res.id);
        }}
      />

      <RevealIdModal
        open={Boolean(revealResidentTarget)}
        onClose={() => setRevealResidentTarget(null)}
        subjectName={revealResidentTarget?.name ?? ''}
        onReveal={(reason) =>
          revealDormResidentId(revealResidentTarget!.id, reason)
        }
      />
    </main>
  );
}

export default function DormitoryPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      }
    >
      <DormitoryPageContent />
    </Suspense>
  );
}
