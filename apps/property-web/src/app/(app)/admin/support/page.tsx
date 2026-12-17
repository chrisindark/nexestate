'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, LifeBuoy } from 'lucide-react';
import { useAuth, useImpersonation } from '@/context/auth-context';
import {
  fetchAdminSupportTickets,
  updateSupportTicketStatus,
} from '@/lib/api';
import { fetchSupportTicketScreenshotsAdmin } from '@nexestate/api-client';
import type { SupportTicket, SupportTicketStatus, VaultDocument } from '@/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui';

const STATUS_OPTIONS: { value: SupportTicketStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const STATUS_BADGE: Record<
  SupportTicketStatus,
  { label: string; variant: 'accent' | 'warning' | 'success' | 'neutral' }
> = {
  open: { label: 'Open', variant: 'accent' },
  in_progress: { label: 'In progress', variant: 'warning' },
  resolved: { label: 'Resolved', variant: 'success' },
  closed: { label: 'Closed', variant: 'neutral' },
};

export default function AdminSupportPage() {
  const { profile } = useAuth();
  const { start: startImpersonation } = useImpersonation();
  const toast = useToast();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [screenshotsByTicket, setScreenshotsByTicket] = useState<
    Record<string, VaultDocument[]>
  >({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchAdminSupportTickets(
        statusFilter === 'all' ? undefined : (statusFilter as SupportTicketStatus),
      );
      setTickets(rows);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not load support tickets.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    if (profile?.isPlatformAdmin) {
      void load();
    }
  }, [profile?.isPlatformAdmin, load]);

  const changeStatus = async (ticket: SupportTicket, status: SupportTicketStatus) => {
    setBusyId(ticket.id);
    try {
      const updated = await updateSupportTicketStatus(ticket.id, status);
      setTickets((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      toast.success(`Ticket marked ${STATUS_BADGE[status].label}`);
    } catch (err: unknown) {
      toast.error(
        'Could not update this ticket.',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const viewAsFromTicket = async (ticket: SupportTicket) => {
    setBusyId(ticket.id);
    try {
      await startImpersonation(
        ticket.userId,
        `Support ticket #${ticket.id.slice(0, 8)}: ${ticket.subject}`,
        ticket.id,
      );
      toast.success(
        'Viewing customer workspace',
        `Linked to support ticket #${ticket.id.slice(0, 8)}.`,
      );
    } catch (err: unknown) {
      toast.error(
        'Could not start view-as',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setBusyId(null);
    }
  };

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
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100">Support tickets</h1>
        <p className="text-sm text-zinc-400">
          Tickets from every workspace. New tickets also arrive by email; update
          the status here as you work through them.
        </p>
      </header>

      <p>
        <Link href="/admin" className="text-sm text-emerald-400 hover:underline">
          ← Admin dashboard
        </Link>
      </p>

      <div className="flex items-center gap-3">
        <label htmlFor="support-status-filter" className="text-xs text-zinc-400">
          Status
        </label>
        <Select
          id="support-status-filter"
          className="w-44"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option value="all">All statuses</option>
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Button type="button" variant="secondary" size="sm" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200"
        >
          {error}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}

      {loading && (
        <div className="space-y-2.5" aria-label="Loading support tickets">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}

      {!loading && !error && tickets.length === 0 && (
        <EmptyState
          icon={LifeBuoy}
          title="No support tickets"
          description="No tickets match this filter yet."
        />
      )}

      {!loading && !error && tickets.length > 0 && (
        <div className="space-y-3">
          {tickets.map((ticket) => {
            const badge = STATUS_BADGE[ticket.status] ?? STATUS_BADGE.open;
            return (
              <Card key={ticket.id} padding="lg" className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-zinc-100">{ticket.subject}</p>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </div>
                <p className="text-sm leading-relaxed whitespace-pre-wrap text-zinc-300">
                  {ticket.message}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
                  <span>{ticket.email ?? ticket.userId}</span>
                  <span className="font-mono">org {ticket.organizationId.slice(0, 8)}</span>
                  <span>
                    {new Date(ticket.createdAt).toLocaleString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                  {ticket.route && <span className="font-mono">{ticket.route}</span>}
                  {ticket.consentSupportAccess && (
                    <span className="text-emerald-400">Support access consented</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor={`status-${ticket.id}`}
                      className="text-xs text-zinc-400"
                    >
                      Status
                    </label>
                    <Select
                      id={`status-${ticket.id}`}
                      className="w-44"
                      value={ticket.status}
                      disabled={busyId === ticket.id}
                      onChange={(event) =>
                        void changeStatus(
                          ticket,
                          event.target.value as SupportTicketStatus,
                        )
                      }
                    >
                      {STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {ticket.consentSupportAccess &&
                  (ticket.status === 'open' || ticket.status === 'in_progress') ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={busyId === ticket.id}
                      onClick={() => void viewAsFromTicket(ticket)}
                    >
                      View as customer
                    </Button>
                  ) : (
                    <span className="text-xs text-zinc-500">
                      {ticket.consentSupportAccess
                        ? 'Support access closed with ticket'
                        : 'No support access consent'}
                    </span>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busyId === ticket.id}
                    aria-expanded={screenshotsByTicket[ticket.id] !== undefined}
                    aria-label={`Screenshots for ticket ${ticket.subject}`}
                    onClick={async () => {
                      setBusyId(ticket.id);
                      try {
                        const list = await fetchSupportTicketScreenshotsAdmin(
                          ticket.id,
                        );
                        setScreenshotsByTicket((prev) => ({
                          ...prev,
                          [ticket.id]: list,
                        }));
                      } catch (err) {
                        toast.error(
                          'Could not load screenshots',
                          err instanceof Error ? err.message : 'Request failed.',
                        );
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  >
                    Screenshots
                  </Button>
                </div>
                {screenshotsByTicket[ticket.id] && (
                  <div className="flex flex-wrap gap-2 pt-1 text-xs">
                    {screenshotsByTicket[ticket.id].length === 0 ? (
                      <span className="text-zinc-500">
                        No screenshots attached to this ticket.
                      </span>
                    ) : (
                      screenshotsByTicket[ticket.id].map((shot) =>
                        shot.downloadUrl ? (
                          <a
                            key={shot.id}
                            href={shot.downloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-emerald-300 hover:bg-zinc-800"
                          >
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            <span>{shot.fileName}</span>
                          </a>
                        ) : (
                          <span key={shot.id} className="text-zinc-400">
                            {shot.fileName} (URL unavailable)
                          </span>
                        ),
                      )
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </main>
  );
}
