'use client';

import React, { useEffect, useState } from 'react';
import type { LodgeReservation } from '@nexestate/types';
import { extendLodgeReservation, revertCheckInLodgeReservation } from '@nexestate/api-client';
import { Button, DateInput, Field, Modal, Textarea, useToast } from '@nexestate/ui';
import { addDaysYmdClient, todayKolkataInput } from './utils';

export interface ExtendStayModalProps {
  reservation: LodgeReservation | null;
  onClose: () => void;
  onUpdated: (reservation: LodgeReservation) => void;
  onDataChanged: () => Promise<void> | void;
}

export function ExtendStayModal({ reservation, onClose, onUpdated, onDataChanged }: ExtendStayModalProps) {
  const toast = useToast();
  const [checkOut, setCheckOut] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!reservation) return;
    setCheckOut(addDaysYmdClient(reservation.checkOutDate || todayKolkataInput(), 1));
    setNotes('');
  }, [reservation]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservation) return;
    setSaving(true);
    try {
      const updated = await extendLodgeReservation(reservation.id, {
        checkOutDate: checkOut,
        notes: notes.trim() || undefined,
      });
      toast.success('Stay extended', `New check-out ${updated.checkOutDate}`);
      onUpdated(updated);
      onClose();
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Extension failed', err instanceof Error ? err.message : 'Unable to extend stay.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(reservation)}
      onClose={onClose}
      title={`Extend stay · ${reservation?.reservationNumber || ''}`}
      description={reservation ? `${reservation.guestName} · current check-out ${reservation.checkOutDate}` : ''}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="New check-out date" required>
          <DateInput value={checkOut} onChange={(e) => setCheckOut(e.target.value)} required />
        </Field>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={saving}>Extend stay</Button>
        </div>
      </form>
    </Modal>
  );
}

export interface RevertCheckInModalProps {
  reservation: LodgeReservation | null;
  onClose: () => void;
  onUpdated: (reservation: LodgeReservation) => void;
  onDataChanged: () => Promise<void> | void;
}

export function RevertCheckInModal({ reservation, onClose, onUpdated, onDataChanged }: RevertCheckInModalProps) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (reservation) setReason('');
  }, [reservation]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservation) return;
    if (reason.trim().length < 5) {
      toast.error('Reason required', 'Enter at least 5 characters explaining why check-in is reverted.');
      return;
    }
    setSaving(true);
    try {
      const updated = await revertCheckInLodgeReservation(reservation.id, reason.trim());
      toast.success(
        'Check-in reverted',
        `${updated.reservationNumber} returned to confirmed. Audit log preserved.`,
      );
      onUpdated(updated);
      onClose();
      setReason('');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Cannot revert check-in', err instanceof Error ? err.message : 'Unable to revert check-in.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(reservation)}
      onClose={onClose}
      title={`Revert check-in · ${reservation?.reservationNumber || ''}`}
      description="Returns this reservation to Confirmed and releases the room back to Available without marking it dirty. Any tariff created during check-in is voided (never deleted) and preserved in the audit trail."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="revert-lodge-checkin" variant="danger" loading={saving}>
            Confirm revert check-in
          </Button>
        </>
      }
    >
      <form id="revert-lodge-checkin" onSubmit={submit} className="space-y-4">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
          Blocked if any extra/POS charges or payments were recorded after check-in — void or
          reverse those first so no money movement can be hidden.
        </div>
        <Field label="Reason for reverting check-in" required>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Clicked check-in on wrong room; guest has not arrived"
            required
            minLength={5}
          />
        </Field>
      </form>
    </Modal>
  );
}
