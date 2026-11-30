'use client';

import React, { useId } from 'react';
import { CircleHelp } from 'lucide-react';

export interface InfoHintProps {
  text: string;
  label?: string;
  className?: string;
}

export function InfoHint({
  text,
  label = 'More information',
  className = '',
}: InfoHintProps) {
  const id = useId();

  return (
    <span className={`group relative inline-flex align-middle ${className}`.trim()}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full text-zinc-500 transition-colors hover:text-emerald-400 focus-visible:text-emerald-400 cursor-help sm:h-5 sm:w-5"
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 hidden w-64 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-left text-xs leading-relaxed text-zinc-200 shadow-xl group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}
