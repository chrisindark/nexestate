'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  FolderLock,
  Pencil,
  RotateCcw,
  Trash2,
  Undo2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  FinanceAccount,
  LodgeChargeType,
  LodgeGuest,
  LodgeReservation,
  LodgeRoom,
  LodgeSettlementPreview,
  RentPaymentMethod,
} from '@nexestate/types';
import {
  addLodgeFolioCharge,
  addLodgeReservationGuest,
  checkOutLodgeReservation,
  fetchLodgeReservation,
  formatPaise,
  getLodgeSettlementPreview,
  recordLodgePayment,
  removeLodgeReservationGuest,
  reverseLodgePayment,
  rupeesToPaiseExact,
  voidLodgeFolioCharge,
} from '@nexestate/api-client';
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Textarea, useToast } from '@nexestate/ui';
import { AuditTimeline } from './AuditTimeline';
import { formatAuditTimestamp, formatChargeTaxSummary } from './utils';

export interface FolioModalProps {
  reservationId: string | null;
  refreshToken?: number;
  rooms: LodgeRoom[];
  guests: LodgeGuest[];
  financeAccounts: FinanceAccount[];
  canManageLodge: boolean;
  onClose: () => void;
  onDataChanged: () => Promise<void> | void;
  onEditReservation: (reservation: LodgeReservation) => void;
  onRevertCheckIn: (reservation: LodgeReservation) => void;
  onOpenGuestIds: (target: { id: string; name: string }) => void;
}

export function FolioModal({
  reservationId,
  refreshToken = 0,
  rooms,
  guests,
  financeAccounts,
  canManageLodge,
  onClose,
  onDataChanged,
  onEditReservation,
  onRevertCheckIn,
  onOpenGuestIds,
}: FolioModalProps) {
  const toast = useToast();
  const [folioRes, setFolioRes] = useState<LodgeReservation | null>(null);
  const [coGuestId, setCoGuestId] = useState('');
  const [coGuestRole, setCoGuestRole] = useState<'co_guest' | 'child'>('co_guest');
  const [isUpdatingCoGuest, setIsUpdatingCoGuest] = useState(false);
  const [removeGuestTarget, setRemoveGuestTarget] = useState<{
    guestId: string;
    guestName: string;
  } | null>(null);
  const [removeGuestReason, setRemoveGuestReason] = useState('');
  const [chgType, setChgType] = useState<LodgeChargeType>('food_beverage');
  const [chgDesc, setChgDesc] = useState('');
  const [chgQty, setChgQty] = useState('1');
  const [chgAmountRupees, setChgAmountRupees] = useState('');
  const [chgReplacesId, setChgReplacesId] = useState<string | null>(null);
  const [isAddingCharge, setIsAddingCharge] = useState(false);
  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<RentPaymentMethod>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payAccountId, setPayAccountId] = useState('');
  const [isRecordingPay, setIsRecordingPay] = useState(false);
  const lastLoadedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!reservationId) {
      setFolioRes(null);
      lastLoadedIdRef.current = null;
      return;
    }
    let cancelled = false;
    const isRefresh = lastLoadedIdRef.current === reservationId;
    fetchLodgeReservation(reservationId)
      .then((detail) => {
        if (cancelled) return;
        setFolioRes(detail);
        if (isRefresh) return;
        lastLoadedIdRef.current = reservationId;
        setPayAmountRupees(
          detail.balanceDuePaise > 0 ? (detail.balanceDuePaise / 100).toFixed(2) : '',
        );
        setPayAccountId(financeAccounts[0]?.id || '');
        setPayRef('');
        setChgDesc('');
        setChgAmountRupees('');
        setChgReplacesId(null);
        setCoGuestId('');
        setCoGuestRole('co_guest');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        toast.error('Unable to open folio', err instanceof Error ? err.message : 'Request failed.');
        onClose();
      });
    return () => {
      cancelled = true;
    };
    // The folio form resets only when the reservation changes; refreshToken reloads details.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservationId, refreshToken]);

  const handleAddCoGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes || !coGuestId) return;
    setIsUpdatingCoGuest(true);
    try {
      const updated = await addLodgeReservationGuest(folioRes.id, {
        guestId: coGuestId,
        guestRole: coGuestRole,
      });
      setFolioRes(updated);
      setCoGuestId('');
      setCoGuestRole('co_guest');
      toast.success('Guest registered', 'Co-guest added to reservation.');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Failed to add guest', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsUpdatingCoGuest(false);
    }
  };

  const handleRemoveCoGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes || !removeGuestTarget) return;
    setIsUpdatingCoGuest(true);
    try {
      const updated = await removeLodgeReservationGuest(
        folioRes.id,
        removeGuestTarget.guestId,
        removeGuestReason.trim() || undefined,
      );
      setFolioRes(updated);
      toast.success('Guest removed', removeGuestTarget.guestName);
      setRemoveGuestTarget(null);
      setRemoveGuestReason('');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Remove failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsUpdatingCoGuest(false);
    }
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes || !chgDesc.trim()) return;
    const unitPaise = rupeesToPaiseExact(chgAmountRupees);
    if (Number.isNaN(unitPaise) || unitPaise === 0) {
      toast.error('Invalid amount', 'Enter a non-zero INR amount.');
      return;
    }
    setIsAddingCharge(true);
    try {
      const updated = await addLodgeFolioCharge(folioRes.id, {
        chargeType: chgType,
        description: chgDesc.trim(),
        quantity: Number.parseInt(chgQty, 10) || 1,
        unitAmountPaise: unitPaise,
        replacesChargeId: chgReplacesId ?? undefined,
      });
      setFolioRes(updated);
      setChgDesc('');
      setChgQty('1');
      setChgAmountRupees('');
      setChgReplacesId(null);
      toast.success('Charge posted to folio');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Charge failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsAddingCharge(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folioRes) return;
    const amtPaise = rupeesToPaiseExact(payAmountRupees);
    if (Number.isNaN(amtPaise) || amtPaise <= 0) {
      toast.error('Invalid amount', 'Enter a positive INR amount.');
      return;
    }
    setIsRecordingPay(true);
    try {
      const updated = await recordLodgePayment(folioRes.id, {
        amountPaise: amtPaise,
        paymentMethod: payMethod,
        referenceNumber: payRef.trim() || undefined,
        financeAccountId: payAccountId || undefined,
      });
      setFolioRes(updated);
      setPayAmountRupees(
        updated.balanceDuePaise > 0 ? (updated.balanceDuePaise / 100).toFixed(2) : '',
      );
      setPayRef('');
      toast.success(
        'Payment recorded',
        payAccountId ? 'Receipt posted & reconciled to Finance.' : 'Receipt posted to folio.',
      );
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Payment failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsRecordingPay(false);
    }
  };

  const handleVoidCharge = async (chargeId: string) => {
    try {
      const updated = await voidLodgeFolioCharge(chargeId, 'Voided from folio');
      setFolioRes(updated);
      toast.success('Charge voided');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Void failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const handleReversePayment = async (paymentId: string) => {
    try {
      const updated = await reverseLodgePayment(paymentId, 'Reversed from folio');
      setFolioRes(updated);
      toast.success('Payment reversed', 'Linked Finance ledger entry (if any) was also reversed.');
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Reversal failed', err instanceof Error ? err.message : 'Request failed.');
    }
  };

  return (
    <>
      <Modal
        open={Boolean(folioRes)}
        onClose={onClose}
        title={`Folio · ${folioRes?.reservationNumber || ''}`}
        description={
          folioRes
            ? `${folioRes.guestName} · ${folioRes.roomIdentifier} (${folioRes.checkInDate} → ${folioRes.checkOutDate})`
            : ''
        }
        size="lg"
      >
        {folioRes && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 gap-3 tabular-nums sm:grid-cols-3">
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Total charges</div>
                <div className="text-sm font-bold text-zinc-100 mt-1">
                  {formatPaise(folioRes.totalChargesPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Paid</div>
                <div className="text-sm font-bold text-emerald-400 mt-1">
                  {formatPaise(folioRes.totalPaymentsPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-400">Balance due</div>
                <div
                  className={`text-sm font-bold mt-1 ${
                    folioRes.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatPaise(folioRes.balanceDuePaise)}
                </div>
              </div>
            </div>

            {/* Header quick actions */}
            {(folioRes.status === 'confirmed' || folioRes.status === 'checked_in') && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onEditReservation(folioRes)}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit reservation</span>
                </Button>
                {folioRes.status === 'checked_in' && canManageLodge && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onRevertCheckIn(folioRes)}
                  >
                    <Undo2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                    <span>Revert check-in</span>
                  </Button>
                )}
              </div>
            )}

            {/* Registered Guests & IDs */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Registered guests ({(folioRes.guests ?? []).length})</span>
                </h3>
                {(folioRes.missingGuestIdCount ?? 0) > 0 && (
                  <Badge variant="warning">
                    <AlertTriangle className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                    {folioRes.missingGuestIdCount} missing ID
                  </Badge>
                )}
              </div>
              {(folioRes.guests ?? []).map((rg) => {
                const hasIdDetails = Boolean(rg.idProofType?.trim() && rg.idProofNumber?.trim());
                const docCount = rg.documentCount ?? 0;
                const missingCompliance = !hasIdDetails && docCount === 0;
                return (
                  <div
                    key={rg.id}
                    className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-zinc-100 font-medium">
                        <span>{rg.guestName}</span>
                        <Badge variant={rg.isPrimary ? 'accent' : 'neutral'}>
                          {rg.isPrimary ? 'Primary' : rg.guestRole === 'child' ? 'Child' : 'Co-guest'}
                        </Badge>
                        {missingCompliance ? (
                          <Badge variant="warning">ID missing</Badge>
                        ) : (
                          <Badge variant="success">
                            {hasIdDetails
                              ? `${rg.idProofType}`
                              : `${docCount} doc${docCount === 1 ? '' : 's'}`}
                          </Badge>
                        )}
                      </div>
                      <div className="text-zinc-500">
                        {rg.guestPhone || 'No phone'}
                        {hasIdDetails ? ` · ${rg.idProofType}: ${rg.idProofNumber}` : ''}
                        {docCount > 0
                          ? ` · ${docCount} vaulted doc${docCount === 1 ? '' : 's'}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          onOpenGuestIds({
                            id: rg.guestId,
                            name: rg.guestName,
                          })
                        }
                      >
                        <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span>IDs</span>
                      </Button>
                      {!rg.isPrimary &&
                        (folioRes.status === 'confirmed' || folioRes.status === 'checked_in') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isUpdatingCoGuest}
                            onClick={() => {
                              setRemoveGuestTarget({
                                guestId: rg.guestId,
                                guestName: rg.guestName,
                              });
                              setRemoveGuestReason('');
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                          </Button>
                        )}
                    </div>
                  </div>
                );
              })}

              {(folioRes.status === 'confirmed' || folioRes.status === 'checked_in') && (
                <form onSubmit={handleAddCoGuest} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                  <Select
                    value={coGuestId}
                    onChange={(e) => setCoGuestId(e.target.value)}
                    className="sm:col-span-2"
                  >
                    <option value="">Select guest to register...</option>
                    {guests
                      .filter(
                        (g) => !(folioRes.guests ?? []).some((rg) => rg.guestId === g.id),
                      )
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} {g.phone ? `(${g.phone})` : ''}
                        </option>
                      ))}
                  </Select>
                  <Select
                    value={coGuestRole}
                    onChange={(e) => setCoGuestRole(e.target.value as 'co_guest' | 'child')}
                  >
                    <option value="co_guest">Co-guest (Adult)</option>
                    <option value="child">Child</option>
                  </Select>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={!coGuestId}
                    loading={isUpdatingCoGuest}
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add guest</span>
                  </Button>
                </form>
              )}
            </div>

            {/* Charges */}
            {(() => {
              const allCharges = folioRes.charges ?? [];
              const postedCharges = allCharges.filter((c) => c.status !== 'void');
              const voidedCharges = allCharges.filter((c) => c.status === 'void');
              const hasPostedTariff = postedCharges.some(
                (c) => c.chargeType === 'room_tariff',
              );
              const latestVoidedTariff = voidedCharges.find(
                (c) => c.chargeType === 'room_tariff',
              );
              const canRepostTariff =
                (folioRes.status === 'confirmed' ||
                  folioRes.status === 'checked_in') &&
                folioRes.nightlyRatePaise > 0 &&
                !hasPostedTariff;

              const prefillRepost = (c: (typeof allCharges)[number]) => {
                setChgType(c.chargeType);
                setChgDesc(
                  c.description.startsWith('Repost:')
                    ? c.description
                    : `Repost: ${c.description}`,
                );
                setChgQty(String(Math.max(1, c.quantity)));
                setChgAmountRupees((c.unitAmountPaise / 100).toFixed(2));
                setChgReplacesId(c.id);
              };

              const prefillRoomTariff = () => {
                setChgType('room_tariff');
                setChgDesc(
                  `Room tariff (${folioRes.nights} night${folioRes.nights === 1 ? '' : 's'}) — ${folioRes.reservationNumber}`,
                );
                setChgQty(String(Math.max(1, folioRes.nights)));
                setChgAmountRupees((folioRes.nightlyRatePaise / 100).toFixed(2));
                setChgReplacesId(latestVoidedTariff?.id ?? null);
              };

              return (
                <div className="space-y-2 pt-2 border-t border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Folio charges ({postedCharges.length})
                    </h3>
                    {canRepostTariff && (
                      <Button variant="secondary" size="sm" onClick={prefillRoomTariff}>
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Re-post room tariff</span>
                      </Button>
                    )}
                  </div>

                  {postedCharges.length === 0 ? (
                    <p className="text-zinc-500">No active charges on this folio.</p>
                  ) : (
                    postedCharges.map((c) => {
                      const taxSummary = formatChargeTaxSummary(c);
                      return (
                        <div
                          key={c.id}
                          className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="text-zinc-100">
                              {c.description} ({c.quantity} × {formatPaise(c.unitAmountPaise)})
                              {c.replacesChargeId && (
                                <Badge variant="warning" className="ml-2">
                                  Amended
                                </Badge>
                              )}
                            </div>
                            <div className="text-zinc-500 font-mono text-[11px]">
                              {c.chargeDate} · {c.chargeType} · {c.status}
                            </div>
                            {taxSummary && (
                              <div className="text-zinc-400 text-[11px] tabular-nums">
                                {taxSummary}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-semibold tabular-nums text-zinc-100">
                              {formatPaise(c.totalPaise)}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleVoidCharge(c.id)}
                            >
                              Void
                            </Button>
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
                                <div className="line-through text-zinc-500">
                                  {c.description} ({c.quantity} × {formatPaise(c.unitAmountPaise)})
                                </div>
                                <div className="text-zinc-500 font-mono text-[11px]">
                                  {c.chargeDate} · {c.chargeType} · void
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
                                <span className="font-semibold tabular-nums line-through text-zinc-500">
                                  {formatPaise(c.totalPaise)}
                                </span>
                                {folioRes.status !== 'cancelled' &&
                                  folioRes.status !== 'no_show' && (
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

                  <form onSubmit={handleAddCharge} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                    <Select
                      value={chgType}
                      onChange={(e) => setChgType(e.target.value as LodgeChargeType)}
                    >
                      <option value="room_tariff">Room tariff</option>
                      <option value="food_beverage">Food &amp; Bev</option>
                      <option value="extra_bed">Extra bed</option>
                      <option value="laundry">Laundry</option>
                      <option value="damage">Damage</option>
                      <option value="discount">Discount</option>
                      <option value="other">Other</option>
                    </Select>
                    <Input
                      value={chgDesc}
                      onChange={(e) => setChgDesc(e.target.value)}
                      placeholder="Description"
                      required
                    />
                    <div className="flex gap-1.5">
                      <Input
                        type="number"
                        min="1"
                        value={chgQty}
                        onChange={(e) => setChgQty(e.target.value)}
                        className="w-16"
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={chgAmountRupees}
                        onChange={(e) => setChgAmountRupees(e.target.value)}
                        placeholder="₹ unit"
                        required
                      />
                    </div>
                    <Button type="submit" variant="secondary" size="sm" loading={isAddingCharge}>
                      {chgReplacesId ? 'Post replacement' : 'Add charge'}
                    </Button>
                  </form>
                </div>
              );
            })()}

            {/* Payments */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-100">Payments</h3>
              {(folioRes.payments ?? []).map((p) => (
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
                        p.status === 'reversed'
                          ? 'line-through text-zinc-500'
                          : 'text-emerald-400'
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
                  <option value="CHEQUE">Cheque</option>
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
                  Record payment
                </Button>
              </form>
            </div>

            <AuditTimeline logs={folioRes.auditLogs} rooms={rooms} />
          </div>
        )}
      </Modal>

      {/* Remove Co-Guest Modal */}
      <Modal
        open={Boolean(removeGuestTarget)}
        onClose={() => setRemoveGuestTarget(null)}
        title={`Remove guest · ${removeGuestTarget?.guestName || ''}`}
        description="The guest profile and ID documents remain safely stored in Guests. The removal and reason are recorded in the reservation audit trail."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoveGuestTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="remove-lodge-guest"
              variant="danger"
              loading={isUpdatingCoGuest}
            >
              Remove guest
            </Button>
          </>
        }
      >
        <form id="remove-lodge-guest" onSubmit={handleRemoveCoGuest} className="space-y-4">
          <Field
            label="Reason (optional)"
            hint="Shared with the activity and audit trail for this reservation."
          >
            <Textarea
              value={removeGuestReason}
              onChange={(e) => setRemoveGuestReason(e.target.value)}
              placeholder="e.g. Guest cancelled before check-in"
            />
          </Field>
        </form>
      </Modal>
    </>
  );
}

export interface CheckoutSettlementModalProps {
  reservation: LodgeReservation | null;
  onClose: () => void;
  onUpdated: (reservation: LodgeReservation) => void;
  onDataChanged: () => Promise<void> | void;
}

export function CheckoutSettlementModal({ reservation, onClose, onUpdated, onDataChanged }: CheckoutSettlementModalProps) {
  const toast = useToast();
  const [preview, setPreview] = useState<LodgeSettlementPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [allowBalance, setAllowBalance] = useState(false);
  const [saving, setSaving] = useState(false);
  const targetId = reservation?.id ?? null;

  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    setPreview(null);
    setAllowBalance(false);
    setLoading(true);
    getLodgeSettlementPreview(targetId)
      .then((res) => { if (!cancelled) setPreview(res); })
      .catch((err: unknown) => {
        if (cancelled) return;
        toast.error('Unable to load settlement', err instanceof Error ? err.message : 'Request failed.');
        onClose();
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservation) return;
    setSaving(true);
    try {
      const updated = await checkOutLodgeReservation(reservation.id, {
        allowOutstandingBalance: allowBalance,
        markDirty: true,
      });
      toast.success('Guest checked out', `${updated.reservationNumber} · Room marked dirty.`);
      onUpdated(updated);
      onClose();
      setPreview(null);
      await onDataChanged();
    } catch (err: unknown) {
      toast.error('Checkout failed', err instanceof Error ? err.message : 'Unable to check out.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(reservation)}
      onClose={onClose}
      title={`Check out · ${reservation?.reservationNumber || ''}`}
      description={reservation ? `${reservation.guestName} · book ends ${reservation.checkOutDate}` : ''}
    >
      {loading ? (
        <Skeleton className="h-32 w-full" />
      ) : preview ? (
        <form onSubmit={submit} className="space-y-4 text-xs">
          <div className="grid grid-cols-3 gap-3 tabular-nums">
            {([
              ['Total charges', preview.totalChargesPaise, 'text-zinc-100'],
              ['Paid', preview.totalPaymentsPaise, 'text-emerald-400'],
              ['Balance due', preview.balanceDuePaise, preview.balanceDuePaise > 0 ? 'text-amber-300' : 'text-emerald-400'],
            ] as const).map(([label, amount, cls]) => (
              <div key={label} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-zinc-400">{label}</div>
                <div className={`mt-1 text-sm font-bold ${cls}`}>{formatPaise(amount)}</div>
              </div>
            ))}
          </div>
          {preview.overstayNights > 0 && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200">
              {preview.overstayNights} overstay night(s) detected —{' '}
              {formatPaise(preview.additionalChargePaise)} will be added to the folio.
            </p>
          )}
          {preview.balanceDuePaise > 0 && (
            <label className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
              <input
                type="checkbox"
                checked={allowBalance}
                onChange={(e) => setAllowBalance(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>Check out with {formatPaise(preview.balanceDuePaise)} balance due</span>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" loading={saving} disabled={preview.balanceDuePaise > 0 && !allowBalance}>
              Confirm check out
            </Button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}
