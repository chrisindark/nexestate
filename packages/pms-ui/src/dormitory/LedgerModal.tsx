'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  FolderLock,
  History,
  Pencil,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import type {
  DormAllocation,
  DormBed,
  DormFeeChargeType,
  FinanceAccount,
  RentPaymentMethod,
} from '@nexestate/types';
import {
  addDormFeeCharge,
  fetchDormAllocation,
  formatPaise,
  recordDormDeposit,
  recordDormPayment,
  reverseDormPayment,
  rupeesToPaiseExact,
  voidDormFeeCharge,
} from '@nexestate/api-client';
import { NotificationActionButtons } from '@nexestate/pos-ui';
import {
  Badge,
  Button,
  DateInput,
  Field,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
  type BadgeVariant,
} from '@nexestate/ui';
import { DORM_AUDIT_ACTION_META } from './utils';
import {
  formatAuditTimestamp,
  formatChargeTaxSummary,
  formatHospitalityAuditDiffs,
  todayKolkataInput,
} from '../lodge/utils';

export interface VoidFeeChargeTarget {
  id: string;
  chargeNumber: string;
}

export interface VoidFeeChargeModalProps {
  target: VoidFeeChargeTarget | null;
  onClose: () => void;
  onVoided: (allocation: DormAllocation) => Promise<void> | void;
}

export function VoidFeeChargeModal({
  target,
  onClose,
  onVoided,
}: VoidFeeChargeModalProps) {
  const toast = useToast();
  const [voidReason, setVoidReason] = useState('');
  const [isVoidingCharge, setIsVoidingCharge] = useState(false);

  useEffect(() => {
    if (target) setVoidReason('');
  }, [target]);

  const handleVoidCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const reason = voidReason.trim();
    if (reason.length < 5) {
      toast.error('Reason required', 'Enter at least 5 characters explaining why this charge is voided.');
      return;
    }
    setIsVoidingCharge(true);
    try {
      const updated = await voidDormFeeCharge(target.id, reason);
      toast.success('Charge voided', target.chargeNumber);
      onClose();
      await onVoided(updated);
    } catch (err: unknown) {
      toast.error('Void failed', err instanceof Error ? err.message : 'Unable to void charge.');
    } finally {
      setIsVoidingCharge(false);
    }
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={`Void fee charge · ${target?.chargeNumber || ''}`}
      description="This marks the charge void (never deleted) and records your user ID, timestamp, and reason in the audit trail. Charges with applied payments must have those payments reversed first."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="void-dorm-charge"
            variant="danger"
            loading={isVoidingCharge}
          >
            Confirm void charge
          </Button>
        </>
      }
    >
      <form id="void-dorm-charge" onSubmit={handleVoidCharge} className="space-y-4">
        <Field label="Reason for voiding charge" required>
          <Textarea
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="e.g. Duplicate charge posted in error"
            required
            minLength={5}
          />
        </Field>
      </form>
    </Modal>
  );
}

export interface AllocationLedgerModalProps {
  allocationId: string | null;
  refreshToken?: number;
  beds: DormBed[];
  financeAccounts: FinanceAccount[];
  canManageDormAllocation: (allocation: DormAllocation) => boolean;
  onClose: () => void;
  onDataChanged: () => Promise<void> | void;
  onOpenDocs: (target: { id: string; name: string }) => void;
  onEditAllocation: (allocation: DormAllocation) => void;
  onRevertMoveIn: (allocation: DormAllocation) => void;
}

export function AllocationLedgerModal({
  allocationId,
  refreshToken = 0,
  beds,
  financeAccounts,
  canManageDormAllocation,
  onClose,
  onDataChanged,
  onOpenDocs,
  onEditAllocation,
  onRevertMoveIn,
}: AllocationLedgerModalProps) {
  const toast = useToast();
  const [ledgerAlloc, setLedgerAlloc] = useState<DormAllocation | null>(null);
  const [chgType, setChgType] = useState<DormFeeChargeType>('bed_fee');
  const [chgPeriodStart, setChgPeriodStart] = useState(todayKolkataInput);
  const [chgPeriodEnd, setChgPeriodEnd] = useState(todayKolkataInput);
  const [chgDueDate, setChgDueDate] = useState(todayKolkataInput);
  const [chgAmountRupees, setChgAmountRupees] = useState('');
  const [chgReplacesId, setChgReplacesId] = useState<string | null>(null);
  const [isAddingCharge, setIsAddingCharge] = useState(false);
  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<RentPaymentMethod>('UPI');
  const [payAccountId, setPayAccountId] = useState('');
  const [isRecordingPay, setIsRecordingPay] = useState(false);
  const [depType, setDepType] = useState<'received' | 'refunded' | 'deducted'>('received');
  const [depAmountRupees, setDepAmountRupees] = useState('');
  const [isRecordingDep, setIsRecordingDep] = useState(false);
  const [voidTarget, setVoidTarget] = useState<VoidFeeChargeTarget | null>(null);
  const lastLoadedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!allocationId) {
      setLedgerAlloc(null);
      lastLoadedIdRef.current = null;
      return;
    }
    let cancelled = false;
    const isRefresh = lastLoadedIdRef.current === allocationId;
    fetchDormAllocation(allocationId)
      .then((detail) => {
        if (cancelled) return;
        setLedgerAlloc(detail);
        if (isRefresh) return;
        lastLoadedIdRef.current = allocationId;
        setPayAmountRupees(
          detail.balanceDuePaise > 0 ? (detail.balanceDuePaise / 100).toFixed(2) : '',
        );
        setPayAccountId(financeAccounts[0]?.id || '');
        setChgAmountRupees('');
        setChgReplacesId(null);
        setDepAmountRupees('');
        setVoidTarget(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        toast.error('Unable to open ledger', err instanceof Error ? err.message : 'Request failed.');
        onClose();
      });
    return () => {
      cancelled = true;
    };
    // Details reset only when the allocation changes; refreshToken reloads server state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allocationId, refreshToken]);

  const openVoidCharge = (chargeId: string, chargeNumber: string) => {
    setVoidTarget({ id: chargeId, chargeNumber });
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerAlloc) return;
    const basePaise = rupeesToPaiseExact(chgAmountRupees);
    if (Number.isNaN(basePaise) || basePaise === 0) {
      toast.error('Invalid amount', 'Enter a non-zero INR amount.');
      return;
    }
    setIsAddingCharge(true);
    try {
      const updated = await addDormFeeCharge(ledgerAlloc.id, {
        chargeType: chgType,
        periodStart: chgPeriodStart,
        periodEnd: chgPeriodEnd,
        dueDate: chgDueDate,
        baseAmountPaise: basePaise,
        replacesChargeId: chgReplacesId ?? undefined,
      });
      setLedgerAlloc(updated);
      setChgAmountRupees('');
      setChgReplacesId(null);
      toast.success('Fee charge posted');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Charge failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsAddingCharge(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerAlloc) return;
    const amtPaise = rupeesToPaiseExact(payAmountRupees);
    if (Number.isNaN(amtPaise) || amtPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive INR amount.');
      return;
    }
    setIsRecordingPay(true);
    try {
      const updated = await recordDormPayment(ledgerAlloc.id, {
        amountPaise: amtPaise,
        paymentMethod: payMethod,
        financeAccountId: payAccountId || undefined,
      });
      setLedgerAlloc(updated);
      setPayAmountRupees(
        updated.balanceDuePaise > 0 ? (updated.balanceDuePaise / 100).toFixed(2) : '',
      );
      toast.success(
        'Collection recorded',
        payAccountId ? 'Posted & reconciled to Finance.' : 'Posted to allocation ledger.',
      );
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Collection failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsRecordingPay(false);
    }
  };

  const handleReversePayment = async (paymentId: string) => {
    try {
      const updated = await reverseDormPayment(paymentId, 'Reversed from dormitory ledger');
      setLedgerAlloc(updated);
      toast.success('Collection reversed', 'Linked Finance entry (if any) also reversed.');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Reversal failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleRecordDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerAlloc) return;
    const amtPaise = rupeesToPaiseExact(depAmountRupees);
    if (Number.isNaN(amtPaise) || amtPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive INR amount.');
      return;
    }
    setIsRecordingDep(true);
    try {
      const updated = await recordDormDeposit(ledgerAlloc.id, {
        transactionType: depType,
        amountPaise: amtPaise,
      });
      setLedgerAlloc(updated);
      setDepAmountRupees('');
      toast.success('Deposit updated');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Deposit failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsRecordingDep(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(ledgerAlloc)}
        onClose={onClose}
        title={`Bed Ledger · ${ledgerAlloc?.allocationNumber || ''}`}
        description={
          ledgerAlloc
            ? `${ledgerAlloc.residentName} · ${ledgerAlloc.bedIdentifier} (${ledgerAlloc.roomLabel})`
            : ''
        }
        size="lg"
      >
        {ledgerAlloc && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 gap-3 tabular-nums sm:grid-cols-3">
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Fee due</div>
                <div
                  className={`text-sm font-bold mt-1 ${
                    ledgerAlloc.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatPaise(ledgerAlloc.balanceDuePaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Collected</div>
                <div className="text-sm font-bold text-emerald-400 mt-1">
                  {formatPaise(ledgerAlloc.totalPaymentsPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Deposit held</div>
                <div className="text-sm font-bold text-zinc-100 mt-1">
                  {formatPaise(ledgerAlloc.depositPaidPaise)}
                </div>
              </div>
            </div>

            {/* Quick actions inside ledger */}
            {(ledgerAlloc.status === 'reserved' || ledgerAlloc.status === 'active') && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onOpenDocs({
                      id: ledgerAlloc.residentId,
                      name: ledgerAlloc.residentName || ledgerAlloc.allocationNumber,
                    })
                  }
                >
                  <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Resident IDs</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onEditAllocation(ledgerAlloc)}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit allocation</span>
                </Button>
                {ledgerAlloc.status === 'active' && canManageDormAllocation(ledgerAlloc) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onRevertMoveIn(ledgerAlloc)}
                  >
                    <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                    <span>Revert move-in</span>
                  </Button>
                )}
              </div>
            )}

            {/* Fee charges */}
            {(() => {
              const allCharges = ledgerAlloc.charges ?? [];
              const activeCharges = allCharges.filter((c) => c.status !== 'void');
              const voidedCharges = allCharges.filter((c) => c.status === 'void');
              const prefillRepost = (c: (typeof allCharges)[number]) => {
                setChgType(c.chargeType);
                setChgPeriodStart(c.periodStart);
                setChgPeriodEnd(c.periodEnd);
                setChgDueDate(c.dueDate);
                setChgAmountRupees((c.baseAmountPaise / 100).toFixed(2));
                setChgReplacesId(c.id);
              };
              return (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Fee charges ({activeCharges.length})
                  </h3>
                  {activeCharges.length === 0 ? (
                    <p className="text-zinc-500">No active fee charges.</p>
                  ) : (
                    activeCharges.map((c) => {
                      const taxSummary = formatChargeTaxSummary(c);
                      return (
                        <div
                          key={c.id}
                          className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-mono text-zinc-200">
                              {c.chargeNumber} · {c.chargeType} ({c.status})
                              {c.replacesChargeId && (
                                <Badge variant="warning" className="ml-2">
                                  Amended
                                </Badge>
                              )}
                            </div>
                            <div className="text-zinc-500">
                              {c.periodStart} → {c.periodEnd} · Due {c.dueDate}
                            </div>
                            {taxSummary && (
                              <div className="text-zinc-400 text-[11px] tabular-nums">
                                {taxSummary}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {c.balancePaise > 0 && (
                              <NotificationActionButtons
                                triggerType="dorm_fee_due"
                                entityId={c.id}
                                whatsAppLabel="Remind"
                              />
                            )}
                            {canManageDormAllocation(ledgerAlloc) &&
                              c.status !== 'waived' &&
                              c.paidAmountPaise === 0 && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openVoidCharge(c.id, c.chargeNumber)}
                                >
                                  Void
                                </Button>
                              )}
                            <div className="text-right tabular-nums">
                              <div className="font-semibold text-zinc-100">
                                {formatPaise(c.netAmountPaise)}
                              </div>
                              <div className="text-zinc-400">
                                Bal: {formatPaise(c.balancePaise)}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {voidedCharges.length > 0 && (
                    <details className="rounded-xl border border-zinc-800/70 bg-zinc-950/50 p-2">
                      <summary className="cursor-pointer select-none text-[11px] font-medium text-zinc-400">
                        Voided charges ({voidedCharges.length})
                      </summary>
                      <div className="mt-2 space-y-1.5">
                        {voidedCharges.map((c) => {
                          const taxSummary = formatChargeTaxSummary(c);
                          return (
                            <div
                              key={c.id}
                              className="p-2 rounded-lg bg-zinc-950/80 border border-zinc-800/60 flex items-start justify-between gap-2"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="font-mono line-through text-zinc-500">
                                  {c.chargeNumber} · {c.chargeType} (void)
                                </div>
                                <div className="text-zinc-500 text-[11px]">
                                  {c.periodStart} → {c.periodEnd} · Due {c.dueDate}
                                  {c.voidedAt ? ` · ${formatAuditTimestamp(c.voidedAt)}` : ''}
                                </div>
                                {c.voidReason && (
                                  <div className="text-zinc-500 text-[11px]">
                                    Reason: {c.voidReason}
                                  </div>
                                )}
                                {taxSummary && (
                                  <div className="text-zinc-600 text-[11px] tabular-nums">
                                    {taxSummary}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right tabular-nums">
                                  <div className="font-semibold line-through text-zinc-500">
                                    {formatPaise(c.netAmountPaise)}
                                  </div>
                                </div>
                                {canManageDormAllocation(ledgerAlloc) &&
                                  ledgerAlloc.status !== 'cancelled' && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => prefillRepost(c)}
                                    >
                                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                      <span>Repost</span>
                                    </Button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}

                  {chgReplacesId && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                      <span>
                        Reposting replacement for voided charge{' '}
                        <span className="font-mono">{chgReplacesId}</span>
                      </span>
                      <button
                        type="button"
                        className="underline hover:text-amber-100"
                        onClick={() => setChgReplacesId(null)}
                      >
                        Clear
                      </button>
                    </div>
                  )}

                  <form onSubmit={handleAddCharge} className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2">
                    <Select
                      value={chgType}
                      onChange={(e) => setChgType(e.target.value as DormFeeChargeType)}
                    >
                      <option value="bed_fee">Bed fee</option>
                      <option value="prorated_fee">Prorated bed fee</option>
                      <option value="mess_utility">Mess / Utility</option>
                      <option value="late_fee">Late fee</option>
                      <option value="discount">Discount</option>
                      <option value="other">Other</option>
                    </Select>
                    <DateInput
                      value={chgPeriodStart}
                      onChange={(e) => setChgPeriodStart(e.target.value)}
                    />
                    <DateInput
                      value={chgPeriodEnd}
                      onChange={(e) => setChgPeriodEnd(e.target.value)}
                    />
                    <Input
                      type="number"
                      step="0.01"
                      value={chgAmountRupees}
                      onChange={(e) => {
                        setChgAmountRupees(e.target.value);
                        setChgDueDate(chgPeriodStart);
                      }}
                      placeholder="Amount ₹"
                      required
                    />
                    <Button type="submit" variant="secondary" size="sm" loading={isAddingCharge}>
                      {chgReplacesId ? 'Post replacement' : 'Add charge'}
                    </Button>
                  </form>
                </div>
              );
            })()}

            {/* Fee payments */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100">Fee collections</h3>
              {(ledgerAlloc.payments ?? []).map((p) => (
                <div
                  key={p.id}
                  className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono text-zinc-200">{p.receiptNumber}</div>
                    <div className="text-zinc-500">
                      {p.paymentDate} · {p.paymentMethod} · {p.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold tabular-nums ${
                        p.status === 'reversed' ? 'line-through text-zinc-500' : 'text-emerald-400'
                      }`}
                    >
                      {formatPaise(p.amountPaise)}
                    </span>
                    {p.status === 'posted' && (
                      <Button variant="ghost" size="sm" onClick={() => handleReversePayment(p.id)}>
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Reverse</span>
                      </Button>
                    )}
                  </div>
                </div>
              ))}

              <form onSubmit={handleRecordPayment} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={payAmountRupees}
                  onChange={(e) => setPayAmountRupees(e.target.value)}
                  placeholder="Amount ₹"
                  required
                />
                <Select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as RentPaymentMethod)}
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CARD">Card</option>
                </Select>
                <Select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
                  <option value="">Reconcile to Finance later</option>
                  {financeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Post to {a.name}
                    </option>
                  ))}
                </Select>
                <Button type="submit" variant="primary" size="sm" loading={isRecordingPay}>
                  Record collection
                </Button>
              </form>
            </div>

            {/* Deposits */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100">
                Security deposit (non-operating liability)
              </h3>
              <form onSubmit={handleRecordDeposit} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Select
                  value={depType}
                  onChange={(e) =>
                    setDepType(e.target.value as 'received' | 'refunded' | 'deducted')
                  }
                >
                  <option value="received">Receive deposit</option>
                  <option value="refunded">Refund deposit</option>
                  <option value="deducted">Deduct for damages</option>
                </Select>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={depAmountRupees}
                  onChange={(e) => setDepAmountRupees(e.target.value)}
                  placeholder="Deposit ₹"
                  required
                />
                <Button type="submit" variant="secondary" size="sm" loading={isRecordingDep}>
                  Record deposit
                </Button>
              </form>
            </div>

            {/* Activity & Audit Trail */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <History className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                <span>Activity &amp; audit trail</span>
              </h3>
              {(ledgerAlloc.auditLogs ?? []).length === 0 ? (
                <p className="text-zinc-500">No audit entries recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {(ledgerAlloc.auditLogs ?? []).map((entry) => {
                    const meta = DORM_AUDIT_ACTION_META[entry.action] ?? {
                      label: entry.action,
                      variant: 'neutral' as BadgeVariant,
                    };
                    const chargeAdj = entry.changes?.chargeAdjustment as
                      | { oldTotalPaise?: number; newTotalPaise?: number; deltaPaise?: number }
                      | undefined;
                    const fieldDiffs = formatHospitalityAuditDiffs(entry.changes, {
                      bed: (bid) => {
                        const found = beds.find((b) => b.id === bid);
                        return found
                          ? `${found.bedIdentifier} (${found.roomLabel})`
                          : bid;
                      },
                    });
                    return (
                      <div
                        key={entry.id}
                        className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/80 space-y-1"
                      >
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
                        {entry.reason && (
                          <div className="text-zinc-400">Reason: {entry.reason}</div>
                        )}
                        {fieldDiffs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {fieldDiffs.map((d) => (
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
                        {chargeAdj && (
                          <div className="text-amber-300/90 tabular-nums text-[11px]">
                            Bed fee voided &amp; reposted:{' '}
                            {formatPaise(chargeAdj.oldTotalPaise ?? 0)} →{' '}
                            {formatPaise(chargeAdj.newTotalPaise ?? 0)} (delta{' '}
                            {formatPaise(chargeAdj.deltaPaise ?? 0)})
                          </div>
                        )}
                        {entry.action === 'move_in_reverted' &&
                          typeof entry.changes?.previousCheckedInAt === 'string' && (
                            <div className="text-zinc-500 text-[11px]">
                              Original move-in:{' '}
                              {formatAuditTimestamp(entry.changes.previousCheckedInAt)}
                            </div>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <VoidFeeChargeModal
        target={voidTarget}
        onClose={() => setVoidTarget(null)}
        onVoided={async (updated) => {
          setLedgerAlloc(updated);
          await onDataChanged();
        }}
      />
    </>
  );
}
