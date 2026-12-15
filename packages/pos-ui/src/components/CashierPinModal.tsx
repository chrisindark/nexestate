'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Delete, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import type { PosCashier, PosCashierSession } from '@nexestate/types';
import { verifyPosCashierPin } from '@nexestate/api-client';
import { Badge, Button, Input, Modal, useToast } from '@nexestate/ui';

export interface CashierPinModalProps {
  open: boolean;
  businessId: string;
  businessName: string;
  cashiers: PosCashier[];
  activeCashier?: PosCashier | null;
  required?: boolean;
  onClose: () => void;
  onUnlocked: (session: PosCashierSession) => void;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function CashierPinModal({
  open,
  businessId,
  businessName,
  cashiers,
  activeCashier,
  required = false,
  onClose,
  onUnlocked,
}: CashierPinModalProps) {
  const toast = useToast();
  const [selectedCashierId, setSelectedCashierId] = useState<string>('');
  const [pin, setPin] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeStaff = useMemo(
    () => cashiers.filter((c) => c.isActive),
    [cashiers],
  );

  useEffect(() => {
    if (!open) return;
    setPin('');
    setError(null);
    setSelectedCashierId('');
  }, [open, businessId]);

  const appendDigit = (digit: string) => {
    setError(null);
    setPin((prev) => (prev.length < 8 ? `${prev}${digit}` : prev));
  };

  const handleBackspace = () => {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setError(null);
    setPin('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCashierId) {
      setError('Select your staff profile before entering your PIN.');
      return;
    }
    if (!/^\d{4,8}$/.test(pin)) {
      setError('Enter your 4 to 8 digit numeric PIN.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const session = await verifyPosCashierPin(businessId, {
        cashierId: selectedCashierId,
        pin,
      });
      toast.success(
        `Signed in as ${session.cashier.displayName}`,
        session.cashier.role === 'manager'
          ? 'Shift Manager session active for 8 hours.'
          : 'Cashier session active for 8 hours.',
      );
      onUnlocked(session);
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'PIN verification failed. Please check your PIN and try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={activeCashier ? 'Switch Cashier' : 'Cashier PIN Unlock'}
      description={`Verify a 4–8 digit staff PIN on ${businessName} to tag bills and stock actions.`}
      size="sm"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={onClose}
            disabled={submitting}
          >
            {required && !activeCashier ? 'Dismiss' : 'Cancel'}
          </Button>
          <Button
            type="submit"
            form="pos-cashier-pin-form"
            variant="primary"
            size="md"
            loading={submitting}
            disabled={pin.length < 4 || !selectedCashierId}
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Unlock Register</span>
          </Button>
        </>
      }
    >
      <form id="pos-cashier-pin-form" onSubmit={handleSubmit} className="space-y-4">
        {required && !activeCashier && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Cashier PIN is required on this shop before checkout, bill voids, or stock adjustments.
            </span>
          </div>
        )}

        {activeCashier && (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <UserCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Currently active: {activeCashier.displayName}
            </span>
            <Badge variant={activeCashier.role === 'manager' ? 'accent' : 'neutral'}>
              {activeCashier.role === 'manager' ? 'Manager' : 'Cashier'}
            </Badge>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {activeStaff.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-zinc-400">
              Select your staff profile, then enter your PIN. Wrong PINs are
              counted against the selected profile and lock it after 5 tries.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {activeStaff.map((c) => {
                const isLocked = Boolean(
                  c.lockedUntil && new Date(c.lockedUntil).getTime() > Date.now(),
                );
                const selected = selectedCashierId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={isLocked}
                    onClick={() => {
                      setSelectedCashierId(c.id);
                      setError(null);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      selected
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    {c.role === 'manager' && (
                      <ShieldCheck className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    )}
                    <span>{c.displayName}</span>
                    {isLocked && <span className="text-[10px] text-rose-400">(Locked)</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-xs text-zinc-400">
            No active cashier profiles yet. Ask a shop manager to add a Cashier PIN in Staff &amp; PINs.
          </div>
        )}

        <div className="space-y-2">
          <label
            htmlFor="pos-cashier-pin-input"
            className="block text-xs font-medium text-zinc-300"
          >
            4–8 Digit Staff PIN
          </label>
          <Input
            id="pos-cashier-pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            value={pin}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/\D/g, '').slice(0, 8);
              setError(null);
              setPin(cleaned);
            }}
            placeholder="••••"
            className="text-center text-lg tracking-[0.45em] font-mono tabular-nums"
          />

          <div
            className="grid grid-cols-3 gap-2 pt-1"
            role="group"
            aria-label="Cashier PIN keypad"
          >
            {KEYPAD_DIGITS.map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendDigit(digit)}
                className="min-h-11 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 active:bg-zinc-700 text-base font-semibold text-zinc-100 tabular-nums transition-colors cursor-pointer"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClear}
              className="min-h-11 rounded-xl border border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="min-h-11 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 active:bg-zinc-700 text-base font-semibold text-zinc-100 tabular-nums transition-colors cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace PIN digit"
              className="min-h-11 rounded-xl border border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 text-zinc-300 inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <Delete className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
