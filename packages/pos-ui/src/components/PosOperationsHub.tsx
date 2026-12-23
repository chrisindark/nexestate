'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Keyboard,
  PackagePlus,
  RefreshCw,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import {
  confirmInventoryAudit,
  createInventoryAudit,
  createStockReceiving,
  createSupplier,
  fetchFinanceAccounts,
  fetchInventoryAudits,
  fetchMoneyInvariants,
  fetchPosCounterSettings,
  fetchProducts,
  fetchStockReceivings,
  fetchSuppliers,
  formatPaise,
  rupeesToPaiseExact,
  updatePosCounterSettings,
} from '@nexestate/api-client';
import type {
  FinanceAccount,
  InventoryAuditSession,
  MoneyInvariantReport,
  PosCounterHotkeys,
  PosCounterSettings,
  Product,
  StockReceiving,
  Supplier,
} from '@nexestate/types';
import { DEFAULT_POS_HOTKEYS } from './PosHotkeysModal';
import {
  getDuplicatePosHotkeys,
  getPosInvoiceTemplateError,
  normalizePosHotkeyBinding,
} from '../lib/pos-counter-settings';
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
  Skeleton,
  useToast,
} from '@nexestate/ui';

const HOTKEY_LABELS: Record<keyof PosCounterHotkeys, string> = {
  focusSearch: 'Focus Search',
  holdOrder: 'Hold Order',
  clearCart: 'Clear Cart',
  checkout: 'Checkout',
  showHelp: 'Help Overlay',
};

export function PosOperationsHub({ businessId }: { businessId: string }) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [receivings, setReceivings] = useState<StockReceiving[]>([]);
  const [audits, setAudits] = useState<InventoryAuditSession[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [invariants, setInvariants] = useState<MoneyInvariantReport | null>(null);
  const [counterSettings, setCounterSettings] =
    useState<PosCounterSettings | null>(null);
  const [invPrefix, setInvPrefix] = useState('');
  const [invFormat, setInvFormat] = useState('');
  const [invPadding, setInvPadding] = useState('6');
  const [hotkeys, setHotkeys] = useState<PosCounterHotkeys>(DEFAULT_POS_HOTKEYS);
  const [savingCounter, setSavingCounter] = useState(false);
  const templateError = getPosInvoiceTemplateError(invFormat, invPrefix);
  const duplicateHotkeys = getDuplicatePosHotkeys(hotkeys);
  const invalidHotkey = (
    Object.entries(hotkeys) as Array<[keyof PosCounterHotkeys, string]>
  ).find(([, raw]) => raw.trim() && !normalizePosHotkeyBinding(raw));

  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supGstin, setSupGstin] = useState('');

  const [rcvProductId, setRcvProductId] = useState('');
  const [rcvSupplierId, setRcvSupplierId] = useState('');
  const [rcvPacks, setRcvPacks] = useState('1');
  const [rcvMult, setRcvMult] = useState('1');
  const [rcvCost, setRcvCost] = useState('0');
  const [rcvAccountId, setRcvAccountId] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [supList, rcvList, audList, prodList, accList, ctrSettings] =
        await Promise.all([
          fetchSuppliers(businessId),
          fetchStockReceivings(businessId),
          fetchInventoryAudits(businessId),
          fetchProducts(businessId),
          fetchFinanceAccounts().catch(() => []),
          fetchPosCounterSettings(businessId).catch(() => null),
        ]);
      setSuppliers(supList);
      setReceivings(rcvList);
      setAudits(audList);
      setProducts(prodList);
      setAccounts(accList.filter((a) => a.status === 'active'));
      if (ctrSettings) {
        setCounterSettings(ctrSettings);
        setInvPrefix(ctrSettings.invoicePrefix ?? '');
        setInvFormat(ctrSettings.invoiceFormat ?? '');
        setInvPadding(String(ctrSettings.invoicePadding ?? 6));
        setHotkeys({ ...DEFAULT_POS_HOTKEYS, ...ctrSettings.hotkeys });
      }
      if (!rcvProductId && prodList[0]) setRcvProductId(prodList[0].id);
    } catch (err) {
      toast.error(
        'Could not load POS operations',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [businessId, rcvProductId, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createSupplier({
        businessId,
        name: supName.trim(),
        phone: supPhone.trim() || undefined,
        gstin: supGstin.trim() || undefined,
      });
      setSupName('');
      setSupPhone('');
      setSupGstin('');
      toast.success('Supplier saved');
      await loadAll();
    } catch (err) {
      toast.error(
        'Could not save supplier',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const unitCostPaise = rupeesToPaiseExact(rcvCost || '0');
      if (Number.isNaN(unitCostPaise) || unitCostPaise < 0) {
        toast.error('Enter a valid unit cost.');
        return;
      }
      await createStockReceiving(businessId, {
        supplierId: rcvSupplierId || undefined,
        financeAccountId: rcvAccountId || undefined,
        updateProductCost: true,
        items: [
          {
            productId: rcvProductId,
            quantityPacks: Math.max(1, Number(rcvPacks) || 1),
            packMultiplier: Math.max(1, Number(rcvMult) || 1),
            unitCostPaise,
          },
        ],
      });
      toast.success('Stock delivery received');
      await loadAll();
    } catch (err) {
      toast.error(
        'Could not receive stock',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleSaveCounterSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (templateError) {
      toast.error('Invalid bill format', templateError);
      return;
    }
    if (invalidHotkey) {
      toast.error(
        'Invalid hotkey binding',
        `"${invalidHotkey[1]}" for ${HOTKEY_LABELS[invalidHotkey[0]]}. Use F1-F12, one printable key, or modifiers like Ctrl+K.`,
      );
      return;
    }
    setSavingCounter(true);
    try {
      const updated = await updatePosCounterSettings(businessId, {
        invoicePrefix: invPrefix.trim().toUpperCase() || null,
        invoiceFormat: invFormat.trim() || null,
        invoicePadding: Math.min(
          10,
          Math.max(3, Math.round(Number(invPadding) || 6)),
        ),
        hotkeys,
      });
      setCounterSettings(updated);
      setInvPrefix(updated.invoicePrefix ?? '');
      setInvFormat(updated.invoiceFormat ?? '');
      setInvPadding(String(updated.invoicePadding));
      setHotkeys({ ...DEFAULT_POS_HOTKEYS, ...updated.hotkeys });
      toast.success('Counter bill sequence & hotkeys saved');
    } catch (err) {
      toast.error(
        'Could not save counter settings',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingCounter(false);
    }
  };

  const handleCheckInvariants = async () => {
    try {
      const report = await fetchMoneyInvariants(businessId);
      setInvariants(report);
      if (report.ok) {
        toast.success('All financial & stock invariants passed');
      } else {
        toast.error(`Found ${report.violationCount} invariant violation(s)`);
      }
    } catch (err) {
      toast.error(
        'Could not run invariant audit',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={`/pos/${businessId}`}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            POS Counter
          </Link>
          <h1 className="text-lg font-bold text-zinc-100">
            Inventory &amp; Kitchen Operations
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={`/pos/${businessId}/kitchen`}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            Open KDS Board
          </Link>
          <Button size="sm" variant="secondary" onClick={() => void loadAll()}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card padding="lg" className="space-y-4">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Suppliers Directory ({suppliers.length})
              </h2>
            </div>
            <form onSubmit={handleCreateSupplier} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
              <Field label="Name" required>
                <Input required value={supName} onChange={(e) => setSupName(e.target.value)} />
              </Field>
              <Field label="Phone">
                <Input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} />
              </Field>
              <Field label="GSTIN (optional)">
                <Input value={supGstin} onChange={(e) => setSupGstin(e.target.value)} />
              </Field>
              <Button type="submit" size="sm" className="sm:col-span-3">
                Add supplier
              </Button>
            </form>
            {suppliers.slice(0, 5).map((s) => (
              <div key={s.id} className="text-xs flex justify-between border-t border-zinc-800/70 pt-2">
                <span className="text-zinc-200 font-medium">{s.name}</span>
                <span className="text-zinc-500">{s.phone || s.gstin || s.supplierType}</span>
              </div>
            ))}
          </Card>

          <Card padding="lg" className="space-y-4">
            <div className="flex items-center gap-2">
              <PackagePlus className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Batch Stock Receiving ({receivings.length})
              </h2>
            </div>
            <form onSubmit={handleReceiveStock} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Field label="Product" required>
                  <Select value={rcvProductId} onChange={(e) => setRcvProductId(e.target.value)}>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.currentStock})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Supplier">
                  <Select value={rcvSupplierId} onChange={(e) => setRcvSupplierId(e.target.value)}>
                    <option value="">Unspecified</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Packs">
                  <Input type="number" min={1} value={rcvPacks} onChange={(e) => setRcvPacks(e.target.value)} />
                </Field>
                <Field label="Units/pack">
                  <Input type="number" min={1} value={rcvMult} onChange={(e) => setRcvMult(e.target.value)} />
                </Field>
                <Field label="Cost/pack (₹)">
                  <Input value={rcvCost} onChange={(e) => setRcvCost(e.target.value)} />
                </Field>
              </div>
              {accounts.length > 0 && (
                <Field label="Post expense to Finance (optional)">
                  <Select value={rcvAccountId} onChange={(e) => setRcvAccountId(e.target.value)}>
                    <option value="">Skip Finance posting</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Button type="submit" size="sm">
                Receive delivery
              </Button>
            </form>
            {receivings.slice(0, 3).map((r) => (
              <div key={r.id} className="text-xs flex justify-between border-t border-zinc-800/70 pt-2">
                <span className="font-mono text-zinc-300">{r.receivingNumber}</span>
                <span className="text-emerald-400">
                  {r.costHidden ? 'Hidden' : formatPaise(r.totalPaise)}
                </span>
              </div>
            ))}
          </Card>

          <Card padding="lg" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Cycle-Count Stock Audits ({audits.length})
                </h2>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  await createInventoryAudit(businessId, { notes: 'Quick cycle count' });
                  toast.success('Draft audit snapshot created');
                  await loadAll();
                }}
              >
                New audit
              </Button>
            </div>
            {audits.slice(0, 5).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 text-xs border-t border-zinc-800/70 pt-2">
                <div>
                  <span className="font-mono text-zinc-200">{a.auditNumber}</span>
                  <span className="text-zinc-500 ml-2">
                    Var: {a.totalVarianceUnits} (
                    {a.costHidden ? 'Hidden' : formatPaise(a.totalCostImpactPaise)})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={a.status === 'completed' ? 'success' : 'warning'}>
                    {a.status}
                  </Badge>
                  {a.status === 'draft' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await confirmInventoryAudit(businessId, a.id);
                        toast.success('Audit confirmed & ledger adjusted');
                        await loadAll();
                      }}
                    >
                      Confirm
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>

          <Card padding="lg" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Money &amp; Stock Invariants
                </h2>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void handleCheckInvariants()}>
                Run audit
              </Button>
            </div>
            {invariants && (
              <div className="space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  {invariants.ok ? (
                    <Badge variant="success">
                      <CheckCircle2 className="w-3 h-3 mr-1" aria-hidden="true" />
                      All checks passed
                    </Badge>
                  ) : (
                    <Badge variant="danger">
                      {invariants.violationCount} violation(s)
                    </Badge>
                  )}
                </div>
                {invariants.violations.slice(0, 5).map((v) => (
                  <p key={`${v.rule}-${v.recordId}`} className="text-rose-300 font-mono">
                    {v.message}
                  </p>
                ))}
              </div>
            )}
          </Card>

          <Card padding="lg" className="space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Bill Sequence &amp; Counter Hotkeys
                </h2>
              </div>
              {counterSettings?.sampleNumber && (
                <Badge variant="accent">
                  Preview: {counterSettings.sampleNumber}
                </Badge>
              )}
            </div>
            <form onSubmit={handleSaveCounterSettings} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <Field label="Invoice Prefix (optional)">
                  <Input
                    value={invPrefix}
                    onChange={(e) => setInvPrefix(e.target.value.toUpperCase())}
                    placeholder="e.g. CAFE"
                    maxLength={24}
                    className="font-mono"
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field
                    label="Format Template (optional)"
                    hint="Tokens: {DOC} {PREFIX} {TERMINAL} {FY} {FY_SHORT} {YYYY} {YY} {MM} {DD} {SEQ}"
                  >
                    <Input
                      value={invFormat}
                      onChange={(e) => setInvFormat(e.target.value)}
                      placeholder="{PREFIX}/{FY_SHORT}/{SEQ}"
                      className="font-mono"
                    />
                  </Field>
                  {templateError && (
                    <p role="alert" className="mt-1 text-xs text-rose-300">
                      {templateError}
                    </p>
                  )}
                </div>
                <Field label="Sequence Padding">
                  <Input
                    type="number"
                    min={3}
                    max={10}
                    value={invPadding}
                    onChange={(e) => setInvPadding(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <Field label="Focus Search">
                  <Input
                    value={hotkeys.focusSearch}
                    onChange={(e) =>
                      setHotkeys((h) => ({ ...h, focusSearch: e.target.value }))
                    }
                    className="font-mono"
                  />
                </Field>
                <Field label="Hold Order">
                  <Input
                    value={hotkeys.holdOrder}
                    onChange={(e) =>
                      setHotkeys((h) => ({ ...h, holdOrder: e.target.value }))
                    }
                    className="font-mono"
                  />
                </Field>
                <Field label="Clear Cart">
                  <Input
                    value={hotkeys.clearCart}
                    onChange={(e) =>
                      setHotkeys((h) => ({ ...h, clearCart: e.target.value }))
                    }
                    className="font-mono"
                  />
                </Field>
                <Field label="Checkout">
                  <Input
                    value={hotkeys.checkout}
                    onChange={(e) =>
                      setHotkeys((h) => ({ ...h, checkout: e.target.value }))
                    }
                    className="font-mono"
                  />
                </Field>
                <Field label="Help Overlay">
                  <Input
                    value={hotkeys.showHelp}
                    onChange={(e) =>
                      setHotkeys((h) => ({ ...h, showHelp: e.target.value }))
                    }
                    className="font-mono"
                  />
                </Field>
              </div>
              {(invalidHotkey || duplicateHotkeys.length > 0) && (
                <div className="space-y-1 text-xs">
                  {invalidHotkey && (
                    <p role="alert" className="text-rose-300">
                      Invalid hotkey for {HOTKEY_LABELS[invalidHotkey[0]]}:
                      &quot;{invalidHotkey[1]}&quot;. Use F1-F12, one printable
                      key, or modifiers like Ctrl+K.
                    </p>
                  )}
                  {duplicateHotkeys.map((dup) => (
                    <p
                      key={dup.binding}
                      role="status"
                      className="text-amber-300"
                    >
                      Duplicate hotkey {dup.binding} is bound to{' '}
                      {dup.actions
                        .map((action) => HOTKEY_LABELS[action])
                        .join(' and ')}
                      . Pick a different key for each action.
                    </p>
                  ))}
                </div>
              )}
              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  loading={savingCounter}
                  disabled={Boolean(templateError || invalidHotkey)}
                >
                  Save counter settings
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </main>
  );
}
