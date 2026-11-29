import React from 'react';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: CardPadding;
}

export function Card({
  padding = 'md',
  className = '',
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-zinc-800/90 bg-surface-1 ${PADDING_CLASSES[padding]} ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}

export type BadgeVariant = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-zinc-800/80 text-zinc-300 border-zinc-700/80',
  accent: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  warning: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  danger: 'bg-rose-500/10 text-rose-300 border-rose-500/25',
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({
  variant = 'neutral',
  className = '',
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-tight ${BADGE_CLASSES[variant]} ${className}`.trim()}
      {...props}
    >
      {children}
    </span>
  );
}

export function Skeleton({
  className = '',
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-xl border border-zinc-800/60 bg-zinc-900/70 ${className}`.trim()}
      {...props}
    />
  );
}
