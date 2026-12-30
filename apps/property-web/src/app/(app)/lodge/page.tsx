'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  BedDouble,
  CalendarCheck,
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
  FinanceAccount,
  LodgeChargeType,
  LodgeGuest,
  LodgeHousekeepingStatus,
  LodgeOperationalStatus,
  LodgeReservation,
  LodgeReservationAuditAction,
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
  HospitalityOfflineSyncPill,
  NotificationActionButtons,
  QuickGuestModal,
  RevealIdModal,
  enqueueLodgeReservation,
  isLikelyNetworkError,
  readHospitalityCache,
  saveHospitalitySyncMeta,
  writeHospitalityCache,
} from '@nexestate/pos-ui';
import {
  addLodgeFolioCharge,
  addLodgeReservationGuest,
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
  removeLodgeReservationGuest,
  revealLodgeGuestId,
  reverseLodgePayment,
  revertCheckInLodgeReservation,
  rupeesToPaiseExact,
  updateLodgeReservation,
  updateLodgeRoom,
  voidLodgeFolioCharge,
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

const AUDIT_ACTION_META: Record<
  LodgeReservationAuditAction,
  { label: string; variant: BadgeVariant }
> = {
  created: { label: 'Created', variant: 'accent' },
  updated: { label: 'Amended', variant: 'warning' },
  checked_in: { label: 'Checked in', variant: 'success' },
  check_in_reverted: { label: 'Check-in reverted', variant: 'danger' },
  extended: { label: 'Extended', variant: 'accent' },
  checked_out: { label: 'Checked out', variant: 'neutral' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  no_show: { label: 'No-show', variant: 'warning' },
  guest_added: { label: 'Guest added', variant: 'accent' },
  guest_removed: { label: 'Guest removed', variant: 'warning' },
  charge_added: { label: 'Charge added', variant: 'neutral' },
  charge_voided: { label: 'Charge voided', variant: 'danger' },
  payment_recorded: { label: 'Payment recorded', variant: 'success' },
  payment_reversed: { label: 'Payment reversed', variant: 'danger' },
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
  const { profile } = useAuth();
  const canManageLodge = hasModuleAccess(profile, 'lodge', 'manage');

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
  const [resAdditionalGuestIds, setResAdditionalGuestIds] = useState<string[]>([]);
  const [resCheckIn, setResCheckIn] = useState(todayKolkataInput);
  const [resCheckOut, setResCheckOut] = useState(() => addDaysYmdClient(todayKolkataInput(), 1));
  const [resAdults, setResAdults] = useState('1');
  const [resChildren, setResChildren] = useState('0');
  const [resRateRupees, setResRateRupees] = useState('');
  const [resGstPercent, setResGstPercent] = useState('0');
  const [resSacCode, setResSacCode] = useState('996311');
  const [resTaxInclusive, setResTaxInclusive] = useState(false);
  const [resNotes, setResNotes] = useState('');
  const [resCheckInNow, setResCheckInNow] = useState(false);
  const [resFloorFilter, setResFloorFilter] = useState('');
  const [isSavingRes, setIsSavingRes] = useState(false);

  // Fast flow: quick-add guest modal, floor grid, reveal ID
  const [quickGuestOpen, setQuickGuestOpen] = useState(false);
  const [quickGuestTarget, setQuickGuestTarget] = useState<'primary' | 'co_guest'>('primary');
  const [roomsViewMode, setRoomsViewMode] = useState<'list' | 'grid'>('list');
  const [roomSearch, setRoomSearch] = useState('');
  const [roomFloorFilter, setRoomFloorFilter] = useState('');
  const [revealTarget, setRevealTarget] = useState<{ id: string; name: string } | null>(null);

  // Edit Reservation Modal
  const [editResTarget, setEditResTarget] = useState<LodgeReservation | null>(null);
  const [editRoomId, setEditRoomId] = useState('');
  const [editCheckIn, setEditCheckIn] = useState('');
  const [editCheckOut, setEditCheckOut] = useState('');
  const [editAdults, setEditAdults] = useState('1');
  const [editChildren, setEditChildren] = useState('0');
  const [editRateRupees, setEditRateRupees] = useState('');
  const [editGstPercent, setEditGstPercent] = useState('0');
  const [editSacCode, setEditSacCode] = useState('');
  const [editTaxInclusive, setEditTaxInclusive] = useState(false);
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [isUpdatingRes, setIsUpdatingRes] = useState(false);

  // Revert Check-In Modal
  const [revertTarget, setRevertTarget] = useState<LodgeReservation | null>(null);
  const [revertReason, setRevertReason] = useState('');
  const [isRevertingCheckIn, setIsRevertingCheckIn] = useState(false);

  // Folio co-guest controls
  const [coGuestId, setCoGuestId] = useState('');
  const [coGuestRole, setCoGuestRole] = useState<'co_guest' | 'child'>('co_guest');
  const [isUpdatingCoGuest, setIsUpdatingCoGuest] = useState(false);
  const [removeGuestTarget, setRemoveGuestTarget] = useState<{
    guestId: string;
    guestName: string;
  } | null>(null);
  const [removeGuestReason, setRemoveGuestReason] = useState('');

  // Folio / Stay Detail Modal
  const [folioRes, setFolioRes] = useState<LodgeReservation | null>(null);
  const [chgType, setChgType] = useState<LodgeChargeType>('food_beverage');
  const [chgDesc, setChgDesc] = useState('');
  const [chgQty, setChgQty] = useState('1');
  const [chgAmountRupees, setChgAmountRupees] = useState('');
  const [chgReplacesId, setChgReplacesId] = useState<string | null>(null);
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
      void writeHospitalityCache('lodge:rooms', roomRows);
      void writeHospitalityCache('lodge:guests', guestRows);
      void writeHospitalityCache('lodge:reservations', resRows);
      void saveHospitalitySyncMeta('lodge:syncedAt', new Date().toISOString());
    } catch (err: unknown) {
      if (isLikelyNetworkError(err)) {
        const [cachedRooms, cachedGuests, cachedRes] = await Promise.all([
          readHospitalityCache<LodgeRoom[]>('lodge:rooms'),
          readHospitalityCache<LodgeGuest[]>('lodge:guests'),
          readHospitalityCache<LodgeReservation[]>('lodge:reservations'),
        ]);
        if (cachedRooms || cachedGuests || cachedRes) {
          if (cachedRooms) setRooms(cachedRooms);
          if (cachedGuests) setGuests(cachedGuests);
          if (cachedRes) setReservations(cachedRes);
          setError('Offline mode: showing cached lodge snapshot. New bookings will queue for sync.');
        } else {
          setError(err instanceof Error ? err.message : 'Unable to load lodge data right now.');
        }
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load lodge data right now.');
      }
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

  const openNewReservation = useCallback(
    (prefillRoomId?: string) => {
      const targetRoom =
        (prefillRoomId ? rooms.find((r) => r.id === prefillRoomId) : undefined) ??
        rooms.find((r) => r.isSellable && r.operationalStatus !== 'maintenance') ??
        rooms[0];
      setResRoomId(targetRoom?.id || '');
      setResRateRupees(targetRoom ? (targetRoom.baseNightlyRatePaise / 100).toFixed(2) : '');
      setResGuestId(guests[0]?.id || '');
      setResAdditionalGuestIds([]);
      setResFloorFilter('');
      setResCheckInNow(false);
      const today = todayKolkataInput();
      setResCheckIn(today);
      setResCheckOut(addDaysYmdClient(today, 1));
      setResAdults('1');
      setResChildren('0');
      setResNotes('');
      setIsResOpen(true);
    },
    [rooms, guests],
  );

  const floorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const rm of rooms) {
      const key = rm.floorId || 'unassigned';
      if (!map.has(key)) {
        map.set(
          key,
          [rm.buildingName, rm.floorName || 'Unassigned Floor']
            .filter(Boolean)
            .join(' · '),
        );
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [rooms]);

  const visibleRooms = useMemo(() => {
    if (!availableRoomIds) return rooms;
    return rooms.filter((r) => availableRoomIds.has(r.id));
  }, [rooms, availableRoomIds]);

  const filteredGridRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    return visibleRooms.filter((rm) => {
      if (roomFloorFilter && (rm.floorId || 'unassigned') !== roomFloorFilter) {
        return false;
      }
      if (!q) return true;
      return `${rm.spaceIdentifier} ${rm.spaceDisplayName} ${rm.roomCategory} ${rm.floorName ?? ''} ${rm.buildingName ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [visibleRooms, roomFloorFilter, roomSearch]);

  const groupedRoomsByFloor = useMemo(() => {
    const map = new Map<
      string,
      { label: string; rooms: LodgeRoom[]; cleanVacant: number; dirty: number; occupied: number }
    >();
    for (const rm of filteredGridRooms) {
      const key = rm.floorId || 'unassigned';
      const label = [rm.propertyName, rm.buildingName, rm.floorName || 'Unassigned Floor']
        .filter(Boolean)
        .join(' · ');
      const group = map.get(key) ?? {
        label,
        rooms: [],
        cleanVacant: 0,
        dirty: 0,
        occupied: 0,
      };
      group.rooms.push(rm);
      if (rm.operationalStatus === 'occupied') group.occupied += 1;
      else if (rm.housekeepingStatus === 'dirty') group.dirty += 1;
      else if (
        rm.isSellable &&
        rm.operationalStatus !== 'maintenance' &&
        rm.housekeepingStatus === 'clean'
      ) {
        group.cleanVacant += 1;
      }
      map.set(key, group);
    }
    return Array.from(map.entries()).map(([key, value]) => ({ key, ...value }));
  }, [filteredGridRooms]);

  const openEditReservation = (res: LodgeReservation) => {
    setEditResTarget(res);
    setEditRoomId(res.roomId);
    setEditCheckIn(res.checkInDate);
    setEditCheckOut(res.checkOutDate);
    setEditAdults(String(res.adultsCount));
    setEditChildren(String(res.childrenCount));
    setEditRateRupees((res.nightlyRatePaise / 100).toFixed(2));
    setEditGstPercent(String((res.gstRateBps ?? 0) / 100));
    setEditSacCode(res.sacCode ?? '');
    setEditTaxInclusive(Boolean(res.taxInclusive));
    setEditNotes(res.notes ?? '');
    setEditReason('');
  };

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
      setChgReplacesId(null);
      setCoGuestId('');
      setCoGuestRole('co_guest');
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
    const idempotencyKey =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? `idem-lres-${crypto.randomUUID().slice(0, 12)}`
        : undefined;
    const payload = {
      roomId: resRoomId,
      guestId: resGuestId,
      additionalGuestIds: resAdditionalGuestIds.filter((gid) => gid !== resGuestId),
      checkInDate: resCheckIn,
      checkOutDate: resCheckOut,
      adultsCount: Number.parseInt(resAdults, 10) || 1,
      childrenCount: Number.parseInt(resChildren, 10) || 0,
      nightlyRatePaise: ratePaise,
      sacCode: resSacCode.trim() || undefined,
      gstRateBps: Math.round((Number.parseFloat(resGstPercent || '0') || 0) * 100),
      taxInclusive: resTaxInclusive,
      notes: resNotes.trim() || undefined,
      checkInImmediately: resCheckInNow,
      clientIdempotencyKey: idempotencyKey,
    };
    try {
      const created = await createLodgeReservation(payload);
      toast.success(
        resCheckInNow ? 'Walk-in checked in' : 'Reservation confirmed',
        created.reservationNumber,
      );
      setIsResOpen(false);
      await loadData();
    } catch (err: unknown) {
      if (isLikelyNetworkError(err)) {
        const rm = rooms.find((r) => r.id === resRoomId);
        const gst = guests.find((g) => g.id === resGuestId);
        const queued = await enqueueLodgeReservation(
          payload,
          `${rm?.spaceIdentifier ?? 'Room'} · ${gst?.name ?? 'Guest'} (${resCheckIn} → ${resCheckOut})`,
          resGuestId.startsWith('offline-lgst-') ? resGuestId : null,
        );
        toast.success(
          'Booking queued offline',
          `${queued.provisionalRef} will sync automatically when online.`,
        );
        setIsResOpen(false);
      } else {
        toast.error('Booking failed', err instanceof Error ? err.message : 'Unable to book room.');
      }
    } finally {
      setIsSavingRes(false);
    }
  };

  const handleUpdateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editResTarget) return;
    const ratePaise = rupeesToPaiseExact(editRateRupees || '0');
    if (Number.isNaN(ratePaise) || ratePaise < 0) {
      toast.error('Invalid nightly rate', 'Enter a valid INR rate.');
      return;
    }
    const nextGstBps = Math.round((Number.parseFloat(editGstPercent || '0') || 0) * 100);
    const nextSacCode = editSacCode.trim().toUpperCase() || null;
    const sensitiveChanged =
      editRoomId !== editResTarget.roomId ||
      editCheckIn !== editResTarget.checkInDate ||
      editCheckOut !== editResTarget.checkOutDate ||
      ratePaise !== editResTarget.nightlyRatePaise ||
      nextGstBps !== (editResTarget.gstRateBps ?? 0) ||
      nextSacCode !== (editResTarget.sacCode ?? null) ||
      editTaxInclusive !== Boolean(editResTarget.taxInclusive);

    if (sensitiveChanged && editReason.trim().length < 5) {
      toast.error(
        'Reason required',
        'Provide a clear reason (min 5 characters) for rate, tax, date, or room changes.',
      );
      return;
    }

    setIsUpdatingRes(true);
    try {
      const payload: Parameters<typeof updateLodgeReservation>[1] = {
        adultsCount: Number.parseInt(editAdults, 10) || 1,
        childrenCount: Number.parseInt(editChildren, 10) || 0,
        notes: editNotes.trim() || null,
        reason: editReason.trim() || undefined,
      };
      if (canManageLodge) {
        payload.roomId = editRoomId;
        payload.checkInDate = editCheckIn;
        payload.checkOutDate = editCheckOut;
        payload.nightlyRatePaise = ratePaise;
        payload.sacCode = nextSacCode;
        payload.gstRateBps = nextGstBps;
        payload.taxInclusive = editTaxInclusive;
      }
      const updated = await updateLodgeReservation(editResTarget.id, payload);
      toast.success(
        'Reservation updated',
        sensitiveChanged
          ? `${updated.reservationNumber} · Tariff adjusted & logged in audit trail.`
          : updated.reservationNumber,
      );
      if (folioRes?.id === updated.id) setFolioRes(updated);
      setEditResTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to update reservation.');
    } finally {
      setIsUpdatingRes(false);
    }
  };

  const handleRevertCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revertTarget) return;
    if (revertReason.trim().length < 5) {
      toast.error('Reason required', 'Enter at least 5 characters explaining why check-in is reverted.');
      return;
    }
    setIsRevertingCheckIn(true);
    try {
      const updated = await revertCheckInLodgeReservation(revertTarget.id, revertReason.trim());
      toast.success(
        'Check-in reverted',
        `${updated.reservationNumber} returned to confirmed. Audit log preserved.`,
      );
      if (folioRes?.id === updated.id) setFolioRes(updated);
      setRevertTarget(null);
      setRevertReason('');
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Cannot revert check-in',
        err instanceof Error ? err.message : 'Unable to revert check-in.',
      );
    } finally {
      setIsRevertingCheckIn(false);
    }
  };

  const handleAddCoGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes || !coGuestId) return;
    setIsUpdatingCoGuest(true);
    try {
      const updated = await addLodgeReservationGuest(folioRes.id, {
        guestId: coGuestId,
        guestRole: coGuestRole,
      });
      setFolioRes(updated);
      setCoGuestId('');
      setCoGuestRole('co_guest');
      toast.success('Guest registered', 'Co-guest added to reservation.');
      await loadData();
    } catch (err: unknown) {
      toast.error('Failed to add guest', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsUpdatingCoGuest(false);
    }
  };

  const handleRemoveCoGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes || !removeGuestTarget) return;
    setIsUpdatingCoGuest(true);
    try {
      const updated = await removeLodgeReservationGuest(
        folioRes.id,
        removeGuestTarget.guestId,
        removeGuestReason.trim() || undefined,
      );
      setFolioRes(updated);
      toast.success('Guest removed', removeGuestTarget.guestName);
      setRemoveGuestTarget(null);
      setRemoveGuestReason('');
      await loadData();
    } catch (err: unknown) {
      toast.error('Remove failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsUpdatingCoGuest(false);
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
    resMeta?: LodgeReservation,
  ) => {
    try {
      let updated: LodgeReservation;
      if (action === 'check_in') {
        const missingIds = resMeta?.missingGuestIdCount ?? 0;
        if (missingIds > 0) {
          const proceed = await confirm({
            title: `${missingIds} guest ID${missingIds === 1 ? '' : 's'} missing — check in anyway?`,
            description:
              'By law, every staying guest should have ID proof details or an uploaded ID document stored for police register compliance. You can still proceed now and upload IDs immediately from the Folio / Guests tab.',
            confirmLabel: 'Check in anyway',
            variant: 'danger',
          });
          if (!proceed) return;
        }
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
        replacesChargeId: chgReplacesId ?? undefined,
      });
      setFolioRes(updated);
      setChgDesc('');
      setChgQty('1');
      setChgAmountRupees('');
      setChgReplacesId(null);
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
            <HospitalityOfflineSyncPill onSynced={loadData} />
            <Button
              variant="primary"
              size="sm"
              disabled={rooms.length === 0}
              onClick={() => openNewReservation()}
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
                <Button variant="primary" size="lg" onClick={() => openNewReservation()}>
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
                  className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-6"
                >
                  <div className="min-w-0 flex-1 space-y-1.5 max-h-44 overflow-y-auto overscroll-contain pr-2">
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
                      {(res.registeredGuestsCount ?? 1) > 1 && (
                        <Badge variant="neutral">
                          <Users className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                          {res.registeredGuestsCount} guests
                        </Badge>
                      )}
                      {(res.status === 'confirmed' || res.status === 'checked_in') &&
                        (res.missingGuestIdCount ?? 0) > 0 && (
                          <Badge variant="warning">
                            <AlertTriangle className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                            {res.missingGuestIdCount} ID missing
                          </Badge>
                        )}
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

                  <div className="flex shrink-0 flex-col gap-3 border-t border-zinc-800/80 pt-3 lg:sticky lg:right-0 lg:top-4 lg:w-80 lg:self-start lg:justify-center lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0 xl:w-[22rem]">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 tabular-nums lg:justify-end lg:text-right">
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
                            onClick={() => handleTransition('check_in', res.id, res)}
                          >
                            <DoorOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Check in</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditReservation(res)}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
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
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditReservation(res)}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          {canManageLodge && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setRevertTarget(res);
                                setRevertReason('');
                              }}
                            >
                              <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                              <span>Revert check-in</span>
                            </Button>
                          )}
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
          <Card padding="sm" className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Check-in">
                <DateInput
                  value={availCheckIn}
                  onChange={(e) => setAvailCheckIn(e.target.value)}
                  className="w-36"
                />
              </Field>
              <Field label="Check-out">
                <DateInput
                  value={availCheckOut}
                  onChange={(e) => setAvailCheckOut(e.target.value)}
                  className="w-36"
                />
              </Field>
              <Field label="Floor">
                <Select
                  value={roomFloorFilter}
                  onChange={(e) => setRoomFloorFilter(e.target.value)}
                  className="w-44"
                >
                  <option value="">All floors</option>
                  {floorOptions.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      {fl.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Search">
                <Input
                  value={roomSearch}
                  onChange={(e) => setRoomSearch(e.target.value)}
                  placeholder="Room #, category..."
                  className="w-40"
                />
              </Field>
              <Button variant="secondary" size="sm" onClick={handleCheckAvailability}>
                Check availability
              </Button>
              {availableRoomIds && (
                <Button variant="ghost" size="sm" onClick={() => setAvailableRoomIds(null)}>
                  Show all
                </Button>
              )}
            </div>
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setRoomsViewMode('list')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs ${
                  roomsViewMode === 'list'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setRoomsViewMode('grid')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs ${
                  roomsViewMode === 'grid'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Floor grid</span>
              </button>
            </div>
          </Card>

          {roomsViewMode === 'grid' ? (
            <div className="space-y-4">
              {groupedRoomsByFloor.map((group) => (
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
                    {group.rooms.map((rm) => {
                      const isOccupied = rm.operationalStatus === 'occupied';
                      const isMaint =
                        rm.operationalStatus === 'maintenance' ||
                        rm.housekeepingStatus === 'out_of_order';
                      const isDirty = rm.housekeepingStatus === 'dirty';
                      const tileCls = isMaint
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                        : isOccupied
                          ? 'border-zinc-700 bg-zinc-900 text-zinc-400'
                          : isDirty
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                            : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20';
                      return (
                        <button
                          key={rm.id}
                          type="button"
                          onClick={() => {
                            if (!isOccupied && !isMaint) {
                              openNewReservation(rm.id);
                            } else if (isDirty) {
                              void handleRoomQuickUpdate(rm.id, { housekeepingStatus: 'clean' });
                            }
                          }}
                          className={`rounded-xl border p-2 text-left transition ${tileCls}`}
                          title={`${rm.spaceIdentifier} · ${rm.roomCategory} · ${formatPaise(rm.baseNightlyRatePaise)}/nt`}
                        >
                          <div className="font-mono text-xs font-bold truncate">
                            {rm.spaceIdentifier}
                          </div>
                          <div className="text-[10px] opacity-80 truncate">
                            {isOccupied ? rm.activeGuestName || 'Occupied' : isMaint ? 'OOO/Maint' : isDirty ? 'Dirty' : 'Vacant'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredGridRooms.map((rm) => {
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
          )}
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
                  {(g.idProofMasked || g.idProofNumber) && (
                    <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                      <span className="font-mono">
                        {g.idProofType || 'ID'}: {g.idProofMasked || g.idProofNumber}
                      </span>
                      {canManageLodge && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setRevealTarget({ id: g.id, name: g.name })}
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reveal</span>
                        </Button>
                      )}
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
          {floorOptions.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setResFloorFilter('')}
                className={`rounded-full px-2.5 py-1 text-[11px] border ${
                  !resFloorFilter
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                All floors
              </button>
              {floorOptions.map((fl) => (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => setResFloorFilter(fl.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] border ${
                    resFloorFilter === fl.id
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
            <Field label="Room" required>
              <SearchablePicker
                value={resRoomId}
                onChange={(id) => {
                  setResRoomId(id);
                  const found = rooms.find((r) => r.id === id);
                  if (found) setResRateRupees((found.baseNightlyRatePaise / 100).toFixed(2));
                }}
                placeholder="Search room #, floor, category..."
                ariaLabel="Select lodge room"
                options={rooms
                  .filter(
                    (r) => !resFloorFilter || (r.floorId || 'unassigned') === resFloorFilter,
                  )
                  .map((r) => ({
                    value: r.id,
                    label: `${r.spaceIdentifier} (${r.roomCategory})`,
                    sublabel: [r.floorName, `${formatPaise(r.baseNightlyRatePaise)}/nt`, `Max ${r.maxOccupancy}`]
                      .filter(Boolean)
                      .join(' · '),
                    badge:
                      r.operationalStatus === 'occupied'
                        ? 'Occupied'
                        : r.housekeepingStatus,
                    searchText: `${r.buildingName ?? ''} ${r.floorName ?? ''} ${r.spaceDisplayName}`,
                  }))}
              />
            </Field>
            <Field label="Guest" required>
              <SearchablePicker
                value={resGuestId}
                onChange={setResGuestId}
                placeholder="Search guest by name, phone, last 4 ID..."
                ariaLabel="Select primary guest"
                onCreateNew={() => {
                  setQuickGuestTarget('primary');
                  setQuickGuestOpen(true);
                }}
                createNewLabel="New guest"
                options={guests.map((g) => ({
                  value: g.id,
                  label: g.name,
                  sublabel: [g.phone, g.idProofMasked || g.idProofNumber]
                    .filter(Boolean)
                    .join(' · '),
                  badge: g.hasIdProof ? g.idProofType || 'ID' : 'No ID',
                  searchText: g.idProofLast4 ?? '',
                }))}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200 cursor-pointer">
            <input
              type="checkbox"
              checked={resCheckInNow}
              onChange={(e) => setResCheckInNow(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
            />
            <span>Walk-in: check in immediately on save</span>
          </label>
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
          <Field
            label="Additional co-guests (optional)"
            hint="Register everyone staying in this room so each guest's ID documents can be stored for police compliance."
          >
            <div className="space-y-2">
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setQuickGuestTarget('co_guest');
                    setQuickGuestOpen(true);
                  }}
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add new co-guest</span>
                </Button>
              </div>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-2 space-y-1">
                {guests
                  .filter((g) => g.id !== resGuestId)
                  .map((g) => {
                    const checked = resAdditionalGuestIds.includes(g.id);
                    const hasId = Boolean(g.hasIdProof || (g.idProofType && (g.idProofMasked || g.idProofNumber)));
                    return (
                      <label
                        key={g.id}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-zinc-900 cursor-pointer text-xs"
                      >
                        <span className="flex items-center gap-2 text-zinc-200">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setResAdditionalGuestIds((prev) => [...prev, g.id]);
                              } else {
                                setResAdditionalGuestIds((prev) =>
                                  prev.filter((id) => id !== g.id),
                                );
                              }
                            }}
                            className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                          />
                          <span>{g.name}</span>
                          {g.phone && <span className="text-zinc-500">{g.phone}</span>}
                        </span>
                        <Badge variant={hasId ? 'success' : 'warning'}>
                          {hasId ? `${g.idProofType || 'ID'}` : 'No ID yet'}
                        </Badge>
                      </label>
                    );
                  })}
              </div>
            </div>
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

            {/* Header quick actions */}
            {(folioRes.status === 'confirmed' || folioRes.status === 'checked_in') && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openEditReservation(folioRes)}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit reservation</span>
                </Button>
                {folioRes.status === 'checked_in' && canManageLodge && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRevertTarget(folioRes);
                      setRevertReason('');
                    }}
                  >
                    <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                    <span>Revert check-in</span>
                  </Button>
                )}
              </div>
            )}

            {/* Registered Guests & IDs */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Registered guests ({(folioRes.guests ?? []).length})</span>
                </h3>
                {(folioRes.missingGuestIdCount ?? 0) > 0 && (
                  <Badge variant="warning">
                    <AlertTriangle className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                    {folioRes.missingGuestIdCount} missing ID
                  </Badge>
                )}
              </div>
              {(folioRes.guests ?? []).map((rg) => {
                const hasIdDetails = Boolean(rg.idProofType?.trim() && rg.idProofNumber?.trim());
                const docCount = rg.documentCount ?? 0;
                const missingCompliance = !hasIdDetails && docCount === 0;
                return (
                  <div
                    key={rg.id}
                    className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-zinc-100 font-medium">
                        <span>{rg.guestName}</span>
                        <Badge variant={rg.isPrimary ? 'accent' : 'neutral'}>
                          {rg.isPrimary ? 'Primary' : rg.guestRole === 'child' ? 'Child' : 'Co-guest'}
                        </Badge>
                        {missingCompliance ? (
                          <Badge variant="warning">ID missing</Badge>
                        ) : (
                          <Badge variant="success">
                            {hasIdDetails ? `${rg.idProofType}` : `${docCount} doc${docCount === 1 ? '' : 's'}`}
                          </Badge>
                        )}
                      </div>
                      <div className="text-zinc-500">
                        {rg.guestPhone || 'No phone'}
                        {hasIdDetails ? ` · ${rg.idProofType}: ${rg.idProofNumber}` : ''}
                        {docCount > 0 ? ` · ${docCount} vaulted doc${docCount === 1 ? '' : 's'}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setDocsGuestTarget({
                            id: rg.guestId,
                            name: rg.guestName,
                          })
                        }
                      >
                        <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span>IDs</span>
                      </Button>
                      {!rg.isPrimary &&
                        (folioRes.status === 'confirmed' || folioRes.status === 'checked_in') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isUpdatingCoGuest}
                            onClick={() => {
                              setRemoveGuestTarget({
                                guestId: rg.guestId,
                                guestName: rg.guestName,
                              });
                              setRemoveGuestReason('');
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                          </Button>
                        )}
                    </div>
                  </div>
                );
              })}

              {(folioRes.status === 'confirmed' || folioRes.status === 'checked_in') && (
                <form onSubmit={handleAddCoGuest} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                  <Select
                    value={coGuestId}
                    onChange={(e) => setCoGuestId(e.target.value)}
                    className="sm:col-span-2"
                  >
                    <option value="">Select guest to register...</option>
                    {guests
                      .filter(
                        (g) => !(folioRes.guests ?? []).some((rg) => rg.guestId === g.id),
                      )
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} {g.phone ? `(${g.phone})` : ''}
                        </option>
                      ))}
                  </Select>
                  <Select
                    value={coGuestRole}
                    onChange={(e) => setCoGuestRole(e.target.value as 'co_guest' | 'child')}
                  >
                    <option value="co_guest">Co-guest (Adult)</option>
                    <option value="child">Child</option>
                  </Select>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={!coGuestId}
                    loading={isUpdatingCoGuest}
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add guest</span>
                  </Button>
                </form>
              )}
            </div>

            {/* Charges */}
            {(() => {
              const allCharges = folioRes.charges ?? [];
              const postedCharges = allCharges.filter((c) => c.status !== 'void');
              const voidedCharges = allCharges.filter((c) => c.status === 'void');
              const hasPostedTariff = postedCharges.some(
                (c) => c.chargeType === 'room_tariff',
              );
              const latestVoidedTariff = voidedCharges.find(
                (c) => c.chargeType === 'room_tariff',
              );
              const canRepostTariff =
                (folioRes.status === 'confirmed' ||
                  folioRes.status === 'checked_in') &&
                folioRes.nightlyRatePaise > 0 &&
                !hasPostedTariff;

              const prefillRepost = (c: (typeof allCharges)[number]) => {
                setChgType(c.chargeType);
                setChgDesc(
                  c.description.startsWith('Repost:')
                    ? c.description
                    : `Repost: ${c.description}`,
                );
                setChgQty(String(Math.max(1, c.quantity)));
                setChgAmountRupees((c.unitAmountPaise / 100).toFixed(2));
                setChgReplacesId(c.id);
              };

              const prefillRoomTariff = () => {
                setChgType('room_tariff');
                setChgDesc(
                  `Room tariff (${folioRes.nights} night${folioRes.nights === 1 ? '' : 's'}) — ${folioRes.reservationNumber}`,
                );
                setChgQty(String(Math.max(1, folioRes.nights)));
                setChgAmountRupees((folioRes.nightlyRatePaise / 100).toFixed(2));
                setChgReplacesId(latestVoidedTariff?.id ?? null);
              };

              return (
                <div className="space-y-2 pt-2 border-t border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Folio charges ({postedCharges.length})
                    </h3>
                    {canRepostTariff && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={prefillRoomTariff}
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Re-post room tariff</span>
                      </Button>
                    )}
                  </div>

                  {postedCharges.length === 0 ? (
                    <p className="text-zinc-500">No active charges on this folio.</p>
                  ) : (
                    postedCharges.map((c) => {
                      const taxSummary = formatChargeTaxSummary(c);
                      return (
                        <div
                          key={c.id}
                          className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="text-zinc-100">
                              {c.description} ({c.quantity} × {formatPaise(c.unitAmountPaise)})
                              {c.replacesChargeId && (
                                <Badge variant="warning" className="ml-2">
                                  Amended
                                </Badge>
                              )}
                            </div>
                            <div className="text-zinc-500 font-mono text-[11px]">
                              {c.chargeDate} · {c.chargeType} · {c.status}
                            </div>
                            {taxSummary && (
                              <div className="text-zinc-400 text-[11px] tabular-nums">
                                {taxSummary}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-semibold tabular-nums text-zinc-100">
                              {formatPaise(c.totalPaise)}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleVoidCharge(c.id)}
                            >
                              Void
                            </Button>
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
                                <div className="line-through text-zinc-500">
                                  {c.description} ({c.quantity} × {formatPaise(c.unitAmountPaise)})
                                </div>
                                <div className="text-zinc-500 font-mono text-[11px]">
                                  {c.chargeDate} · {c.chargeType} · void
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
                                <span className="font-semibold tabular-nums line-through text-zinc-500">
                                  {formatPaise(c.totalPaise)}
                                </span>
                                {folioRes.status !== 'cancelled' &&
                                  folioRes.status !== 'no_show' && (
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

                  <form onSubmit={handleAddCharge} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                    <Select
                      value={chgType}
                      onChange={(e) => setChgType(e.target.value as LodgeChargeType)}
                    >
                      <option value="room_tariff">Room tariff</option>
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
                      {chgReplacesId ? 'Post replacement' : 'Add charge'}
                    </Button>
                  </form>
                </div>
              );
            })()}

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

            {/* Activity & Audit Trail */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <History className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                <span>Activity &amp; audit trail</span>
              </h3>
              {(folioRes.auditLogs ?? []).length === 0 ? (
                <p className="text-zinc-500">No audit entries recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {(folioRes.auditLogs ?? []).map((entry) => {
                    const meta = AUDIT_ACTION_META[entry.action] ?? {
                      label: entry.action,
                      variant: 'neutral' as BadgeVariant,
                    };
                    const tariffAdj = entry.changes?.tariffAdjustment as
                      | { oldTariffTotalPaise?: number; newTariffTotalPaise?: number; deltaPaise?: number }
                      | undefined;
                    const fieldDiffs = formatHospitalityAuditDiffs(entry.changes, {
                      room: (rid) =>
                        rooms.find((r) => r.id === rid)?.spaceIdentifier ?? rid,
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
                        {tariffAdj && (
                          <div className="text-amber-300/90 tabular-nums text-[11px]">
                            Tariff voided &amp; reposted:{' '}
                            {formatPaise(tariffAdj.oldTariffTotalPaise ?? 0)} →{' '}
                            {formatPaise(tariffAdj.newTariffTotalPaise ?? 0)} (delta{' '}
                            {formatPaise(tariffAdj.deltaPaise ?? 0)})
                          </div>
                        )}
                        {entry.action === 'check_in_reverted' &&
                          typeof entry.changes?.previousCheckedInAt === 'string' && (
                            <div className="text-zinc-500 text-[11px]">
                              Original check-in:{' '}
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

      {/* Edit Reservation Modal */}
      <Modal
        open={Boolean(editResTarget)}
        onClose={() => setEditResTarget(null)}
        title={`Edit reservation · ${editResTarget?.reservationNumber || ''}`}
        description={
          canManageLodge
            ? 'Changes to dates, rate, or tax automatically void the previous room tariff and repost an amended charge with full audit history.'
            : 'Front-desk staff can update guest counts and notes. Managers/owners are required to edit room, dates, rate, or GST.'
        }
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditResTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="edit-lodge-res" variant="primary" loading={isUpdatingRes}>
              Save changes
            </Button>
          </>
        }
      >
        <form id="edit-lodge-res" onSubmit={handleUpdateReservation} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Room">
              <Select
                value={editRoomId}
                onChange={(e) => setEditRoomId(e.target.value)}
                disabled={!canManageLodge}
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.spaceIdentifier} ({r.roomCategory}) — {formatPaise(r.baseNightlyRatePaise)}/nt
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nightly rate (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editRateRupees}
                onChange={(e) => setEditRateRupees(e.target.value)}
                disabled={!canManageLodge}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Check-in">
              <DateInput
                value={editCheckIn}
                onChange={(e) => setEditCheckIn(e.target.value)}
                disabled={!canManageLodge}
              />
            </Field>
            <Field label="Check-out">
              <DateInput
                value={editCheckOut}
                onChange={(e) => setEditCheckOut(e.target.value)}
                disabled={!canManageLodge}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Adults">
              <Input
                type="number"
                min="1"
                value={editAdults}
                onChange={(e) => setEditAdults(e.target.value)}
              />
            </Field>
            <Field label="Children">
              <Input
                type="number"
                min="0"
                value={editChildren}
                onChange={(e) => setEditChildren(e.target.value)}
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
                disabled={!canManageLodge}
              />
            </Field>
            <Field label="SAC Code">
              <Input
                value={editSacCode}
                onChange={(e) => setEditSacCode(e.target.value.toUpperCase())}
                maxLength={16}
                disabled={!canManageLodge}
              />
            </Field>
            <label className="flex items-center gap-2 text-xs text-zinc-300 pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editTaxInclusive}
                onChange={(e) => setEditTaxInclusive(e.target.checked)}
                disabled={!canManageLodge}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>Rate includes tax</span>
            </label>
          </div>
          <Field label="Notes">
            <Textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
          </Field>
          {canManageLodge && (
            <Field
              label="Reason for amendment"
              hint="Required (min 5 characters) whenever room, dates, nightly rate, or GST changes. Logged permanently in the audit trail."
            >
              <Textarea
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g. Entered wrong nightly rate during booking"
              />
            </Field>
          )}
        </form>
      </Modal>

      {/* Revert Check-In Modal */}
      <Modal
        open={Boolean(revertTarget)}
        onClose={() => setRevertTarget(null)}
        title={`Revert check-in · ${revertTarget?.reservationNumber || ''}`}
        description="Returns this reservation to Confirmed and releases the room back to Available without marking it dirty. Any tariff created during check-in is voided (never deleted) and preserved in the audit trail."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevertTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="revert-lodge-checkin"
              variant="danger"
              loading={isRevertingCheckIn}
            >
              Confirm revert check-in
            </Button>
          </>
        }
      >
        <form id="revert-lodge-checkin" onSubmit={handleRevertCheckIn} className="space-y-4">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            Blocked if any extra/POS charges or payments were recorded after check-in — void or
            reverse those first so no money movement can be hidden.
          </div>
          <Field label="Reason for reverting check-in" required>
            <Textarea
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
              placeholder="e.g. Clicked check-in on wrong room; guest has not arrived"
              required
              minLength={5}
            />
          </Field>
        </form>
      </Modal>

      {/* Remove Co-Guest Modal */}
      <Modal
        open={Boolean(removeGuestTarget)}
        onClose={() => setRemoveGuestTarget(null)}
        title={`Remove guest · ${removeGuestTarget?.guestName || ''}`}
        description="The guest profile and ID documents remain safely stored in Guests. The removal and reason are recorded in the reservation audit trail."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoveGuestTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="remove-lodge-guest"
              variant="danger"
              loading={isUpdatingCoGuest}
            >
              Remove guest
            </Button>
          </>
        }
      >
        <form id="remove-lodge-guest" onSubmit={handleRemoveCoGuest} className="space-y-4">
          <Field
            label="Reason (optional)"
            hint="Shared with the activity and audit trail for this reservation."
          >
            <Textarea
              value={removeGuestReason}
              onChange={(e) => setRemoveGuestReason(e.target.value)}
              placeholder="e.g. Guest cancelled before check-in"
            />
          </Field>
        </form>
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

      <QuickGuestModal
        open={quickGuestOpen}
        onClose={() => setQuickGuestOpen(false)}
        mode="lodge"
        existingRecords={guests}
        onCreated={(record) => {
          const guest = record as LodgeGuest;
          setGuests((prev) => [guest, ...prev.filter((g) => g.id !== guest.id)]);
          if (quickGuestTarget === 'primary') {
            setResGuestId(guest.id);
          } else {
            setResAdditionalGuestIds((prev) =>
              prev.includes(guest.id) ? prev : [...prev, guest.id],
            );
          }
        }}
      />

      <RevealIdModal
        open={Boolean(revealTarget)}
        onClose={() => setRevealTarget(null)}
        subjectName={revealTarget?.name ?? ''}
        onReveal={(reason) => revealLodgeGuestId(revealTarget!.id, reason)}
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
