'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clock,
  DollarSign,
  History,
  LockKeyholeOpen,
  Play,
  Square,
  Vault,
} from 'lucide-react';
import type { PosShift } from '@nexestate/types';
import {
  closePosShift,
  fetchPosShifts,
  formatPaise,
  kickPosCashDrawer,
  openPosShift,
  rupeesToPaiseExact,
} from '@nexestate/api-client';
import { Badge, Button, Field, Input, Modal, useToast } from '@nexestate/ui';
import {
  loadPrinterConfig,
  triggerHardwareDrawerKick,
} from '../lib/escpos-printer';

export interface PosShiftModalProps {
  open: boolean;
  businessId: string;
  businessName: string;
  onClose: () => void;
  onShiftChanged?: (activeShift: PosShift | null) => void;
}

/** rupeesToPaiseExact returns NaN for malformed input; normalize to null. */
function parsePaiseOrNull(raw: string): number | null {
  const paise = rupeesToPaiseExact(raw || '0');
  return Number.isFinite(paise) ? paise : null;
}

function formatShiftTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function PosShiftModal({
  open,
  businessId,
  businessName,
  onClose,
  onShiftChanged,
}: PosShiftModalProps) {
  const toast = useToast();
  const [activeShift, setActiveShift] = useState<PosShift | null>(null);
  const [shifts, setShifts] = useState<PosShift[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isKickingDrawer, setIsKickingDrawer] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Open shift form
  const [terminalLabel, setTerminalLabel] = useState('DEFAULT');
  const [openingFloatRupees, setOpeningFloatRupees] = useState('0');
  const [openingNotes, setOpeningNotes] = useState('');

  // Close shift form
  const [countedCashRupees, setCountedCashRupees] = useState('');
  const [closingNotes, setClosingNotes] = useState('');

  const loadGenerationRef = useRef(0);

  const loadShifts = useCallback(async () => {
    if (!businessId) return;
    const generation = ++loadGenerationRef.current;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchPosShifts(businessId, { limit: 15 });
      if (generation !== loadGenerationRef.current) return;
      setActiveShift(data.activeShift);
      setShifts(data.shifts);
      onShiftChanged?.(data.activeShift);
      if (data.activeShift) {
        setCountedCashRupees(
          (data.activeShift.expectedCashPaise / 100).toFixed(2),
        );
      }
    } catch (err) {
      if (generation !== loadGenerationRef.current) return;
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load shift register.',
      );
    } finally {
      if (generation === loadGenerationRef.current) {
        setIsLoading(false);
      }
    }
  }, [businessId, onShiftChanged]);

  useEffect(() => {
    if (!open) return;
    void loadShifts();
  }, [open, loadShifts]);

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const floatPaise = parsePaiseOrNull(openingFloatRupees);
    if (floatPaise === null || floatPaise < 0) {
      setErrorMsg('Enter a valid non-negative opening float in rupees.');
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const opened = await openPosShift(businessId, {
        terminalLabel: terminalLabel.trim() || 'DEFAULT',
        openingFloatPaise: floatPaise,
        openingNotes: openingNotes.trim() || undefined,
      });
      toast.success(
        `Shift ${opened.shiftNumber} opened`,
        `Opening float ${formatPaise(opened.openingFloatPaise)} on counter ${opened.terminalLabel}.`,
      );
      setOpeningNotes('');
      await loadShifts();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open shift.';
      setErrorMsg(msg);
      toast.error('Open shift failed', msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    const countedPaise = parsePaiseOrNull(countedCashRupees);
    if (countedPaise === null || countedPaise < 0) {
      setErrorMsg('Enter the physical cash count in rupees.');
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const closed = await closePosShift(businessId, activeShift.id, {
        countedCashPaise: countedPaise,
        closingNotes: closingNotes.trim() || undefined,
      });
      const v = closed.variancePaise ?? 0;
      const vLabel =
        v === 0
          ? 'Exact match (₹0.00 variance)'
          : v > 0
            ? `Over by ${formatPaise(v)}`
            : `Short by ${formatPaise(Math.abs(v))}`;
      toast.success(`Shift ${closed.shiftNumber} closed`, vLabel);
      setClosingNotes('');
      await loadShifts();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not close shift.';
      setErrorMsg(msg);
      toast.error('Close shift failed', msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleKickDrawer = async () => {
    setIsKickingDrawer(true);
    setErrorMsg(null);
    // Hardware first, audit second with the actual transport + outcome.
    const cfg = loadPrinterConfig();
    let hwOk = false;
    let hwError = 'Browser printing cannot open the cash drawer.';
    if (cfg.transport !== 'browser') {
      const hw = await triggerHardwareDrawerKick(cfg);
      hwOk = hw.ok;
      hwError = hw.error ?? 'Check ESC/POS printer connection.';
    }
    const outcome = hwOk ? 'SUCCEEDED' : 'FAILED';
    try {
      await kickPosCashDrawer(businessId, {
        reason: 'Counter shift drawer open',
        transport: cfg.transport,
        outcome,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to audit drawer open.';
      setErrorMsg(`Drawer pulse ${hwOk ? 'sent' : 'failed'}, but audit failed: ${msg}`);
      toast.error('Drawer audit failed', msg);
      setIsKickingDrawer(false);
      return;
    }
    if (hwOk) {
      toast.success('Cash drawer opened', 'Hardware ESC p pulse sent & audited.');
    } else {
      setErrorMsg(`Hardware drawer pulse failed: ${hwError} (attempt audited).`);
      toast.error('Hardware drawer pulse failed', hwError);
    }
    setIsKickingDrawer(false);
  };

  const previewCountedPaise = parsePaiseOrNull(countedCashRupees);
  const previewVariancePaise =
    activeShift && previewCountedPaise !== null
      ? previewCountedPaise - activeShift.expectedCashPaise
      : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Cash Register Shifts · ${businessName}`}
      description="Track opening cash float, live till movements, closing count variance, and audited drawer kicks."
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={isKickingDrawer}
            onClick={() => void handleKickDrawer()}
          >
            <LockKeyholeOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Cash Drawer</span>
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {isLoading && !activeShift && shifts.length === 0 ? (
          <div className="text-xs text-zinc-400 py-4 text-center">
            Loading shift register...
          </div>
        ) : activeShift ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Vault className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <div>
                  <div className="text-sm font-semibold text-zinc-100">
                    {activeShift.shiftNumber} · Counter {activeShift.terminalLabel}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Opened {formatShiftTimestamp(activeShift.openedAt)}
                    {activeShift.openedByCashierName
                      ? ` by ${activeShift.openedByCashierName}`
                      : ''}
                  </div>
                </div>
              </div>
              <Badge variant="success">Active shift</Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5">
                <div className="text-[11px] text-zinc-400">Opening float</div>
                <div className="font-semibold text-zinc-100 mt-0.5">
                  {formatPaise(activeShift.openingFloatPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5">
                <div className="text-[11px] text-zinc-400">+ Cash sales</div>
                <div className="font-semibold text-emerald-300 mt-0.5">
                  {formatPaise(activeShift.cashSalesPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5">
                <div className="text-[11px] text-zinc-400">
                  + Cash Credit / Adv
                </div>
                <div className="font-semibold text-emerald-300 mt-0.5">
                  {formatPaise(activeShift.cashCollectionsPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5">
                <div className="text-[11px] text-zinc-400">
                  − Cash refunds &amp; payouts
                </div>
                <div className="font-semibold text-rose-300 mt-0.5">
                  {formatPaise(
                    activeShift.cashRefundsPaise +
                      activeShift.cashExpensesPaise +
                      activeShift.cashVendorPaymentsPaise,
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5">
                <div className="text-[11px] text-zinc-400">
                  Digital &amp; credit (non-cash)
                </div>
                <div className="font-medium text-zinc-300 mt-0.5">
                  UPI {formatPaise(activeShift.upiSalesPaise)} · Card{' '}
                  {formatPaise(activeShift.cardSalesPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-2.5">
                <div className="text-[11px] text-emerald-300 font-medium">
                  Expected drawer cash
                </div>
                <div className="text-sm font-bold text-emerald-200 mt-0.5">
                  {formatPaise(activeShift.expectedCashPaise)}
                </div>
              </div>
            </div>

            <form
              onSubmit={handleCloseShift}
              className="pt-3 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
            >
              <Field label="Counted cash in drawer (₹)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={countedCashRupees}
                  onChange={(e) => setCountedCashRupees(e.target.value)}
                  required
                />
              </Field>
              <Field label="Closing note (optional)">
                <Input
                  type="text"
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Handover / shortage note"
                />
              </Field>
              <div className="flex flex-col gap-1.5">
                {previewVariancePaise !== null && (
                  <div
                    className={`text-[11px] font-medium tabular-nums ${
                      previewVariancePaise === 0
                        ? 'text-emerald-400'
                        : previewVariancePaise > 0
                          ? 'text-sky-300'
                          : 'text-rose-400'
                    }`}
                  >
                    Variance:{' '}
                    {previewVariancePaise === 0
                      ? '₹0.00 balanced'
                      : previewVariancePaise > 0
                        ? `+${formatPaise(previewVariancePaise)} over`
                        : `-${formatPaise(Math.abs(previewVariancePaise))} short`}
                  </div>
                )}
                <Button
                  type="submit"
                  variant="danger"
                  size="sm"
                  loading={isSaving}
                >
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Close Shift &amp; Lock</span>
                </Button>
              </div>
            </form>
          </div>
        ) : (
          <form
            onSubmit={handleOpenShift}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <DollarSign
                className="w-4 h-4 text-emerald-400"
                aria-hidden="true"
              />
              <span>Open New Counter Shift</span>
            </div>
            <p className="text-[11px] text-zinc-500">
              Only one shift can be open per shop at a time — close the
              current shift before opening another, on any counter.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Counter / Terminal">
                <Input
                  type="text"
                  value={terminalLabel}
                  onChange={(e) => setTerminalLabel(e.target.value)}
                  placeholder="DEFAULT"
                />
              </Field>
              <Field label="Opening cash float (₹)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={openingFloatRupees}
                  onChange={(e) => setOpeningFloatRupees(e.target.value)}
                  required
                />
              </Field>
              <Field label="Opening notes (optional)">
                <Input
                  type="text"
                  value={openingNotes}
                  onChange={(e) => setOpeningNotes(e.target.value)}
                  placeholder="Small change float"
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={isSaving}
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Shift</span>
              </Button>
            </div>
          </form>
        )}

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
            <History className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span>Recent Shifts</span>
          </div>
          {shifts.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4 text-xs text-zinc-500 text-center">
              No shifts recorded yet for {businessName}. Open a shift at the start of the counter day.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {shifts.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-zinc-100">
                        {s.shiftNumber}
                      </span>
                      <Badge
                        variant={s.status === 'OPEN' ? 'success' : 'neutral'}
                      >
                        {s.status}
                      </Badge>
                      <span className="text-[11px] text-zinc-400">
                        {s.terminalLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {formatShiftTimestamp(s.openedAt)}
                        {s.closedAt ? ` → ${formatShiftTimestamp(s.closedAt)}` : ''}
                      </span>
                      {s.openedByCashierName && (
                        <span>· {s.openedByCashierName}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-zinc-200 font-medium">
                      Expected {formatPaise(s.expectedCashPaise)}
                      {s.countedCashPaise !== null &&
                      s.countedCashPaise !== undefined
                        ? ` · Counted ${formatPaise(s.countedCashPaise)}`
                        : ''}
                    </div>
                    {s.variancePaise !== null && s.variancePaise !== undefined && (
                      <div
                        className={`text-[11px] font-medium ${
                          s.variancePaise === 0
                            ? 'text-emerald-400'
                            : s.variancePaise > 0
                              ? 'text-sky-300'
                              : 'text-rose-400'
                        }`}
                      >
                        Variance:{' '}
                        {s.variancePaise === 0
                          ? '₹0.00'
                          : s.variancePaise > 0
                            ? `+${formatPaise(s.variancePaise)}`
                            : `-${formatPaise(Math.abs(s.variancePaise))}`}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
