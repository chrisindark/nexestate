'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChefHat, RefreshCw } from 'lucide-react';
import {
  fetchKitchenTickets,
  updateKitchenTicketStatus,
} from '@nexestate/api-client';
import type { KitchenTicket, KotStatus } from '@nexestate/types';
import { Badge, Button, Card, EmptyState, Skeleton, useToast } from '@nexestate/ui';

function nextStatusFor(status: KotStatus): { label: string; next: KotStatus } | null {
  if (status === 'queued') return { label: 'Start preparing', next: 'preparing' };
  if (status === 'preparing') return { label: 'Mark ready', next: 'ready' };
  if (status === 'ready') return { label: 'Mark served', next: 'served' };
  return null;
}

function statusBadgeVariant(status: KotStatus) {
  if (status === 'ready') return 'success';
  if (status === 'preparing') return 'warning';
  if (status === 'queued') return 'accent';
  return 'neutral';
}

export function KitchenDisplayBoard({ businessId }: { businessId: string }) {
  const toast = useToast();
  const [tickets, setTickets] = useState<KitchenTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    try {
      const list = await fetchKitchenTickets(businessId, [
        'queued',
        'preparing',
        'ready',
      ]);
      setTickets(list);
    } catch (err) {
      toast.error(
        'Could not load kitchen tickets',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [businessId, toast]);

  useEffect(() => {
    void loadTickets();
    const timer = window.setInterval(() => {
      void loadTickets();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [loadTickets]);

  const handleTransition = async (ticket: KitchenTicket, next: KotStatus) => {
    setBusyId(ticket.id);
    try {
      await updateKitchenTicketStatus(businessId, ticket.id, next);
      await loadTickets();
    } catch (err) {
      toast.error(
        'Could not update ticket status',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={`/pos/${businessId}`}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            POS Counter
          </Link>
          <div className="flex items-center gap-2">
            <ChefHat className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            <h1 className="text-lg font-bold text-zinc-100">Kitchen Display (KDS)</h1>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void loadTickets()}>
          <RefreshCw className="w-4 h-4 mr-1.5" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={ChefHat}
          title="Kitchen queue is clear"
          description="Fired KOTs from dine-in tables, takeaway orders, or room service appear here automatically every 10 seconds."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {tickets.map((t) => {
            const action = nextStatusFor(t.status);
            return (
              <Card key={t.id} padding="lg" className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-base font-bold text-zinc-100">
                      {t.tokenNumber}
                    </p>
                    <p className="text-xs text-zinc-400">
                      KOT #{t.kotNumber} &middot; {t.slotLabel || t.serviceType.replace('_', ' ')}
                    </p>
                  </div>
                  <Badge variant={statusBadgeVariant(t.status)}>{t.status}</Badge>
                </div>

                <ul className="space-y-2 border-t border-zinc-800/80 pt-3 flex-1">
                  {t.items.map((item) => (
                    <li key={item.id} className="text-sm text-zinc-100">
                      <span className="font-semibold text-emerald-400 mr-2">
                        {item.quantity}×
                      </span>
                      {item.itemName}
                      {(item.prepNote || item.spiceLevel || item.customerNote) && (
                        <p className="text-xs text-zinc-400 pl-6">
                          {[item.spiceLevel, item.prepNote, item.customerNote]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>

                {t.notes && (
                  <p className="text-xs text-amber-300 border-t border-zinc-800/80 pt-2">
                    Note: {t.notes}
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {action && (
                    <Button
                      size="sm"
                      loading={busyId === t.id}
                      onClick={() => void handleTransition(t, action.next)}
                      className="flex-1"
                    >
                      {action.label}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === t.id}
                    onClick={() => void handleTransition(t, 'cancelled')}
                  >
                    Cancel
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </main>
  );
}
