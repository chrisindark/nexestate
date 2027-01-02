'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  BedDouble,
  CalendarCheck,
  IndianRupee,
  Plus,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import type {
  Business,
  FinanceAccount,
  LodgeGuest,
  LodgeReservation,
  LodgeReservationStatus,
  LodgeRoom,
  LodgeSummary,
  Space,
} from '@nexestate/types';
import {
  HospitalityOfflineSyncPill,
  QuickGuestModal,
  enqueueLodgeReservation,
  isLikelyNetworkError,
  readHospitalityCache,
  saveHospitalitySyncMeta,
  writeHospitalityCache,
} from '@nexestate/pos-ui';
import {
  cancelLodgeReservation,
  checkInLodgeReservation,
  checkOutLodgeReservation,
  createLodgeGuest,
  deleteLodgeRoom,
  createLodgeReservation,
  fetchAvailableLodgeRooms,
  fetchBusinesses,
  fetchFinanceAccounts,
  fetchLodgeGuests,
  fetchLodgeReservations,
  fetchLodgeRooms,
  fetchLodgeSummary,
  fetchUnconfiguredLodgeSpaces,
  formatPaise,
  markNoShowLodgeReservation,
  rupeesToPaiseExact,
  updateLodgeReservation,
  updateLodgeRoom,
} from '@nexestate/api-client';
import { hasModuleAccess, useAuth } from '@nexestate/auth';
import {
  LODGE_TABS,
  addDaysYmdClient,
  buildFloorOptions,
  parseGstPercentToBps,
  todayKolkataInput,
  useTabParam,
  type LodgeTab,
  type ResViewFilter,
} from './utils';
import { CheckoutSettlementModal, FolioModal } from './FolioModal';
import { GuestIdVaultModal, GuestsTab } from './GuestsTab';
import { ReservationFilters } from './ReservationFilters';
import { ReservationList } from './ReservationList';
import { ExtendStayModal, RevertCheckInModal } from './ReservationActionModals';
import { RoomModal, RoomsTab, type RoomQuickUpdatePatch } from './RoomsTab';
import {
  Badge,
  ConfirmProvider,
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
  ToastProvider,
  useConfirm,
  useToast,
} from '@nexestate/ui';

export function LodgePageContent() {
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
  const [roomModal, setRoomModal] = useState<{ editingRoom: LodgeRoom | null } | null>(null);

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

  // Folio / Stay Detail Modal
  const [folioId, setFolioId] = useState<string | null>(null);
  const [folioRefreshToken, setFolioRefreshToken] = useState(0);

  // Extend Stay Modal
  const [extendTarget, setExtendTarget] = useState<LodgeReservation | null>(null);

  // Checkout Settlement Modal
  const [checkoutTarget, setCheckoutTarget] = useState<LodgeReservation | null>(null);

  // Guest ID vault modal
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
    setRoomModal({ editingRoom: null });
  }, []);

  const openEditRoomModal = useCallback((room: LodgeRoom) => {
    setRoomModal({ editingRoom: room });
  }, []);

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

  const floorOptions = useMemo(() => buildFloorOptions(rooms), [rooms]);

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

  const handleCheckAvailability = async () => {
    try {
      const avail = await fetchAvailableLodgeRooms(availCheckIn, availCheckOut);
      setAvailableRoomIds(new Set(avail.map((r) => r.id)));
      toast.success('Availability checked', `${avail.length} room(s) open for selected dates.`);
    } catch (err: unknown) {
      toast.error('Check failed', err instanceof Error ? err.message : 'Invalid dates.');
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
      gstRateBps: parseGstPercentToBps(resGstPercent),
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
    const nextGstBps = parseGstPercentToBps(editGstPercent);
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
      setFolioRefreshToken((n) => n + 1);
      setEditResTarget(null);
      await loadData();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to update reservation.');
    } finally {
      setIsUpdatingRes(false);
    }
  };

  const syncUpdatedReservation = () => {
    setFolioRefreshToken((n) => n + 1);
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
      setFolioRefreshToken((n) => n + 1);
      await loadData();
    } catch (err: unknown) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unable to update stay.');
    }
  };

  const handleRoomQuickUpdate = async (roomId: string, patch: RoomQuickUpdatePatch) => {
    try {
      await updateLodgeRoom(roomId, patch);
      toast.success('Room status updated');
      await loadData();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to update room.');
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
            <ReservationFilters
              viewFilter={viewFilter}
              onViewFilterChange={setViewFilter}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
            />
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
          <ReservationList
            reservations={reservations}
            canManageLodge={canManageLodge}
            onOpenGuestIds={setDocsGuestTarget}
            onOpenFolio={setFolioId}
            onCheckIn={(res) => void handleTransition('check_in', res.id, res)}
            onEdit={openEditReservation}
            onExtend={setExtendTarget}
            onCancel={(res) => void handleTransition('cancel', res.id, res)}
            onRevertCheckIn={setRevertTarget}
            onCheckOut={setCheckoutTarget}
          />
        )
      ) : tab === 'rooms' ? (
        <RoomsTab
          rooms={rooms}
          availCheckIn={availCheckIn}
          availCheckOut={availCheckOut}
          onAvailCheckInChange={setAvailCheckIn}
          onAvailCheckOutChange={setAvailCheckOut}
          onCheckAvailability={handleCheckAvailability}
          availableRoomIds={availableRoomIds}
          onClearAvailability={() => setAvailableRoomIds(null)}
          roomFloorFilter={roomFloorFilter}
          onRoomFloorFilterChange={setRoomFloorFilter}
          roomSearch={roomSearch}
          onRoomSearchChange={setRoomSearch}
          roomsViewMode={roomsViewMode}
          onRoomsViewModeChange={setRoomsViewMode}
          onNewReservation={openNewReservation}
          onQuickUpdate={(roomId, patch) => void handleRoomQuickUpdate(roomId, patch)}
          onEditRoom={openEditRoomModal}
          onDeleteRoom={(room) => void handleDeleteRoom(room)}
        />
      ) : (
        <GuestsTab
          guests={guests}
          guestSearch={guestSearch}
          onGuestSearchChange={setGuestSearch}
          canManageLodge={canManageLodge}
          onAddGuest={() => setIsGuestOpen(true)}
          onOpenGuestIds={(guestId, name) => setDocsGuestTarget({ id: guestId, name })}
        />
      )}

      <RoomModal
        open={Boolean(roomModal)}
        editingRoom={roomModal?.editingRoom ?? null}
        unconfiguredSpaces={unconfiguredSpaces}
        businesses={businesses}
        onClose={() => setRoomModal(null)}
        onSaved={loadData}
      />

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


      <FolioModal
        reservationId={folioId}
        refreshToken={folioRefreshToken}
        rooms={rooms}
        guests={guests}
        financeAccounts={financeAccounts}
        canManageLodge={canManageLodge}
        onClose={() => setFolioId(null)}
        onDataChanged={loadData}
        onEditReservation={openEditReservation}
        onRevertCheckIn={(res) => setRevertTarget(res)}
        onOpenGuestIds={setDocsGuestTarget}
      />

      <GuestIdVaultModal
        target={docsGuestTarget}
        onClose={() => setDocsGuestTarget(null)}
      />

      <RevertCheckInModal
        reservation={revertTarget}
        onClose={() => setRevertTarget(null)}
        onUpdated={syncUpdatedReservation}
        onDataChanged={loadData}
      />

      <ExtendStayModal
        reservation={extendTarget}
        onClose={() => setExtendTarget(null)}
        onUpdated={syncUpdatedReservation}
        onDataChanged={loadData}
      />

      <CheckoutSettlementModal
        reservation={checkoutTarget}
        onClose={() => setCheckoutTarget(null)}
        onUpdated={syncUpdatedReservation}
        onDataChanged={loadData}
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

    </main>
  );
}

export function LodgePage() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <LodgePageShell />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function LodgePageShell() {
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

export default LodgePage;