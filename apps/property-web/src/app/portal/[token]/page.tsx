'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ExternalLink, Wrench, XCircle } from 'lucide-react';
import {
  fetchPublicPortal,
  formatMoney,
  formatTimestamp,
  submitPublicPortalTicket,
} from '@/lib/api';
import {
  MAINTENANCE_CATEGORIES,
  type MaintenanceCategory,
  type PublicPortalSummary,
} from '@/types';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';

function SelfServicePortalContent() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';
  const toast = useToast();

  const [portal, setPortal] = useState<PublicPortalSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedUpi, setSelectedUpi] = useState<string | null>(null);

  const [ticketTitle, setTicketTitle] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [ticketCategory, setTicketCategory] =
    useState<MaintenanceCategory>('general');
  const [submitting, setSubmitting] = useState(false);

  const loadPortal = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const data = await fetchPublicPortal(token);
      setPortal(data);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'This portal link is invalid or expired.',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !ticketTitle.trim()) return;
    setSubmitting(true);
    try {
      await submitPublicPortalTicket(token, {
        title: ticketTitle.trim(),
        description: ticketDesc.trim() || undefined,
        category: ticketCategory,
      });
      setTicketTitle('');
      setTicketDesc('');
      toast.success('Maintenance request submitted');
      await loadPortal();
    } catch (err) {
      toast.error(
        'Could not submit request',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 p-4 sm:p-8">
        <div className="mx-auto max-w-3xl space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </main>
    );
  }

  if (error || !portal) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <Card padding="lg" className="max-w-md w-full text-center space-y-3">
          <XCircle className="w-10 h-10 text-red-400 mx-auto" aria-hidden="true" />
          <h1 className="text-lg font-semibold">Portal link unavailable</h1>
          <p className="text-sm text-zinc-400">{error ?? 'Link expired or revoked.'}</p>
        </Card>
      </main>
    );
  }

  const fmt = (p: number) =>
    formatMoney(p, {
      currency: portal.defaultCurrency,
      locale: portal.locale,
    });

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-4 sm:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <Card padding="lg" className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-zinc-500">
              {portal.organizationName} &middot; Self-Service Portal
            </p>
            <h1 className="text-xl font-bold text-zinc-100 mt-0.5">
              Welcome, {portal.subjectName}
            </h1>
            {portal.expiresAt && (
              <p className="text-xs text-zinc-500 mt-1">
                Link valid until{' '}
                {formatTimestamp(portal.expiresAt, {
                  timeZone: portal.timezone,
                  locale: portal.locale,
                })}
              </p>
            )}
          </div>
          <Badge variant="accent">{portal.subjectType.replace('_', ' ')}</Badge>
        </Card>

        {portal.activePaymentLinks.length > 0 && (
          <Card padding="lg" className="space-y-3">
            <h2 className="text-base font-semibold">Active Payment Links</h2>
            <div className="space-y-2">
              {portal.activePaymentLinks.map((link) => (
                <div
                  key={link.linkCode}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-medium">{link.title}</p>
                    <p className="text-xs text-emerald-400 font-semibold">
                      {formatMoney(link.amountPaise, {
                        currency: link.currency,
                        locale: portal.locale,
                      })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {link.upiIntentUrl && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setSelectedUpi(
                              selectedUpi === link.upiIntentUrl
                                ? null
                                : link.upiIntentUrl,
                            )
                          }
                        >
                          {selectedUpi === link.upiIntentUrl ? 'Hide QR' : 'Show QR'}
                        </Button>
                        <a
                          href={link.upiIntentUrl}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                        >
                          Pay UPI
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      </>
                    )}
                  </div>
                  {selectedUpi === link.upiIntentUrl && link.upiIntentUrl && (
                    <div className="w-full flex justify-center pt-2">
                      <QrCodeSvg value={link.upiIntentUrl} size={180} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card padding="lg" className="space-y-3">
          <h2 className="text-base font-semibold">Charges &amp; Dues</h2>
          {portal.charges.length === 0 ? (
            <p className="text-xs text-zinc-400">No open or recent charges.</p>
          ) : (
            <div className="space-y-2">
              {portal.charges.map((ch) => (
                <div
                  key={ch.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono text-zinc-200">{ch.number}</span>
                    <span className="text-zinc-500 ml-2">Due {ch.dueDate}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-zinc-100">
                      {fmt(ch.amountPaise)}
                    </span>
                    <Badge
                      variant={
                        ch.status === 'paid' || ch.status === 'posted'
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {ch.status.replace('_', ' ')}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="lg" className="space-y-3">
          <h2 className="text-base font-semibold">Payment Receipts</h2>
          {portal.payments.length === 0 ? (
            <p className="text-xs text-zinc-400">No recorded payments yet.</p>
          ) : (
            <div className="space-y-2">
              {portal.payments.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono text-zinc-200">
                      {p.receiptNumber}
                    </span>
                    <span className="text-zinc-500 ml-2">
                      {p.paymentDate} &middot; {p.paymentMethod}
                    </span>
                  </div>
                  <span className="font-semibold text-emerald-400">
                    {fmt(p.amountPaise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="lg" className="space-y-4">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-base font-semibold">Maintenance Requests</h2>
          </div>

          <form onSubmit={handleSubmitTicket} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <Field label="Issue title" required>
                  <Input
                    required
                    value={ticketTitle}
                    onChange={(e) => setTicketTitle(e.target.value)}
                    placeholder="e.g. Bathroom tap dripping"
                  />
                </Field>
              </div>
              <Field label="Category">
                <Select
                  value={ticketCategory}
                  onChange={(e) =>
                    setTicketCategory(e.target.value as MaintenanceCategory)
                  }
                >
                  {MAINTENANCE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace('_', ' ')}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Details (optional)">
              <Textarea
                rows={2}
                value={ticketDesc}
                onChange={(e) => setTicketDesc(e.target.value)}
              />
            </Field>
            <Button type="submit" size="sm" loading={submitting}>
              Submit request
            </Button>
          </form>

          {portal.tickets.length > 0 && (
            <div className="border-t border-zinc-800/80 pt-3 space-y-2">
              {portal.tickets.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-zinc-900/40 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono text-zinc-400 mr-2">
                      {t.ticketNumber}
                    </span>
                    <span className="text-zinc-100">{t.title}</span>
                  </div>
                  <Badge
                    variant={
                      t.status === 'resolved' || t.status === 'closed'
                        ? 'success'
                        : 'accent'
                    }
                  >
                    {t.status.replace('_', ' ')}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </main>
  );
}

export default function SelfServicePortalPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 p-4 sm:p-8">
          <div className="mx-auto max-w-3xl space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        </main>
      }
    >
      <SelfServicePortalContent />
    </Suspense>
  );
}
