'use client';

import React from 'react';
import { History } from 'lucide-react';
import type { LodgeReservationAuditLog, LodgeRoom } from '@nexestate/types';
import { formatPaise } from '@nexestate/api-client';
import { Badge, type BadgeVariant } from '@nexestate/ui';
import { AUDIT_ACTION_META, formatAuditTimestamp, formatHospitalityAuditDiffs } from './utils';

export interface AuditTimelineProps {
  logs: LodgeReservationAuditLog[] | undefined;
  rooms: LodgeRoom[];
}

export function AuditTimeline({ logs, rooms }: AuditTimelineProps) {
  const entries = logs ?? [];
  return (
    <div className="space-y-2 pt-2 border-t border-zinc-800">
      <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
        <History className="w-4 h-4 text-zinc-400" aria-hidden="true" />
        <span>Activity &amp; audit trail</span>
      </h3>
      {entries.length === 0 ? (
        <p className="text-zinc-500">No audit entries recorded yet.</p>
      ) : (
        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
          {entries.map((entry) => {
            const meta = AUDIT_ACTION_META[entry.action] ?? {
              label: entry.action,
              variant: 'neutral' as BadgeVariant,
            };
            const tariffAdj = entry.changes?.tariffAdjustment as
              | { oldTariffTotalPaise?: number; newTariffTotalPaise?: number; deltaPaise?: number }
              | undefined;
            const diffs = formatHospitalityAuditDiffs(entry.changes, {
              room: (rid) => rooms.find((r) => r.id === rid)?.spaceIdentifier ?? rid,
            });
            return (
              <div key={entry.id} className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/80 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                    <span className="text-zinc-300">
                      {entry.actorName || entry.actorEmail || entry.actorUserId || 'System'}
                    </span>
                  </div>
                  <span className="text-zinc-500 font-mono text-[11px]">
                    {formatAuditTimestamp(entry.createdAt)}
                  </span>
                </div>
                {entry.reason && <div className="text-zinc-400">Reason: {entry.reason}</div>}
                {diffs.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {diffs.map((d) => (
                      <span
                        key={d.key}
                        className="rounded-md bg-zinc-900 border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 tabular-nums"
                      >
                        <span className="text-zinc-500">{d.label}:</span>{' '}
                        <span className="text-zinc-400">{d.before}</span> →{' '}
                        <span className="text-zinc-100 font-medium">{d.after}</span>
                      </span>
                    ))}
                  </div>
                )}
                {tariffAdj && (
                  <div className="text-amber-300/90 tabular-nums text-[11px]">
                    Tariff voided &amp; reposted: {formatPaise(tariffAdj.oldTariffTotalPaise ?? 0)} →{' '}
                    {formatPaise(tariffAdj.newTariffTotalPaise ?? 0)} (delta{' '}
                    {formatPaise(tariffAdj.deltaPaise ?? 0)})
                  </div>
                )}
                {entry.action === 'check_in_reverted' &&
                  typeof entry.changes?.previousCheckedInAt === 'string' && (
                    <div className="text-zinc-500 text-[11px]">
                      Original check-in: {formatAuditTimestamp(entry.changes.previousCheckedInAt)}
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
