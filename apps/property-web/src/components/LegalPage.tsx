import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { LEGAL } from '@/lib/legal';
import { LegalLinks } from './LegalLinks';

export interface LegalSection {
  id: string;
  title: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
}

function LegalText({ text }: { text: string }) {
  const isDraft = text.includes('[TODO');
  return (
    <p
      className={`text-sm leading-7 text-pretty ${
        isDraft
          ? 'border-l-2 border-amber-500/60 bg-amber-500/5 py-1 pl-3 text-amber-200/90'
          : 'text-zinc-300'
      }`}
    >
      {text}
    </p>
  );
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
        className="mb-8 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-200"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="text-xs leading-6">
          Draft for review only. Text marked{' '}
          <code className="font-mono text-[11px]">[TODO: ...]</code> must be
          completed and this policy reviewed by qualified counsel before it is
          published to customers.
        </p>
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
              <LegalText key={index} text={text} />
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
