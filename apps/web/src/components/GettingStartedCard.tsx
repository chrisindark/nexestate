'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Circle,
  Sparkles,
  X,
} from 'lucide-react';
import type { DashboardSummary } from '@/types';
import { Badge, Card, IconButton } from '@/components/ui';

interface GettingStartedStep {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  href: string;
  ctaLabel: string;
}

export interface GettingStartedCardProps {
  summary: DashboardSummary;
  firstPropertyId?: string;
  organizationId?: string | null;
}

export function GettingStartedCard({
  summary,
  firstPropertyId,
  organizationId,
}: GettingStartedCardProps) {
  const storageKey = `nexestate.getting-started.dismissed:${organizationId || 'default'}`;

  const [dismissed, setDismissed] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [collapsedOverride, setCollapsedOverride] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(storageKey) === '1');
    } catch {
      setDismissed(false);
    } finally {
      setHydrated(true);
    }
  }, [storageKey]);

  const steps: GettingStartedStep[] = useMemo(() => {
    const propertyBase = firstPropertyId ? `/properties/${firstPropertyId}` : '/properties?new=1';

    return [
      {
        id: 'property',
        title: 'Create your first property',
        description: 'Add a commercial complex, residential building, or estate address.',
        completed: summary.totalProperties > 0,
        href: '/properties?new=1',
        ctaLabel: 'Add property',
      },
      {
        id: 'building',
        title: 'Add a building',
        description: 'Define the wing, block, or tower inside your property.',
        completed: summary.totalBuildings > 0,
        href: firstPropertyId ? `${propertyBase}?new=building` : '/properties?new=1',
        ctaLabel: 'Add building',
      },
      {
        id: 'floor',
        title: 'Add a floor',
        description: 'Organize levels such as Ground Floor, First Floor, or Basement.',
        completed: summary.totalFloors > 0,
        href: firstPropertyId ? `${propertyBase}?new=floor` : '/properties?new=1',
        ctaLabel: 'Add floor',
      },
      {
        id: 'space',
        title: 'Add spaces',
        description: 'Create individual shops, rooms, or units on a floor.',
        completed: summary.totalSpaces > 0,
        href: firstPropertyId ? `${propertyBase}?new=space` : '/properties?new=1',
        ctaLabel: 'Add space',
      },
      {
        id: 'business',
        title: 'Register a business',
        description: 'Set up a shop, eatery, lodge, or tenant operation.',
        completed: summary.totalBusinesses > 0,
        href: '/businesses?new=1',
        ctaLabel: 'Register business',
      },
      {
        id: 'assign',
        title: 'Assign a space to a business',
        description: 'Link a physical space to a business to track occupancy.',
        completed: summary.spacesByStatus.occupied > 0,
        href: summary.totalBusinesses > 0 ? '/businesses' : '/businesses?new=1',
        ctaLabel: 'Assign space',
      },
    ];
  }, [summary, firstPropertyId]);

  const completedCount = steps.filter((s) => s.completed).length;
  const totalCount = steps.length;
  const isAllComplete = completedCount === totalCount;
  const nextStepId = steps.find((s) => !s.completed)?.id;
  const isCollapsed = collapsedOverride ?? isAllComplete;

  if (!hydrated || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage failures
    }
  };

  if (isAllComplete) {
    const suggestions = [
      {
        label: 'Add products to your shop',
        href: '/pos',
        description: 'Build a catalog so billing takes seconds.',
      },
      {
        label: 'Set up a tenant and lease',
        href: '/tenants',
        description: 'Track rent bills and arrears automatically.',
      },
      {
        label: 'Review your cash flow',
        href: '/finance',
        description: 'See income, expenses, and account balances.',
      },
      {
        label: 'Learn the basics',
        href: '/help',
        description: 'Glossary and a short guided tour.',
      },
    ];

    return (
      <Card padding="none" className="mb-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <h2 className="text-sm sm:text-base font-semibold text-zinc-100">
                You&apos;re all set — what next?
              </h2>
              <p className="text-xs text-zinc-400">
                Your first property, space, and business assignment are ready.
              </p>
            </div>
          </div>
          <IconButton aria-label="Dismiss suggestions" onClick={handleDismiss}>
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 sm:p-4">
          {suggestions.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-3 transition-colors hover:border-emerald-500/30 hover:bg-emerald-500/[0.04]"
            >
              <span className="min-w-0 space-y-0.5">
                <span className="block text-sm font-medium text-zinc-100">{item.label}</span>
                <span className="block text-xs text-zinc-400">{item.description}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </Card>
    );
  }

  return (
    <Card padding="none" className="mb-6 overflow-hidden">
      <div className="px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-zinc-100">
                Get started with your portfolio
              </h2>
              <Badge variant={isAllComplete ? 'success' : 'accent'}>
                <span className="tabular-nums">
                  {completedCount} / {totalCount}
                </span>
                <span>{isAllComplete ? 'complete' : 'completed'}</span>
              </Badge>
            </div>
            <p className="text-xs text-zinc-400 text-pretty">
              {isAllComplete
                ? 'Your first property, space, and business assignment are all set up.'
                : 'Follow these steps to take your estate from zero to your first occupied space.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-auto">
          <IconButton
            aria-label={isCollapsed ? 'Expand setup checklist' : 'Collapse setup checklist'}
            aria-expanded={!isCollapsed}
            onClick={() => setCollapsedOverride(!isCollapsed)}
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${isCollapsed ? '' : 'rotate-180'}`}
              aria-hidden="true"
            />
          </IconButton>
          <IconButton
            aria-label="Dismiss setup checklist"
            onClick={handleDismiss}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {/* Progress bar */}
      <div className="px-5 py-3 sm:px-6 bg-zinc-950/50 border-b border-zinc-800/60 flex items-center gap-3">
        <progress
          className="nx-progress w-full h-2 flex-1"
          value={completedCount}
          max={totalCount}
          aria-label="Portfolio setup progress"
        />
        <span className="text-xs font-medium text-zinc-300 tabular-nums shrink-0">
          {Math.round((completedCount / totalCount) * 100)}%
        </span>
      </div>

      {!isCollapsed && (
        <ol className="divide-y divide-zinc-800/70">
          {steps.map((step, index) => {
            const isNext = step.id === nextStepId;
            return (
              <li
                key={step.id}
                className={`px-5 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                  isNext ? 'bg-emerald-500/[0.04]' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {step.completed ? (
                    <CheckCircle2
                      className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        isNext ? 'text-emerald-400' : 'text-zinc-600'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-medium ${
                          step.completed
                            ? 'text-zinc-400 line-through'
                            : 'text-zinc-100'
                        }`}
                      >
                        {index + 1}. {step.title}
                      </span>
                      {isNext && <Badge variant="accent">Next step</Badge>}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {step.description}
                    </p>
                  </div>
                </div>

                {!step.completed && (
                  <Link
                    href={step.href}
                    className={`inline-flex items-center justify-center gap-1.5 min-h-9 px-3 py-1.5 rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-center ${
                      isNext
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200'
                    }`}
                  >
                    <span>{step.ctaLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
