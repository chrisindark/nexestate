'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Bed,
  IndianRupee,
  Pencil,
  Plus,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  Business,
  DormAllocation,
  DormAllocationStatus,
  DormBed,
  DormResident,
  DormRoom,
  DormitorySummary,
  FinanceAccount,
  Space,
} from '@nexestate/types';
import {
  EntityDocumentsModal,
  HospitalityOfflineSyncPill,
  isLikelyNetworkError,
  readHospitalityCache,
  saveHospitalitySyncMeta,
  writeHospitalityCache,
} from '@nexestate/pos-ui';
import {
  cancelDormAllocation,
  fetchBusinesses,
  fetchDormAllocations,
  fetchDormBeds,
  fetchDormResidents,
  fetchDormRooms,
  fetchDormitorySummary,
  fetchFinanceAccounts,
  fetchUnconfiguredDormRooms,
  formatPaise,
  moveInDormAllocation,
  moveOutDormAllocation,
} from '@nexestate/api-client';
import { hasModuleAccess, useAuth } from '@nexestate/auth';
import {
  Button,
  Card,
  ConfirmProvider,
  EmptyState,
  PageHeader,
  Skeleton,
  TabBar,
  ToastProvider,
  useConfirm,
  useToast,
} from '@nexestate/ui';
import { useTabParam } from '../lodge/utils';
import {
  AllocationFilters,
  AllocationList,
} from './AllocationList';
import {
  EditAllocationModal,
  NewAllocationModal,
  RevertMoveInModal,
  TransferBedModal,
} from './AllocationModals';
import { DormBedModal } from './BedModal';
import {
  ExtendAllocationModal,
  MoveOutSettlementModal,
} from './ExtensionMoveOutModals';
import { AllocationLedgerModal } from './LedgerModal';
import { NewResidentModal, ResidentsTab } from './ResidentsTab';
import { DormRoomModal } from './RoomModal';
import { RoomsAndBedsTab } from './RoomsAndBedsTab';
import { DORM_TABS, type DormTab } from './utils';

export function DormitoryPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const { profile } = useAuth();
  const canManageDorm = hasModuleAccess(profile, 'dormitory', 'manage');
  const canManageDormAllocation = useCallback(
    (allocation: DormAllocation | null | undefined) =>
      hasModuleAccess(
        profile,
        'dormitory',
        'manage',
        allocation
          ? { businessId: allocation.businessId, propertyId: allocation.propertyId }
          : undefined,
      ),
    [profile],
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

  // Configure Room Modal
  const [isRoomOpen, setIsRoomOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<DormRoom | null>(null);

  // Configure Bed Modal
  const [isBedOpen, setIsBedOpen] = useState(false);
  const [editingBed, setEditingBed] = useState<DormBed | null>(null);
  const [bedInitialRoomId, setBedInitialRoomId] = useState<string | undefined>(undefined);

  // New Resident Modal
  const [isResOpen, setIsResOpen] = useState(false);

  // New Allocation Modal
  const [isAllocOpen, setIsAllocOpen] = useState(false);
  const [allocPrefillBedId, setAllocPrefillBedId] = useState<string | undefined>(undefined);

  // Transfer / Edit / Revert / Extend / Move-out Modals
  const [transferTarget, setTransferTarget] = useState<DormAllocation | null>(null);
  const [editAllocTarget, setEditAllocTarget] = useState<DormAllocation | null>(null);
  const [revertTarget, setRevertTarget] = useState<DormAllocation | null>(null);
  const [extendTarget, setExtendTarget] = useState<DormAllocation | null>(null);
  const [moveOutTarget, setMoveOutTarget] = useState<DormAllocation | null>(null);

  // Ledger modal
  const [ledgerAllocationId, setLedgerAllocationId] = useState<string | null>(null);
  const [ledgerRefreshToken, setLedgerRefreshToken] = useState(0);

  // Resident ID documents modal
  const [docsResidentTarget, setDocsResidentTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [sumData, bedRows, roomRows, unconfRows, bizRows, resRows, allocRows, accRows] =
        await Promise.all([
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
          setError(
            'Offline mode: showing cached dormitory snapshot. New allocations will queue for sync.',
          );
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
    setEditingRoom(null);
    setIsRoomOpen(true);
  }, []);

  const openEditRoomModal = useCallback((room: DormRoom) => {
    setEditingRoom(room);
    setIsRoomOpen(true);
  }, []);

  const openAddBedModal = useCallback(
    (roomId?: string) => {
      if (rooms.length === 0) {
        openAddRoomModal();
        return;
      }
      setEditingBed(null);
      setBedInitialRoomId(roomId);
      setIsBedOpen(true);
    },
    [rooms, openAddRoomModal],
  );

  const openEditBedModal = useCallback((bed: DormBed) => {
    setEditingBed(bed);
    setBedInitialRoomId(bed.dormRoomId);
    setIsBedOpen(true);
  }, []);

  const openNewAllocation = useCallback((prefillBedId?: string) => {
    setAllocPrefillBedId(prefillBedId);
    setIsAllocOpen(true);
  }, []);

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
  }, [
    searchParams,
    isLoading,
    beds.length,
    residents.length,
    openAddBedModal,
    openNewAllocation,
    router,
  ]);

  const syncUpdatedAllocation = (updated: DormAllocation) => {
    if (ledgerAllocationId === updated.id) {
      setLedgerRefreshToken((n) => n + 1);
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
      syncUpdatedAllocation(updated);
      await loadData();
    } catch (err: unknown) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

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
          <AllocationFilters
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
          />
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
            title={
              rooms.length === 0
                ? 'No dormitory rooms configured yet'
                : 'No beds in your dormitory rooms yet'
            }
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
          <AllocationList
            allocations={allocations}
            canManageDormAllocation={canManageDormAllocation}
            onOpenIds={setDocsResidentTarget}
            onOpenLedger={setLedgerAllocationId}
            onExtend={setExtendTarget}
            onAction={handleAction}
            onEdit={setEditAllocTarget}
            onRevertMoveIn={setRevertTarget}
            onTransfer={setTransferTarget}
            onMoveOut={setMoveOutTarget}
          />
        )
      ) : tab === 'beds' ? (
        <RoomsAndBedsTab
          rooms={rooms}
          beds={beds}
          onAddRoom={openAddRoomModal}
          onEditRoom={openEditRoomModal}
          onAddBed={openAddBedModal}
          onEditBed={openEditBedModal}
          onNewAllocation={openNewAllocation}
          onDataChanged={loadData}
        />
      ) : (
        <ResidentsTab
          residents={residents}
          residentSearch={residentSearch}
          onResidentSearchChange={setResidentSearch}
          canManageDorm={canManageDorm}
          onAddResident={() => setIsResOpen(true)}
          onOpenDocs={setDocsResidentTarget}
        />
      )}

      <DormRoomModal
        open={isRoomOpen}
        editingRoom={editingRoom}
        unconfiguredSpaces={unconfiguredSpaces}
        businesses={businesses}
        onClose={() => {
          setIsRoomOpen(false);
          setEditingRoom(null);
        }}
        onSaved={async () => {
          setTab('beds');
          await loadData();
        }}
      />

      <DormBedModal
        open={isBedOpen}
        editingBed={editingBed}
        initialRoomId={bedInitialRoomId}
        rooms={rooms}
        onClose={() => {
          setIsBedOpen(false);
          setEditingBed(null);
          setBedInitialRoomId(undefined);
        }}
        onSaved={loadData}
      />

      <NewResidentModal
        open={isResOpen}
        onClose={() => setIsResOpen(false)}
        onSaved={loadData}
      />

      <NewAllocationModal
        open={isAllocOpen}
        prefillBedId={allocPrefillBedId}
        beds={beds}
        residents={residents}
        onClose={() => {
          setIsAllocOpen(false);
          setAllocPrefillBedId(undefined);
        }}
        onSaved={loadData}
        onResidentCreated={(resident) => {
          setResidents((prev) => [
            resident,
            ...prev.filter((r) => r.id !== resident.id),
          ]);
        }}
      />

      <EditAllocationModal
        allocation={editAllocTarget}
        beds={beds}
        canManage={canManageDormAllocation(editAllocTarget)}
        onClose={() => setEditAllocTarget(null)}
        onUpdated={syncUpdatedAllocation}
        onDataChanged={loadData}
      />

      <TransferBedModal
        allocation={transferTarget}
        beds={beds}
        onClose={() => setTransferTarget(null)}
        onDataChanged={loadData}
      />

      <RevertMoveInModal
        allocation={revertTarget}
        onClose={() => setRevertTarget(null)}
        onUpdated={syncUpdatedAllocation}
        onDataChanged={loadData}
      />

      <ExtendAllocationModal
        allocation={extendTarget}
        onClose={() => setExtendTarget(null)}
        onUpdated={syncUpdatedAllocation}
        onDataChanged={loadData}
      />

      <MoveOutSettlementModal
        allocation={moveOutTarget}
        onClose={() => setMoveOutTarget(null)}
        onUpdated={syncUpdatedAllocation}
        onDataChanged={loadData}
      />

      <AllocationLedgerModal
        allocationId={ledgerAllocationId}
        refreshToken={ledgerRefreshToken}
        beds={beds}
        financeAccounts={financeAccounts}
        canManageDormAllocation={canManageDormAllocation}
        onClose={() => setLedgerAllocationId(null)}
        onDataChanged={loadData}
        onOpenDocs={setDocsResidentTarget}
        onEditAllocation={setEditAllocTarget}
        onRevertMoveIn={(allocation) => setRevertTarget(allocation)}
      />

      <EntityDocumentsModal
        open={Boolean(docsResidentTarget)}
        title={`Resident ID · ${docsResidentTarget?.name ?? ''}`}
        entityType="dorm_resident_id"
        entityId={docsResidentTarget?.id ?? ''}
        defaultCategory="aadhaar_kyc"
        onClose={() => setDocsResidentTarget(null)}
      />
    </main>
  );
}

export function DormitoryPage() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <DormitoryPageShell />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function DormitoryPageShell() {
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

export default DormitoryPage;
