'use client';

import React, { useRef } from 'react';
import { CalendarDays } from 'lucide-react';
import { Input, type InputProps } from './FormControls';

export type DateInputProps = Omit<InputProps, 'type'>;

function formatDateDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

export function DateInput({
  value,
  onChange,
  className = '',
  disabled,
  readOnly,
  title = 'YYYY-MM-DD, India time (IST)',
  ...props
}: DateInputProps) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const stringValue = value === undefined || value === null ? '' : String(value);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!onChange || readOnly || disabled) return;
    e.currentTarget.value = formatDateDigits(e.currentTarget.value);
    onChange(e);
  };

  const openPicker = () => {
    if (disabled || readOnly) return;
    try {
      pickerRef.current?.showPicker();
    } catch {
      pickerRef.current?.focus();
    }
  };

  return (
    <div className="relative min-w-0 w-full">
      <Input
        {...props}
        type="text"
        value={stringValue}
        onChange={handleTextChange}
        disabled={disabled}
        readOnly={readOnly}
        title={title}
        inputMode="numeric"
        pattern="\d{4}-\d{2}-\d{2}"
        placeholder="YYYY-MM-DD"
        className={`pr-10 font-mono tabular-nums ${className}`.trim()}
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled || readOnly}
        aria-label="Open calendar"
        className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-emerald-400 disabled:opacity-40"
      >
        <CalendarDays className="h-4 w-4" aria-hidden="true" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={stringValue}
        onChange={onChange}
        className="pointer-events-none sr-only left-0 top-0"
      />
    </div>
  );
}
