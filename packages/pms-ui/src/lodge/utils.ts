'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { formatPaise } from '@nexestate/api-client';
import type {
  LodgeHousekeepingStatus,
  LodgeReservationAuditAction,
  LodgeReservationStatus,
  LodgeRoom,
} from '@nexestate/types';
import type { BadgeVariant } from '@nexestate/ui';

export const LODGE_TABS = ['reservations', 'rooms', 'guests'] as const;
export type LodgeTab = (typeof LODGE_TABS)[number];
export type ResViewFilter = 'all' | 'arrivals' | 'in_house' | 'departures';

type Meta = { label: string; variant: BadgeVariant };

export const RES_STATUS_META: Record<LodgeReservationStatus, Meta> = {
  confirmed: { label: 'Confirmed', variant: 'accent' },
  checked_in: { label: 'Checked in', variant: 'success' },
  checked_out: { label: 'Checked out', variant: 'neutral' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  no_show: { label: 'No-show', variant: 'warning' },
};

export const HK_META: Record<LodgeHousekeepingStatus, Meta> = {
  clean: { label: 'Clean', variant: 'success' },
  dirty: { label: 'Dirty', variant: 'warning' },
  inspecting: { label: 'Inspecting', variant: 'accent' },
  out_of_order: { label: 'Out of order', variant: 'danger' },
};

export const AUDIT_ACTION_META: Record<LodgeReservationAuditAction, Meta> = {
  created: { label: 'Created', variant: 'accent' },
  updated: { label: 'Amended', variant: 'warning' },
  checked_in: { label: 'Checked in', variant: 'success' },
  check_in_reverted: { label: 'Check-in reverted', variant: 'danger' },
  extended: { label: 'Extended', variant: 'accent' },
  checked_out: { label: 'Checked out', variant: 'neutral' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  no_show: { label: 'No-show', variant: 'warning' },
  guest_added: { label: 'Guest added', variant: 'accent' },
  guest_removed: { label: 'Guest removed', variant: 'warning' },
  charge_added: { label: 'Charge added', variant: 'neutral' },
  charge_voided: { label: 'Charge voided', variant: 'danger' },
  payment_recorded: { label: 'Payment recorded', variant: 'success' },
  payment_reversed: { label: 'Payment reversed', variant: 'danger' },
};

export function useTabParam<T extends string>(
  param: string,
  allowed: readonly T[],
  fallback: T,
): [T, (next: T) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const raw = searchParams.get(param);
  const fromUrl = raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
  const [tab, setTabState] = useState<T>(fromUrl);
  useEffect(() => setTabState(fromUrl), [fromUrl]);
  const setTab = useCallback(
    (next: T) => {
      setTabState(next);
      const params = new URLSearchParams(searchParams.toString());
      if (next === fallback) params.delete(param);
      else params.set(param, next);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [fallback, param, pathname, router, searchParams],
  );
  return [tab, setTab];
}

export function formatAuditTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function todayKolkataInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDaysYmdClient(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

export function stayOverdueDays(checkOutDate: string, status: LodgeReservationStatus): number {
  if (status !== 'checked_in') return 0;
  const today = todayKolkataInput();
  if (checkOutDate >= today) return 0;
  const [y, m, d] = checkOutDate.split('-').map((n) => Number.parseInt(n, 10));
  const [ty, tm, td] = today.split('-').map((n) => Number.parseInt(n, 10));
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86_400_000);
}

export interface FloorOption {
  id: string;
  label: string;
}

export function buildFloorOptions(rooms: LodgeRoom[]): FloorOption[] {
  const map = new Map<string, string>();
  for (const rm of rooms) {
    const key = rm.floorId || 'unassigned';
    if (!map.has(key)) {
      map.set(key, [rm.buildingName, rm.floorName || 'Unassigned Floor'].filter(Boolean).join(' · '));
    }
  }
  return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
}

export function filterRooms(rooms: LodgeRoom[], roomSearch: string, roomFloorFilter: string): LodgeRoom[] {
  const q = roomSearch.trim().toLowerCase();
  return rooms.filter((rm) => {
    if (roomFloorFilter && (rm.floorId || 'unassigned') !== roomFloorFilter) return false;
    if (!q) return true;
    return `${rm.spaceIdentifier} ${rm.spaceDisplayName} ${rm.roomCategory} ${rm.floorName ?? ''} ${rm.buildingName ?? ''}`
      .toLowerCase()
      .includes(q);
  });
}

export interface RoomFloorGroup {
  key: string;
  label: string;
  rooms: LodgeRoom[];
  cleanVacant: number;
  dirty: number;
  occupied: number;
}

export function groupRoomsByFloor(rooms: LodgeRoom[]): RoomFloorGroup[] {
  const map = new Map<string, RoomFloorGroup>();
  for (const rm of rooms) {
    const key = rm.floorId || 'unassigned';
    const group = map.get(key) ?? {
      key,
      label: [rm.propertyName, rm.buildingName, rm.floorName || 'Unassigned Floor']
        .filter(Boolean)
        .join(' · '),
      rooms: [],
      cleanVacant: 0,
      dirty: 0,
      occupied: 0,
    };
    group.rooms.push(rm);
    if (rm.operationalStatus === 'occupied') group.occupied += 1;
    else if (rm.housekeepingStatus === 'dirty') group.dirty += 1;
    else if (rm.isSellable && rm.operationalStatus !== 'maintenance' && rm.housekeepingStatus === 'clean') {
      group.cleanVacant += 1;
    }
    map.set(key, group);
  }
  return Array.from(map.values());
}

export function parseGstPercentToBps(value: string): number {
  return Math.round((Number.parseFloat(value || '0') || 0) * 100);
}

export interface FormattedAuditDiff {
  key: string;
  label: string;
  before: string;
  after: string;
}

const FIELD_LABELS: Record<string, string> = {
  roomId: 'Room',
  bedId: 'Bed',
  checkInDate: 'Check-in',
  checkOutDate: 'Check-out',
  startDate: 'Start date',
  endDate: 'End date',
  billingCycle: 'Billing cycle',
  adultsCount: 'Adults',
  childrenCount: 'Children',
  nightlyRatePaise: 'Nightly rate',
  feeAmountPaise: 'Fee amount',
  securityDepositPaise: 'Security deposit',
  dueDay: 'Due day',
  sacCode: 'SAC code',
  gstRateBps: 'GST rate',
  taxInclusive: 'Rate includes tax',
  notes: 'Notes',
};
const PAISE_FIELDS = new Set(['nightlyRatePaise', 'feeAmountPaise', 'securityDepositPaise']);
const SKIP_DIFF_KEYS = new Set(['tariffAdjustment', 'chargeAdjustment', 'previousCheckedInAt']);

function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}

function formatDiffValue(
  key: string,
  val: unknown,
  lookups?: { room?: (id: string) => string; bed?: (id: string) => string },
): string {
  if (val === null || val === undefined || val === '') {
    return key === 'endDate' ? 'Ongoing' : '—';
  }
  if (key === 'roomId' && typeof val === 'string') return lookups?.room?.(val) ?? val;
  if (key === 'bedId' && typeof val === 'string') return lookups?.bed?.(val) ?? val;
  if (PAISE_FIELDS.has(key) && typeof val === 'number') return formatPaise(val);
  if (key === 'gstRateBps' && typeof val === 'number') return formatBps(val);
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  return String(val);
}

export function formatHospitalityAuditDiffs(
  changes: Record<string, unknown> | undefined,
  lookups?: { room?: (id: string) => string; bed?: (id: string) => string },
): FormattedAuditDiff[] {
  if (!changes || typeof changes !== 'object') return [];
  const diffs: FormattedAuditDiff[] = [];
  for (const [key, raw] of Object.entries(changes)) {
    if (SKIP_DIFF_KEYS.has(key)) continue;
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'before' in raw && 'after' in raw) {
      const entry = raw as { before: unknown; after: unknown };
      diffs.push({
        key,
        label: FIELD_LABELS[key] ?? key,
        before: formatDiffValue(key, entry.before, lookups),
        after: formatDiffValue(key, entry.after, lookups),
      });
    }
  }
  return diffs;
}

export interface ChargeTaxFields {
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  taxablePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  taxPaise?: number;
}

export function formatChargeTaxSummary(charge: ChargeTaxFields): string | null {
  const parts: string[] = [];
  const gstBps = charge.gstRateBps ?? 0;
  const taxPaise = charge.taxPaise ?? 0;
  const sac = charge.sacCode?.trim();
  if (sac) parts.push(`SAC ${sac}`);
  if (gstBps > 0 || taxPaise > 0) {
    parts.push(`GST ${formatBps(gstBps)} (${charge.taxInclusive ? 'incl.' : 'excl.'})`);
    if (typeof charge.taxablePaise === 'number') parts.push(`Taxable ${formatPaise(charge.taxablePaise)}`);
    const split = [
      [(charge.cgstPaise ?? 0), 'CGST'],
      [(charge.sgstPaise ?? 0), 'SGST'],
      [(charge.igstPaise ?? 0), 'IGST'],
    ]
      .filter(([v]) => (v as number) > 0)
      .map(([v, label]) => `${label} ${formatPaise(v as number)}`);
    if (split.length > 0) parts.push(`Tax ${formatPaise(taxPaise)} (${split.join(' + ')})`);
    else if (taxPaise > 0) parts.push(`Tax ${formatPaise(taxPaise)}`);
  } else if (parts.length > 0) {
    parts.push('No GST');
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
