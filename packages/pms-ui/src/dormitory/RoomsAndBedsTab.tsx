'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  DormBed,
  DormHousekeepingStatus,
  DormOperationalStatus,
  DormRoom,
} from '@nexestate/types';
import {
  deleteDormBed,
  deleteDormRoom,
  fetchAvailableDormBeds,
  formatPaise,
  updateDormBed,
} from '@nexestate/api-client';
import {
  Badge,
  Button,
  Card,
  DateInput,
  Field,
  Input,
  Select,
  useConfirm,
  useToast,
} from '@nexestate/ui';
import {
  bedRateSummary,
  buildBedFloorOptions,
  filterBeds,
  groupBedsByFloor,
} from './utils';
import { todayKolkataInput } from '../lodge/utils';

export interface RoomsAndBedsTabProps {
  rooms: DormRoom[];
  beds: DormBed[];
  onAddRoom: () => void;
  onEditRoom: (room: DormRoom) => void;
  onAddBed: (roomId?: string) => void;
  onEditBed: (bed: DormBed) => void;
  onNewAllocation: (bedId?: string) => void;
  onDataChanged: () => Promise<void> | void;
}

export function RoomsAndBedsTab({
  rooms,
  beds,
  onAddRoom,
  onEditRoom,
  onAddBed,
  onEditBed,
  onNewAllocation,
  onDataChanged,
}: RoomsAndBedsTabProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const [availStart, setAvailStart] = useState(todayKolkataInput);
  const [availEnd, setAvailEnd] = useState('');
  const [availableBedIds, setAvailableBedIds] = useState<Set<string> | null>(null);
  const [bedsViewMode, setBedsViewMode] = useState<'list' | 'grid'>('list');
  const [bedFloorFilter, setBedFloorFilter] = useState('');
  const [bedSearch, setBedSearch] = useState('');

  const bedFloorOptions = useMemo(() => buildBedFloorOptions(beds), [beds]);

  const visibleBeds = useMemo(() => {
    if (!availableBedIds) return beds;
    return beds.filter((b) => availableBedIds.has(b.id));
  }, [beds, availableBedIds]);

  const filteredBeds = useMemo(
    () => filterBeds(visibleBeds, bedFloorFilter, bedSearch),
    [visibleBeds, bedFloorFilter, bedSearch],
  );

  const groupedBedsByFloor = useMemo(
    () => groupBedsByFloor(filteredBeds),
    [filteredBeds],
  );

  const handleCheckAvailability = async () => {
    try {
      const avail = await fetchAvailableDormBeds(availStart, availEnd || undefined);
      setAvailableBedIds(new Set(avail.map((b) => b.id)));
      toast.success('Availability checked', `${avail.length} bed(s) available.`);
    } catch (err: unknown) {
      toast.error('Check failed', err instanceof Error ? err.message : 'Invalid dates.');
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
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Delete failed', err instanceof Error ? err.message : 'Unable to delete room.');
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
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Delete failed', err instanceof Error ? err.message : 'Unable to delete bed.');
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
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  return (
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
                          onNewAllocation(b.id);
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
              <Button variant="secondary" size="sm" onClick={onAddRoom}>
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
                        onClick={() => onAddBed(room.id)}
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add bed</span>
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onEditRoom(room)}>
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
                  <Button variant="secondary" size="sm" onClick={() => onEditBed(b)}>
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
  );
}
