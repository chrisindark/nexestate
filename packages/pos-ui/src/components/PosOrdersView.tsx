'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  Printer,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type {
  Business,
  PaymentMethod,
  PosCashier,
  PosCashierSettings,
  PosDailySummary,
  PrintableReceipt,
  SalesOrder,
} from '@nexestate/types';
import {
  fetchPosDailySummary,
  fetchPosOrders,
  fetchReceipt,
  formatPaise,
  voidPosOrder,
} from '@nexestate/api-client';
import { getTodayIst } from '../lib/date';
import { PrintableReceiptModal } from './PrintableReceiptModal';
import {
  Badge,
  Button,
  Card,
  DateInput,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@nexestate/ui';

const PAYMENT_METHODS_ORDER: PaymentMethod[] = ['CASH', 'UPI', 'CARD', 'CREDIT'];

interface PosOrdersViewProps {
  business: Business;
  propertyName?: string | null;
  activeCashier?: PosCashier | null;
  cashierSettings?: PosCashierSettings | null;
  cashiers?: PosCashier[];
  onRequestCashierUnlock?: () => void;
  onOrderVoided?: () => void;
}

export function PosOrdersView({
  business,
  propertyName,
  activeCashier = null,
  cashierSettings = null,
  cashiers = [],
  onRequestCashierUnlock,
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
  const [voidManagerPin, setVoidManagerPin] = useState('');
  const [voidManagerCashierId, setVoidManagerCashierId] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidRequiresManagerPin, setVoidRequiresManagerPin] = useState(false);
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

  const managers = cashiers.filter(
    (c) => c.isActive && c.role === 'manager',
  );
  const needsVoidManagerPin = Boolean(
    voidRequiresManagerPin ||
      (managers.length > 0 && activeCashier?.role !== 'manager'),
  );

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || !voidReason.trim()) return;
    setVoidError(null);

    if (cashierSettings?.requireCashierPin && !activeCashier) {
      setVoidError('Unlock the terminal with your Cashier PIN first.');
      onRequestCashierUnlock?.();
      return;
    }

    if (
      needsVoidManagerPin &&
      (!voidManagerCashierId || !/^\d{4,8}$/.test(voidManagerPin.trim()))
    ) {
      setVoidError(
        'Select the approving Shift Manager and enter their 4–8 digit PIN to void this bill.',
      );
      return;
    }

    setIsVoiding(true);
    try {
      await voidPosOrder(voidTarget.id, voidReason.trim(), {
        businessId: business.id,
        managerOverrideCashierId: voidManagerCashierId || undefined,
        managerOverridePin: voidManagerPin.trim() || undefined,
      });
      toast.success(
        `Bill ${voidTarget.orderNumber} voided`,
        'Inventory stock restored and Finance ledger entry reversed.',
      );
      setVoidTarget(null);
      setVoidManagerPin('');
      setVoidManagerCashierId('');
      setVoidError(null);
      setVoidRequiresManagerPin(false);
      await Promise.all([loadOrders(), loadSummary()]);
      onOrderVoided?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to void order.';
      if (/manager|override/i.test(msg)) {
        setVoidRequiresManagerPin(true);
      } else if (/cashier pin|expired/i.test(msg)) {
        onRequestCashierUnlock?.();
      }
      setVoidError(msg);
      toast.error('Void failed', msg);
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
                    className="px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
                  >
                    <div className="min-w-0 flex items-center gap-2 max-w-full">
                      <span className="font-medium text-zinc-100 truncate">
                        {row.productName}
                      </span>
                      <Badge variant="neutral" className="shrink-0">
                        {row.itemType === 'custom_otc' ? 'Menu / OTC' : 'Stock'}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums ml-auto">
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
                  {order.cashierName && (
                    <Badge variant="neutral">
                      <UserCheck className="w-3 h-3 mr-1" aria-hidden="true" />
                      Billed by {order.cashierName}
                    </Badge>
                  )}
                  {order.overrideByCashierName && (
                    <Badge variant="accent">
                      <ShieldCheck className="w-3 h-3 mr-1" aria-hidden="true" />
                      Approved by {order.overrideByCashierName}
                    </Badge>
                  )}
                  {order.voidOverrideByCashierName && (
                    <Badge variant="accent">
                      <ShieldCheck className="w-3 h-3 mr-1" aria-hidden="true" />
                      Void approved by {order.voidOverrideByCashierName}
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
                        setVoidManagerPin('');
                        setVoidManagerCashierId('');
                        setVoidError(null);
                        setVoidRequiresManagerPin(false);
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
          {voidError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {voidError}
            </div>
          )}

          <Field label="Reason for voiding" required>
            <Textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Customer returned item / billed wrong item"
              required
            />
          </Field>

          {needsVoidManagerPin && (
            <Field
              label="Shift Manager Override"
              hint="A Shift Manager PIN is required to void completed bills."
              required
            >
              <div className="space-y-2">
                <Select
                  value={voidManagerCashierId}
                  onChange={(e) => setVoidManagerCashierId(e.target.value)}
                  aria-label="Approving Shift Manager"
                >
                  <option value="">Select Shift Manager</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </Select>
                <div className="relative">
                <KeyRound
                  className="w-4 h-4 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={voidManagerPin}
                  onChange={(e) =>
                    setVoidManagerPin(e.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder="4–8 digit Manager PIN"
                  className="pl-9 font-mono tabular-nums"
                />
                </div>
              </div>
            </Field>
          )}
        </form>
      </Modal>
    </div>
  );
}
