'use client';

import React from 'react';
import type { LodgeReservationStatus } from '@nexestate/types';
import { Select } from '@nexestate/ui';
import { RES_STATUS_META, type ResViewFilter } from './utils';

export interface ReservationFiltersProps {
  viewFilter: ResViewFilter;
  onViewFilterChange: (value: ResViewFilter) => void;
  statusFilter: 'all' | LodgeReservationStatus;
  onStatusFilterChange: (value: 'all' | LodgeReservationStatus) => void;
}

const VIEW_OPTIONS: Array<[ResViewFilter, string]> = [
  ['all', 'All stays'],
  ['arrivals', 'Arrivals today'],
  ['in_house', 'In-house now'],
  ['departures', 'Departures today'],
];

export function ReservationFilters({
  viewFilter,
  onViewFilterChange,
  statusFilter,
  onStatusFilterChange,
}: ReservationFiltersProps) {
  return (
    <>
      <Select
        value={viewFilter}
        onChange={(e) => onViewFilterChange(e.target.value as ResViewFilter)}
        aria-label="Filter reservation view"
        className="w-40"
      >
        {VIEW_OPTIONS.map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </Select>
      <Select
        value={statusFilter}
        onChange={(e) => onStatusFilterChange(e.target.value as 'all' | LodgeReservationStatus)}
        aria-label="Filter reservation status"
        className="w-40"
      >
        <option value="all">All statuses</option>
        {(Object.keys(RES_STATUS_META) as LodgeReservationStatus[]).map((status) => (
          <option key={status} value={status}>{RES_STATUS_META[status].label}</option>
        ))}
      </Select>
    </>
  );
}
