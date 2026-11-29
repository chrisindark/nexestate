import React from 'react';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';

export interface GuideStep {
  label: string;
  href?: string;
}

export interface GuideStepsProps {
  steps: GuideStep[];
  current?: number;
  title?: string;
  description?: string;
  className?: string;
}

export function GuideSteps({
  steps,
  current = 0,
  title = 'How this works',
  description,
  className = '',
}: GuideStepsProps) {
  return (
    <div
      className={`rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.04] px-4 py-3.5 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-zinc-100">{title}</p>
        {description && <p className="text-xs text-zinc-400">{description}</p>}
      </div>
      <ol className="mt-3 flex flex-wrap items-center gap-2 sm:gap-3">
        {steps.map((step, index) => {
          const done = index < current;
          const active = index === current;
          const content = (
            <>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  done
                    ? 'bg-emerald-500 text-zinc-950'
                    : active
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : index + 1}
              </span>
              <span
                className={`text-xs font-medium sm:text-sm ${
                  active ? 'text-zinc-100' : 'text-zinc-400'
                }`}
              >
                {step.label}
              </span>
            </>
          );

          return (
            <React.Fragment key={`${step.label}-${index}`}>
              <li className="flex items-center gap-2">
                {step.href ? (
                  <Link
                    href={step.href}
                    className="inline-flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:text-emerald-300"
                  >
                    {content}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-2 px-1.5 py-1">{content}</span>
                )}
              </li>
              {index < steps.length - 1 && (
                <ArrowRight className="hidden h-4 w-4 text-zinc-600 sm:block" aria-hidden="true" />
              )}
            </React.Fragment>
          );
        })}
      </ol>
    </div>
  );
}
