'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Database,
  Printer,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { PrintableReceipt } from '@nexestate/types';
import { formatPaise } from '@nexestate/api-client';
import {
  Badge,
  Button,
  Field,
  Input,
  Modal,
  useConfirm,
  useToast,
} from '@nexestate/ui';
import {
  exportOfflineQueueBackup,
  flushOfflineQueue,
  getOfflineCatalogSyncState,
  getOfflineDeviceTerminalPrefix,
  listOfflineQueue,
  loadCachedBusinessProducts,
  removeOfflineMutation,
  removeOfflineProductFromCache,
  retryConflictedMutations,
  setOfflineDeviceTerminalPrefix,
  syncBarcodeReferenceCatalogToIdb,
  type OfflineCatalogSyncState,
  type OfflineMutation,
} from '../lib/offline-pos';

export interface OfflineSyncModalProps {
  open: boolean;
  businessId: string;
  businessName: string;
  isOnline: boolean;
  cachedProductCount: number;
  onClose: () => void;
  onQueueSynced?: () => void;
  onPreviewReceipt?: (receipt: PrintableReceipt) => void;
}

export function OfflineSyncModal({
  open,
  businessId,
  businessName,
  isOnline,
  cachedProductCount,
  onClose,
  onQueueSynced,
  onPreviewReceipt,
}: OfflineSyncModalProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const refreshGenerationRef = useRef(0);
  const terminalPrefixDirtyRef = useRef(false);
  const [queue, setQueue] = useState<OfflineMutation[]>([]);
  const [localCachedProductCount, setLocalCachedProductCount] = useState<
    number | null
  >(null);
  const [catalogState, setCatalogState] = useState<OfflineCatalogSyncState>({
    syncedAt: null,
    cursor: null,
    totalCount: 0,
    cachedCount: 0,
    fullGen: 0,
  });
  const [terminalPrefix, setTerminalPrefix] = useState('OFFL1');
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [isSyncingCatalog, setIsSyncingCatalog] = useState(false);

  const refreshState = useCallback(async () => {
    const generation = ++refreshGenerationRef.current;
    const [q, cat, prefix, cachedProducts] = await Promise.all([
      listOfflineQueue(businessId),
      getOfflineCatalogSyncState(),
      getOfflineDeviceTerminalPrefix(),
      loadCachedBusinessProducts(businessId),
    ]);
    if (generation !== refreshGenerationRef.current) return;
    setQueue(q);
    setCatalogState(cat);
    setLocalCachedProductCount(cachedProducts.length);
    if (!terminalPrefixDirtyRef.current) {
      setTerminalPrefix(prefix);
    }
  }, [businessId]);

  useEffect(() => {
    if (!open) return;
    terminalPrefixDirtyRef.current = false;
    void refreshState();
  }, [open, refreshState]);

  const handleSaveTerminalPrefix = async () => {
    const saved = await setOfflineDeviceTerminalPrefix(terminalPrefix);
    terminalPrefixDirtyRef.current = false;
    setTerminalPrefix(saved);
    toast.success(
      'Terminal prefix saved',
      `Offline bills from this browser will use ${saved} series.`,
    );
  };

  const handleSyncCatalog = async (forceFull = false) => {
    if (!isOnline) {
      toast.error('Offline', 'Connect to the internet to sync the barcode catalog.');
      return;
    }
    setIsSyncingCatalog(true);
    try {
      const res = await syncBarcodeReferenceCatalogToIdb({
        forceFull,
        onProgress: (p) => {
          setCatalogState((prev) => ({
            ...prev,
            cachedCount: p.cachedCount,
            totalCount: p.totalCount,
          }));
        },
      });
      await refreshState();
      toast.success(
        'Offline barcode catalog synced',
        `${res.cachedCount.toLocaleString('en-IN')} global barcode entries ready offline.`,
      );
    } catch (err) {
      toast.error(
        'Catalog sync failed',
        err instanceof Error ? err.message : 'Unable to cache global catalog.',
      );
    } finally {
      setIsSyncingCatalog(false);
    }
  };

  const handleFlushQueue = async (includeConflicts = false) => {
    if (!isOnline) {
      toast.error('Still offline', 'Queued bills will sync once connectivity returns.');
      return;
    }
    setIsSyncingQueue(true);
    try {
      if (includeConflicts) {
        await retryConflictedMutations(businessId);
      }
      let res = await flushOfflineQueue(businessId, {
        onQueueChanged: () => {
          void refreshState();
        },
      });
      if (includeConflicts && res.remainingCount > 0) {
        // The first flush may have returned an already-running auto-flush
        // whose snapshot predates the conflict retry — run once more so
        // retried items are actually attempted in this session.
        const second = await flushOfflineQueue(businessId, {
          onQueueChanged: () => {
            void refreshState();
          },
        });
        res = {
          syncedCount: res.syncedCount + second.syncedCount,
          conflictCount: second.conflictCount,
          remainingCount: second.remainingCount,
          stoppedOnNetworkError: second.stoppedOnNetworkError,
        };
      }
      await refreshState();
      onQueueSynced?.();
      if (res.conflictCount > 0) {
        toast.error(
          `${res.syncedCount} synced · ${res.conflictCount} needs attention`,
          'Review conflicted items below before discarding or retrying.',
        );
      } else if (res.syncedCount > 0) {
        toast.success(
          `Synced ${res.syncedCount} queued operation(s)`,
          'Stock, GST invoices, and Finance postings are up to date.',
        );
      } else {
        toast.success('Sync queue is clear');
      }
    } catch (err) {
      toast.error(
        'Sync failed',
        err instanceof Error ? err.message : 'Unable to flush the offline queue.',
      );
      await refreshState().catch(() => {});
    } finally {
      setIsSyncingQueue(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const json = await exportOfflineQueueBackup(businessId);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nexestate-offline-queue-${businessId}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Queue backup downloaded', 'Share it with support for manual recovery.');
    } catch (err) {
      toast.error(
        'Backup failed',
        err instanceof Error ? err.message : 'Unable to export the queue.',
      );
    }
  };

  const handleDiscard = async (item: OfflineMutation) => {
    const label =
      item.kind === 'create_product'
        ? `New SKU "${item.payload.name}"`
        : `Bill ${item.provisionalRef}`;
    const ok = await confirm({
      title: 'Discard queued item?',
      description: `${label} will be permanently removed from this device's sync queue. This cannot be undone.`,
      confirmLabel: 'Discard',
      variant: 'danger',
    });
    if (!ok) return;
    await removeOfflineMutation(item.id);
    if (item.kind === 'create_product') {
      await removeOfflineProductFromCache(businessId, item.localProductId);
    }
    await refreshState();
    onQueueSynced?.();
    toast.success('Removed queued item');
  };

  const conflictCount = queue.filter((q) => q.status === 'conflict').length;
  const pendingCount = queue.length - conflictCount;
  const queuedCheckoutValuePaise = queue.reduce(
    (sum, q) => sum + (q.kind === 'checkout' ? q.totalPaise : 0),
    0,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Offline Sync & Catalog Cache · ${businessName}`}
      description="Cache shop SKUs + global barcodes in IndexedDB and sync queued offline bills without invoice collisions."
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant={isOnline ? 'success' : 'warning'}>
              {isOnline ? (
                <>
                  <Cloud className="w-3 h-3" aria-hidden="true" />
                  <span>Online</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3 h-3" aria-hidden="true" />
                  <span>Offline</span>
                </>
              )}
            </Badge>
            <span className="text-[11px] text-zinc-400">
              {pendingCount} pending · {conflictCount} conflicts
              {queuedCheckoutValuePaise > 0
                ? ` · ${formatPaise(queuedCheckoutValuePaise)} not yet in day-end`
                : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {conflictCount > 0 && isOnline && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={isSyncingQueue}
                onClick={() => void handleFlushQueue(true)}
              >
                Retry Conflicts
              </Button>
            )}
            {queue.length > 0 && isOnline && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={isSyncingQueue}
                onClick={() => void handleFlushQueue(false)}
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sync Now</span>
              </Button>
            )}
            {queue.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleExportBackup()}
              >
                Backup JSON
              </Button>
            )}
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Catalog & Terminal Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Database className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Offline Catalog Cache (IndexedDB)</span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={isSyncingCatalog}
                disabled={!isOnline}
                onClick={() => void handleSyncCatalog(false)}
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>Sync</span>
              </Button>
            </div>
            <div className="text-xs text-zinc-300 space-y-1 tabular-nums">
              <div>
                Shop inventory cached:{' '}
                <strong>
                  {(
                    localCachedProductCount ?? cachedProductCount
                  ).toLocaleString('en-IN')}{' '}
                  SKUs
                </strong>
              </div>
              <div>
                Global barcode catalog:{' '}
                <strong>
                  {catalogState.cachedCount.toLocaleString('en-IN')}
                </strong>
                {catalogState.totalCount > 0
                  ? ` / ${catalogState.totalCount.toLocaleString('en-IN')}`
                  : ''}
              </div>
            </div>
            <div className="text-[11px] text-zinc-500">
              Global catalog auto-fills items never stocked yet. Edited Quick-Register saves override the local cache cleanly.
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-2">
            <Field label="Counter Terminal Prefix (Offline Series)">
              <div className="flex items-center gap-2">
                <Input
                  type="text"
                  maxLength={12}
                  value={terminalPrefix}
                  onChange={(e) => {
                    terminalPrefixDirtyRef.current = true;
                    setTerminalPrefix(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                    );
                  }}
                  placeholder="OFFL1"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleSaveTerminalPrefix()}
                >
                  Save
                </Button>
              </div>
            </Field>
            <div className="text-[11px] text-zinc-500">
              Every browser counter uses its own prefix (`pos_invoice_sequences`) so offline bills never collide when syncing back online.
            </div>
          </div>
        </div>

        {/* Queue List */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-zinc-200">
            Sync Queue ({queue.length})
          </div>
          {queue.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-5 text-center text-xs text-zinc-400">
              All offline products and bills are synced.
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    item.status === 'conflict'
                      ? 'border-rose-500/40 bg-rose-500/10'
                      : 'border-zinc-800 bg-zinc-900/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          item.status === 'conflict'
                            ? 'danger'
                            : item.status === 'syncing'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {item.status === 'conflict'
                          ? 'Needs Attention'
                          : item.status === 'syncing'
                            ? 'Syncing...'
                            : 'Queued'}
                      </Badge>
                      <span className="font-semibold text-zinc-100">
                        {item.kind === 'create_product'
                          ? `New SKU: ${item.payload.name}`
                          : `Bill ${item.provisionalRef}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <span className="font-semibold text-emerald-300">
                        {item.kind === 'create_product'
                          ? formatPaise(item.payload.sellingPricePaise)
                          : formatPaise(item.totalPaise)}
                      </span>
                      {item.kind === 'checkout' && onPreviewReceipt && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            onPreviewReceipt(item.printableReceiptPreview)
                          }
                        >
                          <Printer className="w-3 h-3" aria-hidden="true" />
                          <span>Receipt</span>
                        </Button>
                      )}
                      {item.status !== 'syncing' && !isSyncingQueue && (
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          title="Discard queued offline item"
                          aria-label="Discard queued offline item"
                          onClick={() => void handleDiscard(item)}
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {item.kind === 'create_product'
                      ? `SKU ${item.payload.sku}${item.payload.barcode ? ` · Barcode ${item.payload.barcode}` : ''} · Stock ${item.payload.currentStock}`
                      : `${item.paymentLabel}${item.customerName ? ` · ${item.customerName}` : ''}${item.cashierName ? ` · Cashier: ${item.cashierName}` : ''}`}
                    {` · Queued ${new Date(item.createdAt).toLocaleString('en-IN')}`}
                    {item.attempts > 0 ? ` · ${item.attempts} attempt(s)` : ''}
                  </div>
                  {item.lastError && (
                    <div className="flex items-start gap-1.5 text-[11px] text-rose-300">
                      <AlertTriangle
                        className="w-3.5 h-3.5 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{item.lastError}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
