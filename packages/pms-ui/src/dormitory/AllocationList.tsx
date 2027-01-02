'use client';

import React from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  DoorClosed,
  DoorOpen,
  FolderLock,
  Pencil,
  Plus,
  Receipt,
  Undo2,
  XCircle,
} from 'lucide-react';
import type {
  DormAllocation,
  DormAllocationStatus,
} from '@nexestate/types';
import { formatPaise } from '@nexestate/api-client';
import { NotificationActionButtons } from '@nexestate/pos-ui';
import { Badge, Button, Card, Select } from '@nexestate/ui';
import { ALLOC_STATUS_META, allocationOverdueDays } from './utils';
import { todayKolkataInput } from '../lodge/utils';

export interface AllocationFiltersProps {
  statusFilter: 'all' | DormAllocationStatus;
  onStatusFilterChange: (value: 'all' | DormAllocationStatus) => void;
}

export function AllocationFilters({
  statusFilter,
  onStatusFilterChange,
}: AllocationFiltersProps) {
  return (
    <Select
      value={statusFilter}
      onChange={(e) => onStatusFilterChange(e.target.value as 'all' | DormAllocationStatus)}
      aria-label="Filter allocation status"
      className="w-40"
    >
      <option value="all">All statuses</option>
      <option value="active">Active</option>
      <option value="reserved">Reserved</option>
      <option value="transferred">Transferred</option>
      <option value="checked_out">Moved out</option>
      <option value="cancelled">Cancelled</option>
    </Select>
  );
}

export interface AllocationListProps {
  allocations: DormAllocation[];
  canManageDormAllocation: (allocation: DormAllocation) => boolean;
  onOpenIds: (target: { id: string; name: string }) => void;
  onOpenLedger: (allocationId: string) => void;
  onExtend: (allocation: DormAllocation) => void;
  onAction: (
    action: 'move_in' | 'move_out' | 'cancel',
    id: string,
    allocation?: DormAllocation,
  ) => void;
  onEdit: (allocation: DormAllocation) => void;
  onRevertMoveIn: (allocation: DormAllocation) => void;
  onTransfer: (allocation: DormAllocation) => void;
  onMoveOut: (allocation: DormAllocation) => void;
}

export function AllocationList({
  allocations,
  canManageDormAllocation,
  onOpenIds,
  onOpenLedger,
  onExtend,
  onAction,
  onEdit,
  onRevertMoveIn,
  onTransfer,
  onMoveOut,
}: AllocationListProps) {
  return (
    <div className="space-y-3">
      {allocations.map((al) => {
        const meta = ALLOC_STATUS_META[al.status];
        const overdueDays = allocationOverdueDays(al.endDate, al.status);
        const endsToday =
          al.status === 'active' &&
          Boolean(al.endDate) &&
          al.endDate === todayKolkataInput();
        return (
          <Card
            key={al.id}
            padding="md"
            className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-6"
          >
            <div className="min-w-0 flex-1 space-y-1.5 max-h-44 overflow-y-auto overscroll-contain pr-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-zinc-400">
                  {al.allocationNumber}
                </span>
                <Badge variant={meta.variant}>{meta.label}</Badge>
                <Badge variant="neutral">
                  {al.bedIdentifier} · {al.roomLabel}
                </Badge>
                {al.previousAllocationId && (
                  <Badge variant="accent">Transferred in</Badge>
                )}
                {overdueDays > 0 && (
                  <Badge variant="danger">Overdue {overdueDays}d</Badge>
                )}
                {endsToday && <Badge variant="warning">Ends today</Badge>}
                {(al.status === 'reserved' || al.status === 'active') &&
                  al.missingResidentId && (
                    <Badge variant="warning">
                      <AlertTriangle className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                      ID missing
                    </Badge>
                  )}
              </div>
              <div className="text-sm font-semibold text-zinc-100">
                {al.residentName}
                {al.residentPhone ? (
                  <span className="ml-2 text-xs font-normal text-zinc-400">
                    {al.residentPhone}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span className="font-mono">
                  {al.startDate} → {al.endDate || 'Ongoing'}
                </span>
                <span>{al.propertyName || 'Standalone dorm'}</span>
                <span className="tabular-nums">
                  {formatPaise(al.feeAmountPaise)} / {al.billingCycle}
                </span>
                <span className="tabular-nums">
                  Deposit held: {formatPaise(al.depositPaidPaise)}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-3 border-t border-zinc-800/80 pt-3 lg:sticky lg:right-0 lg:top-4 lg:w-80 lg:self-start lg:justify-center lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0 xl:w-[22rem]">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 tabular-nums lg:justify-end lg:text-right">
                <div
                  className={`text-sm font-bold ${
                    al.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  Due: {formatPaise(al.balanceDuePaise)}
                </div>
                <div className="text-[11px] text-zinc-400">
                  Charged {formatPaise(al.totalChargesPaise)} · Paid{' '}
                  {formatPaise(al.totalPaymentsPaise)}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!al.residentId}
                  aria-label={`Resident ID documents for ${al.residentName || al.allocationNumber}`}
                  onClick={() =>
                    onOpenIds({
                      id: al.residentId,
                      name: al.residentName || al.allocationNumber,
                    })
                  }
                >
                  <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>IDs</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onOpenLedger(al.id)}>
                  <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ledger</span>
                </Button>
                {al.status === 'active' && al.endDate && (
                  <NotificationActionButtons
                    triggerType="dorm_stay_end_reminder"
                    entityId={al.id}
                    whatsAppLabel="Stay reminder (WA)"
                  />
                )}
                {(al.status === 'active' || al.status === 'reserved') && al.endDate && (
                  <Button variant="secondary" size="sm" onClick={() => onExtend(al)}>
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Extend</span>
                  </Button>
                )}
                {al.status === 'reserved' && (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onAction('move_in', al.id, al)}
                    >
                      <DoorOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Move in</span>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => onEdit(al)}>
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => onAction('cancel', al.id)}>
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Cancel</span>
                    </Button>
                  </>
                )}
                {al.status === 'active' && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => onEdit(al)}>
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    {canManageDormAllocation(al) && (
                      <Button variant="ghost" size="sm" onClick={() => onRevertMoveIn(al)}>
                        <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                        <span>Revert move-in</span>
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" onClick={() => onTransfer(al)}>
                      <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Transfer</span>
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => onMoveOut(al)}>
                      <DoorClosed className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Move out</span>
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
