'use client';

import React from 'react';

const CONTROL_BASE =
  'w-full min-w-0 max-w-full min-h-11 rounded-xl border bg-zinc-950 px-3.5 py-2.5 text-base sm:text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

const CONTROL_STATE_DEFAULT =
  'border-zinc-800 focus:border-emerald-500';

const CONTROL_STATE_ERROR =
  'border-rose-500/70 focus:border-rose-400';

export interface InputProps extends React.ComponentPropsWithRef<'input'> {
  hasError?: boolean;
}

export function Input({
  hasError = false,
  className = '',
  ...props
}: InputProps) {
  return (
    <input
      aria-invalid={hasError || props['aria-invalid'] || undefined}
      className={`${CONTROL_BASE} ${hasError ? CONTROL_STATE_ERROR : CONTROL_STATE_DEFAULT} ${className}`.trim()}
      {...props}
    />
  );
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export function Select({
  hasError = false,
  className = '',
  children,
  ...props
}: SelectProps) {
  return (
    <select
      aria-invalid={hasError || props['aria-invalid'] || undefined}
      className={`${CONTROL_BASE} ${hasError ? CONTROL_STATE_ERROR : CONTROL_STATE_DEFAULT} cursor-pointer ${className}`.trim()}
      {...props}
    >
      {children}
    </select>
  );
}

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export function Textarea({
  hasError = false,
  className = '',
  ...props
}: TextareaProps) {
  return (
    <textarea
      aria-invalid={hasError || props['aria-invalid'] || undefined}
      className={`${CONTROL_BASE} min-h-24 resize-y ${hasError ? CONTROL_STATE_ERROR : CONTROL_STATE_DEFAULT} ${className}`.trim()}
      {...props}
    />
  );
}
