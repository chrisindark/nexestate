'use client';

import React from 'react';
import Link from 'next/link';
import { Building2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';

const ADMIN_SECTIONS = [
  {
    href: '/admin/accounts',
    icon: ShieldCheck,
    title: 'Account approvals',
    description:
      'Vouch for new owners, suspend access, and start audited view-as (impersonation) sessions for support.',
  },
  {
    href: '/admin/organizations',
    icon: Building2,
    title: 'Organizations & quotas',
    description:
      'Manage every workspace plan tier (free / starter / pro), complimentary billing-exempt access, and current usage.',
  },
] as const;

export default function AdminDashboardPage() {
  const { profile } = useAuth();

  if (profile && !profile.isPlatformAdmin) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <p className="text-sm text-zinc-400">Platform administrator access required.</p>
      </main>
    );
  }

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl space-y-5 px-4 py-8 sm:px-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100">Admin dashboard</h1>
        <p className="text-sm text-zinc-400">
          Platform controls for Nexestate. Visible only to platform administrators.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {ADMIN_SECTIONS.map((section) => {
          const Icon = section.icon;
          return (
            <Link
              key={section.href}
              href={section.href}
              className="group rounded-xl border border-zinc-800 bg-zinc-900/40 p-5 transition-colors hover:border-emerald-500/40 hover:bg-zinc-900/70"
            >
              <div className="flex items-center gap-2.5">
                <Icon className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-zinc-100 group-hover:text-emerald-300">
                  {section.title}
                </h2>
              </div>
              <p className="mt-2 text-sm leading-6 text-zinc-400">{section.description}</p>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
