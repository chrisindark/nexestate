'use client';

import React from 'react';

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
  description?: string;
}

export function Checkbox({
  label,
  description,
  className = '',
  id,
  ...props
}: CheckboxProps) {
  const control = (
    <input
      id={id}
      type="checkbox"
      className={`h-4 w-4 shrink-0 rounded border border-zinc-600 bg-zinc-950 text-emerald-600 accent-emerald-500 transition-colors cursor-pointer disabled:opacity-50 ${className}`.trim()}
      {...props}
    />
  );

  if (!label && !description) return control;

  return (
    <label htmlFor={id} className="flex min-h-11 items-start gap-2.5 cursor-pointer">
      <span className="pt-0.5">{control}</span>
      <span className="min-w-0 space-y-0.5">
        {label && <span className="block text-xs font-medium text-zinc-300">{label}</span>}
        {description && <span className="block text-[11px] text-zinc-400">{description}</span>}
      </span>
    </label>
  );
}
