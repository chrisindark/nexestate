import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { LodgeGuest, LodgeReservation, LodgeRoom, LodgeSummary } from '@nexestate/types';
import { ConfirmProvider, ToastProvider } from '@nexestate/ui';
import {
  AuditTimeline,
  CheckoutSettlementModal,
  ExtendStayModal,
  GuestsTab,
  ReservationFilters,
  RevertCheckInModal,
  formatAuditTimestamp,
  formatHospitalityAuditDiffs,
} from '@nexestate/pms-ui';

vi.mock('next/navigation', () => ({
  usePathname: () => '/lodge',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function render(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <ToastProvider>
      <ConfirmProvider>{node}</ConfirmProvider>
    </ToastProvider>,
  );
}

const room: LodgeRoom = {
  id: 'room-1',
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
};

const guest: LodgeGuest = {
  id: 'guest-1',
  organizationId: 'org-1',
  name: 'Aarav Sharma',
  phone: '+919876543210',
  email: null,
  idProofType: 'Passport',
  idProofNumber: 'P1234567',
  idProofMasked: 'P****567',
  address: 'Mumbai',
  totalStaysCount: 2,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as LodgeGuest;

const reservation: LodgeReservation = {
  id: 'res-1',
  organizationId: 'org-1',
  reservationNumber: 'LRES-0001',
  roomId: 'room-1',
  roomIdentifier: '101',
  propertyName: 'Riverside Lodge',
  guestId: 'guest-1',
  guestName: 'Aarav Sharma',
  guestPhone: '+919876543210',
  checkInDate: '2026-12-30',
  checkOutDate: '2027-01-02',
  nights: 3,
  adultsCount: 1,
  childrenCount: 0,
  nightlyRatePaise: 150000,
  gstRateBps: 1200,
  sacCode: '996311',
  status: 'checked_in',
  totalChargesPaise: 450000,
  totalPaymentsPaise: 200000,
  balanceDuePaise: 250000,
  registeredGuestsCount: 1,
  missingGuestIdCount: 1,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
  auditLogs: [
    {
      id: 'audit-1',
      reservationId: 'res-1',
      action: 'updated',
      actorUserId: 'user-1',
      actorName: 'Owner',
      actorEmail: 'owner@example.com',
      changes: { nightlyRatePaise: { before: 140000, after: 150000 } },
      createdAt: '2026-12-30T10:00:00.000Z',
    } as never,
  ],
} as LodgeReservation;

describe('extracted Lodge components', () => {
  it('renders reservation filters and guards active selections', () => {
    const html = render(
      <ReservationFilters
        viewFilter="arrivals"
        onViewFilterChange={() => undefined}
        statusFilter="checked_in"
        onStatusFilterChange={() => undefined}
      />,
    );
    expect(html).toContain('Filter reservation view');
    expect(html).toContain('Filter reservation status');
    expect(html).toContain('Arrivals today');
    expect(html).toContain('Checked in');
  });

  it('renders guests tab with ID reveal and vault entry points', () => {
    const html = render(
      <GuestsTab
        guests={[guest]}
        guestSearch=""
        onGuestSearchChange={() => undefined}
        canManageLodge
        onAddGuest={() => undefined}
        onOpenGuestIds={() => undefined}
      />,
    );
    expect(html).toContain('Aarav Sharma');
    expect(html).toContain('P****567');
    expect(html).toContain('Reveal');
    expect(html).toContain('IDs');
  });

  it('renders the audit timeline with field diffs', () => {
    const html = render(<AuditTimeline logs={reservation.auditLogs} rooms={[room]} />);
    expect(html).toContain('Activity &amp; audit trail');
    expect(html).toContain('Amended');
    expect(html).toContain('Nightly rate');
    expect(formatAuditTimestamp('2026-12-30T10:00:00.000Z').length).toBeGreaterThan(0);
    expect(formatHospitalityAuditDiffs({ notes: { before: 'a', after: 'b' } })[0].label).toBe('Notes');
  });

  it('renders extend, revert check-in, and checkout settlement modals', () => {
    const extend = render(
      <ExtendStayModal reservation={reservation} onClose={() => undefined} onUpdated={() => undefined} onDataChanged={() => undefined} />,
    );
    expect(extend).toContain('Extend stay');
    expect(extend).toContain('New check-out date');
    const revert = render(
      <RevertCheckInModal reservation={reservation} onClose={() => undefined} onUpdated={() => undefined} onDataChanged={() => undefined} />,
    );
    expect(revert).toContain('Revert check-in');
    expect(revert).toContain('Confirm revert check-in');
    const checkout = render(
      <CheckoutSettlementModal reservation={reservation} onClose={() => undefined} onUpdated={() => undefined} onDataChanged={() => undefined} />,
    );
    expect(checkout).toContain('Check out');
  });

  it('exports summary-friendly types and keeps components renderable when closed', () => {
    const num: LodgeSummary = {
      asOfDate: '2027-01-02',
      timezone: 'Asia/Kolkata',
      totalRooms: 1,
      sellableRooms: 1,
      availableRooms: 1,
      occupiedRooms: 0,
      maintenanceRooms: 0,
      dirtyRooms: 0,
      occupancyPercent: 0,
      arrivalsTodayCount: 0,
      departuresTodayCount: 0,
      inHouseCount: 0,
      confirmedUpcomingCount: 0,
      collectedThisMonthPaise: 0,
      totalOutstandingFolioPaise: 0,
    };
    expect(num.totalRooms).toBe(1);
    const closed = render(
      <ExtendStayModal reservation={null} onClose={() => undefined} onUpdated={() => undefined} onDataChanged={() => undefined} />,
    );
    expect(closed).not.toContain('LRES-0001');
  });
});
