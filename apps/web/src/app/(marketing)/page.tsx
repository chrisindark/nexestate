import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Briefcase,
  Building2,
  CheckCircle2,
  DoorOpen,
  IndianRupee,
  ShoppingBag,
} from 'lucide-react';
import { LandingHeroActions } from '@/components/LandingHeroActions';
import { Badge, Card } from '@/components/ui';

export const metadata: Metadata = {
  title: {
    absolute: 'Nexestate — Property & Business Operations',
  },
};

const FEATURES = [
  {
    icon: Building2,
    title: 'Clear property hierarchy',
    description:
      'Organize every estate into buildings, floors, and individual shops, flats, or rooms with live availability.',
    iconClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
    diagram: 'hierarchy',
  },
  {
    icon: Briefcase,
    title: 'Business & space assignments',
    description:
      'Track leased tenants and owner-operated businesses across your spaces with clear start dates and occupancy status.',
    iconClass: 'border-sky-500/25 bg-sky-500/10 text-sky-400',
    diagram: 'assignment',
  },
  {
    icon: ShoppingBag,
    title: 'Point of sale & inventory',
    description:
      'Run barcode billing, print thermal receipts, and monitor low-stock products directly for your on-site shops.',
    iconClass: 'border-amber-500/25 bg-amber-500/10 text-amber-400',
    diagram: 'pos',
  },
  {
    icon: IndianRupee,
    title: 'Daily expense & cash drawer control',
    description:
      'Log daily shop expenses and reconcile expected cash against your closing drawer count in INR.',
    iconClass: 'border-violet-500/25 bg-violet-500/10 text-violet-400',
    diagram: 'cash',
  },
] as const;

type FeatureDiagramKind = 'hierarchy' | 'assignment' | 'pos' | 'cash';

function FeatureDiagram({ kind }: { kind: FeatureDiagramKind }) {
  switch (kind) {
    case 'hierarchy':
      return (
        <div className="flex w-24 flex-col gap-1" aria-hidden="true">
          <span className="block h-1.5 w-3/4 rounded-full bg-emerald-500/70" />
          <span className="ml-2 block h-1.5 w-1/2 rounded-full bg-emerald-500/45" />
          <span className="ml-4 block h-1.5 w-1/3 rounded-full bg-emerald-500/25" />
        </div>
      );
    case 'assignment':
      return (
        <div className="flex w-24 items-center gap-1" aria-hidden="true">
          <span className="h-3 w-3 rounded-md bg-sky-500/70" />
          <span className="h-px w-5 bg-sky-500/40" />
          <span className="h-3 w-3 rounded-md border border-sky-500/50 bg-sky-500/10" />
        </div>
      );
    case 'pos':
      return (
        <div className="flex h-5 w-24 items-end justify-end gap-[3px]" aria-hidden="true">
          {[8, 14, 10, 18, 12, 16, 9].map((height, index) => (
            <span
              key={index}
              className="w-[3px] rounded-sm bg-amber-500/70"
              style={{ height: `${height}px` }}
            />
          ))}
        </div>
      );
    case 'cash':
      return (
        <div className="flex w-24 items-center gap-1.5" aria-hidden="true">
          <span className="text-sm font-bold text-violet-400">₹</span>
          <span className="flex flex-col gap-1">
            <span className="block h-1 w-12 rounded-full bg-violet-500/60" />
            <span className="block h-1 w-8 rounded-full bg-violet-500/35" />
          </span>
        </div>
      );
  }
}

const HOW_IT_WORKS = [
  {
    step: '01',
    icon: Building2,
    title: 'Add your property',
    description: 'Create an estate with its buildings, floors, and rentable or operational areas.',
  },
  {
    step: '02',
    icon: DoorOpen,
    title: 'Add your spaces',
    description: 'Define shops, flats, or rooms and see which ones are available.',
  },
  {
    step: '03',
    icon: Briefcase,
    title: 'Add a business or tenant',
    description: 'Register the shop you run or the person who rents each space.',
  },
  {
    step: '04',
    icon: IndianRupee,
    title: 'Bill or collect rent',
    description: 'Run daily shop bills or generate and track rent payments.',
  },
];

export default function LandingPage() {
  return (
    <div className="flex-1 flex flex-col bg-zinc-950">
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-zinc-800/80">
        <div
          className="pointer-events-none absolute inset-x-0 -top-36 h-96 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.14),transparent_65%)]"
          aria-hidden="true"
        />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-16 sm:pt-20 sm:pb-24 space-y-12">
          <div className="text-center space-y-6 max-w-3xl mx-auto">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium text-emerald-300">
              <span>Built for property &amp; shop owners in India (INR ₹)</span>
            </div>

            <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight text-zinc-100 leading-[1.08] text-balance">
              Manage your properties, spaces, and daily cash in one place.
            </h1>

            <p className="text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl mx-auto text-pretty">
              Track every building, floor, and unit, know which business occupies each space, and reconcile daily shop billing and expenses without scattered spreadsheets.
            </p>

            <div className="pt-2">
              <LandingHeroActions />
            </div>
          </div>

          {/* CSS Product Preview */}
          <div
            aria-label="Product preview"
            className="max-w-4xl mx-auto rounded-2xl border border-zinc-800 bg-surface-1 p-4 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800/80">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">
                  N
                </span>
                <span className="text-sm font-semibold text-zinc-100">
                  Portfolio Overview
                </span>
              </div>
              <Badge variant="neutral">Example portfolio</Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5">
                <p className="text-xs text-zinc-400">Properties</p>
                <p className="mt-1 text-xl font-bold text-zinc-100 tabular-nums">3</p>
              </div>
              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5">
                <p className="text-xs text-zinc-400">Spaces</p>
                <p className="mt-1 text-xl font-bold text-zinc-100 tabular-nums">24</p>
              </div>
              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5">
                <p className="text-xs text-zinc-400">Occupancy</p>
                <p className="mt-1 text-xl font-bold text-emerald-400 tabular-nums">83%</p>
              </div>
              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5">
                <p className="text-xs text-zinc-400">Today&apos;s drawer</p>
                <p className="mt-1 text-xl font-bold text-zinc-100 tabular-nums">₹18,450</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-200">Ground Floor · Retail Wing</span>
                  <span className="text-emerald-400 tabular-nums">5 / 6 occupied</span>
                </div>
                <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div className="h-full w-5/6 rounded-full bg-emerald-500" />
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <DoorOpen className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-zinc-200">Shop G-01 · Corner Retail</p>
                    <p className="text-zinc-400">Assigned · Daily POS active</p>
                  </div>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              </div>
            </div>

            <p className="pt-1 text-center text-[11px] text-zinc-500">
              Example data for illustration — your own figures appear here as you add property and billing data.
            </p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16 border-b border-zinc-800/70">
        <div className="max-w-2xl mb-10 space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100 text-balance">
            How it works
          </h2>
          <p className="text-sm text-zinc-400 text-pretty">
            Go from an empty portfolio to live occupancy, billing, and rent tracking in four simple steps.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {HOW_IT_WORKS.map((item) => {
            const StepIcon = item.icon;
            return (
              <Card key={item.step} padding="md" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                    Step {item.step}
                  </span>
                  <StepIcon className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-zinc-100">{item.title}</h3>
                <p className="text-sm text-zinc-400 text-pretty leading-relaxed">
                  {item.description}
                </p>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Core Capabilities */}
      <section id="features" className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16">
        <div className="max-w-2xl mb-10 space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100 text-balance">
            Built for day-to-day estate operations
          </h2>
          <p className="text-sm text-zinc-400 text-pretty">
            Everything an owner needs to track physical spaces, active businesses, and shop cash flow.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card key={feature.title} padding="md" className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${feature.iconClass}`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <FeatureDiagram kind={feature.diagram} />
                </div>
                <h3 className="text-base font-semibold text-zinc-100">{feature.title}</h3>
                <p className="text-sm text-zinc-400 text-pretty leading-relaxed">
                  {feature.description}
                </p>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="border-t border-zinc-800/70 bg-surface-raised">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 text-center space-y-4">
          <h2 className="text-2xl font-bold text-zinc-100 text-balance">
            Ready to organize your properties?
          </h2>
          <p className="text-sm text-zinc-400 max-w-xl mx-auto text-pretty">
            Create your workspace in seconds and add your first property, building, and spaces.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signup"
              className="inline-flex items-center justify-center min-h-11 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
            >
              Create account
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center justify-center min-h-11 px-5 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-sm font-semibold transition-colors"
            >
              Sign in
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
