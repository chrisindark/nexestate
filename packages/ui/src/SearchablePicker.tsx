'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Input } from './FormControls';

export interface SearchablePickerOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  searchText?: string;
  disabled?: boolean;
}

export interface SearchablePickerProps {
  options: SearchablePickerOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  maxVisible?: number;
  disabled?: boolean;
  onCreateNew?: () => void;
  createNewLabel?: string;
  ariaLabel?: string;
}

export function SearchablePicker({
  options,
  value,
  onChange,
  placeholder = 'Search...',
  emptyLabel = 'No matches found.',
  maxVisible = 50,
  disabled = false,
  onCreateNew,
  createNewLabel = 'Add new',
  ariaLabel,
}: SearchablePickerProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? options.filter((o) => {
          const hay = `${o.label} ${o.sublabel ?? ''} ${o.badge ?? ''} ${o.searchText ?? ''}`.toLowerCase();
          return hay.includes(q);
        })
      : options;
    return list.slice(0, maxVisible);
  }, [options, query, maxVisible]);

  return (
    <div className="relative space-y-1.5">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search
            className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            type="text"
            aria-label={ariaLabel ?? placeholder}
            disabled={disabled}
            value={open ? query : selected ? selected.label : query}
            onFocus={() => {
              setOpen(true);
              setQuery('');
            }}
            onBlur={() => {
              window.setTimeout(() => setOpen(false), 150);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!open) setOpen(true);
            }}
            placeholder={placeholder}
            className="pl-8"
          />
        </div>
        {onCreateNew && (
          <button
            type="button"
            disabled={disabled}
            onClick={onCreateNew}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{createNewLabel}</span>
          </button>
        )}
      </div>

      {!open && selected?.sublabel && (
        <div className="text-[11px] text-zinc-400 truncate px-1">
          {selected.sublabel}
          {selected.badge ? ` · ${selected.badge}` : ''}
        </div>
      )}

      {open && !disabled && (
        <div
          role="listbox"
          className="absolute z-40 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 p-1 shadow-xl"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-xs text-zinc-500">{emptyLabel}</div>
          ) : (
            filtered.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setQuery('');
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    isSelected
                      ? 'bg-emerald-500/15 text-emerald-200'
                      : 'text-zinc-200 hover:bg-zinc-900'
                  } disabled:opacity-40`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{opt.label}</div>
                    {opt.sublabel && (
                      <div className="truncate text-[11px] text-zinc-400">
                        {opt.sublabel}
                      </div>
                    )}
                  </div>
                  {opt.badge && (
                    <span className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {opt.badge}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
