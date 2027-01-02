'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  LayoutGrid,
  List,
  Pencil,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  Business,
  LodgeHousekeepingStatus,
  LodgeOperationalStatus,
  LodgeRoom,
  LodgeRoomCategory,
  Space,
} from '@nexestate/types';
import {
  configureLodgeRoom,
  formatPaise,
  rupeesToPaiseExact,
  updateLodgeRoom,
} from '@nexestate/api-client';
import {
  Badge,
  Button,
  Card,
  DateInput,
  Field,
  Input,
  Modal,
  Select,
  useToast,
} from '@nexestate/ui';
import {
  HK_META,
  buildFloorOptions,
  filterRooms,
  groupRoomsByFloor,
} from './utils';

export type RoomsViewMode = 'list' | 'grid';

export interface RoomQuickUpdatePatch {
  housekeepingStatus?: LodgeHousekeepingStatus;
  operationalStatus?: LodgeOperationalStatus;
}

export interface RoomsTabProps {
  rooms: LodgeRoom[];
  availCheckIn: string;
  availCheckOut: string;
  onAvailCheckInChange: (value: string) => void;
  onAvailCheckOutChange: (value: string) => void;
  onCheckAvailability: () => void;
  availableRoomIds: Set<string> | null;
  onClearAvailability: () => void;
  roomFloorFilter: string;
  onRoomFloorFilterChange: (value: string) => void;
  roomSearch: string;
  onRoomSearchChange: (value: string) => void;
  roomsViewMode: RoomsViewMode;
  onRoomsViewModeChange: (value: RoomsViewMode) => void;
  onNewReservation: (roomId?: string) => void;
  onQuickUpdate: (roomId: string, patch: RoomQuickUpdatePatch) => void;
  onEditRoom: (room: LodgeRoom) => void;
  onDeleteRoom: (room: LodgeRoom) => void;
}

export function RoomsTab({
  rooms,
  availCheckIn,
  availCheckOut,
  onAvailCheckInChange,
  onAvailCheckOutChange,
  onCheckAvailability,
  availableRoomIds,
  onClearAvailability,
  roomFloorFilter,
  onRoomFloorFilterChange,
  roomSearch,
  onRoomSearchChange,
  roomsViewMode,
  onRoomsViewModeChange,
  onNewReservation,
  onQuickUpdate,
  onEditRoom,
  onDeleteRoom,
}: RoomsTabProps) {
  const floorOptions = useMemo(() => buildFloorOptions(rooms), [rooms]);

  const visibleRooms = useMemo(() => {
    if (!availableRoomIds) return rooms;
    return rooms.filter((r) => availableRoomIds.has(r.id));
  }, [rooms, availableRoomIds]);

  const filteredRooms = useMemo(
    () => filterRooms(visibleRooms, roomSearch, roomFloorFilter),
    [visibleRooms, roomSearch, roomFloorFilter],
  );

  const groupedRoomsByFloor = useMemo(
    () => groupRoomsByFloor(filteredRooms),
    [filteredRooms],
  );

  return (
    <div className="space-y-4">
      <Card padding="sm" className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Check-in">
            <DateInput
              value={availCheckIn}
              onChange={(e) => onAvailCheckInChange(e.target.value)}
              className="w-36"
            />
          </Field>
          <Field label="Check-out">
            <DateInput
              value={availCheckOut}
              onChange={(e) => onAvailCheckOutChange(e.target.value)}
              className="w-36"
            />
          </Field>
          <Field label="Floor">
            <Select
              value={roomFloorFilter}
              onChange={(e) => onRoomFloorFilterChange(e.target.value)}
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
              onChange={(e) => onRoomSearchChange(e.target.value)}
              placeholder="Room #, category..."
              className="w-40"
            />
          </Field>
          <Button variant="secondary" size="sm" onClick={onCheckAvailability}>
            Check availability
          </Button>
          {availableRoomIds && (
            <Button variant="ghost" size="sm" onClick={onClearAvailability}>
              Show all
            </Button>
          )}
        </div>
        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
          <button
            type="button"
            onClick={() => onRoomsViewModeChange('list')}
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
            onClick={() => onRoomsViewModeChange('grid')}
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
                          onNewReservation(rm.id);
                        } else if (isDirty) {
                          void onQuickUpdate(rm.id, { housekeepingStatus: 'clean' });
                        }
                      }}
                      className={`rounded-xl border p-2 text-left transition ${tileCls}`}
                      title={`${rm.spaceIdentifier} · ${rm.roomCategory} · ${formatPaise(rm.baseNightlyRatePaise)}/nt`}
                    >
                      <div className="font-mono text-xs font-bold truncate">
                        {rm.spaceIdentifier}
                      </div>
                      <div className="text-[10px] opacity-80 truncate">
                        {isOccupied
                          ? rm.activeGuestName || 'Occupied'
                          : isMaint
                            ? 'OOO/Maint'
                            : isDirty
                              ? 'Dirty'
                              : 'Vacant'}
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
          {filteredRooms.map((rm) => {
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
                      onClick={() => onQuickUpdate(rm.id, { housekeepingStatus: 'clean' })}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Mark clean</span>
                    </Button>
                  )}
                  {rm.housekeepingStatus === 'clean' && rm.operationalStatus !== 'occupied' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onQuickUpdate(rm.id, { housekeepingStatus: 'dirty' })}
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
                        onQuickUpdate(rm.id, {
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
                  <Button variant="secondary" size="sm" onClick={() => onEditRoom(rm)}>
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => onDeleteRoom(rm)}>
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
  );
}

export interface RoomModalProps {
  open: boolean;
  editingRoom: LodgeRoom | null;
  unconfiguredSpaces: Space[];
  businesses: Business[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function RoomModal({
  open,
  editingRoom,
  unconfiguredSpaces,
  businesses,
  onClose,
  onSaved,
}: RoomModalProps) {
  const toast = useToast();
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

  useEffect(() => {
    if (!open) return;
    if (editingRoom) {
      setRmMode(editingRoom.spaceId ? 'space' : 'standalone');
      setRmSpaceId(editingRoom.spaceId || unconfiguredSpaces[0]?.id || '');
      setRmNumber(editingRoom.roomNumber || '');
      setRmName(editingRoom.roomName || '');
      setRmBusinessId(editingRoom.businessId || '');
      setRmCategory(editingRoom.roomCategory);
      setRmBedCount(String(editingRoom.bedCount));
      setRmMaxOcc(String(editingRoom.maxOccupancy));
      setRmRateRupees((editingRoom.baseNightlyRatePaise / 100).toFixed(2));
      setRmAmenities(editingRoom.amenities || '');
      return;
    }
    const hasSpaces = unconfiguredSpaces.length > 0;
    setRmMode(hasSpaces ? 'space' : 'standalone');
    setRmSpaceId(hasSpaces ? unconfiguredSpaces[0].id : '');
    setRmNumber('');
    setRmName('');
    setRmBusinessId(
      businesses.find((b) => b.businessType === 'lodge')?.id || businesses[0]?.id || '',
    );
    setRmCategory('standard');
    setRmBedCount('1');
    setRmMaxOcc('2');
    setRmRateRupees('1500');
    setRmAmenities('');
    // Reset the form only when the modal opens or the edited room changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingRoom]);

  const spaceOptions = useMemo(() => {
    const list = [...unconfiguredSpaces];
    if (editingRoom?.spaceId && !list.some((sp) => sp.id === editingRoom.spaceId)) {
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
      onClose();
      await onSaved();
    } catch (err: unknown) {
      toast.error(
        editingRoom ? 'Failed to update room' : 'Failed to add room',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsSavingRoom(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingRoom ? 'Edit lodge room' : 'Configure lodge room'}
      description={
        editingRoom
          ? 'Update room details, reassign or unlink its physical space, or change the owning lodge business.'
          : 'Attach nightly rate, category, and occupancy rules to an accommodation space.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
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

        {rmMode === 'space' && spaceOptions.length > 0 ? (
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
  );
}
