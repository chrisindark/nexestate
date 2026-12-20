'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ReceiptText, Save } from 'lucide-react';
import {
  fetchOrganizationTaxProfile,
  updateOrganizationTaxProfile,
} from '@nexestate/api-client';
import { useAuth } from '@nexestate/auth';
import { Button, Card, Field, Input, Skeleton, useToast } from '@nexestate/ui';

export function TaxProfileSection() {
  const { profile } = useAuth();
  const toast = useToast();

  const isOwner =
    !profile?.role ||
    profile.role === 'owner' ||
    Boolean(profile?.isPrimaryOwner);

  const [taxRegistrationNumber, setTaxRegistrationNumber] = useState('');
  const [taxLegalName, setTaxLegalName] = useState('');
  const [taxAddress, setTaxAddress] = useState('');
  const [taxStateName, setTaxStateName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOrganizationTaxProfile();
      setTaxRegistrationNumber(data.taxRegistrationNumber ?? '');
      setTaxLegalName(data.taxLegalName ?? '');
      setTaxAddress(data.taxAddress ?? '');
      setTaxStateName(data.taxStateName ?? '');
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load workspace tax identity.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await updateOrganizationTaxProfile({
        taxRegistrationNumber: taxRegistrationNumber.trim() || null,
        taxLegalName: taxLegalName.trim() || null,
        taxAddress: taxAddress.trim() || null,
        taxStateName: taxStateName.trim() || null,
      });
      setTaxRegistrationNumber(updated.taxRegistrationNumber ?? '');
      setTaxLegalName(updated.taxLegalName ?? '');
      setTaxAddress(updated.taxAddress ?? '');
      setTaxStateName(updated.taxStateName ?? '');
      toast.success('Workspace tax identity saved');
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not save tax profile.';
      setError(msg);
      toast.error('Tax profile update failed', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex items-start gap-2.5">
        <ReceiptText
          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
          aria-hidden="true"
        />
        <div>
          <h2 className="text-base font-semibold text-zinc-100">
            Workspace Tax Identity (Leases &amp; Hospitality)
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Used on commercial lease tax invoices, lodge/dormitory tax breakdowns,
            and B2B vs. B2C place-of-supply calculations. Retail shops can set
            separate per-shop tax IDs in Shop Settings.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <Skeleton className="h-28 w-full" />
      ) : (
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Tax Registration / GSTIN">
              <Input
                value={taxRegistrationNumber}
                onChange={(e) =>
                  setTaxRegistrationNumber(e.target.value.toUpperCase())
                }
                placeholder="e.g. 29AABCU9603R1ZM"
                disabled={!isOwner}
                maxLength={32}
                className="font-mono uppercase"
              />
            </Field>
            <Field label="Legal Entity Name">
              <Input
                value={taxLegalName}
                onChange={(e) => setTaxLegalName(e.target.value)}
                placeholder="Registered company or owner legal name"
                disabled={!isOwner}
                maxLength={255}
              />
            </Field>
            <Field label="Registered State / Region">
              <Input
                value={taxStateName}
                onChange={(e) => setTaxStateName(e.target.value)}
                placeholder="Used to split intra-state vs. inter-state tax"
                disabled={!isOwner}
                maxLength={64}
              />
            </Field>
            <Field label="Registered Tax Address">
              <Input
                value={taxAddress}
                onChange={(e) => setTaxAddress(e.target.value)}
                placeholder="Registered billing address"
                disabled={!isOwner}
                maxLength={1000}
              />
            </Field>
          </div>

          {isOwner && (
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                loading={saving}
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save tax profile</span>
              </Button>
            </div>
          )}
        </form>
      )}
    </Card>
  );
}
