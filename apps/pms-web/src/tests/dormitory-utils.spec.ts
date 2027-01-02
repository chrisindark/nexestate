import { describe, expect, it } from 'vitest';
import type { DormBed } from '@nexestate/types';
import {
  ALLOC_STATUS_META,
  DORM_AUDIT_ACTION_META,
  DORM_TABS,
  addDaysYmdInput,
  allocationOverdueDays,
  bedRateSummary,
  buildBedFloorOptions,
  computeAllocationEstimate,
  defaultBedRateForCycle,
  filterBeds,
  groupBedsByFloor,
  inclusiveDaysBetween,
  todayKolkataInput,
} from '@nexestate/pms-ui';

function bed(overrides: Partial<DormBed> = {}): DormBed {
  return {
    id: 'bed-1',
    organizationId: 'org-1',
    spaceId: null,
    dormRoomId: 'dorm-room-1',
    bedIdentifier: 'B-01',
    bedName: 'Lower Bunk',
    spaceIdentifier: 'DORM-101',
    spaceDisplayName: 'Hall A',
    propertyId: null,
    propertyName: null,
    buildingId: null,
    buildingName: 'Main Block',
    floorId: 'floor-1',
    floorName: 'Ground Floor',
    roomNumber: '101',
    roomName: 'Hall A',
    roomLabel: 'Hall A',
    bedType: 'single',
    genderPolicy: 'mixed',
    monthlyFeePaise: 500000,
    weeklyFeePaise: 140000,
    dailyFeePaise: 20000,
    securityDepositPaise: 500000,
    isSellable: true,
    operationalStatus: 'available',
    housekeepingStatus: 'clean',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('dormitory date and overdue helpers', () => {
  it('adds day offsets and counts inclusive stay days', () => {
    expect(addDaysYmdInput('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysYmdInput('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysYmdInput('2028-03-01', -1)).toBe('2028-02-29');
    expect(inclusiveDaysBetween('2027-01-01', '2027-01-08')).toBe(8);
    expect(inclusiveDaysBetween('', '2027-01-08')).toBe(0);
  });

  it('computes overdue days only for active allocations', () => {
    const today = todayKolkataInput();
    expect(allocationOverdueDays(today, 'active')).toBe(0);
    expect(allocationOverdueDays(addDaysYmdInput(today, -3), 'active')).toBe(3);
    expect(allocationOverdueDays(addDaysYmdInput(today, -3), 'reserved')).toBe(0);
    expect(allocationOverdueDays(null, 'active')).toBe(0);
  });
});

describe('dormitory bed rate helpers', () => {
  it('derives default rate for daily, weekly, and monthly cycles', () => {
    const full = bed();
    expect(defaultBedRateForCycle(full, 'monthly')).toBe(500000);
    expect(defaultBedRateForCycle(full, 'weekly')).toBe(140000);
    expect(defaultBedRateForCycle(full, 'daily')).toBe(20000);

    const monthlyOnly = bed({
      weeklyFeePaise: 0,
      dailyFeePaise: 0,
      monthlyFeePaise: 600000,
    });
    expect(defaultBedRateForCycle(monthlyOnly, 'daily')).toBe(20000);
    expect(defaultBedRateForCycle(monthlyOnly, 'weekly')).toBe(140000);

    const dailyOnly = bed({ weeklyFeePaise: 0, dailyFeePaise: 15000 });
    expect(defaultBedRateForCycle(dailyOnly, 'weekly')).toBe(105000);
  });

  it('summarizes set rates and falls back when none are configured', () => {
    expect(bedRateSummary(bed())).toContain('/mo');
    expect(bedRateSummary(bed())).toContain('/wk');
    expect(bedRateSummary(bed())).toContain('/day');
    expect(
      bedRateSummary(bed({ monthlyFeePaise: 0, weeklyFeePaise: 0, dailyFeePaise: 0 })),
    ).toBe('No rate set');
  });

  it('estimates unit counts and charge totals per billing cycle', () => {
    expect(computeAllocationEstimate('2027-01-01', '2027-01-10', 'daily', '500')).toEqual({
      stayDays: 10,
      units: 10,
      estimatedPaise: 500000,
    });
    expect(computeAllocationEstimate('2027-01-01', '2027-01-10', 'weekly', '500')).toEqual({
      stayDays: 10,
      units: 2,
      estimatedPaise: 100000,
    });
    expect(computeAllocationEstimate('2027-01-01', '2027-01-10', 'monthly', '500')).toEqual({
      stayDays: 10,
      units: 1,
      estimatedPaise: 50000,
    });
    expect(computeAllocationEstimate('', '', 'daily', '')).toEqual({
      stayDays: 0,
      units: 1,
      estimatedPaise: 0,
    });
  });
});

describe('dormitory room and floor helpers', () => {
  it('builds floor options, filters beds, and groups status counts', () => {
    const beds = [
      bed(),
      bed({
        id: 'bed-2',
        bedIdentifier: 'B-02',
        spaceIdentifier: 'DORM-102',
        housekeepingStatus: 'dirty',
      }),
      bed({
        id: 'bed-3',
        bedIdentifier: 'B-03',
        spaceIdentifier: 'DORM-201',
        floorId: 'floor-2',
        floorName: 'First Floor',
        operationalStatus: 'occupied',
        activeResidentName: 'Asha Rao',
      }),
      bed({
        id: 'bed-4',
        bedIdentifier: 'B-04',
        spaceIdentifier: 'DORM-202',
        floorId: null,
        floorName: null,
      }),
    ];

    expect(buildBedFloorOptions(beds).map((fl) => fl.id)).toEqual([
      'floor-1',
      'floor-2',
      'unassigned',
    ]);
    expect(filterBeds(beds, 'floor-2', '').map((b) => b.id)).toEqual(['bed-3']);
    expect(filterBeds(beds, '', 'B-02').map((b) => b.id)).toEqual(['bed-2']);
    expect(filterBeds(beds, '', 'dorm-202').map((b) => b.id)).toEqual(['bed-4']);

    const groups = groupBedsByFloor(beds);
    expect(groups[0]).toMatchObject({ key: 'floor-1', cleanVacant: 1, dirty: 1, occupied: 0 });
    expect(groups[1]).toMatchObject({ key: 'floor-2', cleanVacant: 0, dirty: 0, occupied: 1 });
    expect(groups[2]).toMatchObject({ key: 'unassigned', cleanVacant: 1 });
  });

  it('exposes tab constants and badge metadata', () => {
    expect(DORM_TABS).toEqual(['allocations', 'beds', 'residents']);
    expect(ALLOC_STATUS_META.active.label).toBe('Active');
    expect(ALLOC_STATUS_META.cancelled.variant).toBe('danger');
    expect(DORM_AUDIT_ACTION_META.move_in_reverted.variant).toBe('danger');
    expect(DORM_AUDIT_ACTION_META.deposit_recorded.variant).toBe('accent');
  });
});
