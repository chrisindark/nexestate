'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type {
  Business,
  DormGenderPolicy,
  DormHousekeepingStatus,
  DormOperationalStatus,
  DormRoom,
  Space,
} from '@nexestate/types';
import { configureDormRoom, updateDormRoom } from '@nexestate/api-client';
import {
  Button,
  Field,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
} from '@nexestate/ui';

export interface DormRoomModalProps {
  open: boolean;
  editingRoom: DormRoom | null;
  unconfiguredSpaces: Space[];
  businesses: Business[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function DormRoomModal({
  open,
  editingRoom,
  unconfiguredSpaces,
  businesses,
  onClose,
  onSaved,
}: DormRoomModalProps) {
  const toast = useToast();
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

  useEffect(() => {
    if (!open) return;
    if (editingRoom) {
      setRoomMode(editingRoom.spaceId ? 'space' : 'standalone');
      setRoomSpaceId(editingRoom.spaceId || unconfiguredSpaces[0]?.id || '');
      setRoomNumber(editingRoom.roomNumber || '');
      setRoomName(editingRoom.roomName || '');
      setRoomBusinessId(editingRoom.businessId || '');
      setRoomGender(editingRoom.genderPolicy);
      setRoomOpStatus(editingRoom.operationalStatus);
      setRoomHkStatus(editingRoom.housekeepingStatus);
      setRoomNotes(editingRoom.notes || '');
      return;
    }
    const hasSpaces = unconfiguredSpaces.length > 0;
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
    // Reset the form only when the modal opens or the edited room changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingRoom]);

  const roomSpaceOptions = useMemo(() => {
    const list = [...unconfiguredSpaces];
    if (editingRoom?.spaceId && !list.some((sp) => sp.id === editingRoom.spaceId)) {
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
      title={editingRoom ? 'Edit dormitory room' : 'Configure dormitory room'}
      description={
        editingRoom
          ? 'Update room details, reassign or unlink its physical space, or change the owning business.'
          : 'Create a dormitory room linked to an accommodation space, or as a standalone room.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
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
  );
}
