'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Plus,
  Search,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  PosCustomer,
  PosCustomerLedgerResponse,
} from '@nexestate/types';
import {
  createPosCustomer,
  fetchPosCustomerLedger,
  fetchPosCustomers,
  formatPaise,
  recordPosCustomerPayment,
  rupeesToPaiseExact,
  updatePosCustomerPaymentState,
} from '@nexestate/api-client';
import {
  Badge,
  Button,
  Field,
  Input,
  Modal,
  Select,
  useToast,
} from '@nexestate/ui';
import { NotificationActionButtons } from './NotificationActionButtons';

export interface CustomerCreditModalProps {
  open: boolean;
  businessId: string;
  businessName: string;
  onClose: () => void;
  onUpdated?: () => void | Promise<void>;
}

export function CustomerCreditModal({
  open,
  businessId,
  businessName,
  onClose,
  onUpdated,
}: CustomerCreditModalProps) {
  const toast = useToast();
  const [customers, setCustomers] = useState<PosCustomer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add customer state
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newGstin, setNewGstin] = useState('');
  const [newTaxStateName, setNewTaxStateName] = useState('');
  const [newCreditLimitRupees, setNewCreditLimitRupees] = useState('');
  const [creating, setCreating] = useState(false);

  // Selected customer ledger
  const [ledger, setLedger] = useState<PosCustomerLedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Collect advance / settlement form
  const [payRupees, setPayRupees] = useState('');
  const [payMethod, setPayMethod] = useState<
    'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'
  >('CASH');
  const [payPending, setPayPending] = useState(false);
  const [payExtRef, setPayExtRef] = useState('');
  const [allocMode, setAllocMode] = useState<'auto_oldest' | 'advance_only'>(
    'auto_oldest',
  );
  const [payNotes, setPayNotes] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  const loadCustomers = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    setError(null);
    try {
      const list = await fetchPosCustomers(
        businessId,
        search.trim() || undefined,
      );
      setCustomers(list);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to load POS customers.',
      );
    } finally {
      setLoading(false);
    }
  }, [businessId, search]);

  useEffect(() => {
    if (!open) return;
    setLedger(null);
    setShowAdd(false);
    setError(null);
    void loadCustomers();
  }, [open, loadCustomers]);

  const openLedger = async (customerId: string) => {
    setLedgerLoading(true);
    setError(null);
    try {
      const data = await fetchPosCustomerLedger(businessId, customerId);
      setLedger(data);
      setAllocMode(
        data.openOrders.length > 0 ? 'auto_oldest' : 'advance_only',
      );
      setPayRupees(
        data.customer.outstandingCreditPaise > 0
          ? (data.customer.outstandingCreditPaise / 100).toFixed(2)
          : '',
      );
      setPayExtRef('');
      setPayPending(false);
      setPayNotes('');
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load customer ledger.',
      );
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError('Customer name is required.');
      return;
    }
    const creditLimitPaise = newCreditLimitRupees.trim()
      ? rupeesToPaiseExact(newCreditLimitRupees.trim())
      : undefined;
    if (
      creditLimitPaise !== undefined &&
      (Number.isNaN(creditLimitPaise) || creditLimitPaise < 0)
    ) {
      setError('Credit limit must be a non-negative amount.');
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const created = await createPosCustomer(businessId, {
        name: newName.trim(),
        phone: newPhone.trim() || undefined,
        gstin: newGstin.trim().toUpperCase() || undefined,
        taxStateName: newTaxStateName.trim() || undefined,
        creditLimitPaise,
      });
      setNewName('');
      setNewPhone('');
      setNewGstin('');
      setNewTaxStateName('');
      setNewCreditLimitRupees('');
      setShowAdd(false);
      toast.success(`Added customer ${created.name}`);
      await loadCustomers();
      await onUpdated?.();
      await openLedger(created.id);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to create customer.',
      );
    } finally {
      setCreating(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledger) return;
    const amountPaise = rupeesToPaiseExact(payRupees || '0');
    if (Number.isNaN(amountPaise) || amountPaise <= 0) {
      setError('Enter a positive payment amount.');
      return;
    }

    setSubmittingPay(true);
    setError(null);
    try {
      const updated = await recordPosCustomerPayment(
        businessId,
        ledger.customer.id,
        {
          amountPaise,
          paymentMethod: payMethod,
          paymentState:
            payMethod !== 'CASH' && payPending ? 'PENDING' : 'CAPTURED',
          externalReference: payExtRef.trim() || undefined,
          notes: payNotes.trim() || undefined,
          autoAllocateOldest: allocMode === 'auto_oldest',
        },
      );
      setLedger(updated);
      setPayRupees('');
      setPayExtRef('');
      setPayPending(false);
      setPayNotes('');
      toast.success(
        allocMode === 'advance_only'
          ? `Advance receipt ${updated.payments[0]?.receiptNumber ?? ''} saved`
          : `Settlement recorded for ${updated.customer.name}`,
      );
      await loadCustomers();
      await onUpdated?.();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to record payment.',
      );
    } finally {
      setSubmittingPay(false);
    }
  };

  const [transitioningPaymentId, setTransitioningPaymentId] = useState<
    string | null
  >(null);

  const handlePaymentState = async (
    paymentId: string,
    paymentState: 'CAPTURED' | 'FAILED',
  ) => {
    if (!ledger) return;
    setTransitioningPaymentId(paymentId);
    setError(null);
    try {
      const updated = await updatePosCustomerPaymentState(
        businessId,
        ledger.customer.id,
        paymentId,
        { paymentState },
      );
      toast.success(
        paymentState === 'CAPTURED'
          ? `Receipt ${updated.receiptNumber} captured as advance`
          : `Receipt ${updated.receiptNumber} marked failed`,
      );
      await openLedger(ledger.customer.id);
      await loadCustomers();
      await onUpdated?.();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to update payment state.',
      );
    } finally {
      setTransitioningPaymentId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        ledger
          ? `${ledger.customer.name} · Credit & Advances`
          : `Customers, Credit & Advances · ${businessName}`
      }
      description="Track customer credit dues across open invoices, take unallocated advance deposits, or settle multiple bills in one lump-sum."
      size="lg"
      footer={
        <Button type="button" variant="secondary" size="md" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {ledger ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setLedger(null)}
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>All customers</span>
              </Button>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge
                  variant={
                    ledger.customer.outstandingCreditPaise > 0
                      ? 'warning'
                      : 'neutral'
                  }
                >
                  Open Credit:{' '}
                  {formatPaise(ledger.customer.outstandingCreditPaise)}
                </Badge>
                <Badge
                  variant={
                    ledger.customer.advanceBalancePaise > 0
                      ? 'success'
                      : 'neutral'
                  }
                >
                  Advance: {formatPaise(ledger.customer.advanceBalancePaise)}
                </Badge>
                {ledger.customer.outstandingCreditPaise > 0 && (
                  <NotificationActionButtons
                    triggerType="credit_reminder"
                    entityId={ledger.customer.id}
                    hasEmail={Boolean(ledger.customer.email)}
                    showWhatsApp={Boolean(ledger.customer.phone)}
                    whatsAppLabel="Remind (WA)"
                  />
                )}
              </div>
            </div>

            {/* Record Advance or Lump-sum Multi-Invoice Collection */}
            <form
              onSubmit={handleRecordPayment}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Wallet
                  className="w-4 h-4 text-emerald-400"
                  aria-hidden="true"
                />
                <span>Collect Credit Settlement or Advance Deposit</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Amount (₹)" required>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={payRupees}
                    onChange={(e) => setPayRupees(e.target.value)}
                    placeholder="500.00"
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label="Method">
                  <Select
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as
                          | 'CASH'
                          | 'UPI'
                          | 'CARD'
                          | 'BANK_TRANSFER',
                      )
                    }
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </Select>
                </Field>
                <Field label="Apply To">
                  <Select
                    value={allocMode}
                    onChange={(e) =>
                      setAllocMode(
                        e.target.value as 'auto_oldest' | 'advance_only',
                      )
                    }
                  >
                    <option value="auto_oldest">
                      Auto-settle oldest open bills (excess saved as advance)
                    </option>
                    <option value="advance_only">
                      Keep as unallocated Advance deposit
                    </option>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <Field label="Reference (optional)">
                  <Input
                    value={payExtRef}
                    onChange={(e) => setPayExtRef(e.target.value)}
                    placeholder="UPI ref or bank transaction ID"
                  />
                </Field>
                <Field label="Notes (optional)">
                  <Input
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Monthly credit settlement"
                  />
                </Field>
              </div>

              {payMethod !== 'CASH' && (
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={payPending}
                    onChange={(e) => setPayPending(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                  />
                  <span>
                    Save as PENDING digital settlement (awaiting payment confirmation)
                  </span>
                </label>
              )}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={submittingPay}
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Record Receipt</span>
                </Button>
              </div>
            </form>

            {/* Open Invoices */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Open Dues ({ledger.openOrders.length})
              </h3>
              {ledger.openOrders.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  No open credit or partially paid invoices.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-900/40 text-xs">
                  {ledger.openOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-semibold text-zinc-100">
                          {ord.invoiceNumber || ord.orderNumber}
                        </span>
                        <span className="ml-2 text-zinc-400">
                          Total {formatPaise(ord.totalPaise)} · Paid{' '}
                          {formatPaise(ord.paidPaise ?? 0)}
                        </span>
                      </div>
                      <Badge variant="warning">
                        Due {formatPaise(ord.amountDuePaise ?? 0)}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Receipts & Allocations */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Recent Receipts &amp; Advances ({ledger.payments.length})
              </h3>
              {ledger.payments.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  No payments or advances recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-900/40 text-xs max-h-56 overflow-y-auto">
                  {ledger.payments.map((p) => (
                    <div key={p.id} className="px-3 py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-zinc-100">
                            {p.receiptNumber}
                          </span>
                          <Badge variant="neutral">{p.paymentMethod}</Badge>
                          <Badge
                            variant={
                              p.paymentState === 'CAPTURED'
                                ? 'success'
                                : p.paymentState === 'PENDING'
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {p.paymentState}
                          </Badge>
                        </div>
                        <span className="font-semibold text-emerald-300 tabular-nums">
                          {formatPaise(p.amountPaise)}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Allocated: {formatPaise(p.allocatedPaise)} · Unallocated Advance:{' '}
                        {formatPaise(p.unallocatedPaise)}
                      </div>
                      {p.paymentState === 'PENDING' && (
                        <div className="flex gap-2 pt-0.5">
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={transitioningPaymentId === p.id}
                            onClick={() => void handlePaymentState(p.id, 'CAPTURED')}
                          >
                            Capture
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={transitioningPaymentId === p.id}
                            onClick={() => void handlePaymentState(p.id, 'FAILED')}
                          >
                            Mark failed
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search
                  className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search customer by name or phone..."
                  className="pl-9"
                />
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setShowAdd((v) => !v)}
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                <span>Add Customer</span>
              </Button>
            </div>

            {showAdd && (
              <form
                onSubmit={handleCreateCustomer}
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <Field label="Name" required>
                  <Input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Corner Mart"
                  />
                </Field>
                <Field label="Phone">
                  <Input
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="9845011223"
                  />
                </Field>
                <Field label="State / Region">
                  <Input
                    value={newTaxStateName}
                    onChange={(e) => setNewTaxStateName(e.target.value)}
                    placeholder="e.g. Karnataka"
                    maxLength={64}
                  />
                </Field>
                <Field label="GSTIN (optional)">
                  <Input
                    value={newGstin}
                    onChange={(e) => setNewGstin(e.target.value.toUpperCase())}
                    placeholder="15-char GSTIN"
                    maxLength={15}
                    className="font-mono uppercase"
                  />
                </Field>
                <Field label="Credit Limit (₹)">
                  <Input
                    type="number"
                    min="0"
                    value={newCreditLimitRupees}
                    onChange={(e) => setNewCreditLimitRupees(e.target.value)}
                    placeholder="Optional"
                  />
                </Field>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={creating}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Save</span>
                </Button>
              </form>
            )}

            {loading || ledgerLoading ? (
              <p className="text-xs text-zinc-400 py-4 text-center">
                Loading customers...
              </p>
            ) : customers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 py-8 text-center text-xs text-zinc-400">
                No POS customers added yet for {businessName}. Add a customer to track credit dues and advances.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/80 rounded-2xl border border-zinc-800 bg-zinc-900/40 max-h-80 overflow-y-auto">
                {customers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void openLedger(c.id)}
                    className="w-full text-left px-4 py-3 hover:bg-zinc-900/70 transition-colors flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="text-sm font-medium text-zinc-100">
                        {c.name}
                      </div>
                      {c.phone && (
                        <div className="text-xs text-zinc-400">{c.phone}</div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {c.outstandingCreditPaise > 0 && (
                        <Badge variant="warning">
                          Credit {formatPaise(c.outstandingCreditPaise)}
                        </Badge>
                      )}
                      {c.advanceBalancePaise > 0 && (
                        <Badge variant="success">
                          Advance {formatPaise(c.advanceBalancePaise)}
                        </Badge>
                      )}
                      {c.outstandingCreditPaise === 0 &&
                        c.advanceBalancePaise === 0 && (
                          <Badge variant="neutral">Settled</Badge>
                        )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
