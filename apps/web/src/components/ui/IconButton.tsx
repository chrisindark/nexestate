'use client';

import React from 'react';

export type IconButtonVariant = 'ghost' | 'secondary' | 'danger';

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  ghost:
    'bg-transparent hover:bg-zinc-800/80 text-zinc-400 hover:text-zinc-100 border border-transparent',
  secondary:
    'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800',
  danger:
    'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-rose-200 border border-rose-500/20',
};

export interface IconButtonProps
  extends Omit<React.ComponentPropsWithRef<'button'>, 'aria-label'> {
  'aria-label': string;
  variant?: IconButtonVariant;
}

export function IconButton({
  variant = 'ghost',
  type = 'button',
  className = '',
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 p-2 rounded-[10px] transition-colors cursor-pointer active:translate-y-px disabled:opacity-50 disabled:pointer-events-none disabled:active:translate-y-0 ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}
