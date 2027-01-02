'use client';

import React, { useEffect, useState } from 'react';
import type {
  DormBed,
  DormBedType,
  DormGenderPolicy,
  DormRoom,
} from '@nexestate/types';
import {
  configureDormBed,
  rupeesToPaiseExact,
  updateDormBed,
} from '@nexestate/api-client';
import {
  Button,
  Field,
  Input,
  Modal,
  Select,
  useToast,
} from '@nexestate/ui';

export interface DormBedModalProps {
  open: boolean;
  editingBed: DormBed | null;
  initialRoomId?: string;
  rooms: DormRoom[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function DormBedModal({
  open,
  editingBed,
  initialRoomId,
  rooms,
  onClose,
  onSaved,
}: DormBedModalProps) {
  const toast = useToast();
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

  useEffect(() => {
    if (!open) return;
    if (editingBed) {
      setBedRoomId(editingBed.dormRoomId);
      setBedIdentifier(editingBed.bedIdentifier || '');
      setBedName(editingBed.bedName || '');
      setBedType(editingBed.bedType);
      setBedGender(editingBed.genderPolicy);
      setBedMonthlyRupees((editingBed.monthlyFeePaise / 100).toFixed(2));
      setBedWeeklyRupees((editingBed.weeklyFeePaise / 100).toFixed(2));
      setBedDailyRupees((editingBed.dailyFeePaise / 100).toFixed(2));
      setBedDepositRupees((editingBed.securityDepositPaise / 100).toFixed(2));
      return;
    }
    const targetRoomId = initialRoomId && rooms.some((r) => r.id === initialRoomId)
      ? initialRoomId
      : rooms[0]?.id || '';
    const targetRoom = rooms.find((r) => r.id === targetRoomId);
    setBedRoomId(targetRoomId);
    setBedIdentifier('');
    setBedName('');
    setBedType('single');
    setBedGender(targetRoom?.genderPolicy || 'mixed');
    setBedMonthlyRupees('5000');
    setBedWeeklyRupees('0');
    setBedDailyRupees('0');
    setBedDepositRupees('5000');
    // Reset the form only when the modal opens or the edited bed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingBed]);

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
      onClose();
      await onSaved();
    } catch (err: unknown) {
      toast.error(
        editingBed ? 'Failed to update bed' : 'Failed to add bed',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsSavingBed(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingBed ? 'Edit dormitory bed' : 'Configure dormitory bed'}
      description="Beds belong to a dormitory room. Fees and bunk type apply per bed."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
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
  );
}
