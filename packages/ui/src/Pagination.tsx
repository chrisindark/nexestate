'use client';

import React from 'react';
import { Button } from './Button';
import { Select } from './FormControls';

export interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  className?: string;
}

export function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  itemLabel = 'Items per page',
  className = '',
}: PaginationProps) {
  if (total <= 0) {
    return null;
  }

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-zinc-400 ${className}`.trim()}
    >
      <span className="tabular-nums">
        Showing {start}–{end} of {total}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={String(pageSize)}
          onChange={(e) => {
            onPageSizeChange(Number.parseInt(e.target.value, 10));
          }}
          aria-label={itemLabel}
          className="w-28"
        >
          {pageSizeOptions.map((option) => (
            <option key={option} value={String(option)}>
              {option} / page
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
          >
            Previous
          </Button>
          <span className="px-2 tabular-nums">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          >
            Next
          </Button>
        </div>
      </div>
    </nav>
  );
}
