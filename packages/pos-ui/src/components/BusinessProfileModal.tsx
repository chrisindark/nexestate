'use client';

import React, { useEffect, useState } from 'react';
import { Store } from 'lucide-react';
import type { Business, BusinessType } from '@nexestate/types';
import { createBusiness, updateBusiness } from '@nexestate/api-client';
import { Button, Field, Input, Modal, Select, useToast } from '@nexestate/ui';

export interface BusinessProfileModalProps {
  open: boolean;
  business: Business | null;
  onClose: () => void;
  onSaved: (saved: Business) => void | Promise<void>;
}

const BUSINESS_TYPE_OPTIONS: Array<{ value: BusinessType; label: string }> = [
  { value: 'retail_fmcg', label: 'Retail Store / FMCG' },
  { value: 'food_beverage', label: 'Food & Beverage / Cafe' },
  { value: 'service', label: 'Service / Clinic / Salon' },
  { value: 'lodge', label: 'Lodge / Guesthouse' },
  { value: 'dormitory', label: 'Dormitory / Hostel' },
  { value: 'other', label: 'General Commercial' },
];

export function BusinessProfileModal({
  open,
  business,
  onClose,
  onSaved,
}: BusinessProfileModalProps) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('retail_fmcg');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [stateName, setStateName] = useState('');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (business) {
      setName(business.name);
      setBusinessType(business.businessType);
      setContactName(business.contactName ?? '');
      setContactPhone(business.contactPhone ?? '');
      setGstin(business.gstin ?? '');
      setStateName(business.stateName ?? '');
      setAddress(business.address ?? '');
    } else {
      setName('');
      setBusinessType('retail_fmcg');
      setContactName('');
      setContactPhone('');
      setGstin('');
      setStateName('');
      setAddress('');
    }
  }, [open, business]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Shop or business name is required.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        businessType,
        contactName: contactName.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        gstin: gstin.trim().toUpperCase() || undefined,
        stateName: stateName.trim() || undefined,
        address: address.trim() || undefined,
      };
      const saved = business
        ? await updateBusiness(business.id, payload)
        : await createBusiness({ ...payload, status: 'active' });

      toast.success(
        business ? `Updated ${saved.name}` : `Created ${saved.name}`,
        'Tax ID and shop address will appear on new tax invoices and receipts.',
      );
      await onSaved(saved);
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not save shop details. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={business ? `Shop & GST details · ${business.name}` : 'Register standalone shop'}
      description="Shop identity, tax ID, and invoice address live directly on the business—no property setup required."
      size="md"
      footer={
        <>
          <Button variant="secondary" size="md" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="pos-business-profile-form"
            variant="primary"
            size="md"
            loading={submitting}
          >
            <Store className="w-4 h-4" aria-hidden="true" />
            <span>{business ? 'Save shop details' : 'Create shop'}</span>
          </Button>
        </>
      }
    >
      <form id="pos-business-profile-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Shop / Business Name" required>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Corner Supermart"
              maxLength={255}
              required
            />
          </Field>

          <Field label="Category" required>
            <Select
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value as BusinessType)}
            >
              {BUSINESS_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Manager / Contact Name">
            <Input
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="e.g. Suresh Nair"
              maxLength={128}
            />
          </Field>

          <Field label="Shop Phone">
            <Input
              type="tel"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="e.g. +91 98450 11223"
              className="font-mono tabular-nums"
              maxLength={32}
            />
          </Field>
        </div>

        <div className="pt-3 border-t border-zinc-800 space-y-3">
          <div>
            <p className="text-xs font-semibold text-zinc-200">Self-contained GST &amp; address</p>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Printed on every B2C GST tax invoice and 80mm sales receipt.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Tax ID (GSTIN)" hint="Optional 15-character business tax ID">
              <Input
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="e.g. 29AABCU9603R1ZM"
                className="font-mono uppercase"
                maxLength={15}
              />
            </Field>

            <Field label="State (Place of Supply)">
              <Input
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="e.g. Karnataka"
                maxLength={64}
              />
            </Field>
          </div>

          <Field label="Registered Shop Address">
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Door no, street, locality, city, postal code"
              maxLength={500}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
