import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  DormAllocation,
  DormBed,
  DormResident,
  DormRoom,
  Space,
} from '@nexestate/types';
import { ConfirmProvider, ToastProvider } from '@nexestate/ui';
import {
  AllocationFilters,
  AllocationList,
  DormBedModal,
  DormRoomModal,
  EditAllocationModal,
  ExtendAllocationModal,
  MoveOutSettlementModal,
  NewAllocationModal,
  NewResidentModal,
  RevertMoveInModal,
  RoomsAndBedsTab,
  TransferBedModal,
  VoidFeeChargeModal,
  ResidentsTab,
} from '@nexestate/pms-ui';

function render(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <ToastProvider>
      <ConfirmProvider>{node}</ConfirmProvider>
    </ToastProvider>,
  );
}

const bed: DormBed = {
  id: 'bed-1',
  organizationId: 'org-1',
  spaceId: null,
  dormRoomId: 'room-1',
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
};

const secondBed: DormBed = {
  ...bed,
  id: 'bed-2',
  bedIdentifier: 'B-02',
  spaceIdentifier: 'DORM-102',
  dormRoomId: 'room-2',
  roomLabel: 'Hall B',
};

const room: DormRoom = {
  id: 'room-1',
  organizationId: 'org-1',
  spaceId: null,
  roomNumber: '101',
  roomName: 'Hall A',
  roomLabel: 'Hall A',
  propertyId: null,
  propertyName: null,
  buildingId: null,
  buildingName: 'Main Block',
  floorId: 'floor-1',
  floorName: 'Ground Floor',
  genderPolicy: 'mixed',
  operationalStatus: 'available',
  housekeepingStatus: 'clean',
  bedCount: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const resident: DormResident = {
  id: 'res-1',
  organizationId: 'org-1',
  name: 'Asha Rao',
  phone: '+919876543210',
  idProofType: 'Aadhaar',
  idProofNumber: 'XXXX1234',
  idProofMasked: 'XXXX-1234',
  idProofLast4: '1234',
  hasIdProof: true,
  guardianOrOrg: 'Pune University',
  status: 'active',
  activeAllocationId: 'alloc-1',
  activeBedIdentifier: 'B-01',
  totalAllocationsCount: 2,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const activeAllocation: DormAllocation = {
  id: 'alloc-1',
  organizationId: 'org-1',
  allocationNumber: 'DORM-ALC-0001',
  bedId: 'bed-1',
  businessId: null,
  propertyId: null,
  bedIdentifier: 'B-01',
  roomLabel: 'Hall A',
  residentId: 'res-1',
  residentName: 'Asha Rao',
  residentPhone: '+919876543210',
  previousAllocationId: null,
  startDate: '2027-01-01',
  endDate: '2027-02-01',
  billingCycle: 'monthly',
  feeAmountPaise: 500000,
  securityDepositPaise: 500000,
  depositPaidPaise: 500000,
  dueDay: 5,
  sacCode: '996311',
  gstRateBps: 0,
  taxInclusive: false,
  status: 'active',
  totalChargesPaise: 500000,
  totalPaymentsPaise: 0,
  balanceDuePaise: 500000,
  missingResidentId: false,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
};

const reservedAllocation: DormAllocation = {
  ...activeAllocation,
  id: 'alloc-2',
  allocationNumber: 'DORM-ALC-0002',
  status: 'reserved',
  endDate: null,
  missingResidentId: true,
  residentName: 'Rahul Verma',
  residentPhone: null,
};

const space: Space = {
  id: 'space-1',
  organizationId: 'org-1',
  floorId: 'floor-1',
  identifier: 'S-101',
  displayName: 'Accommodation 101',
  spaceType: 'accommodation',
  status: 'available',
  propertyName: 'Riverside',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('dormitory allocation list', () => {
  it('renders status filters and guards active selections', () => {
    const html = render(
      <AllocationFilters statusFilter="active" onStatusFilterChange={() => undefined} />,
    );
    expect(html).toContain('aria-label="Filter allocation status"');
    expect(html).toContain('All statuses');
    expect(html).toContain('Moved out');
  });

  it('keeps active allocation rows bounded like lodge rows', () => {
    const html = render(
      <AllocationList
        allocations={[activeAllocation, reservedAllocation]}
        canManageDormAllocation={() => true}
        onOpenIds={() => undefined}
        onOpenLedger={() => undefined}
        onExtend={() => undefined}
        onAction={() => undefined}
        onEdit={() => undefined}
        onRevertMoveIn={() => undefined}
        onTransfer={() => undefined}
        onMoveOut={() => undefined}
      />,
    );
    // Bounded scrollable first column + sticky right action rail on desktop.
    expect(html).toContain('max-h-44 overflow-y-auto overscroll-contain pr-2');
    expect(html).toContain('lg:sticky lg:right-0 lg:top-4 lg:w-80 lg:self-start');
    expect(html).toContain('DORM-ALC-0001');
    expect(html).toContain('Asha Rao');
    expect(html).toContain('Standalone dorm');
    expect(html).toContain('Ledger');
    expect(html).toContain('Revert move-in');
    expect(html).toContain('Transfer');
    expect(html).toContain('Move out');
    expect(html).toContain('ID missing');
    expect(html).toContain('Move in');
    expect(html).toContain('Cancel');
  });
});

describe('extracted dormitory tabs', () => {
  it('renders residents with ID reveal and document vault entry points', () => {
    const html = render(
      <ResidentsTab
        residents={[resident]}
        residentSearch=""
        onResidentSearchChange={() => undefined}
        canManageDorm
        onAddResident={() => undefined}
        onOpenDocs={() => undefined}
      />,
    );
    expect(html).toContain('Asha Rao');
    expect(html).toContain('B-01');
    expect(html).toContain('XXXX-1234');
    expect(html).toContain('Reveal');
    expect(html).toContain('ID documents');
  });

  it('renders rooms, bed list, and vacancy controls', () => {
    const html = render(
      <RoomsAndBedsTab
        rooms={[room]}
        beds={[bed]}
        onAddRoom={() => undefined}
        onEditRoom={() => undefined}
        onAddBed={() => undefined}
        onEditBed={() => undefined}
        onNewAllocation={() => undefined}
        onDataChanged={() => undefined}
      />,
    );
    expect(html).toContain('Dormitory rooms (1)');
    expect(html).toContain('Hall A');
    expect(html).toContain('1 bed(s)');
    expect(html).toContain('Floor grid');
    expect(html).toContain('Check vacant beds');
    expect(html).toContain('B-01 · Hall A');
  });
});

describe('dormitory room, bed, and resident modals', () => {
  it('renders room and bed editors with standalone and space-linked modes', () => {
    const roomHtml = render(
      <DormRoomModal
        open
        editingRoom={null}
        unconfiguredSpaces={[space]}
        businesses={[]}
        onClose={() => undefined}
        onSaved={() => undefined}
      />,
    );
    expect(roomHtml).toContain('Configure dormitory room');
    expect(roomHtml).toContain('Standalone room');
    expect(roomHtml).toContain('Link property space (1)');
    expect(roomHtml).toContain('Save room');

    const bedHtml = render(
      <DormBedModal
        open
        editingBed={null}
        initialRoomId="room-1"
        rooms={[room]}
        onClose={() => undefined}
        onSaved={() => undefined}
      />,
    );
    expect(bedHtml).toContain('Configure dormitory bed');
    expect(bedHtml).toContain('Bed code / identifier');
    expect(bedHtml).toContain('Monthly fee (₹)');

    const residentHtml = render(
      <NewResidentModal open onClose={() => undefined} onSaved={() => undefined} />,
    );
    expect(residentHtml).toContain('Add dormitory resident');
    expect(residentHtml).toContain('Save resident');
  });
});

describe('dormitory allocation, transfer, settlement, and ledger modals', () => {
  it('renders the allocation editor and new allocation flow', () => {
    const newHtml = render(
      <NewAllocationModal
        open
        prefillBedId="bed-1"
        beds={[bed, secondBed]}
        residents={[resident]}
        onClose={() => undefined}
        onSaved={() => undefined}
        onResidentCreated={() => undefined}
      />,
    );
    expect(newHtml).toContain('Allocate dormitory bed');
    expect(newHtml).toContain('Confirm allocation');
    expect(newHtml).toContain('Select dormitory bed');
    expect(newHtml).toContain('Select resident');
    expect(newHtml).toContain('Tax / GST Rate (%)');

    const editHtml = render(
      <EditAllocationModal
        allocation={activeAllocation}
        beds={[bed, secondBed]}
        canManage
        onClose={() => undefined}
        onUpdated={() => undefined}
        onDataChanged={() => undefined}
      />,
    );
    expect(editHtml).toContain('Edit allocation');
    expect(editHtml).toContain('Save changes');
    expect(editHtml).toContain('Reason for amendment');
  });

  it('renders transfer, revert, extend, move-out, and void-charge modals', () => {
    const transferHtml = render(
      <TransferBedModal
        allocation={activeAllocation}
        beds={[bed, secondBed]}
        onClose={() => undefined}
        onDataChanged={() => undefined}
      />,
    );
    expect(transferHtml).toContain('Transfer Asha Rao');
    expect(transferHtml).toContain('Select vacant bed...');
    expect(transferHtml).toContain('DORM-102 (Hall B)');
    expect(transferHtml).toContain('Confirm transfer');

    const revertHtml = render(
      <RevertMoveInModal
        allocation={activeAllocation}
        onClose={() => undefined}
        onUpdated={() => undefined}
        onDataChanged={() => undefined}
      />,
    );
    expect(revertHtml).toContain('Revert move-in');
    expect(revertHtml).toContain('Confirm revert move-in');

    const extendHtml = render(
      <ExtendAllocationModal
        allocation={activeAllocation}
        onClose={() => undefined}
        onUpdated={() => undefined}
        onDataChanged={() => undefined}
      />,
    );
    expect(extendHtml).toContain('Extend stay');
    expect(extendHtml).toContain('New end date');
    expect(extendHtml).toContain('Keep open-ended');

    const moveOutHtml = render(
      <MoveOutSettlementModal
        allocation={activeAllocation}
        onClose={() => undefined}
        onUpdated={() => undefined}
        onDataChanged={() => undefined}
      />,
    );
    expect(moveOutHtml).toContain('Move out');
    expect(moveOutHtml).toContain('Move-out date');
    expect(moveOutHtml).toContain('Confirm move out');

    const voidHtml = render(
      <VoidFeeChargeModal
        target={{ id: 'charge-1', chargeNumber: 'DORM-CHG-0001' }}
        onClose={() => undefined}
        onVoided={() => undefined}
      />,
    );
    expect(voidHtml).toContain('Void fee charge');
    expect(voidHtml).toContain('DORM-CHG-0001');
    expect(voidHtml).toContain('Confirm void charge');
  });
});
