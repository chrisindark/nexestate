import React from 'react';
import Link from 'next/link';
import { ExternalAppLink } from '@/components/ExternalAppLink';
import { getPmsUrl, getPosUrl } from '@/lib/cross-app';
import {
  ArrowRight,
  Bed,
  BedDouble,
  BookOpen,
  Briefcase,
  Building2,
  CircleDollarSign,
  FileText,
  IndianRupee,
  KeyRound,
  Landmark,
  ShieldCheck,
  ShoppingBag,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Badge, Card, GuideSteps, PageHeader } from '@/components/ui';
import { SupportSection } from '@/components/SupportSection';

interface GlossaryItem {
  icon: LucideIcon;
  term: string;
  plain: string;
  example: string;
  href: string;
  external?: { app: 'pos' | 'pms'; path: string };
}

const GLOSSARY: GlossaryItem[] = [
  {
    icon: Building2,
    term: 'Property',
    plain: 'A physical place you own or manage, like a complex or estate.',
    example: 'Example: “Sunrise Complex” on MG Road.',
    href: '/properties',
  },
  {
    icon: Building2,
    term: 'Building / Floor / Space',
    plain: 'A property contains buildings, buildings contain floors, and floors contain spaces.',
    example: 'Example: Block A → Ground Floor → Shop G-01.',
    href: '/properties',
  },
  {
    icon: Briefcase,
    term: 'Business',
    plain: 'A shop or operation that uses a space, whether you run it or someone else does.',
    example: 'Example: a snack shop, cafe, or lodge.',
    href: '/businesses',
  },
  {
    icon: Users,
    term: 'Tenant',
    plain: 'A person or company that rents a space from you and pays rent.',
    example: 'Example: a resident in Flat 201 or a shop owner.',
    href: '/tenants',
  },
  {
    icon: FileText,
    term: 'Lease',
    plain: 'The agreement that says who rents which space, for how long, and for how much.',
    example: 'Example: 12-month lease at ₹25,000 per month.',
    href: '/leases',
  },
  {
    icon: IndianRupee,
    term: 'Rent bill',
    plain: 'A monthly charge created from an active lease.',
    example: 'Example: November rent for Shop G-01.',
    href: '/rent',
  },
  {
    icon: ShoppingBag,
    term: 'Bill',
    plain: 'A sale recorded at the shop counter in the POS app. It is also called a receipt when printed.',
    example: 'Example: 2 packets of chips sold for ₹50.',
    href: '/businesses',
    external: { app: 'pos', path: '/pos' },
  },
  {
    icon: BedDouble,
    term: 'Lodge stay',
    plain: 'A room booking with guest records, check-in/out, and folio payments, managed in the PMS app.',
    example: 'Example: Room 101 for 2 nights from Friday.',
    href: '/businesses',
    external: { app: 'pms', path: '/lodge' },
  },
  {
    icon: Bed,
    term: 'Dormitory bed',
    plain: 'A bed allocated to a resident with recurring fees and deposits, managed in the PMS app.',
    example: 'Example: Upper bunk B-04 for the semester.',
    href: '/businesses',
    external: { app: 'pms', path: '/dormitory' },
  },
  {
    icon: Landmark,
    term: 'Transaction',
    plain: 'Any money movement recorded in the finance ledger: income, expense, transfer, or refund.',
    example: 'Example: ₹500 cash deposit from a sale.',
    href: '/finance',
  },
  {
    icon: CircleDollarSign,
    term: 'Reconciliation',
    plain: 'Matching money you expected with money actually counted or recorded.',
    example: 'Example: comparing drawer cash with bills and expenses.',
    href: '/finance',
  },
];

export default function HelpPage() {
  return (
    <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
      <PageHeader
        title="Help & glossary"
        description="Plain-language explanations for every part of Nexestate. No prior property or shop software experience needed."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Help' }]}
      />

      <Card padding="lg" className="space-y-5">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-zinc-100">The typical journey</h2>
          <p className="text-sm text-zinc-400">
            Most customers follow these steps in order. You can jump in anywhere.
          </p>
        </div>
        <GuideSteps
          title="Property to daily money"
          description="Start at the top and work down."
          steps={[
            { label: 'Add a property', href: '/properties' },
            { label: 'Add buildings, floors, spaces', href: '/properties' },
            { label: 'Add businesses or tenants', href: '/businesses' },
            { label: 'Create leases', href: '/leases' },
            { label: 'Track money in Finance', href: '/finance' },
          ]}
        />
      </Card>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-zinc-100">Glossary</h2>
          <Badge variant="accent">{GLOSSARY.length} terms</Badge>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {GLOSSARY.map((item) => {
            const Icon = item.icon;
            const externalHref = !item.external
              ? null
              : item.external.app === 'pos'
                ? getPosUrl(item.external.path)
                : getPmsUrl(item.external.path);
            return (
              <Card key={item.term} padding="md" className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-semibold text-zinc-100">{item.term}</h3>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-zinc-300">{item.plain}</p>
                <p className="text-xs leading-relaxed text-zinc-500">{item.example}</p>
                <ExternalAppLink
                  href={externalHref}
                  fallbackHref={item.href}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 transition-colors hover:text-emerald-300"
                >
                  Open {item.term.toLowerCase()}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </ExternalAppLink>
              </Card>
            );
          })}
        </div>
      </div>

      <Card id="two-factor-authentication" padding="lg" className="space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-zinc-100">
              Two-factor authentication (2FA)
            </h2>
            <p className="text-sm text-zinc-400">
              A second step at sign-in that keeps your workspace safe even if a
              password is stolen. We use an authenticator app, not SMS.
            </p>
          </div>
        </div>

        <GuideSteps
          title="How to set it up"
          description="About two minutes"
          steps={[
            { label: 'Install an authenticator app' },
            { label: 'Scan the QR code' },
            { label: 'Enter the 6-digit code' },
            { label: 'Save your recovery codes', href: '/settings/two-factor' },
          ]}
        />

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-zinc-100">At every sign-in</h3>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">
              After your password, open the authenticator app and enter the
              current six-digit code. Codes change every 30 seconds.
            </p>
          </div>
          <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-zinc-100">Lost your device?</h3>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">
              On the two-factor screen choose <strong>Recovery code</strong> and
              enter one unused code. Each code works once. Store them in a
              password manager or on paper, never in the same place as your phone.
            </p>
          </div>
          <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-zinc-100">Manage or turn it off</h3>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">
              Settings → Two-factor authentication shows your status and lets
              you disable 2FA with a current code. Disabling clears your old
              recovery codes; set it up again to get a fresh set of eight.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
          <p className="text-xs text-zinc-300">
            No code and no recovery codes? Ask a workspace owner to help you
            regain access.
          </p>
          <Link
            href="/settings/two-factor"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
          >
            Open 2FA setup
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </Card>

      <SupportSection />

      <Card padding="md" className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-zinc-100">Back to workspace</p>
          <p className="text-xs text-zinc-400">
            Start on the dashboard and follow the suggested next steps.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
        >
          Go to dashboard
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </Card>
    </main>
  );
}
