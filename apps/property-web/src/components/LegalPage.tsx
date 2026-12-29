import React from 'react';
import { Info } from 'lucide-react';
import { LEGAL } from '@/lib/legal';
import { LegalLinks } from './LegalLinks';

export interface LegalSection {
  id: string;
  title: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
}

export function LegalPage({
  title,
  summary,
  sections,
}: {
  title: string;
  summary: string;
  sections: readonly LegalSection[];
}) {
  return (
    <article className="w-full max-w-3xl mx-auto px-6 py-10 sm:py-14">
      <div
        role="note"
        className="mb-8 flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-200"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="text-xs leading-6">{LEGAL.betaNotice}</p>
      </div>

      <header className="space-y-3 border-b border-zinc-800 pb-7">
        <h1 className="text-2xl font-semibold text-zinc-50 sm:text-3xl">
          {title}
        </h1>
        <p className="text-sm leading-7 text-zinc-400">{summary}</p>
        <p className="text-xs text-zinc-500">
          Effective: {LEGAL.effectiveDate} · Last updated: {LEGAL.lastUpdated}
        </p>
      </header>

      <nav aria-label="On this page" className="py-6">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
          On this page
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
          {sections.map((section) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="text-xs text-emerald-400 hover:underline"
              >
                {section.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="space-y-10">
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-6 space-y-3">
            <h2 className="text-lg font-semibold text-zinc-100">
              {section.title}
            </h2>
            {section.paragraphs?.map((text, index) => (
              <p
                key={index}
                className="text-sm leading-7 text-pretty text-zinc-300"
              >
                {text}
              </p>
            ))}
            {section.bullets && (
              <ul className="list-disc space-y-1.5 pl-5 text-sm leading-7 text-zinc-300 marker:text-emerald-500/70">
                {section.bullets.map((text, index) => (
                  <li key={index}>{text}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <footer className="mt-12 space-y-4 border-t border-zinc-800 pt-6">
        <p className="text-center text-xs leading-6 text-zinc-400">
          Questions about this policy: {LEGAL.grievanceEmail} ·{' '}
          {LEGAL.grievanceOfficer}, {LEGAL.entityName},{' '}
          {LEGAL.registeredAddress}
        </p>
        <LegalLinks />
      </footer>
    </article>
  );
}
