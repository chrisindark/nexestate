'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeftRight,
  Bed,
  CheckCircle2,
  DoorClosed,
  DoorOpen,
  IndianRupee,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  Business,
  DormAllocation,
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
  DormitorySummary,
  FinanceAccount,
  RentPaymentMethod,
  Space,
} from '@/types';
import { NotificationActionButtons } from '@nexestate/pos-ui';
import {
  addDormFeeCharge,
  cancelDormAllocation,
  configureDormBed,
  configureDormRoom,
  createDormAllocation,
  createDormResident,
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
  reverseDormPayment,
  rupeesToPaiseExact,
  transferDormBed,
  updateDormBed,
  updateDormRoom,
} from '@/lib/api';
import { useTabParam } from '@/lib/use-tab-param';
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

function todayKolkataInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function DormitoryPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();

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

  // Ledger Modal
  const [ledgerAlloc, setLedgerAlloc] = useState<DormAllocation | null>(null);
  const [chgType, setChgType] = useState<DormFeeChargeType>('bed_fee');
  const [chgPeriodStart, setChgPeriodStart] = useState(todayKolkataInput);
  const [chgPeriodEnd, setChgPeriodEnd] = useState(todayKolkataInput);
  const [chgDueDate, setChgDueDate] = useState(todayKolkataInput);
  const [chgAmountRupees, setChgAmountRupees] = useState('');
  const [isAddingCharge, setIsAddingCharge] = useState(false);

  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<RentPaymentMethod>('UPI');
  const [payAccountId, setPayAccountId] = useState('');
  const [isRecordingPay, setIsRecordingPay] = useState(false);

  const [depType, setDepType] = useState<'received' | 'refunded' | 'deducted'>('received');
  const [depAmountRupees, setDepAmountRupees] = useState('');
  const [isRecordingDep, setIsRecordingDep] = useState(false);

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
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load dormitory data.');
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
    setBedDepositRupees((bed.securityDepositPaise / 100).toFixed(2));
    setIsBedOpen(true);
  }, []);

  const openNewAllocation = useCallback(() => {
    const firstBed =
      beds.find((b) => b.isSellable && b.operationalStatus === 'available') ?? beds[0];
    setAlBedId(firstBed?.id || '');
    setAlFeeRupees(firstBed ? (firstBed.monthlyFeePaise / 100).toFixed(2) : '');
    setAlDepositPaidRupees(firstBed ? (firstBed.securityDepositPaise / 100).toFixed(2) : '0');
    setAlResidentId(residents[0]?.id || '');
    setAlStartDate(todayKolkataInput());
    setAlEndDate('');
    setAlCycle('monthly');
    setAlStatus('active');
    setIsAllocOpen(true);
  }, [beds, residents]);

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
    const depPaise = rupeesToPaiseExact(bedDepositRupees || '0');
    if (Number.isNaN(monthlyPaise) || monthlyPaise < 0) {
      toast.error('Invalid fee', 'Enter a non-negative INR monthly fee.');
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
    try {
      const created = await createDormAllocation({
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
      });
      toast.success('Bed allocated', created.allocationNumber);
      setIsAllocOpen(false);
      await loadData();
    } catch (err: unknown) {
      toast.error('Allocation failed', err instanceof Error ? err.message : 'Unable to allocate bed.');
    } finally {
      setIsSavingAlloc(false);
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

  const handleAction = async (
    action: 'move_in' | 'move_out' | 'cancel',
    id: string,
  ) => {
    try {
      let updated: DormAllocation;
      if (action === 'move_in') {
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
      });
      setLedgerAlloc(updated);
      setChgAmountRupees('');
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

  const visibleBeds = useMemo(() => {
    if (!availableBedIds) return beds;
    return beds.filter((b) => availableBedIds.has(b.id));
  }, [beds, availableBedIds]);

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
            <Button
              variant="primary"
              size="sm"
              disabled={beds.length === 0 || residents.length === 0}
              onClick={openNewAllocation}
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
          />
        ) : allocations.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No bed allocations match this filter"
            description="Register a resident and allocate them to an available dormitory bed."
            primaryAction={
              residents.length > 0 ? (
                <Button variant="primary" size="lg" onClick={openNewAllocation}>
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
              return (
                <Card
                  key={al.id}
                  padding="md"
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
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

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
                    <div className="text-right tabular-nums">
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
                      <Button variant="secondary" size="sm" onClick={() => openLedger(al.id)}>
                        <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Ledger</span>
                      </Button>
                      {al.status === 'reserved' && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleAction('move_in', al.id)}
                          >
                            <DoorOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Move in</span>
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
                            onClick={() => handleAction('move_out', al.id)}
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

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleBeds.map((b) => (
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
                      {formatPaise(b.monthlyFeePaise)}/mo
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
                  {r.idProofNumber && (
                    <div className="text-xs text-zinc-500">ID: {r.idProofNumber}</div>
                  )}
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
          <div className="grid grid-cols-2 gap-4">
            <Field label="Monthly fee (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={bedMonthlyRupees}
                onChange={(e) => setBedMonthlyRupees(e.target.value)}
                required
              />
            </Field>
            <Field label="Security deposit (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={bedDepositRupees}
                onChange={(e) => setBedDepositRupees(e.target.value)}
              />
            </Field>
          </div>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Bed" required>
              <Select
                value={alBedId}
                onChange={(e) => {
                  const id = e.target.value;
                  setAlBedId(id);
                  const found = beds.find((b) => b.id === id);
                  if (found) {
                    setAlFeeRupees((found.monthlyFeePaise / 100).toFixed(2));
                    setAlDepositPaidRupees((found.securityDepositPaise / 100).toFixed(2));
                  }
                }}
                required
              >
                {beds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.spaceIdentifier} ({b.roomLabel}) — {formatPaise(b.monthlyFeePaise)}/mo
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Resident" required>
              <Select value={alResidentId} onChange={(e) => setAlResidentId(e.target.value)} required>
                {residents.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} {r.phone ? `(${r.phone})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Start date" required>
              <DateInput
                value={alStartDate}
                onChange={(e) => setAlStartDate(e.target.value)}
                required
              />
            </Field>
            <Field label="End date (optional)">
              <DateInput value={alEndDate} onChange={(e) => setAlEndDate(e.target.value)} />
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
                onChange={(e) => setAlCycle(e.target.value as DormBillingCycle)}
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="daily">Daily</option>
              </Select>
            </Field>
            <Field label="Fee amount (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={alFeeRupees}
                onChange={(e) => setAlFeeRupees(e.target.value)}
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
                    {b.spaceIdentifier} ({b.roomLabel}) — {formatPaise(b.monthlyFeePaise)}/mo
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

            {/* Fee charges */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-zinc-100">Fee charges</h3>
              {(ledgerAlloc.charges ?? []).map((c) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono text-zinc-200">
                      {c.chargeNumber} · {c.chargeType} ({c.status})
                    </div>
                    <div className="text-zinc-500">
                      {c.periodStart} → {c.periodEnd} · Due {c.dueDate}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {c.balancePaise > 0 && c.status !== 'void' && (
                      <NotificationActionButtons
                        triggerType="dorm_fee_due"
                        entityId={c.id}
                        whatsAppLabel="Remind"
                      />
                    )}
                    <div className="text-right tabular-nums">
                      <div className="font-semibold text-zinc-100">{formatPaise(c.netAmountPaise)}</div>
                      <div className="text-zinc-400">Bal: {formatPaise(c.balancePaise)}</div>
                    </div>
                  </div>
                </div>
              ))}

              <form onSubmit={handleAddCharge} className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2">
                <Select
                  value={chgType}
                  onChange={(e) => setChgType(e.target.value as DormFeeChargeType)}
                >
                  <option value="bed_fee">Bed fee</option>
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
                  Add charge
                </Button>
              </form>
            </div>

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
          </div>
        )}
      </Modal>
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
