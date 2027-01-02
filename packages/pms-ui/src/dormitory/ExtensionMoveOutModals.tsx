'use client';

import React, { useEffect, useState } from 'react';
import type { DormAllocation, DormSettlementPreview } from '@nexestate/types';
import {
  extendDormAllocation,
  formatPaise,
  getDormSettlementPreview,
  moveOutDormAllocation,
} from '@nexestate/api-client';
import {
  Button,
  DateInput,
  Field,
  Modal,
  Skeleton,
  Textarea,
  useToast,
} from '@nexestate/ui';
import { addDaysYmdInput } from './utils';
import { todayKolkataInput } from '../lodge/utils';

export interface ExtendAllocationModalProps {
  allocation: DormAllocation | null;
  onClose: () => void;
  onUpdated: (allocation: DormAllocation) => void;
  onDataChanged: () => Promise<void> | void;
}

export function ExtendAllocationModal({
  allocation,
  onClose,
  onUpdated,
  onDataChanged,
}: ExtendAllocationModalProps) {
  const toast = useToast();
  const [extendEndDate, setExtendEndDate] = useState('');
  const [extendOpenEnded, setExtendOpenEnded] = useState(false);
  const [extendNotes, setExtendNotes] = useState('');
  const [isExtending, setIsExtending] = useState(false);

  useEffect(() => {
    if (!allocation) return;
    setExtendEndDate(addDaysYmdInput(allocation.endDate || todayKolkataInput(), 1));
    setExtendOpenEnded(!allocation.endDate);
    setExtendNotes('');
  }, [allocation]);

  const handleExtendAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocation) return;
    setIsExtending(true);
    try {
      const updated = await extendDormAllocation(allocation.id, {
        openEnded: extendOpenEnded || undefined,
        endDate: extendOpenEnded ? undefined : extendEndDate,
        notes: extendNotes.trim() || undefined,
      });
      toast.success(
        'Stay extended',
        updated.endDate ? `New end date ${updated.endDate}` : 'Marked open-ended',
      );
      onUpdated(updated);
      onClose();
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Extension failed', err instanceof Error ? err.message : 'Unable to extend stay.');
    } finally {
      setIsExtending(false);
    }
  };

  return (
    <Modal
      open={Boolean(allocation)}
      onClose={onClose}
      title={`Extend stay · ${allocation?.allocationNumber || ''}`}
      description={
        allocation
          ? `${allocation.residentName} · current end ${allocation.endDate || 'Ongoing'}`
          : ''
      }
    >
      <form onSubmit={handleExtendAllocation} className="space-y-4">
        <label className="flex items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={extendOpenEnded}
            onChange={(e) => setExtendOpenEnded(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
          />
          <span>Keep open-ended (no fixed end date)</span>
        </label>
        {!extendOpenEnded && (
          <Field label="New end date" required>
            <DateInput
              value={extendEndDate}
              onChange={(e) => setExtendEndDate(e.target.value)}
              required
            />
          </Field>
        )}
        <Field label="Notes">
          <Textarea value={extendNotes} onChange={(e) => setExtendNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isExtending}>
            Extend stay
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export interface MoveOutSettlementModalProps {
  allocation: DormAllocation | null;
  onClose: () => void;
  onUpdated: (allocation: DormAllocation) => void;
  onDataChanged: () => Promise<void> | void;
}

export function MoveOutSettlementModal({
  allocation,
  onClose,
  onUpdated,
  onDataChanged,
}: MoveOutSettlementModalProps) {
  const toast = useToast();
  const [moveOutDate, setMoveOutDate] = useState(todayKolkataInput);
  const [moveOutPreview, setMoveOutPreview] = useState<DormSettlementPreview | null>(null);
  const [moveOutLoading, setMoveOutLoading] = useState(false);
  const [moveOutAllowBalance, setMoveOutAllowBalance] = useState(false);
  const [isMovingOut, setIsMovingOut] = useState(false);

  async function loadMoveOutPreview(al: DormAllocation, date: string) {
    setMoveOutLoading(true);
    try {
      const preview = await getDormSettlementPreview(al.id, date);
      setMoveOutPreview(preview);
    } catch (err: unknown) {
      toast.error(
        'Unable to load settlement',
        err instanceof Error ? err.message : 'Request failed.',
      );
      setMoveOutPreview(null);
    } finally {
      setMoveOutLoading(false);
    }
  }

  useEffect(() => {
    if (!allocation) return;
    const date = todayKolkataInput();
    setMoveOutDate(date);
    setMoveOutAllowBalance(false);
    setMoveOutPreview(null);
    void loadMoveOutPreview(allocation, date);
    // Load the settlement preview once per opened allocation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allocation]);

  const handleConfirmMoveOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocation) return;
    setIsMovingOut(true);
    try {
      const updated = await moveOutDormAllocation(allocation.id, {
        moveOutDate,
        allowOutstandingBalance: moveOutAllowBalance,
        markDirty: true,
      });
      toast.success('Resident moved out', `${updated.allocationNumber} · Bed marked dirty.`);
      onUpdated(updated);
      onClose();
      setMoveOutPreview(null);
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Move-out failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsMovingOut(false);
    }
  };

  return (
    <Modal
      open={Boolean(allocation)}
      onClose={onClose}
      title={`Move out · ${allocation?.allocationNumber || ''}`}
      description={
        allocation
          ? `${allocation.residentName} · ${allocation.bedIdentifier} (${allocation.roomLabel})`
          : ''
      }
    >
      <form onSubmit={handleConfirmMoveOut} className="space-y-4 text-xs">
        <Field label="Move-out date" required>
          <DateInput
            value={moveOutDate}
            onChange={(e) => {
              const next = e.target.value;
              setMoveOutDate(next);
              setMoveOutAllowBalance(false);
              if (allocation && next) void loadMoveOutPreview(allocation, next);
            }}
            required
          />
        </Field>
        {moveOutLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : moveOutPreview ? (
          <>
            <div className="grid grid-cols-3 gap-3 tabular-nums">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-zinc-400">Total charges</div>
                <div className="mt-1 text-sm font-bold text-zinc-100">
                  {formatPaise(moveOutPreview.totalChargesPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-zinc-400">Paid</div>
                <div className="mt-1 text-sm font-bold text-emerald-400">
                  {formatPaise(moveOutPreview.totalPaymentsPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-zinc-400">Balance due</div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    moveOutPreview.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatPaise(moveOutPreview.balanceDuePaise)}
                </div>
              </div>
            </div>
            {moveOutPreview.additionalChargePaise > 0 && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200">
                {moveOutPreview.uncoveredDays} uncovered day(s) will add{' '}
                {formatPaise(moveOutPreview.additionalChargePaise)} to the ledger.
              </p>
            )}
            {moveOutPreview.balanceDuePaise > 0 && (
              <label className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
                <input
                  type="checkbox"
                  checked={moveOutAllowBalance}
                  onChange={(e) => setMoveOutAllowBalance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                />
                <span>Move out with {formatPaise(moveOutPreview.balanceDuePaise)} balance due</span>
              </label>
            )}
          </>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={isMovingOut}
            disabled={
              !moveOutPreview ||
              (moveOutPreview.balanceDuePaise > 0 && !moveOutAllowBalance)
            }
          >
            Confirm move out
          </Button>
        </div>
      </form>
    </Modal>
  );
}
