'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ClipboardList,
  Printer,
  RefreshCw,
} from 'lucide-react';
import type {
  Business,
  PaymentMethod,
  PosDailySummary,
  PrintableReceipt,
  SalesOrder,
} from '@/types';
import {
  fetchPosDailySummary,
  fetchPosOrders,
  fetchReceipt,
  formatPaise,
  voidPosOrder,
} from '@/lib/api';
import { PrintableReceiptModal } from '@/components/PrintableReceiptModal';
import {
  Badge,
  Button,
  Card,
  DateInput,
  EmptyState,
  Field,
  Modal,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';

function getTodayIst(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(),
  );
}

const PAYMENT_METHODS_ORDER: PaymentMethod[] = ['CASH', 'UPI', 'CARD', 'CREDIT'];

interface PosOrdersViewProps {
  business: Business;
  propertyName?: string | null;
  onOrderVoided?: () => void;
}

export function PosOrdersView({
  business,
  propertyName,
  onOrderVoided,
}: PosOrdersViewProps) {
  const toast = useToast();
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [summaryDate, setSummaryDate] = useState<string>(() => getTodayIst());
  const [dailySummary, setDailySummary] = useState<PosDailySummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PrintableReceipt | null>(null);
  const [voidTarget, setVoidTarget] = useState<SalesOrder | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const summary = await fetchPosDailySummary(business.id, summaryDate);
      setDailySummary(summary);
    } catch {
      setDailySummary(null);
    } finally {
      setSummaryLoading(false);
    }
  }, [business.id, summaryDate]);

  const loadOrders = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await fetchPosOrders(business.id, 50);
      setOrders(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load POS bills right now.');
    } finally {
      setIsLoading(false);
    }
  }, [business.id]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleOpenReceipt = async (orderId: string) => {
    try {
      const rec = await fetchReceipt(orderId);
      setReceipt({ ...rec, propertyName });
    } catch (err: unknown) {
      toast.error(
        'Failed to load receipt',
        err instanceof Error ? err.message : 'Request failed.',
      );
    }
  };

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || !voidReason.trim()) return;
    setIsVoiding(true);
    try {
      await voidPosOrder(voidTarget.id, voidReason.trim());
      toast.success(
        `Bill ${voidTarget.orderNumber} voided`,
        'Inventory stock restored and Finance ledger entry reversed.',
      );
      setVoidTarget(null);
      await Promise.all([loadOrders(), loadSummary()]);
      onOrderVoided?.();
    } catch (err: unknown) {
      toast.error(
        'Void failed',
        err instanceof Error ? err.message : 'Unable to void order.',
      );
    } finally {
      setIsVoiding(false);
    }
  };

  return (
    <div className="space-y-4">
      <PrintableReceiptModal
        receipt={receipt}
        propertyName={propertyName}
        onClose={() => setReceipt(null)}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">
            Daily sales &amp; item summary
          </h2>
          <p className="text-xs text-zinc-400">
            IST day totals, payment breakdown, GST collected, and items sold for {business.name}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DateInput
            aria-label="Summary date"
            value={summaryDate}
            onChange={(e) => setSummaryDate(e.target.value || getTodayIst())}
            className="text-xs min-h-8"
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void loadOrders();
              void loadSummary();
            }}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {summaryLoading ? (
        <Skeleton className="h-36 rounded-2xl" />
      ) : dailySummary ? (
        <Card padding="md" className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
              <div className="text-zinc-400">Net Sales ({dailySummary.date})</div>
              <div className="mt-1 text-lg font-bold text-emerald-400 tabular-nums">
                {formatPaise(dailySummary.netSalesPaise)}
              </div>
              <div className="text-[11px] text-zinc-500">
                {dailySummary.completedOrdersCount} completed bill
                {dailySummary.completedOrdersCount === 1 ? '' : 's'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
              <div className="text-zinc-400">Gross / Discounts</div>
              <div className="mt-1 text-sm font-semibold text-zinc-100 tabular-nums">
                {formatPaise(dailySummary.grossSubtotalPaise)}
              </div>
              <div className="text-[11px] text-amber-300 tabular-nums">
                Discount: -{formatPaise(dailySummary.discountPaise)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
              <div className="text-zinc-400">GST / Tax</div>
              <div className="mt-1 text-sm font-semibold text-zinc-100 tabular-nums">
                {formatPaise(dailySummary.taxPaise)}
              </div>
              <div className="text-[11px] text-zinc-500">
                Recorded on completed bills
              </div>
            </div>
            <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
              <div className="text-zinc-400">Voided Bills</div>
              <div className="mt-1 text-sm font-semibold text-rose-300 tabular-nums">
                {formatPaise(dailySummary.voidedTotalPaise)}
              </div>
              <div className="text-[11px] text-zinc-500">
                {dailySummary.voidedOrdersCount} voided bill
                {dailySummary.voidedOrdersCount === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {PAYMENT_METHODS_ORDER.map((method) => {
              const bucket = dailySummary.byPaymentMethod[method] ?? {
                count: 0,
                totalPaise: 0,
              };
              return (
                <div
                  key={method}
                  className="px-3 py-2 rounded-xl border border-zinc-800/80 bg-zinc-950/40 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-zinc-300">{method}</div>
                    <div className="text-[11px] text-zinc-500">
                      {bucket.count} bill{bucket.count === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="font-mono font-semibold text-zinc-100 tabular-nums">
                    {formatPaise(bucket.totalPaise)}
                  </div>
                </div>
              );
            })}
          </div>

          {dailySummary.byItem.length > 0 && (
            <div className="rounded-xl border border-zinc-800 overflow-hidden">
              <div className="px-3 py-2 bg-zinc-950/80 border-b border-zinc-800 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                Item-wise sales ({dailySummary.byItem.length})
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-zinc-800/70 text-xs">
                {dailySummary.byItem.map((row) => (
                  <div
                    key={`${row.itemType}:${row.productName}`}
                    className="px-3 py-2 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-medium text-zinc-100 truncate">
                        {row.productName}
                      </span>
                      <Badge variant="neutral">
                        {row.itemType === 'custom_otc' ? 'Menu / OTC' : 'Stock'}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                      <span className="text-zinc-400">Qty {row.quantitySold}</span>
                      <span className="text-emerald-400 font-semibold">
                        {formatPaise(row.revenuePaise)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      ) : null}

      <div className="pt-2">
        <h3 className="text-sm font-semibold text-zinc-100">
          Recent bills &amp; receipts
        </h3>
        <p className="text-xs text-zinc-400">
          Print receipts on demand, check Finance ledger posting, or void bills to restore stock &amp; recipe ingredients.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={loadOrders}>
            Retry
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No bills recorded yet"
          description={`Completed POS bills for ${business.name} will appear here with optional receipt printing and void controls.`}
        />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <Card
              key={order.id}
              padding="md"
              className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-zinc-200">
                    {order.orderNumber}
                  </span>
                  <Badge variant={order.status === 'COMPLETED' ? 'success' : 'danger'}>
                    {order.status}
                  </Badge>
                  <Badge variant="neutral">{order.paymentMethod}</Badge>
                  {order.financeTransactionId && order.status === 'COMPLETED' && (
                    <Badge variant="accent">
                      <CheckCircle2 className="w-3 h-3 mr-1" aria-hidden="true" />
                      Saved to ledger
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 text-xs text-zinc-300">
                  {order.items.map((item) => (
                    <span
                      key={item.id}
                      className="px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800"
                    >
                      {item.productName} × {item.quantity} ({formatPaise(item.totalPaise)})
                      {item.itemType === 'custom_otc' ? ' · OTC' : ''}
                    </span>
                  ))}
                </div>

                {order.voidReason && (
                  <p className="text-xs text-rose-300">Voided: {order.voidReason}</p>
                )}
                {order.customerNotes && (
                  <p className="text-xs text-zinc-400">Note: {order.customerNotes}</p>
                )}
              </div>

              <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
                <div
                  className={`text-lg font-bold tabular-nums ${
                    order.status === 'VOIDED'
                      ? 'text-zinc-500 line-through'
                      : 'text-emerald-400'
                  }`}
                >
                  {formatPaise(order.totalPaise)}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleOpenReceipt(order.id)}
                  >
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Receipt</span>
                  </Button>
                  {order.status === 'COMPLETED' && (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setVoidTarget(order);
                        setVoidReason('');
                      }}
                    >
                      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Void bill</span>
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={`Void bill ${voidTarget?.orderNumber || ''}`}
        description="This restores stock and removes the sale from totals. Any linked Finance ledger entry is reversed too."
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="void-pos-form" variant="danger" loading={isVoiding}>
              Confirm void bill
            </Button>
          </>
        }
      >
        <form id="void-pos-form" onSubmit={handleVoid} className="space-y-4">
          <Field label="Reason for voiding" required>
            <Textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Customer returned item / billed wrong item"
              required
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
