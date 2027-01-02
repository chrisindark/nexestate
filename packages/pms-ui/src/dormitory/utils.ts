'use client';

import { formatPaise } from '@nexestate/api-client';
import type {
  DormAllocationAuditAction,
  DormAllocationStatus,
  DormBed,
  DormBillingCycle,
} from '@nexestate/types';
import type { BadgeVariant } from '@nexestate/ui';
import { todayKolkataInput } from '../lodge/utils';

export const DORM_TABS = ['allocations', 'beds', 'residents'] as const;
export type DormTab = (typeof DORM_TABS)[number];

type Meta = { label: string; variant: BadgeVariant };

export const ALLOC_STATUS_META: Record<DormAllocationStatus, Meta> = {
  reserved: { label: 'Reserved', variant: 'accent' },
  active: { label: 'Active', variant: 'success' },
  checked_out: { label: 'Moved out', variant: 'neutral' },
  transferred: { label: 'Transferred', variant: 'warning' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
};

export const DORM_AUDIT_ACTION_META: Record<DormAllocationAuditAction, Meta> = {
  created: { label: 'Created', variant: 'accent' },
  updated: { label: 'Amended', variant: 'warning' },
  moved_in: { label: 'Moved in', variant: 'success' },
  move_in_reverted: { label: 'Move-in reverted', variant: 'danger' },
  extended: { label: 'Extended', variant: 'accent' },
  transferred: { label: 'Transferred', variant: 'warning' },
  moved_out: { label: 'Moved out', variant: 'neutral' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  charge_added: { label: 'Charge added', variant: 'neutral' },
  charge_voided: { label: 'Charge voided', variant: 'danger' },
  payment_recorded: { label: 'Payment recorded', variant: 'success' },
  payment_reversed: { label: 'Payment reversed', variant: 'danger' },
  deposit_recorded: { label: 'Deposit recorded', variant: 'accent' },
};

export function addDaysYmdInput(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

export function inclusiveDaysBetween(start: string, end: string): number {
  if (!start || !end) return 0;
  const [sy, sm, sd] = start.split('-').map((n) => Number.parseInt(n, 10));
  const [ey, em, ed] = end.split('-').map((n) => Number.parseInt(n, 10));
  return (
    Math.floor((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000) +
    1
  );
}

export function allocationOverdueDays(
  endDate: string | null | undefined,
  status: DormAllocationStatus,
): number {
  if (status !== 'active' || !endDate) return 0;
  const today = todayKolkataInput();
  if (endDate >= today) return 0;
  return inclusiveDaysBetween(endDate, today) - 1;
}

export function defaultBedRateForCycle(bed: DormBed, cycle: DormBillingCycle): number {
  if (cycle === 'daily') {
    if (bed.dailyFeePaise > 0) return bed.dailyFeePaise;
    return bed.monthlyFeePaise > 0
      ? Math.max(1, Math.round(bed.monthlyFeePaise / 30))
      : 0;
  }
  if (cycle === 'weekly') {
    if (bed.weeklyFeePaise > 0) return bed.weeklyFeePaise;
    if (bed.dailyFeePaise > 0) return bed.dailyFeePaise * 7;
    return bed.monthlyFeePaise > 0
      ? Math.max(1, Math.round((bed.monthlyFeePaise * 7) / 30))
      : 0;
  }
  return bed.monthlyFeePaise;
}

export function bedRateSummary(bed: DormBed): string {
  const parts: string[] = [];
  if (bed.monthlyFeePaise > 0) parts.push(`${formatPaise(bed.monthlyFeePaise)}/mo`);
  if (bed.weeklyFeePaise > 0) parts.push(`${formatPaise(bed.weeklyFeePaise)}/wk`);
  if (bed.dailyFeePaise > 0) parts.push(`${formatPaise(bed.dailyFeePaise)}/day`);
  return parts.join(' · ') || 'No rate set';
}

export interface BedFloorOption {
  id: string;
  label: string;
}

export function buildBedFloorOptions(beds: DormBed[]): BedFloorOption[] {
  const map = new Map<string, string>();
  for (const b of beds) {
    const key = b.floorId || 'unassigned';
    if (!map.has(key)) {
      map.set(
        key,
        [b.buildingName, b.floorName || 'Unassigned Floor'].filter(Boolean).join(' · '),
      );
    }
  }
  return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
}

export function filterBeds(
  beds: DormBed[],
  bedFloorFilter: string,
  bedSearch: string,
): DormBed[] {
  const q = bedSearch.trim().toLowerCase();
  return beds.filter((b) => {
    if (bedFloorFilter && (b.floorId || 'unassigned') !== bedFloorFilter) {
      return false;
    }
    if (!q) return true;
    return `${b.spaceIdentifier} ${b.bedIdentifier ?? ''} ${b.roomLabel} ${b.floorName ?? ''} ${b.buildingName ?? ''}`
      .toLowerCase()
      .includes(q);
  });
}

export interface BedFloorGroup {
  key: string;
  label: string;
  beds: DormBed[];
  cleanVacant: number;
  dirty: number;
  occupied: number;
}

export function groupBedsByFloor(beds: DormBed[]): BedFloorGroup[] {
  const map = new Map<string, BedFloorGroup>();
  for (const b of beds) {
    const key = b.floorId || 'unassigned';
    const label = [b.propertyName, b.buildingName, b.floorName || 'Unassigned Floor']
      .filter(Boolean)
      .join(' · ');
    const group = map.get(key) ?? {
      key,
      label,
      beds: [],
      cleanVacant: 0,
      dirty: 0,
      occupied: 0,
    };
    group.beds.push(b);
    if (b.operationalStatus === 'occupied') group.occupied += 1;
    else if (b.housekeepingStatus === 'dirty') group.dirty += 1;
    else if (
      b.isSellable &&
      b.operationalStatus !== 'maintenance' &&
      b.housekeepingStatus === 'clean'
    ) {
      group.cleanVacant += 1;
    }
    map.set(key, group);
  }
  return Array.from(map.values());
}

export interface AllocationEstimate {
  stayDays: number;
  units: number;
  estimatedPaise: number;
}

export function computeAllocationEstimate(
  startDate: string,
  endDate: string,
  cycle: DormBillingCycle,
  feeRupees: string,
): AllocationEstimate {
  const stayDays =
    startDate && endDate ? inclusiveDaysBetween(startDate, endDate) : 0;
  const units =
    cycle === 'daily'
      ? Math.max(1, stayDays || 1)
      : cycle === 'weekly'
        ? Math.max(1, Math.ceil((stayDays || 7) / 7))
        : 1;
  const ratePaise = Number.parseFloat(feeRupees || '0');
  const estimatedPaise =
    Number.isFinite(ratePaise) && ratePaise > 0
      ? Math.round(ratePaise * 100) * units
      : 0;
  return { stayDays, units, estimatedPaise };
}
