'use client';

import React from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500/40',
  secondary:
    'bg-zinc-900 hover:bg-zinc-800 text-zinc-100 border border-zinc-800',
  ghost:
    'bg-transparent hover:bg-zinc-900 text-zinc-300 hover:text-white border border-transparent',
  danger:
    'bg-rose-600 hover:bg-rose-700 text-white border border-rose-500/40',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-11 sm:min-h-9 px-3 py-1.5 text-xs rounded-[10px]',
  md: 'min-h-10 px-4 py-2 text-sm rounded-xl',
  lg: 'min-h-11 px-5 py-2.5 text-sm rounded-xl',
};

const BASE_CLASSES =
  'inline-flex items-center justify-center gap-2 font-semibold transition-colors cursor-pointer active:translate-y-px disabled:opacity-50 disabled:pointer-events-none disabled:active:translate-y-0 select-none';

export interface ButtonProps extends React.ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  type = 'button',
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${BASE_CLASSES} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

export interface LinkButtonProps extends Omit<React.ComponentPropsWithoutRef<typeof Link>, 'className'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

export function LinkButton({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: LinkButtonProps) {
  return (
    <Link
      className={`${BASE_CLASSES} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...props}
    >
      {children}
    </Link>
  );
}
