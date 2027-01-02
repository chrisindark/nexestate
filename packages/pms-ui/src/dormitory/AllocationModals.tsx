'use client';

import React, { useEffect, useState } from 'react';
import type {
  DormAllocation,
  DormBed,
  DormBillingCycle,
  DormResident,
} from '@nexestate/types';
import {
  createDormAllocation,
  formatPaise,
  revertMoveInDormAllocation,
  rupeesToPaiseExact,
  transferDormBed,
  updateDormAllocation,
} from '@nexestate/api-client';
import {
  enqueueDormAllocation,
  isLikelyNetworkError,
  QuickGuestModal,
} from '@nexestate/pos-ui';
import {
  Button,
  DateInput,
  Field,
  Input,
  Modal,
  SearchablePicker,
  Select,
  Textarea,
  useToast,
} from '@nexestate/ui';
import {
  addDaysYmdInput,
  bedRateSummary,
  buildBedFloorOptions,
  computeAllocationEstimate,
  defaultBedRateForCycle,
} from './utils';
import { todayKolkataInput } from '../lodge/utils';

export interface NewAllocationModalProps {
  open: boolean;
  prefillBedId?: string;
  beds: DormBed[];
  residents: DormResident[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onResidentCreated: (resident: DormResident) => void;
}

export function NewAllocationModal({
  open,
  prefillBedId,
  beds,
  residents,
  onClose,
  onSaved,
  onResidentCreated,
}: NewAllocationModalProps) {
  const toast = useToast();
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
  const [alFloorFilter, setAlFloorFilter] = useState('');
  const [isSavingAlloc, setIsSavingAlloc] = useState(false);
  const [quickResidentOpen, setQuickResidentOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const targetBed =
      (prefillBedId ? beds.find((b) => b.id === prefillBedId) : undefined) ??
      beds.find((b) => b.isSellable && b.operationalStatus === 'available') ??
      beds[0];
    setAlBedId(targetBed?.id || '');
    setAlFeeRupees(
      targetBed ? (defaultBedRateForCycle(targetBed, 'monthly') / 100).toFixed(2) : '',
    );
    setAlDepositPaidRupees(
      targetBed ? (targetBed.securityDepositPaise / 100).toFixed(2) : '0',
    );
    setAlResidentId(residents[0]?.id || '');
    setAlFloorFilter('');
    setAlStartDate(todayKolkataInput());
    setAlEndDate('');
    setAlCycle('monthly');
    setAlStatus('active');
    // Reset the form only when the modal opens or the selected prefill bed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefillBedId]);

  const bedFloorOptions = buildBedFloorOptions(beds);
  const selectedAllocBed = beds.find((b) => b.id === alBedId);
  const {
    stayDays: allocStayDays,
    units: allocUnits,
    estimatedPaise: allocEstimatedPaise,
  } = computeAllocationEstimate(alStartDate, alEndDate, alCycle, alFeeRupees);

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
      onClose();
      await onSaved();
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
        onClose();
      } else {
        toast.error('Allocation failed', err instanceof Error ? err.message : 'Unable to allocate bed.');
      }
    } finally {
      setIsSavingAlloc(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Allocate dormitory bed"
        description="Conflicting active or reserved allocations on the same bed are automatically blocked."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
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

      <QuickGuestModal
        open={quickResidentOpen}
        onClose={() => setQuickResidentOpen(false)}
        mode="dormitory"
        existingRecords={residents}
        onCreated={(record) => {
          const res = record as DormResident;
          onResidentCreated(res);
          setAlResidentId(res.id);
        }}
      />
    </>
  );
}

export interface EditAllocationModalProps {
  allocation: DormAllocation | null;
  beds: DormBed[];
  canManage: boolean;
  onClose: () => void;
  onUpdated: (allocation: DormAllocation) => void;
  onDataChanged: () => Promise<void> | void;
}

export function EditAllocationModal({
  allocation,
  beds,
  canManage,
  onClose,
  onUpdated,
  onDataChanged,
}: EditAllocationModalProps) {
  const toast = useToast();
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

  useEffect(() => {
    if (!allocation) return;
    setEditBedId(allocation.bedId);
    setEditStartDate(allocation.startDate);
    setEditEndDate(allocation.endDate ?? '');
    setEditCycle(allocation.billingCycle);
    setEditFeeRupees((allocation.feeAmountPaise / 100).toFixed(2));
    setEditDepositRupees((allocation.securityDepositPaise / 100).toFixed(2));
    setEditDueDay(String(allocation.dueDay));
    setEditGstPercent(String((allocation.gstRateBps ?? 0) / 100));
    setEditSacCode(allocation.sacCode ?? '');
    setEditTaxInclusive(Boolean(allocation.taxInclusive));
    setEditNotes(allocation.notes ?? '');
    setEditReason('');
  }, [allocation]);

  const handleUpdateAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocation) return;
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
    const heldDepositPaise = allocation.depositPaidPaise ?? 0;
    if (
      canManage &&
      depPaise !== allocation.securityDepositPaise &&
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
      editBedId !== allocation.bedId ||
      editStartDate !== allocation.startDate ||
      nextEnd !== (allocation.endDate ?? null) ||
      editCycle !== allocation.billingCycle ||
      feePaise !== allocation.feeAmountPaise ||
      depPaise !== allocation.securityDepositPaise ||
      nextDueDay !== allocation.dueDay ||
      nextGstBps !== (allocation.gstRateBps ?? 0) ||
      nextSacCode !== (allocation.sacCode ?? null) ||
      editTaxInclusive !== Boolean(allocation.taxInclusive);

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
      if (canManage) {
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
      const updated = await updateDormAllocation(allocation.id, payload);
      toast.success(
        'Allocation updated',
        sensitiveChanged
          ? `${updated.allocationNumber} · Changes logged in audit trail.`
          : updated.allocationNumber,
      );
      onUpdated(updated);
      onClose();
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to update allocation.');
    } finally {
      setIsUpdatingAlloc(false);
    }
  };

  return (
    <Modal
      open={Boolean(allocation)}
      onClose={onClose}
      title={`Edit allocation · ${allocation?.allocationNumber || ''}`}
      description={
        canManage
          ? 'Changes to bed, dates, billing cycle, fee, due day, or GST void pending system-generated bed fee charges and repost amended charges with full audit history. Partially/fully paid charges must be reversed first; manually added charges are preserved. Deposit amendments are audited and cannot reduce the agreed deposit below the amount currently held.'
          : 'Front-desk staff can update notes. Managers/owners are required to modify bed, dates, cycle, fee, deposit, due day, or GST.'
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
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
              disabled={!canManage}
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
              disabled={!canManage}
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
              disabled={!canManage}
            />
          </Field>
          <Field label="End date (blank = ongoing)">
            <DateInput
              value={editEndDate}
              onChange={(e) => setEditEndDate(e.target.value)}
              disabled={!canManage}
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
              disabled={!canManage}
            />
          </Field>
          <Field
            label="Security deposit (₹)"
            hint={`Held: ${formatPaise(allocation?.depositPaidPaise ?? 0)} · Cannot go below held amount; refund or deduct via deposit ledger first. Changes are audited.`}
          >
            <Input
              type="number"
              step="0.01"
              min="0"
              value={editDepositRupees}
              onChange={(e) => setEditDepositRupees(e.target.value)}
              disabled={!canManage}
            />
          </Field>
          <Field label="Due day (1-31)">
            <Input
              type="number"
              min="1"
              max="31"
              value={editDueDay}
              onChange={(e) => setEditDueDay(e.target.value)}
              disabled={!canManage}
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
              disabled={!canManage}
            />
          </Field>
          <Field label="SAC Code">
            <Input
              value={editSacCode}
              onChange={(e) => setEditSacCode(e.target.value.toUpperCase())}
              maxLength={16}
              disabled={!canManage}
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-zinc-300 pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={editTaxInclusive}
              onChange={(e) => setEditTaxInclusive(e.target.checked)}
              disabled={!canManage}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
            />
            <span>Fee includes tax</span>
          </label>
        </div>
        <Field label="Notes">
          <Textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
        </Field>
        {canManage && (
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
  );
}

export interface TransferBedModalProps {
  allocation: DormAllocation | null;
  beds: DormBed[];
  onClose: () => void;
  onDataChanged: () => Promise<void> | void;
}

export function TransferBedModal({
  allocation,
  beds,
  onClose,
  onDataChanged,
}: TransferBedModalProps) {
  const toast = useToast();
  const [trBedId, setTrBedId] = useState('');
  const [trDate, setTrDate] = useState(todayKolkataInput);
  const [trReason, setTrReason] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);

  useEffect(() => {
    if (!allocation) return;
    const altBed = beds.find(
      (b) =>
        b.id !== allocation.bedId &&
        b.isSellable &&
        b.operationalStatus === 'available',
    );
    setTrBedId(altBed?.id || '');
    setTrDate(todayKolkataInput());
    setTrReason('');
    // Reset the form only when a new transfer target is selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allocation]);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocation || !trBedId || !trReason.trim()) return;
    setIsTransferring(true);
    try {
      const created = await transferDormBed(allocation.id, {
        targetBedId: trBedId,
        transferDate: trDate,
        reason: trReason.trim(),
      });
      toast.success('Resident transferred', `New allocation ${created.allocationNumber}`);
      onClose();
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Transfer failed', err instanceof Error ? err.message : 'Unable to transfer bed.');
    } finally {
      setIsTransferring(false);
    }
  };

  return (
    <Modal
      open={Boolean(allocation)}
      onClose={onClose}
      title={`Transfer ${allocation?.residentName || ''}`}
      description="Closes the current bed allocation as 'transferred' and preserves full resident & fee history."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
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
                  b.id !== allocation?.bedId &&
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
  );
}

export interface RevertMoveInModalProps {
  allocation: DormAllocation | null;
  onClose: () => void;
  onUpdated: (allocation: DormAllocation) => void;
  onDataChanged: () => Promise<void> | void;
}

export function RevertMoveInModal({
  allocation,
  onClose,
  onUpdated,
  onDataChanged,
}: RevertMoveInModalProps) {
  const toast = useToast();
  const [revertReason, setRevertReason] = useState('');
  const [isRevertingMoveIn, setIsRevertingMoveIn] = useState(false);

  useEffect(() => {
    if (allocation) setRevertReason('');
  }, [allocation]);

  const handleRevertMoveIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocation) return;
    if (revertReason.trim().length < 5) {
      toast.error('Reason required', 'Enter at least 5 characters explaining why move-in is reverted.');
      return;
    }
    setIsRevertingMoveIn(true);
    try {
      const updated = await revertMoveInDormAllocation(allocation.id, revertReason.trim());
      toast.success(
        'Move-in reverted',
        `${updated.allocationNumber} returned to reserved. Audit log preserved.`,
      );
      onUpdated(updated);
      onClose();
      setRevertReason('');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error(
        'Cannot revert move-in',
        err instanceof Error ? err.message : 'Unable to revert move-in.',
      );
    } finally {
      setIsRevertingMoveIn(false);
    }
  };

  return (
    <Modal
      open={Boolean(allocation)}
      onClose={onClose}
      title={`Revert move-in · ${allocation?.allocationNumber || ''}`}
      description="Returns this allocation to Reserved and releases the bed back to Available without marking it dirty. Original move-in timestamp is preserved in the audit trail."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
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
  );
}
