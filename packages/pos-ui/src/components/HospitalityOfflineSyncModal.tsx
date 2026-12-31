'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Cloud, CloudOff, RefreshCw, Trash2, AlertTriangle } from 'lucide-react';
import { Badge, Button, Modal, useToast } from '@nexestate/ui';
import {
  flushHospitalityQueue,
  listHospitalityQueue,
  removeHospitalityQueueItem,
  retryHospitalityQueueItem,
  type HospitalityMutation,
} from '../lib/offline-hospitality';

export interface HospitalityOfflineSyncPillProps {
  onSynced?: () => void | Promise<void>;
  className?: string;
}

export function HospitalityOfflineSyncPill({
  onSynced,
  className = '',
}: HospitalityOfflineSyncPillProps) {
  const toast = useToast();
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  const [queue, setQueue] = useState<HospitalityMutation[]>([]);
  const [open, setOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const refreshQueue = useCallback(async () => {
    setQueue(await listHospitalityQueue());
  }, []);

  const runSync = useCallback(
    async (silent = false) => {
      setSyncing(true);
      try {
        const res = await flushHospitalityQueue();
        await refreshQueue();
        if (res.syncedCount > 0) {
          toast.success(
            `Synced ${res.syncedCount} queued action${res.syncedCount === 1 ? '' : 's'}`,
          );
          await onSynced?.();
        } else if (!silent && res.conflictCount > 0) {
          toast.error(
            `${res.conflictCount} sync conflict${res.conflictCount === 1 ? '' : 's'} need review`,
          );
        } else if (!silent && res.stoppedOnNetworkError) {
          toast.error('Still offline', 'Queued changes remain saved safely.');
        }
      } finally {
        setSyncing(false);
      }
    },
    [onSynced, refreshQueue, toast],
  );

  useEffect(() => {
    void refreshQueue();
    const handleOnline = () => {
      setOnline(true);
      void runSync(true);
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const interval = window.setInterval(() => {
      void refreshQueue();
    }, 5000);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(interval);
    };
  }, [refreshQueue, runSync]);

  const conflictCount = queue.filter((q) => q.status === 'conflict').length;
  const pendingCount = queue.filter((q) => q.status !== 'conflict').length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
          conflictCount > 0
            ? 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
            : !online || pendingCount > 0
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
              : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-800'
        } ${className}`}
      >
        {online ? (
          <Cloud className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
        ) : (
          <CloudOff className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
        )}
        <span>
          {conflictCount > 0
            ? `${conflictCount} conflict${conflictCount === 1 ? '' : 's'}`
            : !online
              ? `Offline${pendingCount > 0 ? ` · ${pendingCount} queued` : ''}`
              : pendingCount > 0
                ? `${pendingCount} queued`
                : 'Synced'}
        </span>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Offline sync queue"
        description="Pending bookings created while offline are stored locally and synced with idempotency keys when back online. Raw ID numbers are wiped from the device immediately after sync."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              loading={syncing}
              disabled={queue.length === 0 || !online}
              onClick={() => void runSync(false)}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sync now</span>
            </Button>
          </>
        }
      >
        {queue.length === 0 ? (
          <p className="text-xs text-zinc-400 py-4 text-center">
            All reservations and guest registrations are synced with the server.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
            {queue.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 flex items-start justify-between gap-2"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        item.status === 'conflict'
                          ? 'danger'
                          : item.status === 'syncing'
                            ? 'accent'
                            : 'warning'
                      }
                    >
                      {item.status}
                    </Badge>
                    <span className="font-medium text-zinc-100 truncate">
                      {item.label}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {item.kind} · {item.attempts} attempt{item.attempts === 1 ? '' : 's'}
                  </div>
                  {item.lastError && (
                    <div className="flex items-start gap-1 text-[11px] text-rose-300">
                      <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{item.lastError}</span>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {item.status === 'conflict' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        await retryHospitalityQueueItem(item.id);
                        await refreshQueue();
                      }}
                    >
                      Retry
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await removeHospitalityQueueItem(item.id);
                      await refreshQueue();
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}
