import React from 'react';
import Link from 'next/link';
import { LEGAL_LINKS } from '@/lib/legal';

export function LegalLinks({
  className = '',
}: {
  className?: string;
}) {
  return (
    <nav aria-label="Legal documents" className={className}>
      <ul className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
        {LEGAL_LINKS.map((link, index) => (
          <li key={link.href} className="flex items-center gap-1.5">
            {index > 0 && (
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
            )}
            <Link
              href={link.href}
              className="text-xs text-zinc-400 hover:text-emerald-400 hover:underline"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
