'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, Clock, ExternalLink, XCircle } from 'lucide-react';
import { fetchPublicPaymentLink, formatMoney, formatTimestamp } from '@/lib/api';
import type { PublicPaymentLinkView } from '@/types';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { Badge, Card, Skeleton } from '@/components/ui';

function PublicPaymentLinkContent() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';
  const [data, setData] = useState<PublicPaymentLinkView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    fetchPublicPaymentLink(token)
      .then((res) => setData(res))
      .catch((err) =>
        setError(
          err instanceof Error
            ? err.message
            : 'This payment link is invalid or unavailable.',
        ),
      )
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        {loading ? (
          <Card padding="lg" className="space-y-4">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-48 w-full" />
          </Card>
        ) : error || !data ? (
          <Card padding="lg" className="text-center space-y-3">
            <XCircle className="w-10 h-10 text-red-400 mx-auto" aria-hidden="true" />
            <h1 className="text-lg font-semibold">Payment link unavailable</h1>
            <p className="text-sm text-zinc-400">{error ?? 'Not found.'}</p>
          </Card>
        ) : (
          <Card padding="lg" className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-zinc-500">
                  {data.organizationName}
                </p>
                <h1 className="text-lg font-semibold text-zinc-100 mt-0.5">
                  {data.title}
                </h1>
                <p className="text-xs text-zinc-400 mt-1">
                  For {data.payerName} &middot; Ref{' '}
                  <span className="font-mono">{data.linkCode}</span>
                </p>
              </div>
              <Badge
                variant={
                  data.status === 'paid'
                    ? 'success'
                    : data.status === 'active'
                      ? 'accent'
                      : 'neutral'
                }
              >
                {data.status}
              </Badge>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 text-center">
              <p className="text-xs text-zinc-400">Amount due</p>
              <p className="text-3xl font-bold text-emerald-400 mt-1">
                {formatMoney(data.amountPaise, { currency: data.currency })}
              </p>
              {data.description && (
                <p className="text-xs text-zinc-400 mt-2">{data.description}</p>
              )}
            </div>

            {data.status === 'paid' ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center space-y-1">
                <CheckCircle2
                  className="w-8 h-8 text-emerald-400 mx-auto"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-emerald-300">
                  Payment received
                </p>
                {data.referenceNumber && (
                  <p className="text-xs text-zinc-300 font-mono">
                    Ref: {data.referenceNumber}
                  </p>
                )}
              </div>
            ) : data.status === 'active' ? (
              <div className="space-y-4">
                {data.upiIntentUrl && (
                  <div className="flex flex-col items-center gap-3">
                    <QrCodeSvg value={data.upiIntentUrl} size={210} />
                    <p className="text-xs text-zinc-400 text-center">
                      Scan with GPay, PhonePe, Paytm, or any UPI app
                      {data.upiId ? ` (${data.upiId})` : ''}.
                    </p>
                    <a
                      href={data.upiIntentUrl}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500"
                    >
                      Pay via UPI App
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    </a>
                  </div>
                )}
                {data.providerPaymentUrl && (
                  <a
                    href={data.providerPaymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-100 hover:bg-zinc-800"
                  >
                    Pay online ({data.provider})
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                )}
                <p className="flex items-center justify-center gap-1.5 text-xs text-zinc-500">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  Valid until{' '}
                  {formatTimestamp(data.expiresAt, { includeTime: true })}
                </p>
              </div>
            ) : (
              <p className="text-center text-sm text-zinc-400">
                This link is {data.status}. Please contact {data.organizationName} for a new link.
              </p>
            )}
          </Card>
        )}
      </div>
    </main>
  );
}

export default function PublicPaymentLinkPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
          <div className="w-full max-w-md">
            <Card padding="lg" className="space-y-4">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-48 w-full" />
            </Card>
          </div>
        </main>
      }
    >
      <PublicPaymentLinkContent />
    </Suspense>
  );
}
