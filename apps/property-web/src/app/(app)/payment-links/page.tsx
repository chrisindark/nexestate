'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, Plus, RefreshCw, Save } from 'lucide-react';
import {
  cancelPaymentLink,
  createPaymentLink,
  fetchFinanceAccounts,
  fetchPaymentLinks,
  fetchPaymentSettings,
  formatMoney,
  reconcilePaymentLink,
  rupeesToPaiseExact,
  updatePaymentSettings,
} from '@/lib/api';
import type {
  CreatePaymentLinkResponse,
  FinanceAccount,
  OrganizationPaymentSettings,
  PaymentLink,
  PaymentLinkTargetType,
} from '@/types';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { PortalAccessSection } from '@/components/PortalAccessSection';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui';

export default function PaymentLinksPage() {
  const toast = useToast();
  const [settings, setSettings] = useState<OrganizationPaymentSettings | null>(null);
  const [links, setLinks] = useState<PaymentLink[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [loading, setLoading] = useState(true);

  const [upiId, setUpiId] = useState('');
  const [upiPayeeName, setUpiPayeeName] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [targetType, setTargetType] = useState<PaymentLinkTargetType>('rent_charge');
  const [targetId, setTargetId] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdResult, setCreatedResult] = useState<CreatePaymentLinkResponse | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [reconcileTarget, setReconcileTarget] = useState<PaymentLink | null>(null);
  const [refNo, setRefNo] = useState('');
  const [accountId, setAccountId] = useState('');
  const [reconciling, setReconciling] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, list, accs] = await Promise.all([
        fetchPaymentSettings(),
        fetchPaymentLinks(),
        fetchFinanceAccounts().catch(() => []),
      ]);
      setSettings(cfg);
      setUpiId(cfg.upiId ?? '');
      setUpiPayeeName(cfg.upiPayeeName ?? '');
      setLinks(list);
      setAccounts(accs.filter((a) => a.status === 'active'));
    } catch (err) {
      toast.error(
        'Could not load payment links',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await updatePaymentSettings({
        upiId: upiId.trim() || null,
        upiPayeeName: upiPayeeName.trim() || null,
      });
      setSettings(updated);
      toast.success('UPI payment settings saved');
    } catch (err) {
      toast.error(
        'Could not save UPI settings',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const amountPaise = amountRupees.trim()
        ? rupeesToPaiseExact(amountRupees)
        : undefined;
      if (amountPaise !== undefined && (Number.isNaN(amountPaise) || amountPaise <= 0)) {
        toast.error('Enter a valid positive amount.');
        return;
      }
      const res = await createPaymentLink({
        targetType,
        targetId: targetId.trim(),
        amountPaise,
        title: title.trim() || undefined,
      });
      setCreatedResult(res);
      setCreateOpen(false);
      setTargetId('');
      setAmountRupees('');
      setTitle('');
      await loadData();
    } catch (err) {
      toast.error(
        'Could not create payment link',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setCreating(false);
    }
  };

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileTarget) return;
    setReconciling(true);
    try {
      await reconcilePaymentLink(reconcileTarget.id, {
        paymentMethod: 'UPI',
        referenceNumber: refNo.trim() || undefined,
        financeAccountId: accountId || undefined,
      });
      toast.success('Payment reconciled to ledger');
      setReconcileTarget(null);
      setRefNo('');
      await loadData();
    } catch (err) {
      toast.error(
        'Could not reconcile payment link',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setReconciling(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUrl(true);
      toast.success('Link copied');
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      toast.error('Could not copy link');
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <PageHeader
        title="Payment Collection Links"
        description="Generate zero-fee UPI deep links and QR codes tied directly to rent charges, lodge folios, or dorm fee dues."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void loadData()}>
              <RefreshCw className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Create link
            </Button>
          </div>
        }
      />

      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              UPI &amp; Gateway Settings
            </h2>
            <p className="text-xs text-zinc-400">
              Native UPI links work with zero gateway fees. Optional Razorpay/Cashfree webhook adapters activate automatically when env keys are configured.
            </p>
          </div>
          {settings && (
            <div className="flex items-center gap-2 text-xs">
              <Badge variant={settings.razorpayConfigured ? 'success' : 'neutral'}>
                Razorpay {settings.razorpayConfigured ? 'ready' : 'unconfigured'}
              </Badge>
              <Badge variant={settings.cashfreeConfigured ? 'success' : 'neutral'}>
                Cashfree {settings.cashfreeConfigured ? 'ready' : 'unconfigured'}
              </Badge>
            </div>
          )}
        </div>
        <form onSubmit={handleSaveSettings} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <Field label="UPI ID (VPA)">
            <Input
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="merchant@okaxis"
            />
          </Field>
          <Field label="Payee display name">
            <Input
              value={upiPayeeName}
              onChange={(e) => setUpiPayeeName(e.target.value)}
              placeholder="My Property Portfolio"
            />
          </Field>
          <Button type="submit" size="sm" loading={savingSettings}>
            <Save className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            Save UPI settings
          </Button>
        </form>
      </Card>

      {loading ? (
        <Skeleton className="h-32 w-full" />
      ) : links.length === 0 ? (
        <EmptyState
          icon={Link2}
          title="No payment links yet"
          description="Create a payment link for any open rent charge, lodge reservation, or dorm fee charge."
          primaryAction={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Create first link
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {links.map((l) => (
            <Card key={l.id} padding="md" className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-zinc-200">{l.linkCode}</span>
                  <Badge
                    variant={
                      l.status === 'paid'
                        ? 'success'
                        : l.status === 'active'
                          ? 'accent'
                          : 'neutral'
                    }
                  >
                    {l.status}
                  </Badge>
                  <Badge variant="neutral">{l.provider}</Badge>
                </div>
                <p className="text-sm font-medium text-zinc-100">
                  {l.title} &middot;{' '}
                  <span className="text-emerald-400">
                    {formatMoney(l.amountPaise, { currency: l.currency })}
                  </span>
                </p>
                <p className="text-xs text-zinc-400">
                  Payer: {l.payerName} &middot; Target: {l.targetType.replace('_', ' ')} ({l.targetId})
                </p>
              </div>
              {l.status === 'active' && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      setReconcileTarget(l);
                      setAccountId(accounts[0]?.id ?? '');
                    }}
                  >
                    Mark paid &amp; reconcile
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      try {
                        await cancelPaymentLink(l.id);
                        toast.success('Payment link cancelled');
                        await loadData();
                      } catch (err) {
                        toast.error(
                          'Could not cancel link',
                          err instanceof Error ? err.message : undefined,
                        );
                      }
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <PortalAccessSection />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create payment collection link"
      >
        <form onSubmit={handleCreateLink} className="space-y-4">
          <Field label="Target ledger item">
            <Select
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as PaymentLinkTargetType)}
            >
              <option value="rent_charge">Rent charge</option>
              <option value="lodge_reservation">Lodge reservation folio</option>
              <option value="dorm_fee_charge">Dorm fee charge</option>
            </Select>
          </Field>
          <Field label="Target ID" required hint="e.g. chg-..., lres-..., or dchg-...">
            <Input
              required
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
            />
          </Field>
          <Field label="Amount override (optional)" hint="Leave blank to use remaining due balance.">
            <Input
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
              placeholder="Auto-fill from due"
            />
          </Field>
          <Field label="Title (optional)">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={creating}>
              Generate link
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(createdResult)}
        onClose={() => setCreatedResult(null)}
        title="Payment link created"
      >
        {createdResult && (
          <div className="space-y-4">
            <p className="text-xs text-zinc-400">
              Share this link with {createdResult.link.payerName}. The public URL token is shown once for security.
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
              <span className="font-mono text-xs text-zinc-200 truncate flex-1">
                {createdResult.publicUrl}
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleCopy(createdResult.publicUrl)}
              >
                {copiedUrl ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </Button>
            </div>
            {createdResult.link.upiIntentUrl && (
              <div className="flex flex-col items-center gap-2 py-2">
                <QrCodeSvg value={createdResult.link.upiIntentUrl} size={180} />
                <a
                  href={createdResult.link.upiIntentUrl}
                  className="text-xs text-emerald-400 underline"
                >
                  Open in UPI app
                </a>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(reconcileTarget)}
        onClose={() => setReconcileTarget(null)}
        title="Confirm payment & reconcile"
      >
        <form onSubmit={handleReconcile} className="space-y-4">
          <Field label="UPI / Bank reference (UTR)">
            <Input
              value={refNo}
              onChange={(e) => setRefNo(e.target.value)}
              placeholder="e.g. 435612345678"
            />
          </Field>
          {reconcileTarget && reconcileTarget.targetType !== 'rent_charge' && accounts.length > 0 && (
            <Field label="Finance account (optional)">
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Skip Finance auto-post</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReconcileTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={reconciling}>
              Record payment
            </Button>
          </div>
        </form>
      </Modal>
    </main>
  );
}
