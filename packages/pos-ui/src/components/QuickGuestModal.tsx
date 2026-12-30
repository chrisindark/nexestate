'use client';

import React, { useMemo, useState } from 'react';
import { Camera, Upload } from 'lucide-react';
import type { DocumentCategory, DormResident, LodgeGuest } from '@nexestate/types';
import {
  createDormResident,
  createLodgeGuest,
  uploadVaultFile,
  validateVaultFile,
} from '@nexestate/api-client';
import { Button, Field, Input, Modal, Select, Textarea, useToast } from '@nexestate/ui';
import {
  enqueueDormResident,
  enqueueLodgeGuest,
  isLikelyNetworkError,
} from '../lib/offline-hospitality';

const ID_TYPE_OPTIONS = [
  'Aadhaar (Masked / VID)',
  'PAN',
  'Passport',
  'Driving License',
  'Voter ID',
  'Other',
];

export interface QuickGuestModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'lodge' | 'dormitory';
  existingRecords?: Array<{ id: string; name: string; phone?: string | null }>;
  onCreated: (
    record: LodgeGuest | DormResident,
    meta: { offlineQueued: boolean; localId?: string },
  ) => void;
}

export function QuickGuestModal({
  open,
  onClose,
  mode,
  existingRecords = [],
  onCreated,
}: QuickGuestModalProps) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [idProofType, setIdProofType] = useState('Aadhaar (Masked / VID)');
  const [idProofNumber, setIdProofNumber] = useState('');
  const [address, setAddress] = useState('');
  const [idFile, setIdFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const duplicateByPhone = useMemo(() => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) return null;
    return (
      existingRecords.find((r) => {
        const rd = (r.phone ?? '').replace(/\D/g, '');
        return rd.length >= 7 && rd.endsWith(digits.slice(-10));
      }) ?? null
    );
  }, [existingRecords, phone]);

  const reset = () => {
    setName('');
    setPhone('');
    setEmail('');
    setIdProofType('Aadhaar (Masked / VID)');
    setIdProofNumber('');
    setAddress('');
    setIdFile(null);
  };

  const uploadIdDoc = async (entityId: string, file: File) => {
    const err = validateVaultFile(file);
    if (err) {
      toast.error('ID document skipped', err);
      return;
    }
    const category: DocumentCategory =
      idProofType.toLowerCase().includes('passport')
        ? 'passport_visa'
        : idProofType.toLowerCase().includes('pan')
          ? 'pan_kyc'
          : mode === 'lodge'
            ? 'form_c_id'
            : 'aadhaar_kyc';
    await uploadVaultFile({
      file,
      entityType: mode === 'lodge' ? 'lodge_guest_id' : 'dorm_resident_id',
      entityId,
      category,
      title: `${name.trim()} — ${idProofType}`,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? `idem-${mode === 'lodge' ? 'lgst' : 'dres'}-${crypto.randomUUID().slice(0, 12)}`
          : undefined;

      if (mode === 'lodge') {
        const payload = {
          name: name.trim(),
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          idProofType: idProofType.trim() || undefined,
          idProofNumber: idProofNumber.trim() || undefined,
          address: address.trim() || undefined,
          clientIdempotencyKey: idempotencyKey,
        };
        try {
          const created = await createLodgeGuest(payload);
          if (idFile) {
            await uploadIdDoc(created.id, idFile).catch((err: unknown) => {
              toast.error(
                'Guest saved, ID upload failed',
                err instanceof Error ? err.message : 'Upload from Guest IDs later.',
              );
            });
          }
          toast.success('Guest added & encrypted', created.name);
          onCreated(created, { offlineQueued: false });
          reset();
          onClose();
        } catch (err: unknown) {
          if (isLikelyNetworkError(err)) {
            const queued = await enqueueLodgeGuest(payload);
            const placeholder: LodgeGuest = {
              id: queued.localGuestId,
              organizationId: '',
              name: payload.name,
              phone: payload.phone ?? null,
              email: payload.email ?? null,
              idProofType: payload.idProofType ?? null,
              idProofMasked: payload.idProofNumber
                ? `••••${payload.idProofNumber.slice(-4)}`
                : null,
              hasIdProof: Boolean(payload.idProofNumber),
              status: 'active',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            toast.success(
              'Guest queued offline',
              idFile
                ? 'Guest record will sync when online. The selected ID photo was not saved offline — upload it from Guest IDs later.'
                : 'Will sync securely once connection returns.',
            );
            onCreated(placeholder, {
              offlineQueued: true,
              localId: queued.localGuestId,
            });
            reset();
            onClose();
          } else {
            throw err;
          }
        }
      } else {
        const payload = {
          name: name.trim(),
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          idProofType: idProofType.trim() || undefined,
          idProofNumber: idProofNumber.trim() || undefined,
          permanentAddress: address.trim() || undefined,
          clientIdempotencyKey: idempotencyKey,
        };
        try {
          const created = await createDormResident(payload);
          if (idFile) {
            await uploadIdDoc(created.id, idFile).catch((err: unknown) => {
              toast.error(
                'Resident saved, ID upload failed',
                err instanceof Error ? err.message : 'Upload from Resident IDs later.',
              );
            });
          }
          toast.success('Resident added & encrypted', created.name);
          onCreated(created, { offlineQueued: false });
          reset();
          onClose();
        } catch (err: unknown) {
          if (isLikelyNetworkError(err)) {
            const queued = await enqueueDormResident(payload);
            const placeholder: DormResident = {
              id: queued.localResidentId,
              organizationId: '',
              name: payload.name,
              phone: payload.phone ?? null,
              email: payload.email ?? null,
              idProofType: payload.idProofType ?? null,
              idProofMasked: payload.idProofNumber
                ? `••••${payload.idProofNumber.slice(-4)}`
                : null,
              hasIdProof: Boolean(payload.idProofNumber),
              status: 'active',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            toast.success(
              'Resident queued offline',
              idFile
                ? 'Resident record will sync when online. The selected ID photo was not saved offline — upload it from Resident IDs later.'
                : 'Will sync securely once connection returns.',
            );
            onCreated(placeholder, {
              offlineQueued: true,
              localId: queued.localResidentId,
            });
            reset();
            onClose();
          } else {
            throw err;
          }
        }
      }
    } catch (err: unknown) {
      toast.error(
        `Failed to add ${mode === 'lodge' ? 'guest' : 'resident'}`,
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={mode === 'lodge' ? 'Quick-add lodge guest' : 'Quick-add dormitory resident'}
      description="ID numbers are encrypted with AES-256-GCM at rest and displayed masked. Uploaded scans go straight to the private Document Vault."
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="quick-guest-form"
            variant="primary"
            loading={saving}
          >
            Save &amp; select
          </Button>
        </>
      }
    >
      <form id="quick-guest-form" onSubmit={handleSubmit} className="space-y-3.5">
        <Field label="Full name" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Guest / resident full name"
            required
          />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Field label="Phone">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91..."
              />
            </Field>
            {duplicateByPhone && (
              <p className="text-[11px] text-amber-300 mt-1">
                Matches existing profile: {duplicateByPhone.name} ({duplicateByPhone.phone})
              </p>
            )}
          </div>
          <Field label="Email">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Optional"
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="ID proof type">
            <Select
              value={idProofType}
              onChange={(e) => setIdProofType(e.target.value)}
            >
              {ID_TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="ID number"
            hint="Prefer Masked Aadhaar / VID where accepted. Encrypted at rest."
          >
            <Input
              value={idProofNumber}
              onChange={(e) => setIdProofNumber(e.target.value)}
              placeholder="Auto-masked after save"
              autoComplete="off"
            />
          </Field>
        </div>
        <Field label="Address (optional)">
          <Textarea
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            rows={2}
          />
        </Field>
        <Field
          label="ID photo / PDF (optional)"
          hint="Capture directly with camera on mobile/tablet or attach a PDF/image."
        >
          <label className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950 px-3 py-2.5 text-xs text-zinc-300 hover:border-emerald-500/50 cursor-pointer">
            <span className="flex items-center gap-2 truncate">
              {idFile ? (
                <Upload className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <Camera className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {idFile ? idFile.name : 'Tap to capture ID photo or choose file'}
              </span>
            </span>
            <input
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              className="hidden"
              onChange={(e) => setIdFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </Field>
      </form>
    </Modal>
  );
}
