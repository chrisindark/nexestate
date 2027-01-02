'use client';

import React from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  DoorClosed,
  DoorOpen,
  FolderLock,
  Pencil,
  Receipt,
  Undo2,
  Users,
  XCircle,
} from 'lucide-react';
import type { LodgeReservation } from '@nexestate/types';
import { NotificationActionButtons } from '@nexestate/pos-ui';
import { formatPaise } from '@nexestate/api-client';
import { Badge, Button, Card } from '@nexestate/ui';
import { RES_STATUS_META, stayOverdueDays, todayKolkataInput } from './utils';

export interface ReservationListProps {
  reservations: LodgeReservation[];
  canManageLodge: boolean;
  onOpenGuestIds: (target: { id: string; name: string }) => void;
  onOpenFolio: (reservationId: string) => void;
  onCheckIn: (reservation: LodgeReservation) => void;
  onEdit: (reservation: LodgeReservation) => void;
  onExtend: (reservation: LodgeReservation) => void;
  onCancel: (reservation: LodgeReservation) => void;
  onRevertCheckIn: (reservation: LodgeReservation) => void;
  onCheckOut: (reservation: LodgeReservation) => void;
}

export function ReservationList({
  reservations,
  canManageLodge,
  onOpenGuestIds,
  onOpenFolio,
  onCheckIn,
  onEdit,
  onExtend,
  onCancel,
  onRevertCheckIn,
  onCheckOut,
}: ReservationListProps) {
  return (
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
                {overdueDays > 0 && <Badge variant="danger">Overdue {overdueDays}d</Badge>}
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
                    onOpenGuestIds({
                      id: res.guestId,
                      name: res.guestName || res.reservationNumber,
                    })
                  }
                >
                  <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Guest IDs</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onOpenFolio(res.id)}>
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
                    <Button variant="primary" size="sm" onClick={() => onCheckIn(res)}>
                      <DoorOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Check in</span>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => onEdit(res)}>
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => onExtend(res)}>
                      <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Extend</span>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => onCancel(res)}>
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Cancel</span>
                    </Button>
                  </>
                )}
                {res.status === 'checked_in' && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => onEdit(res)}>
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    {canManageLodge && (
                      <Button variant="ghost" size="sm" onClick={() => onRevertCheckIn(res)}>
                        <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                        <span>Revert check-in</span>
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" onClick={() => onExtend(res)}>
                      <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Extend</span>
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => onCheckOut(res)}>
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
  );
}
