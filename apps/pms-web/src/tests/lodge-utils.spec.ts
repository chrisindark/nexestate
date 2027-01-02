import { describe, expect, it } from 'vitest';
import type { LodgeRoom } from '@nexestate/types';
import {
  AUDIT_ACTION_META,
  HK_META,
  LODGE_TABS,
  RES_STATUS_META,
  addDaysYmdClient,
  buildFloorOptions,
  filterRooms,
  formatAuditTimestamp,
  formatChargeTaxSummary,
  formatHospitalityAuditDiffs,
  groupRoomsByFloor,
  parseGstPercentToBps,
  stayOverdueDays,
  todayKolkataInput,
} from '@nexestate/pms-ui';

function room(overrides: Partial<LodgeRoom> = {}): LodgeRoom {
  return {
    id: 'rm-1',
    organizationId: 'org-1',
    spaceId: null,
    spaceIdentifier: '101',
    spaceDisplayName: 'Deluxe Room',
    propertyId: null,
    propertyName: 'Riverside Lodge',
    buildingId: null,
    buildingName: 'Main Block',
    floorId: 'floor-1',
    floorName: 'First Floor',
    roomCategory: 'deluxe',
    bedCount: 1,
    maxOccupancy: 2,
    baseNightlyRatePaise: 150000,
    isSellable: true,
    operationalStatus: 'available',
    housekeepingStatus: 'clean',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('lodge date and GST helpers', () => {
  it('formats Kolkata dates and adds day offsets across boundaries', () => {
    expect(todayKolkataInput()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(addDaysYmdClient('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysYmdClient('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysYmdClient('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('computes overdue days only for checked-in stays', () => {
    const today = todayKolkataInput();
    expect(stayOverdueDays(today, 'checked_in')).toBe(0);
    expect(stayOverdueDays(addDaysYmdClient(today, -3), 'checked_in')).toBe(3);
    expect(stayOverdueDays(addDaysYmdClient(today, -3), 'confirmed')).toBe(0);
    expect(formatAuditTimestamp('not-a-date')).toBe('not-a-date');
  });

  it('converts GST percentages to basis points', () => {
    expect(parseGstPercentToBps('12')).toBe(1200);
    expect(parseGstPercentToBps('5.5')).toBe(550);
    expect(parseGstPercentToBps('')).toBe(0);
  });
});

describe('lodge room helpers', () => {
  it('filters and groups standalone and property-linked rooms', () => {
    const rooms = [
      room(),
      room({ id: 'rm-2', spaceIdentifier: '102', housekeepingStatus: 'dirty' }),
      room({
        id: 'rm-3',
        spaceIdentifier: '201',
        floorId: 'floor-2',
        floorName: 'Second Floor',
        operationalStatus: 'occupied',
      }),
    ];
    expect(buildFloorOptions(rooms).map((f) => f.id)).toEqual(['floor-1', 'floor-2']);
    expect(filterRooms(rooms, '102', '').map((r) => r.id)).toEqual(['rm-2']);
    expect(filterRooms(rooms, '', 'floor-2').map((r) => r.id)).toEqual(['rm-3']);
    const groups = groupRoomsByFloor(rooms);
    expect(groups[0]).toMatchObject({ cleanVacant: 1, dirty: 1, occupied: 0 });
    expect(groups[1]).toMatchObject({ occupied: 1 });
  });

  it('exposes status, housekeeping, audit metadata and tab constants', () => {
    expect(LODGE_TABS).toEqual(['reservations', 'rooms', 'guests']);
    expect(RES_STATUS_META.checked_in.label).toBe('Checked in');
    expect(HK_META.dirty.variant).toBe('warning');
    expect(AUDIT_ACTION_META.check_in_reverted.variant).toBe('danger');
  });
});

describe('hospitality display helpers', () => {
  it('formats audit field diffs with lookups', () => {
    const diffs = formatHospitalityAuditDiffs(
      {
        roomId: { before: 'rm-1', after: 'rm-2' },
        nightlyRatePaise: { before: 150000, after: 175000 },
        previousCheckedInAt: { before: null, after: '2026-12-30T00:00:00.000Z' },
      },
      { room: (id) => (id === 'rm-1' ? '101' : '102') },
    );
    expect(diffs.map((d) => d.label)).toEqual(['Room', 'Nightly rate']);
    expect(diffs[0]).toMatchObject({ before: '101', after: '102' });
    expect(diffs[1].after).toContain('1,750');
    expect(formatHospitalityAuditDiffs(undefined)).toEqual([]);
  });

  it('builds SAC and GST summaries', () => {
    const summary = formatChargeTaxSummary({
      sacCode: '996311',
      gstRateBps: 1200,
      taxInclusive: false,
      taxablePaise: 100000,
      cgstPaise: 6000,
      sgstPaise: 6000,
      taxPaise: 12000,
    });
    expect(summary).toContain('SAC 996311');
    expect(summary).toContain('GST 12% (excl.)');
    expect(summary).toContain('CGST');
    expect(formatChargeTaxSummary({ sacCode: '996311', gstRateBps: 0, taxPaise: 0 })).toContain('No GST');
    expect(formatChargeTaxSummary({})).toBeNull();
  });
});
