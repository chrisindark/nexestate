'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  LockOpen,
  Plus,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  PosCashier,
  PosCashierRole,
  PosCashierSettings,
} from '@nexestate/types';
import {
  createPosCashier,
  fetchPosCashiers,
  updatePosCashier,
  updatePosCashierSettings,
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

export interface CashiersManageModalProps {
  open: boolean;
  businessId: string;
  businessName: string;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}

export function CashiersManageModal({
  open,
  businessId,
  businessName,
  onClose,
  onChanged,
}: CashiersManageModalProps) {
  const toast = useToast();
  const [cashiers, setCashiers] = useState<PosCashier[]>([]);
  const [settings, setSettings] = useState<PosCashierSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Settings form state
  const [requirePin, setRequirePin] = useState(false);
  const [discountLimitPct, setDiscountLimitPct] = useState('10');
  const [savingSettings, setSavingSettings] = useState(false);

  // New cashier form state
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<PosCashierRole>('cashier');
  const [newPin, setNewPin] = useState('');
  const [newHideCost, setNewHideCost] = useState(false);
  const [creating, setCreating] = useState(false);

  // Per-row inline reset PIN
  const [resetPinId, setResetPinId] = useState<string | null>(null);
  const [resetPinValue, setResetPinValue] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadCashiers = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPosCashiers(businessId);
      setCashiers(res.cashiers);
      setSettings(res.settings);
      setRequirePin(res.settings.requireCashierPin);
      setDiscountLimitPct(
        String(Number((res.settings.cashierDiscountLimitBps / 100).toFixed(2))),
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to load cashier profiles.',
      );
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    if (!open) return;
    setResetPinId(null);
    setResetPinValue('');
    setNewName('');
    setNewPin('');
    setNewRole('cashier');
    setNewHideCost(false);
    void loadCashiers();
  }, [open, loadCashiers]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const pctNum = Number(discountLimitPct);
    if (!Number.isFinite(pctNum) || pctNum < 0 || pctNum > 100) {
      setError('Cashier discount limit must be between 0% and 100%.');
      return;
    }

    setSavingSettings(true);
    setError(null);
    try {
      const updated = await updatePosCashierSettings(businessId, {
        requireCashierPin: requirePin,
        cashierDiscountLimitBps: Math.round(pctNum * 100),
      });
      setSettings(updated);
      toast.success(
        'Terminal PIN policy saved',
        updated.requireCashierPin
          ? 'Cashier PIN unlock is now required before billing or voids.'
          : 'Cashier PIN unlock is now optional on this shop.',
      );
      await onChanged();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to save terminal PIN policy.',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateCashier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError('Cashier display name is required.');
      return;
    }
    if (!/^\d{4,8}$/.test(newPin)) {
      setError('PIN must be 4 to 8 numeric digits.');
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const created = await createPosCashier(businessId, {
        displayName: newName.trim(),
        role: newRole,
        pin: newPin,
        hideCostProfit: newHideCost,
      });
      setNewName('');
      setNewPin('');
      setNewRole('cashier');
      setNewHideCost(false);
      toast.success(
        `Added ${created.displayName}`,
        created.role === 'manager'
          ? 'Shift Manager PIN can approve discounts & bill voids.'
          : 'Cashier PIN ready for quick terminal unlock.',
      );
      await loadCashiers();
      await onChanged();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not add cashier profile.',
      );
    } finally {
      setCreating(false);
    }
  };

  const handlePatchCashier = async (
    cashier: PosCashier,
    patch: {
      role?: PosCashierRole;
      pin?: string;
      isActive?: boolean;
      hideCostProfit?: boolean;
      unlock?: boolean;
    },
    successMsg: string,
  ) => {
    setUpdatingId(cashier.id);
    setError(null);
    try {
      await updatePosCashier(businessId, cashier.id, patch);
      if (patch.pin) {
        setResetPinId(null);
        setResetPinValue('');
      }
      toast.success(successMsg);
      await loadCashiers();
      await onChanged();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to update cashier profile.',
      );
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Staff & Cashier PINs · ${businessName}`}
      description="Create shared-till PINs for cashiers and shift managers. Cashier PINs never count against workspace member seats."
      size="lg"
      footer={
        <Button type="button" variant="secondary" size="md" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Section 1: Terminal PIN Enforcement & Override Policy */}
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Register Security &amp; Override Policy
              </h3>
              <p className="text-[11px] text-zinc-400">
                Control whether billing requires an active Cashier PIN and when a Manager PIN override is prompted.
              </p>
            </div>
            {settings && (
              <Badge variant={settings.requireCashierPin ? 'accent' : 'neutral'}>
                {settings.requireCashierPin ? 'PIN Gated' : 'Optional PIN'}
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={requirePin}
                onChange={(e) => setRequirePin(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
              />
              <span>
                <span className="font-medium block">Require Cashier PIN at terminal</span>
                <span className="text-[11px] text-zinc-400">
                  Requires unlock token before checkout, voiding bills, or stock adjustments.
                </span>
              </span>
            </label>

            <Field
              label="Cashier self-discount limit (%)"
              hint="Discounts above this % and bill voids require an approved Shift Manager PIN whenever a Shift Manager profile exists on this shop."
            >
              <Input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={discountLimitPct}
                onChange={(e) => setDiscountLimitPct(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              loading={savingSettings}
            >
              Save PIN Policy
            </Button>
          </div>
        </form>

        {/* Section 2: Add Cashier / Shift Manager */}
        <form
          onSubmit={handleCreateCashier}
          className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-100 inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Add Cashier or Shift Manager</span>
            </h3>
            <span className="text-[11px] text-zinc-400">Free · no seat quota used</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <Field label="Staff Display Name" required>
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Priya Sharma"
                  maxLength={128}
                />
              </Field>
            </div>

            <div className="sm:col-span-3">
              <Field label="Role">
                <Select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as PosCashierRole)}
                >
                  <option value="cashier">Cashier</option>
                  <option value="manager">Shift Manager</option>
                </Select>
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Field label="4–8 Digit PIN" required>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={newPin}
                  onChange={(e) =>
                    setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder="1234"
                  className="font-mono tabular-nums"
                />
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={creating}
                className="w-full"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add</span>
              </Button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={newHideCost}
              onChange={(e) => setNewHideCost(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
            />
            <span>Hide purchase cost &amp; margin data for this staff profile</span>
          </label>
        </form>

        {/* Section 3: Existing Cashiers */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Staff Profiles ({cashiers.length})
          </h3>

          {loading ? (
            <p className="text-xs text-zinc-400 py-3">Loading staff profiles...</p>
          ) : cashiers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 px-4 py-5 text-center text-xs text-zinc-400">
              No cashier PINs configured yet for {businessName}. Add at least one Shift Manager PIN if enabling PIN enforcement.
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/80 rounded-2xl border border-zinc-800 bg-zinc-900/40">
              {cashiers.map((c) => {
                const isLocked = Boolean(
                  c.lockedUntil && new Date(c.lockedUntil).getTime() > Date.now(),
                );
                const busy = updatingId === c.id;
                const isResetting = resetPinId === c.id;

                return (
                  <div key={c.id} className="p-3.5 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-zinc-100 truncate">
                          {c.displayName}
                        </span>
                        <Badge variant={c.role === 'manager' ? 'accent' : 'neutral'}>
                          {c.role === 'manager' ? (
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <UserCheck className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{c.role === 'manager' ? 'Manager' : 'Cashier'}</span>
                        </Badge>
                        {!c.isActive && <Badge variant="neutral">Inactive</Badge>}
                        {c.hideCostProfit && <Badge variant="warning">Cost hidden</Badge>}
                        {isLocked && <Badge variant="danger">PIN Locked</Badge>}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {isLocked && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void handlePatchCashier(
                                c,
                                { unlock: true },
                                `Unlocked PIN for ${c.displayName}`,
                              )
                            }
                          >
                            <LockOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Unlock</span>
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setResetPinId(isResetting ? null : c.id);
                            setResetPinValue('');
                          }}
                        >
                          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reset PIN</span>
                        </Button>

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void handlePatchCashier(
                              c,
                              {
                                role: c.role === 'manager' ? 'cashier' : 'manager',
                              },
                              `Updated ${c.displayName} to ${
                                c.role === 'manager' ? 'Cashier' : 'Shift Manager'
                              }`,
                            )
                          }
                        >
                          <span>
                            {c.role === 'manager' ? 'Make Cashier' : 'Make Manager'}
                          </span>
                        </Button>

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void handlePatchCashier(
                              c,
                              { hideCostProfit: !c.hideCostProfit },
                              c.hideCostProfit
                                ? `Cost & margin visible for ${c.displayName}`
                                : `Cost & margin hidden for ${c.displayName}`,
                            )
                          }
                        >
                          <span>{c.hideCostProfit ? 'Show Cost' : 'Hide Cost'}</span>
                        </Button>

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void handlePatchCashier(
                              c,
                              { isActive: !c.isActive },
                              `${c.displayName} marked ${
                                c.isActive ? 'inactive' : 'active'
                              }`,
                            )
                          }
                        >
                          <span>{c.isActive ? 'Deactivate' : 'Activate'}</span>
                        </Button>
                      </div>
                    </div>

                    {isResetting && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Input
                          type="password"
                          inputMode="numeric"
                          maxLength={8}
                          value={resetPinValue}
                          onChange={(e) =>
                            setResetPinValue(
                              e.target.value.replace(/\D/g, '').slice(0, 8),
                            )
                          }
                          placeholder="New 4–8 digit PIN"
                          className="w-44 font-mono tabular-nums"
                        />
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={busy || !/^\d{4,8}$/.test(resetPinValue)}
                          onClick={() =>
                            void handlePatchCashier(
                              c,
                              { pin: resetPinValue },
                              `Reset PIN for ${c.displayName}`,
                            )
                          }
                        >
                          Save PIN
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setResetPinId(null);
                            setResetPinValue('');
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
