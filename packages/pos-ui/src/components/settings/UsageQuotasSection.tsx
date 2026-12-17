'use client';

import React, { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';
import { fetchOrganizationUsage } from '@nexestate/api-client';
import type { OrgUsage, ResourceUsage } from '@nexestate/types';
import { Badge, Card, Skeleton } from '@nexestate/ui';

function UsageMeter({
  label,
  usage,
  formatLimit,
  hint,
}: {
  label: string;
  usage: ResourceUsage;
  formatLimit: (limit: number) => string;
  hint?: string;
}) {
  const { used, limit } = usage;
  const atLimit = used !== null && limit !== null && used >= limit;
  const pct =
    used !== null && limit !== null && limit > 0
      ? Math.min(100, Math.round((used / limit) * 100))
      : null;

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-zinc-300">{label}</span>
        {used === null ? (
          <span className="text-sm text-zinc-500">
            {limit === null ? 'Unlimited' : `up to ${formatLimit(limit)}`} · not
            tracked yet
          </span>
        ) : (
          <span className="text-sm text-zinc-400">
            <span className={atLimit ? 'font-medium text-red-300' : 'text-zinc-200'}>
              {used}
            </span>
            {' / '}
            {limit === null ? 'Unlimited' : formatLimit(limit)}
            {atLimit && limit !== null ? ' · limit reached' : ''}
          </span>
        )}
      </div>
      {pct !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div
            className={`h-full rounded-full ${atLimit ? 'bg-red-400' : 'bg-emerald-500'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

export function UsageQuotasSection() {
  const [usage, setUsage] = useState<OrgUsage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchOrganizationUsage()
      .then((data) => {
        if (!cancelled) setUsage(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Gauge className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-zinc-100">Plan & usage</h2>
        </div>
        {usage && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">
              Property: {usage.propertyPlan ?? usage.plan}
            </Badge>
            <Badge variant="accent">
              POS: {usage.posPlan ?? usage.plan}
            </Badge>
            {usage.billingExempt && (
              <Badge variant="success">Complimentary · unlimited</Badge>
            )}
          </div>
        )}
      </div>

      {failed && (
        <p className="text-sm text-zinc-500">
          Usage could not be loaded right now. Refresh the page to try again.
        </p>
      )}

      {!usage && !failed && (
        <div className="space-y-3" aria-label="Loading usage">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      )}

      {usage && (
        <div className="space-y-4">
          <UsageMeter
            label="Properties"
            usage={usage.usage.properties}
            formatLimit={(n) => `${n}`}
          />
          <UsageMeter
            label="Spaces (units & rooms)"
            usage={usage.usage.spaces}
            formatLimit={(n) => `${n}`}
          />
          <UsageMeter
            label="Team seats"
            usage={usage.usage.seats}
            formatLimit={(n) => `${n}`}
            hint={
              usage.usage.seats.pendingInvites > 0
                ? `${usage.usage.seats.pendingInvites} invitation${
                    usage.usage.seats.pendingInvites === 1 ? '' : 's'
                  } pending — pending invitations reserve a seat.`
                : undefined
            }
          />
          <UsageMeter
            label={`POS orders (${usage.usage.posOrdersPerMonth.month || 'this month'})`}
            usage={usage.usage.posOrdersPerMonth}
            formatLimit={(n) => `${n}/mo`}
          />
          <UsageMeter
            label="Document storage"
            usage={usage.usage.storageMb}
            formatLimit={(n) =>
              n >= 1024 ? `${Math.round(n / 1024)} GB` : `${n} MB`
            }
            hint="Enforced across Document Vault files & support screenshots."
          />
          {usage.billingExempt && (
            <p className="text-xs text-zinc-500">
              This workspace has complimentary access, so plan limits do not
              apply.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
