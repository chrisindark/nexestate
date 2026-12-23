'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Clock, UtensilsCrossed } from 'lucide-react';
import { fetchPublicCafeMenu, formatMoney } from '@/lib/api';
import type { DietType, PublicCafeMenuResponse } from '@/types';
import { Badge, Card, Skeleton } from '@/components/ui';

function dietDotClass(diet: DietType): string {
  if (diet === 'veg' || diet === 'vegan') return 'bg-emerald-500';
  if (diet === 'non_veg') return 'bg-rose-500';
  if (diet === 'egg') return 'bg-amber-400';
  return 'bg-zinc-600';
}

function PublicMenuContent() {
  const params = useParams<{ businessId: string }>();
  const businessId = params?.businessId ?? '';
  const [menu, setMenu] = useState<PublicCafeMenuResponse | null>(null);
  const [dietFilter, setDietFilter] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!businessId) return;
    fetchPublicCafeMenu(businessId)
      .then((res) => setMenu(res))
      .catch((err) =>
        setError(
          err instanceof Error ? err.message : 'Menu is currently unavailable.',
        ),
      )
      .finally(() => setLoading(false));
  }, [businessId]);

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 p-4 sm:p-8">
        <div className="mx-auto max-w-2xl space-y-4">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </main>
    );
  }

  if (error || !menu) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <Card padding="lg" className="max-w-md w-full text-center space-y-2">
          <UtensilsCrossed className="w-8 h-8 text-zinc-500 mx-auto" aria-hidden="true" />
          <h1 className="text-base font-semibold">Menu unavailable</h1>
          <p className="text-sm text-zinc-400">{error ?? 'Not found.'}</p>
        </Card>
      </main>
    );
  }

  const visibleItems = menu.items.filter(
    (item) => dietFilter === 'all' || item.diet === dietFilter,
  );

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-4 sm:p-8">
      <div className="mx-auto max-w-2xl space-y-5">
        <Card padding="lg" className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold">{menu.businessName}</h1>
              <p className="text-xs text-zinc-400 flex items-center gap-1 mt-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                Digital Menu &middot; {menu.currentTimeLocal}
              </p>
            </div>
            <Badge variant="accent">Menu</Badge>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            {(['all', 'veg', 'vegan', 'egg', 'non_veg'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDietFilter(d)}
                className={`rounded-full border px-3 py-1 text-xs capitalize transition-colors ${
                  dietFilter === d
                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {d === 'all' ? 'All items' : d.replace('_', '-')}
              </button>
            ))}
          </div>
        </Card>

        {visibleItems.length === 0 ? (
          <Card padding="lg" className="text-center text-sm text-zinc-400">
            No items match this filter.
          </Card>
        ) : (
          <div className="space-y-2.5">
            {visibleItems.map((item) => (
              <Card key={`${item.source}-${item.id}`} padding="md" className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`inline-block w-2.5 h-2.5 rounded-full ${dietDotClass(item.diet)}`}
                    />
                    <h2 className="text-sm font-semibold text-zinc-100">{item.name}</h2>
                    {!item.availableNow && <Badge variant="neutral">Later today</Badge>}
                  </div>
                  {item.prepNote && (
                    <p className="text-xs text-zinc-400">{item.prepNote}</p>
                  )}
                  <p className="text-[11px] text-zinc-500">
                    {item.category}
                    {item.prepMinutes ? ` · ~${item.prepMinutes} min` : ''}
                  </p>
                </div>
                <span className="text-sm font-semibold text-emerald-400 shrink-0">
                  {formatMoney(item.pricePaise, {
                    currency: menu.currency,
                    locale: menu.locale,
                  })}
                </span>
              </Card>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

export default function PublicCafeMenuPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 p-4 sm:p-8">
          <div className="mx-auto max-w-2xl space-y-4">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        </main>
      }
    >
      <PublicMenuContent />
    </Suspense>
  );
}
