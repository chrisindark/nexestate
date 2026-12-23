'use client';

import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface TabItem<T extends string> {
  id: T;
  label: React.ReactNode;
  icon?: LucideIcon;
  title?: string;
}

export interface TabBarProps<T extends string> {
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}

/** Shared tab strip: horizontally scrollable on small screens, no duplicated active-state classes. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className = '',
}: TabBarProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`flex items-center gap-1 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/90 p-1 ${className}`.trim()}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={tab.title}
            onClick={() => onChange(tab.id)}
            className={`flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-semibold transition-colors cursor-pointer active:translate-y-px sm:min-h-9 sm:px-3 ${
              active
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
            }`}
          >
            {Icon && (
              <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden="true" />
            )}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
