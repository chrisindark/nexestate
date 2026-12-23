'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  BedDouble,
  CalendarCheck,
  CheckCircle2,
  DoorClosed,
  DoorOpen,
  FolderLock,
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
  FinanceAccount,
  LodgeChargeType,
  LodgeGuest,
  LodgeHousekeepingStatus,
  LodgeOperationalStatus,
  LodgeReservation,
  LodgeReservationStatus,
  LodgeSettlementPreview,
  LodgeRoom,
  LodgeRoomCategory,
  LodgeSummary,
  RentPaymentMethod,
  Space,
} from '@/types';
import {
  EntityDocumentsModal,
  NotificationActionButtons,
} from '@nexestate/pos-ui';
import {
  addLodgeFolioCharge,
  cancelLodgeReservation,
  checkInLodgeReservation,
  checkOutLodgeReservation,
  configureLodgeRoom,
  createLodgeGuest,
  deleteLodgeRoom,
  createLodgeReservation,
  extendLodgeReservation,
  getLodgeSettlementPreview,
  fetchAvailableLodgeRooms,
  fetchBusinesses,
  fetchFinanceAccounts,
  fetchLodgeGuests,
  fetchLodgeReservation,
  fetchLodgeReservations,
  fetchLodgeRooms,
  fetchLodgeSummary,
  fetchUnconfiguredLodgeSpaces,
  formatPaise,
  markNoShowLodgeReservation,
  recordLodgePayment,
  reverseLodgePayment,
  rupeesToPaiseExact,
  updateLodgeRoom,
  voidLodgeFolioCharge,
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

const LODGE_TABS = ['reservations', 'rooms', 'guests'] as const;
type LodgeTab = (typeof LODGE_TABS)[number];
type ResViewFilter = 'all' | 'arrivals' | 'in_house' | 'departures';

const RES_STATUS_META: Record<LodgeReservationStatus, { label: string; variant: BadgeVariant }> = {
  confirmed: { label: 'Confirmed', variant: 'accent' },
  checked_in: { label: 'Checked in', variant: 'success' },
  checked_out: { label: 'Checked out', variant: 'neutral' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  no_show: { label: 'No-show', variant: 'warning' },
};

const HK_META: Record<LodgeHousekeepingStatus, { label: string; variant: BadgeVariant }> = {
  clean: { label: 'Clean', variant: 'success' },
  dirty: { label: 'Dirty', variant: 'warning' },
  inspecting: { label: 'Inspecting', variant: 'accent' },
  out_of_order: { label: 'Out of order', variant: 'danger' },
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
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

function stayOverdueDays(checkOutDate: string, status: LodgeReservationStatus): number {
  if (status !== 'checked_in') return 0;
  const today = todayKolkataInput();
  if (checkOutDate >= today) return 0;
  const [y, m, d] = checkOutDate.split('-').map((n) => Number.parseInt(n, 10));
  const [ty, tm, td] = today.split('-').map((n) => Number.parseInt(n, 10));
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86_400_000,
  );
}

function LodgePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();

  const [tab, setTab] = useTabParam<LodgeTab>('tab', LODGE_TABS, 'reservations');
  const [viewFilter, setViewFilter] = useState<ResViewFilter>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LodgeReservationStatus>('all');
  const [guestSearch, setGuestSearch] = useState('');

  const [summary, setSummary] = useState<LodgeSummary | null>(null);
  const [rooms, setRooms] = useState<LodgeRoom[]>([]);
  const [unconfiguredSpaces, setUnconfiguredSpaces] = useState<Space[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [guests, setGuests] = useState<LodgeGuest[]>([]);
  const [reservations, setReservations] = useState<LodgeReservation[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Availability check in Rooms tab
  const [availCheckIn, setAvailCheckIn] = useState(todayKolkataInput);
  const [availCheckOut, setAvailCheckOut] = useState(() => addDaysYmdClient(todayKolkataInput(), 1));
  const [availableRoomIds, setAvailableRoomIds] = useState<Set<string> | null>(null);

  // Configure Room Modal
  const [isRoomOpen, setIsRoomOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<LodgeRoom | null>(null);
  const [rmMode, setRmMode] = useState<'standalone' | 'space'>('standalone');
  const [rmSpaceId, setRmSpaceId] = useState('');
  const [rmNumber, setRmNumber] = useState('');
  const [rmName, setRmName] = useState('');
  const [rmBusinessId, setRmBusinessId] = useState('');
  const [rmCategory, setRmCategory] = useState<LodgeRoomCategory>('standard');
  const [rmBedCount, setRmBedCount] = useState('1');
  const [rmMaxOcc, setRmMaxOcc] = useState('2');
  const [rmRateRupees, setRmRateRupees] = useState('1500');
  const [rmAmenities, setRmAmenities] = useState('');
  const [isSavingRoom, setIsSavingRoom] = useState(false);

  // New Guest Modal
  const [isGuestOpen, setIsGuestOpen] = useState(false);
  const [gName, setGName] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [gEmail, setGEmail] = useState('');
  const [gIdType, setGIdType] = useState('Passport');
  const [gIdNumber, setGIdNumber] = useState('');
  const [gAddress, setGAddress] = useState('');
  const [isSavingGuest, setIsSavingGuest] = useState(false);

  // New Reservation Modal
  const [isResOpen, setIsResOpen] = useState(false);
  const [resRoomId, setResRoomId] = useState('');
  const [resGuestId, setResGuestId] = useState('');
  const [resCheckIn, setResCheckIn] = useState(todayKolkataInput);
  const [resCheckOut, setResCheckOut] = useState(() => addDaysYmdClient(todayKolkataInput(), 1));
  const [resAdults, setResAdults] = useState('1');
  const [resChildren, setResChildren] = useState('0');
  const [resRateRupees, setResRateRupees] = useState('');
  const [resGstPercent, setResGstPercent] = useState('0');
  const [resSacCode, setResSacCode] = useState('996311');
  const [resTaxInclusive, setResTaxInclusive] = useState(false);
  const [resNotes, setResNotes] = useState('');
  const [isSavingRes, setIsSavingRes] = useState(false);

  // Folio / Stay Detail Modal
  const [folioRes, setFolioRes] = useState<LodgeReservation | null>(null);
  const [chgType, setChgType] = useState<LodgeChargeType>('food_beverage');
  const [chgDesc, setChgDesc] = useState('');
  const [chgQty, setChgQty] = useState('1');
  const [chgAmountRupees, setChgAmountRupees] = useState('');
  const [isAddingCharge, setIsAddingCharge] = useState(false);

  // Extend Stay Modal
  const [extendTarget, setExtendTarget] = useState<LodgeReservation | null>(null);
  const [extendCheckOut, setExtendCheckOut] = useState('');
  const [extendNotes, setExtendNotes] = useState('');
  const [isExtending, setIsExtending] = useState(false);

  // Checkout Settlement Modal
  const [checkoutTarget, setCheckoutTarget] = useState<LodgeReservation | null>(null);
  const [checkoutPreview, setCheckoutPreview] =
    useState<LodgeSettlementPreview | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutAllowBalance, setCheckoutAllowBalance] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<RentPaymentMethod>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payAccountId, setPayAccountId] = useState('');
  const [isRecordingPay, setIsRecordingPay] = useState(false);
  const [docsGuestTarget, setDocsGuestTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [sumData, roomRows, unconfRows, bizRows, guestRows, resRows, accRows] = await Promise.all([
        fetchLodgeSummary(),
        fetchLodgeRooms(),
        fetchUnconfiguredLodgeSpaces().catch(() => [] as Space[]),
        fetchBusinesses().catch(() => [] as Business[]),
        fetchLodgeGuests(guestSearch || undefined),
        fetchLodgeReservations({
          status: statusFilter === 'all' ? undefined : statusFilter,
          view: viewFilter === 'all' ? undefined : viewFilter,
        }),
        fetchFinanceAccounts().catch(() => [] as FinanceAccount[]),
      ]);
      setSummary(sumData);
      setRooms(roomRows);
      setUnconfiguredSpaces(unconfRows);
      setBusinesses(bizRows);
      setGuests(guestRows);
      setReservations(resRows);
      setFinanceAccounts(accRows.filter((a) => a.status === 'active'));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load lodge data right now.');
    } finally {
      setIsLoading(false);
    }
  }, [guestSearch, statusFilter, viewFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAddRoomModal = useCallback(() => {
    const hasSpaces = unconfiguredSpaces.length > 0;
    setEditingRoom(null);
    setRmMode(hasSpaces ? 'space' : 'standalone');
    setRmSpaceId(hasSpaces ? unconfiguredSpaces[0].id : '');
    setRmNumber('');
    setRmName('');
    setRmBusinessId(businesses.find((b) => b.businessType === 'lodge')?.id || businesses[0]?.id || '');
    setRmCategory('standard');
    setRmBedCount('1');
    setRmMaxOcc('2');
    setRmRateRupees('1500');
    setRmAmenities('');
    setIsRoomOpen(true);
  }, [unconfiguredSpaces, businesses]);

  const openEditRoomModal = useCallback((room: LodgeRoom) => {
    setEditingRoom(room);
    setRmMode(room.spaceId ? 'space' : 'standalone');
    setRmSpaceId(room.spaceId || unconfiguredSpaces[0]?.id || '');
    setRmNumber(room.roomNumber || '');
    setRmName(room.roomName || '');
    setRmBusinessId(room.businessId || '');
    setRmCategory(room.roomCategory);
    setRmBedCount(String(room.bedCount));
    setRmMaxOcc(String(room.maxOccupancy));
    setRmRateRupees((room.baseNightlyRatePaise / 100).toFixed(2));
    setRmAmenities(room.amenities || '');
    setIsRoomOpen(true);
  }, [unconfiguredSpaces]);

  const spaceOptions = useMemo(() => {
    const list = [...unconfiguredSpaces];
    if (
      editingRoom?.spaceId &&
      !list.some((sp) => sp.id === editingRoom.spaceId)
    ) {
      list.unshift({
        id: editingRoom.spaceId,
        organizationId: editingRoom.organizationId,
        floorId: editingRoom.floorId || '',
        identifier: editingRoom.spaceIdentifier,
        displayName: editingRoom.spaceDisplayName,
        spaceType: 'accommodation',
        status: 'available',
        propertyName: editingRoom.propertyName || undefined,
        createdAt: editingRoom.createdAt,
        updatedAt: editingRoom.updatedAt,
      });
    }
    return list;
  }, [unconfiguredSpaces, editingRoom]);

  const openNewReservation = useCallback(() => {
    const firstRoom = rooms.find((r) => r.isSellable && r.operationalStatus !== 'maintenance') ?? rooms[0];
    setResRoomId(firstRoom?.id || '');
    setResRateRupees(firstRoom ? (firstRoom.baseNightlyRatePaise / 100).toFixed(2) : '');
    setResGuestId(guests[0]?.id || '');
    const today = todayKolkataInput();
    setResCheckIn(today);
    setResCheckOut(addDaysYmdClient(today, 1));
    setResAdults('1');
    setResChildren('0');
    setResNotes('');
    setIsResOpen(true);
  }, [rooms, guests]);

  useEffect(() => {
    if (searchParams.get('new') === '1' && !isLoading) {
      if (rooms.length > 0 && guests.length > 0) {
        openNewReservation();
      } else if (rooms.length === 0) {
        openAddRoomModal();
      } else {
        setIsGuestOpen(true);
      }
      const params = new URLSearchParams(searchParams.toString());
      params.delete('new');
      const query = params.toString();
      router.replace(query ? `/lodge?${query}` : '/lodge', { scroll: false });
    }
  }, [searchParams, isLoading, rooms.length, guests.length, openAddRoomModal, openNewReservation, router]);

  const openFolio = async (id: string) => {
    try {
      const detail = await fetchLodgeReservation(id);
      setFolioRes(detail);
      setPayAmountRupees(
        detail.balanceDuePaise > 0 ? (detail.balanceDuePaise / 100).toFixed(2) : '',
      );
      setPayAccountId(financeAccounts[0]?.id || '');
      setPayRef('');
      setChgDesc('');
      setChgAmountRupees('');
    } catch (err: unknown) {
      toast.error('Unable to open folio', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const avail = await fetchAvailableLodgeRooms(availCheckIn, availCheckOut);
      setAvailableRoomIds(new Set(avail.map((r) => r.id)));
      toast.success('Availability checked', `${avail.length} room(s) open for selected dates.`);
    } catch (err: unknown) {
      toast.error('Check failed', err instanceof Error ? err.message : 'Invalid dates.');
    }
  };

  const handleConfigureRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const ratePaise = rupeesToPaiseExact(rmRateRupees || '0');
    if (Number.isNaN(ratePaise) || ratePaise < 0) {
      toast.error('Invalid nightly rate', 'Enter a non-negative INR rate.');
      return;
    }
    if (rmMode === 'standalone' && !rmNumber.trim()) {
      toast.error('Room number required', 'Enter a room number or identifier.');
      return;
    }
    if (rmMode === 'space' && !rmSpaceId) {
      toast.error('Space required', 'Select a property space for this room.');
      return;
    }
    setIsSavingRoom(true);
    try {
      const payload = {
        spaceId: rmMode === 'space' ? rmSpaceId : null,
        businessId: rmBusinessId || null,
        roomNumber: rmMode === 'standalone' ? rmNumber.trim() : null,
        roomName: rmMode === 'standalone' ? rmName.trim() || rmNumber.trim() : null,
        roomCategory: rmCategory,
        bedCount: Number.parseInt(rmBedCount, 10) || 1,
        maxOccupancy: Number.parseInt(rmMaxOcc, 10) || 2,
        baseNightlyRatePaise: ratePaise,
        amenities: rmAmenities.trim() || null,
      };
      if (editingRoom) {
        await updateLodgeRoom(editingRoom.id, payload);
        toast.success('Room updated', 'Room details saved.');
      } else {
        await configureLodgeRoom({
          ...payload,
          spaceId: payload.spaceId || undefined,
          businessId: payload.businessId || undefined,
          roomNumber: payload.roomNumber || undefined,
          roomName: payload.roomName || undefined,
          amenities: payload.amenities || undefined,
        });
        toast.success('Room added', 'Room is now active in Lodge inventory.');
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

  const handleDeleteRoom = async (room: LodgeRoom) => {
    const ok = await confirm({
      title: `Delete room "${room.spaceIdentifier}"?`,
      description:
        'This removes the lodge room and releases its linked space. Rooms with reservation history cannot be deleted.',
      confirmLabel: 'Delete room',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteLodgeRoom(room.id);
      toast.success('Room deleted', 'Linked space released back to available.');
      await loadData();
    } catch (err: unknown) {
      toast.error('Delete failed', err instanceof Error ? err.message : 'Unable to delete room.');
    }
  };

  const handleCreateGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gName.trim()) return;
    setIsSavingGuest(true);
    try {
      const created = await createLodgeGuest({
        name: gName.trim(),
        phone: gPhone.trim() || undefined,
        email: gEmail.trim() || undefined,
        idProofType: gIdType.trim() || undefined,
        idProofNumber: gIdNumber.trim() || undefined,
        address: gAddress.trim() || undefined,
      });
      toast.success('Guest added', created.name);
      setIsGuestOpen(false);
      setGName('');
      setGPhone('');
      setGEmail('');
      setGIdNumber('');
      setGAddress('');
      await loadData();
    } catch (err: unknown) {
      toast.error('Failed to add guest', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsSavingGuest(false);
    }
  };

  const handleCreateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    const ratePaise = resRateRupees ? rupeesToPaiseExact(resRateRupees) : undefined;
    if (ratePaise !== undefined && (Number.isNaN(ratePaise) || ratePaise < 0)) {
      toast.error('Invalid nightly rate', 'Enter a valid INR rate.');
      return;
    }
    setIsSavingRes(true);
    try {
      const created = await createLodgeReservation({
        roomId: resRoomId,
        guestId: resGuestId,
        checkInDate: resCheckIn,
        checkOutDate: resCheckOut,
        adultsCount: Number.parseInt(resAdults, 10) || 1,
        childrenCount: Number.parseInt(resChildren, 10) || 0,
        nightlyRatePaise: ratePaise,
        sacCode: resSacCode.trim() || undefined,
        gstRateBps: Math.round((Number.parseFloat(resGstPercent || '0') || 0) * 100),
        taxInclusive: resTaxInclusive,
        notes: resNotes.trim() || undefined,
      });
      toast.success('Reservation confirmed', created.reservationNumber);
      setIsResOpen(false);
      await loadData();
    } catch (err: unknown) {
      toast.error('Booking failed', err instanceof Error ? err.message : 'Unable to book room.');
    } finally {
      setIsSavingRes(false);
    }
  };

  const openExtendModal = (res: LodgeReservation) => {
    setExtendTarget(res);
    setExtendCheckOut(addDaysYmdClient(res.checkOutDate || todayKolkataInput(), 1));
    setExtendNotes('');
  };

  const handleExtendReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget) return;
    setIsExtending(true);
    try {
      const updated = await extendLodgeReservation(extendTarget.id, {
        checkOutDate: extendCheckOut,
        notes: extendNotes.trim() || undefined,
      });
      toast.success('Stay extended', `New check-out ${updated.checkOutDate}`);
      if (folioRes?.id === updated.id) setFolioRes(updated);
      setExtendTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Extension failed', err instanceof Error ? err.message : 'Unable to extend stay.');
    } finally {
      setIsExtending(false);
    }
  };

  const openCheckoutModal = async (res: LodgeReservation) => {
    setCheckoutTarget(res);
    setCheckoutPreview(null);
    setCheckoutAllowBalance(false);
    setCheckoutLoading(true);
    try {
      const preview = await getLodgeSettlementPreview(res.id);
      setCheckoutPreview(preview);
    } catch (err: unknown) {
      toast.error(
        'Unable to load settlement',
        err instanceof Error ? err.message : 'Request failed.',
      );
      setCheckoutTarget(null);
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleConfirmCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutTarget) return;
    setIsCheckingOut(true);
    try {
      const updated = await checkOutLodgeReservation(checkoutTarget.id, {
        allowOutstandingBalance: checkoutAllowBalance,
        markDirty: true,
      });
      toast.success('Guest checked out', `${updated.reservationNumber} · Room marked dirty.`);
      if (folioRes?.id === updated.id) setFolioRes(updated);
      setCheckoutTarget(null);
      setCheckoutPreview(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Checkout failed', err instanceof Error ? err.message : 'Unable to check out.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handleTransition = async (
    action: 'check_in' | 'check_out' | 'cancel' | 'no_show',
    id: string,
  ) => {
    try {
      let updated: LodgeReservation;
      if (action === 'check_in') {
        updated = await checkInLodgeReservation(id);
        toast.success('Guest checked in', updated.reservationNumber);
      } else if (action === 'check_out') {
        updated = await checkOutLodgeReservation(id, { markDirty: true });
        toast.success('Guest checked out', `${updated.reservationNumber} · Room marked dirty.`);
      } else if (action === 'cancel') {
        updated = await cancelLodgeReservation(id, 'Cancelled from front desk');
        toast.success('Reservation cancelled', updated.reservationNumber);
      } else {
        updated = await markNoShowLodgeReservation(id, 'Guest did not arrive');
        toast.success('Marked no-show', updated.reservationNumber);
      }
      if (folioRes?.id === id) {
        setFolioRes(updated);
      }
      await loadData();
    } catch (err: unknown) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unable to update stay.');
    }
  };

  const handleRoomQuickUpdate = async (
    roomId: string,
    patch: {
      housekeepingStatus?: LodgeHousekeepingStatus;
      operationalStatus?: LodgeOperationalStatus;
    },
  ) => {
    try {
      await updateLodgeRoom(roomId, patch);
      toast.success('Room status updated');
      await loadData();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to update room.');
    }
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes || !chgDesc.trim()) return;
    const unitPaise = rupeesToPaiseExact(chgAmountRupees);
    if (Number.isNaN(unitPaise) || unitPaise === 0) {
      toast.error('Invalid amount', 'Enter a non-zero INR amount.');
      return;
    }
    setIsAddingCharge(true);
    try {
      const updated = await addLodgeFolioCharge(folioRes.id, {
        chargeType: chgType,
        description: chgDesc.trim(),
        quantity: Number.parseInt(chgQty, 10) || 1,
        unitAmountPaise: unitPaise,
      });
      setFolioRes(updated);
      setChgDesc('');
      setChgAmountRupees('');
      toast.success('Charge posted to folio');
      await loadData();
    } catch (err: unknown) {
      toast.error('Charge failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsAddingCharge(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes) return;
    const amtPaise = rupeesToPaiseExact(payAmountRupees);
    if (Number.isNaN(amtPaise) || amtPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive INR amount.');
      return;
    }
    setIsRecordingPay(true);
    try {
      const updated = await recordLodgePayment(folioRes.id, {
        amountPaise: amtPaise,
        paymentMethod: payMethod,
        referenceNumber: payRef.trim() || undefined,
        financeAccountId: payAccountId || undefined,
      });
      setFolioRes(updated);
      setPayAmountRupees(
        updated.balanceDuePaise > 0 ? (updated.balanceDuePaise / 100).toFixed(2) : '',
      );
      setPayRef('');
      toast.success(
        'Payment recorded',
        payAccountId ? 'Receipt posted & reconciled to Finance.' : 'Receipt posted to folio.',
      );
      await loadData();
    } catch (err: unknown) {
      toast.error('Payment failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsRecordingPay(false);
    }
  };

  const handleVoidCharge = async (chargeId: string) => {
    try {
      const updated = await voidLodgeFolioCharge(chargeId, 'Voided from folio');
      setFolioRes(updated);
      toast.success('Charge voided');
      await loadData();
    } catch (err: unknown) {
      toast.error('Void failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleReversePayment = async (paymentId: string) => {
    try {
      const updated = await reverseLodgePayment(paymentId, 'Reversed from folio');
      setFolioRes(updated);
      toast.success('Payment reversed', 'Linked Finance ledger entry (if any) was also reversed.');
      await loadData();
    } catch (err: unknown) {
      toast.error('Reversal failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const visibleRooms = useMemo(() => {
    if (!availableRoomIds) return rooms;
    return rooms.filter((r) => availableRoomIds.has(r.id));
  }, [rooms, availableRoomIds]);

  return (
    <main
      id="main-content"
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <PageHeader
        title="Lodge & Guesthouse"
        description="Manage room inventory, reservations, check-in/out, housekeeping, and guest folios synced with Finance."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={rooms.length === 0 || guests.length === 0}
              onClick={openNewReservation}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New reservation</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setIsGuestOpen(true)}>
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>Add guest</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={openAddRoomModal}>
              <BedDouble className="w-4 h-4" aria-hidden="true" />
              <span>
                {unconfiguredSpaces.length > 0
                  ? `Add room (${unconfiguredSpaces.length} spaces)`
                  : 'Add room'}
              </span>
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
              <span>Occupancy</span>
              <BedDouble className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-zinc-100 tabular-nums">
              {summary.occupiedRooms} / {summary.sellableRooms}{' '}
              <span className="text-sm font-medium text-emerald-400">
                ({summary.occupancyPercent}%)
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Available: {summary.availableRooms} · Maintenance: {summary.maintenanceRooms}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Front desk today</span>
              <CalendarCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-zinc-100 tabular-nums">
              {summary.arrivalsTodayCount} in · {summary.departuresTodayCount} out
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              In-house: {summary.inHouseCount} · Upcoming: {summary.confirmedUpcomingCount}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Housekeeping queue</span>
              <Sparkles className="w-4 h-4 text-amber-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-amber-300 tabular-nums">
              {summary.dirtyRooms} dirty
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Total configured rooms: {summary.totalRooms}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Collections this month</span>
              <IndianRupee className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums">
              {formatPaise(summary.collectedThisMonthPaise)}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
              Folio due: {formatPaise(summary.totalOutstandingFolioPaise)}
            </p>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          label="Lodge sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'reservations', label: `Reservations (${reservations.length})` },
            { id: 'rooms', label: `Rooms & Housekeeping (${rooms.length})` },
            { id: 'guests', label: `Guests (${guests.length})` },
          ]}
        />

        {tab === 'reservations' && (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={viewFilter}
              onChange={(e) => setViewFilter(e.target.value as ResViewFilter)}
              aria-label="Filter reservation view"
              className="w-40"
            >
              <option value="all">All stays</option>
              <option value="arrivals">Arrivals today</option>
              <option value="in_house">In-house now</option>
              <option value="departures">Departures today</option>
            </Select>
            <Select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | LodgeReservationStatus)
              }
              aria-label="Filter reservation status"
              className="w-40"
            >
              <option value="all">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="checked_in">Checked in</option>
              <option value="checked_out">Checked out</option>
              <option value="cancelled">Cancelled</option>
              <option value="no_show">No-show</option>
            </Select>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'reservations' ? (
        rooms.length === 0 ? (
          <EmptyState
            icon={BedDouble}
            title="No lodge rooms configured yet"
            description={
              unconfiguredSpaces.length > 0
                ? 'You have accommodation spaces ready in your properties, or you can add standalone lodge rooms directly.'
                : 'Add rooms with room numbers and nightly rates to start taking guest reservations right away.'
            }
            primaryAction={
              <Button variant="primary" size="lg" onClick={openAddRoomModal}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add your first room</span>
              </Button>
            }
          />
        ) : reservations.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            title="No reservations match this filter"
            description="Create a guest profile and book a room stay to manage check-in, check-out, and guest folios."
            primaryAction={
              guests.length > 0 ? (
                <Button variant="primary" size="lg" onClick={openNewReservation}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>New reservation</span>
                </Button>
              ) : (
                <Button variant="primary" size="lg" onClick={() => setIsGuestOpen(true)}>
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Add first guest</span>
                </Button>
              )
            }
          />
        ) : (
          <div className="space-y-3">
            {reservations.map((res) => {
              const meta = RES_STATUS_META[res.status];
              const overdueDays = stayOverdueDays(res.checkOutDate, res.status);
              const dueOutToday =
                res.status === 'checked_in' && res.checkOutDate === todayKolkataInput();
              return (
                <Card
                  key={res.id}
                  padding="md"
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-zinc-400">
                        {res.reservationNumber}
                      </span>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      <Badge variant="neutral">
                        {res.roomIdentifier} · {res.nights} night{res.nights === 1 ? '' : 's'}
                      </Badge>
                      {overdueDays > 0 && (
                        <Badge variant="danger">Overdue {overdueDays}d</Badge>
                      )}
                      {dueOutToday && <Badge variant="warning">Due out today</Badge>}
                    </div>
                    <div className="text-sm font-semibold text-zinc-100">
                      {res.guestName}
                      {res.guestPhone ? (
                        <span className="ml-2 text-xs font-normal text-zinc-400">
                          {res.guestPhone}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                      <span className="font-mono">
                        {res.checkInDate} → {res.checkOutDate}
                      </span>
                      <span>{res.propertyName || 'Standalone lodge'}</span>
                      <span className="tabular-nums">
                        Rate: {formatPaise(res.nightlyRatePaise)}/night
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
                    <div className="text-right tabular-nums">
                      <div
                        className={`text-sm font-bold ${
                          res.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                        }`}
                      >
                        Due: {formatPaise(res.balanceDuePaise)}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Charges {formatPaise(res.totalChargesPaise)} · Paid{' '}
                        {formatPaise(res.totalPaymentsPaise)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!res.guestId}
                        title={
                          !res.guestId
                            ? 'Guest profile unavailable for this reservation yet'
                            : undefined
                        }
                        aria-label={`Guest ID documents for ${res.guestName || res.reservationNumber}`}
                        onClick={() =>
                          setDocsGuestTarget({
                            id: res.guestId,
                            name: res.guestName || res.reservationNumber,
                          })
                        }
                      >
                        <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span>Guest IDs</span>
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => openFolio(res.id)}>
                        <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Folio</span>
                      </Button>
                      {res.status === 'confirmed' && (
                        <NotificationActionButtons
                          triggerType="lodge_confirmation"
                          entityId={res.id}
                          whatsAppLabel="Confirm (WA)"
                        />
                      )}
                      {res.status === 'checked_in' && (
                        <NotificationActionButtons
                          triggerType="lodge_checkout_reminder"
                          entityId={res.id}
                          whatsAppLabel="Remind (WA)"
                        />
                      )}
                      {res.status === 'confirmed' && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleTransition('check_in', res.id)}
                          >
                            <DoorOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Check in</span>
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openExtendModal(res)}
                          >
                            <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Extend</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleTransition('cancel', res.id)}
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Cancel</span>
                          </Button>
                        </>
                      )}
                      {res.status === 'checked_in' && (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openExtendModal(res)}
                          >
                            <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Extend</span>
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => void openCheckoutModal(res)}
                          >
                            <DoorClosed className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Check out</span>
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
      ) : tab === 'rooms' ? (
        <div className="space-y-4">
          <Card padding="sm" className="flex flex-wrap items-end gap-3">
            <Field label="Check-in">
              <DateInput
                value={availCheckIn}
                onChange={(e) => setAvailCheckIn(e.target.value)}
                className="w-40"
              />
            </Field>
            <Field label="Check-out">
              <DateInput
                value={availCheckOut}
                onChange={(e) => setAvailCheckOut(e.target.value)}
                className="w-40"
              />
            </Field>
            <Button variant="secondary" size="sm" onClick={handleCheckAvailability}>
              Check availability
            </Button>
            {availableRoomIds && (
              <Button variant="ghost" size="sm" onClick={() => setAvailableRoomIds(null)}>
                Show all rooms
              </Button>
            )}
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleRooms.map((rm) => {
              const hkMeta = HK_META[rm.housekeepingStatus];
              return (
                <Card key={rm.id} padding="md" className="space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-zinc-100">
                          {rm.spaceIdentifier} — {rm.spaceDisplayName}
                        </div>
                        <div className="text-xs text-zinc-400">
                          {[rm.propertyName || 'Standalone', rm.floorName, rm.roomCategory]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <Badge
                        variant={
                          rm.operationalStatus === 'occupied'
                            ? 'accent'
                            : rm.operationalStatus === 'maintenance'
                              ? 'danger'
                              : 'success'
                        }
                      >
                        {rm.operationalStatus}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge variant={hkMeta.variant}>{hkMeta.label}</Badge>
                      <span className="font-semibold text-zinc-200 tabular-nums">
                        {formatPaise(rm.baseNightlyRatePaise)}/night
                      </span>
                      <span className="text-zinc-400">
                        Max {rm.maxOccupancy} guests · {rm.bedCount} bed(s)
                      </span>
                    </div>

                    {rm.activeGuestName && (
                      <div className="text-xs text-emerald-300">
                        Current guest: {rm.activeGuestName}
                      </div>
                    )}
                    {rm.amenities && <p className="text-xs text-zinc-400">{rm.amenities}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800/80">
                    {rm.housekeepingStatus !== 'clean' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          handleRoomQuickUpdate(rm.id, { housekeepingStatus: 'clean' })
                        }
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Mark clean</span>
                      </Button>
                    )}
                    {rm.housekeepingStatus === 'clean' && rm.operationalStatus !== 'occupied' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          handleRoomQuickUpdate(rm.id, { housekeepingStatus: 'dirty' })
                        }
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Mark dirty</span>
                      </Button>
                    )}
                    {rm.operationalStatus !== 'occupied' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          handleRoomQuickUpdate(rm.id, {
                            operationalStatus:
                              rm.operationalStatus === 'maintenance' ? 'available' : 'maintenance',
                          })
                        }
                      >
                        <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {rm.operationalStatus === 'maintenance' ? 'End maintenance' : 'Maintenance'}
                        </span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openEditRoomModal(rm)}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => handleDeleteRoom(rm)}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Input
              value={guestSearch}
              onChange={(e) => setGuestSearch(e.target.value)}
              placeholder="Search guest by name, phone, or ID proof..."
              className="max-w-sm"
            />
          </div>
          {guests.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No guests recorded yet"
              description="Add a guest profile to create lodge reservations and track stay history."
              primaryAction={
                <Button variant="primary" size="lg" onClick={() => setIsGuestOpen(true)}>
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Add first guest</span>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {guests.map((g) => (
                <Card key={g.id} padding="md" className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-zinc-100">{g.name}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="neutral">{g.totalStaysCount ?? 0} stays</Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setDocsGuestTarget({ id: g.id, name: g.name })
                        }
                      >
                        <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span>IDs</span>
                      </Button>
                    </div>
                  </div>
                  {g.phone && <div className="text-xs text-zinc-400">{g.phone}</div>}
                  {g.idProofNumber && (
                    <div className="text-xs text-zinc-400">
                      {g.idProofType}: {g.idProofNumber}
                    </div>
                  )}
                  {g.address && <div className="text-xs text-zinc-500">{g.address}</div>}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Configure Room Modal */}
      <Modal
        open={isRoomOpen}
        onClose={() => setIsRoomOpen(false)}
        title={editingRoom ? 'Edit lodge room' : 'Configure lodge room'}
        description={
          editingRoom
            ? 'Update room details, reassign or unlink its physical space, or change the owning lodge business.'
            : 'Attach nightly rate, category, and occupancy rules to an accommodation space.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsRoomOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="cfg-lodge-room" variant="primary" loading={isSavingRoom}>
              {editingRoom ? 'Save changes' : 'Save room'}
            </Button>
          </>
        }
      >
        <form id="cfg-lodge-room" onSubmit={handleConfigureRoom} className="space-y-4">
          {(spaceOptions.length > 0 || editingRoom?.spaceId) && (
            <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-1">
              <button
                type="button"
                onClick={() => setRmMode('standalone')}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  rmMode === 'standalone'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Standalone room
              </button>
              <button
                type="button"
                onClick={() => setRmMode('space')}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  rmMode === 'space'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Link property space ({spaceOptions.length})
              </button>
            </div>
          )}

          {rmMode === 'space' && (spaceOptions.length > 0) ? (
            <Field label="Space" required>
              <Select value={rmSpaceId} onChange={(e) => setRmSpaceId(e.target.value)} required>
                {spaceOptions.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.propertyName} — {sp.identifier} ({sp.displayName})
                    {editingRoom?.spaceId === sp.id ? ' · current' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Room number" required>
                <Input
                  value={rmNumber}
                  onChange={(e) => setRmNumber(e.target.value)}
                  placeholder="e.g. 101"
                  required
                />
              </Field>
              <Field label="Room label">
                <Input
                  value={rmName}
                  onChange={(e) => setRmName(e.target.value)}
                  placeholder="e.g. Deluxe Sea View"
                />
              </Field>
            </div>
          )}

          {businesses.length > 0 && (
            <Field label="Lodge / Business (optional)">
              <Select value={rmBusinessId} onChange={(e) => setRmBusinessId(e.target.value)}>
                <option value="">Workspace-wide / Unassigned</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Category">
              <Select
                value={rmCategory}
                onChange={(e) => setRmCategory(e.target.value as LodgeRoomCategory)}
              >
                <option value="standard">Standard</option>
                <option value="deluxe">Deluxe</option>
                <option value="suite">Suite</option>
                <option value="family">Family</option>
                <option value="single">Single</option>
                <option value="double">Double</option>
              </Select>
            </Field>
            <Field label="Base nightly rate (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={rmRateRupees}
                onChange={(e) => setRmRateRupees(e.target.value)}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Beds">
              <Input
                type="number"
                min="1"
                value={rmBedCount}
                onChange={(e) => setRmBedCount(e.target.value)}
              />
            </Field>
            <Field label="Max occupancy">
              <Input
                type="number"
                min="1"
                value={rmMaxOcc}
                onChange={(e) => setRmMaxOcc(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Amenities">
            <Input
              value={rmAmenities}
              onChange={(e) => setRmAmenities(e.target.value)}
              placeholder="AC, Wi-Fi, Hot water, TV"
            />
          </Field>
        </form>
      </Modal>

      {/* New Guest Modal */}
      <Modal
        open={isGuestOpen}
        onClose={() => setIsGuestOpen(false)}
        title="Add lodge guest"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsGuestOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-lodge-guest" variant="primary" loading={isSavingGuest}>
              Save guest
            </Button>
          </>
        }
      >
        <form id="new-lodge-guest" onSubmit={handleCreateGuest} className="space-y-4">
          <Field label="Full name" required>
            <Input value={gName} onChange={(e) => setGName(e.target.value)} required />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Phone">
              <Input value={gPhone} onChange={(e) => setGPhone(e.target.value)} placeholder="+91..." />
            </Field>
            <Field label="Email">
              <Input type="email" value={gEmail} onChange={(e) => setGEmail(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="ID proof type">
              <Input value={gIdType} onChange={(e) => setGIdType(e.target.value)} />
            </Field>
            <Field label="ID proof number">
              <Input value={gIdNumber} onChange={(e) => setGIdNumber(e.target.value)} />
            </Field>
          </div>
          <Field label="Address">
            <Textarea value={gAddress} onChange={(e) => setGAddress(e.target.value)} />
          </Field>
        </form>
      </Modal>

      {/* New Reservation Modal */}
      <Modal
        open={isResOpen}
        onClose={() => setIsResOpen(false)}
        title="Create lodge reservation"
        description="Overlapping bookings and maintenance rooms are automatically blocked."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsResOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-lodge-res" variant="primary" loading={isSavingRes}>
              Confirm booking
            </Button>
          </>
        }
      >
        <form id="new-lodge-res" onSubmit={handleCreateReservation} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Room" required>
              <Select
                value={resRoomId}
                onChange={(e) => {
                  const id = e.target.value;
                  setResRoomId(id);
                  const found = rooms.find((r) => r.id === id);
                  if (found) setResRateRupees((found.baseNightlyRatePaise / 100).toFixed(2));
                }}
                required
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.spaceIdentifier} ({r.roomCategory}) — {formatPaise(r.baseNightlyRatePaise)}/nt
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Guest" required>
              <Select value={resGuestId} onChange={(e) => setResGuestId(e.target.value)} required>
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} {g.phone ? `(${g.phone})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Check-in" required>
              <DateInput
                value={resCheckIn}
                onChange={(e) => setResCheckIn(e.target.value)}
                required
              />
            </Field>
            <Field label="Check-out" required>
              <DateInput
                value={resCheckOut}
                onChange={(e) => setResCheckOut(e.target.value)}
                required
              />
            </Field>
            <Field label="Nightly rate (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={resRateRupees}
                onChange={(e) => setResRateRupees(e.target.value)}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Adults">
              <Input
                type="number"
                min="1"
                value={resAdults}
                onChange={(e) => setResAdults(e.target.value)}
              />
            </Field>
            <Field label="Children">
              <Input
                type="number"
                min="0"
                value={resChildren}
                onChange={(e) => setResChildren(e.target.value)}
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
                value={resGstPercent}
                onChange={(e) => setResGstPercent(e.target.value)}
              />
            </Field>
            <Field label="SAC Code">
              <Input
                value={resSacCode}
                onChange={(e) => setResSacCode(e.target.value.toUpperCase())}
                maxLength={16}
              />
            </Field>
            <label className="flex items-center gap-2 text-xs text-zinc-300 pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={resTaxInclusive}
                onChange={(e) => setResTaxInclusive(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>Rate includes tax</span>
            </label>
          </div>
          <Field label="Notes">
            <Textarea value={resNotes} onChange={(e) => setResNotes(e.target.value)} />
          </Field>
        </form>
      </Modal>

      {/* Folio & Stay Modal */}
      <Modal
        open={Boolean(folioRes)}
        onClose={() => setFolioRes(null)}
        title={`Folio · ${folioRes?.reservationNumber || ''}`}
        description={
          folioRes
            ? `${folioRes.guestName} · ${folioRes.roomIdentifier} (${folioRes.checkInDate} → ${folioRes.checkOutDate})`
            : ''
        }
        size="lg"
      >
        {folioRes && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 gap-3 tabular-nums sm:grid-cols-3">
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Total charges</div>
                <div className="text-sm font-bold text-zinc-100 mt-1">
                  {formatPaise(folioRes.totalChargesPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Paid</div>
                <div className="text-sm font-bold text-emerald-400 mt-1">
                  {formatPaise(folioRes.totalPaymentsPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Balance due</div>
                <div
                  className={`text-sm font-bold mt-1 ${
                    folioRes.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatPaise(folioRes.balanceDuePaise)}
                </div>
              </div>
            </div>

            {/* Charges */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-zinc-100">Folio charges</h3>
              {(folioRes.charges ?? []).map((c) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className={c.status === 'void' ? 'line-through text-zinc-500' : 'text-zinc-100'}>
                      {c.description} ({c.quantity} × {formatPaise(c.unitAmountPaise)})
                    </div>
                    <div className="text-zinc-500 font-mono">
                      {c.chargeDate} · {c.chargeType} · {c.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatPaise(c.totalPaise)}</span>
                    {c.status === 'posted' && (
                      <Button variant="ghost" size="sm" onClick={() => handleVoidCharge(c.id)}>
                        Void
                      </Button>
                    )}
                  </div>
                </div>
              ))}

              <form onSubmit={handleAddCharge} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                <Select
                  value={chgType}
                  onChange={(e) => setChgType(e.target.value as LodgeChargeType)}
                >
                  <option value="food_beverage">Food &amp; Bev</option>
                  <option value="extra_bed">Extra bed</option>
                  <option value="laundry">Laundry</option>
                  <option value="damage">Damage</option>
                  <option value="discount">Discount</option>
                  <option value="other">Other</option>
                </Select>
                <Input
                  value={chgDesc}
                  onChange={(e) => setChgDesc(e.target.value)}
                  placeholder="Description"
                  required
                />
                <div className="flex gap-1.5">
                  <Input
                    type="number"
                    min="1"
                    value={chgQty}
                    onChange={(e) => setChgQty(e.target.value)}
                    className="w-16"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    value={chgAmountRupees}
                    onChange={(e) => setChgAmountRupees(e.target.value)}
                    placeholder="₹ unit"
                    required
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm" loading={isAddingCharge}>
                  Add charge
                </Button>
              </form>
            </div>

            {/* Payments */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100">Payments</h3>
              {(folioRes.payments ?? []).map((p) => (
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
                  <option value="CHEQUE">Cheque</option>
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
                  Record payment
                </Button>
              </form>
            </div>
          </div>
        )}
      </Modal>

      {/* Extend Stay Modal */}
      <Modal
        open={Boolean(extendTarget)}
        onClose={() => setExtendTarget(null)}
        title={`Extend stay · ${extendTarget?.reservationNumber || ''}`}
        description={
          extendTarget
            ? `${extendTarget.guestName} · current check-out ${extendTarget.checkOutDate}`
            : ''
        }
      >
        <form onSubmit={handleExtendReservation} className="space-y-4">
          <Field label="New check-out date" required>
            <DateInput
              value={extendCheckOut}
              onChange={(e) => setExtendCheckOut(e.target.value)}
              required
            />
          </Field>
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

      {/* Checkout Settlement Modal */}
      <Modal
        open={Boolean(checkoutTarget)}
        onClose={() => setCheckoutTarget(null)}
        title={`Check out · ${checkoutTarget?.reservationNumber || ''}`}
        description={
          checkoutTarget
            ? `${checkoutTarget.guestName} · book ends ${checkoutTarget.checkOutDate}`
            : ''
        }
      >
        {checkoutLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : checkoutPreview ? (
          <form onSubmit={handleConfirmCheckout} className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3 tabular-nums">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-zinc-400">Total charges</div>
                <div className="mt-1 text-sm font-bold text-zinc-100">
                  {formatPaise(checkoutPreview.totalChargesPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-zinc-400">Paid</div>
                <div className="mt-1 text-sm font-bold text-emerald-400">
                  {formatPaise(checkoutPreview.totalPaymentsPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-zinc-400">Balance due</div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    checkoutPreview.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatPaise(checkoutPreview.balanceDuePaise)}
                </div>
              </div>
            </div>
            {checkoutPreview.overstayNights > 0 && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200">
                {checkoutPreview.overstayNights} overstay night(s) detected —{' '}
                {formatPaise(checkoutPreview.additionalChargePaise)} will be added to the folio.
              </p>
            )}
            {checkoutPreview.balanceDuePaise > 0 && (
              <label className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
                <input
                  type="checkbox"
                  checked={checkoutAllowBalance}
                  onChange={(e) => setCheckoutAllowBalance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                />
                <span>Check out with {formatPaise(checkoutPreview.balanceDuePaise)} balance due</span>
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCheckoutTarget(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={isCheckingOut}
                disabled={
                  checkoutPreview.balanceDuePaise > 0 && !checkoutAllowBalance
                }
              >
                Confirm check out
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      <EntityDocumentsModal
        open={Boolean(docsGuestTarget)}
        title={`Guest ID · ${docsGuestTarget?.name ?? ''}`}
        entityType="lodge_guest_id"
        entityId={docsGuestTarget?.id ?? ''}
        defaultCategory="form_c_id"
        onClose={() => setDocsGuestTarget(null)}
      />
    </main>
  );
}

export default function LodgePage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      }
    >
      <LodgePageContent />
    </Suspense>
  );
}
