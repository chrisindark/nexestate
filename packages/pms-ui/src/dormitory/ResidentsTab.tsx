'use client';

import React, { useState } from 'react';
import { Eye, FolderLock, UserPlus, Users } from 'lucide-react';
import type { DormResident } from '@nexestate/types';
import { createDormResident, revealDormResidentId } from '@nexestate/api-client';
import { RevealIdModal } from '@nexestate/pos-ui';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  Textarea,
  useToast,
} from '@nexestate/ui';

export interface NewResidentModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function NewResidentModal({ open, onClose, onSaved }: NewResidentModalProps) {
  const toast = useToast();
  const [rName, setRName] = useState('');
  const [rPhone, setRPhone] = useState('');
  const [rGuardian, setRGuardian] = useState('');
  const [rIdNumber, setRIdNumber] = useState('');
  const [rAddress, setRAddress] = useState('');
  const [isSavingRes, setIsSavingRes] = useState(false);

  const handleCreateResident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rName.trim()) return;
    setIsSavingRes(true);
    try {
      const created = await createDormResident({
        name: rName.trim(),
        phone: rPhone.trim() || undefined,
        guardianOrOrg: rGuardian.trim() || undefined,
        idProofNumber: rIdNumber.trim() || undefined,
        permanentAddress: rAddress.trim() || undefined,
      });
      toast.success('Resident added', created.name);
      onClose();
      setRName('');
      setRPhone('');
      setRGuardian('');
      setRIdNumber('');
      setRAddress('');
      await onSaved();
    } catch (err: unknown) {
      toast.error('Failed to add resident', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsSavingRes(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add dormitory resident"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="new-dorm-res" variant="primary" loading={isSavingRes}>
            Save resident
          </Button>
        </>
      }
    >
      <form id="new-dorm-res" onSubmit={handleCreateResident} className="space-y-4">
        <Field label="Full name" required>
          <Input value={rName} onChange={(e) => setRName(e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Phone">
            <Input value={rPhone} onChange={(e) => setRPhone(e.target.value)} placeholder="+91..." />
          </Field>
          <Field label="College / Employer / Guardian">
            <Input value={rGuardian} onChange={(e) => setRGuardian(e.target.value)} />
          </Field>
        </div>
        <Field label="ID Proof Number">
          <Input value={rIdNumber} onChange={(e) => setRIdNumber(e.target.value)} />
        </Field>
        <Field label="Permanent address">
          <Textarea value={rAddress} onChange={(e) => setRAddress(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

export interface ResidentsTabProps {
  residents: DormResident[];
  residentSearch: string;
  onResidentSearchChange: (value: string) => void;
  canManageDorm: boolean;
  onAddResident: () => void;
  onOpenDocs: (target: { id: string; name: string }) => void;
}

export function ResidentsTab({
  residents,
  residentSearch,
  onResidentSearchChange,
  canManageDorm,
  onAddResident,
  onOpenDocs,
}: ResidentsTabProps) {
  const [revealResidentTarget, setRevealResidentTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  return (
    <div className="space-y-4">
      <Input
        value={residentSearch}
        onChange={(e) => onResidentSearchChange(e.target.value)}
        placeholder="Search resident by name, phone, or ID..."
        className="max-w-sm"
      />
      {residents.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No residents recorded yet"
          description="Add a resident profile to allocate dormitory beds and collect fees."
          primaryAction={
            <Button variant="primary" size="lg" onClick={onAddResident}>
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>Add first resident</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {residents.map((r) => (
            <Card key={r.id} padding="md" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-100">{r.name}</span>
                <Badge variant={r.activeBedIdentifier ? 'success' : 'neutral'}>
                  {r.activeBedIdentifier || `${r.totalAllocationsCount ?? 0} stays`}
                </Badge>
              </div>
              {r.phone && <div className="text-xs text-zinc-400">{r.phone}</div>}
              {r.guardianOrOrg && (
                <div className="text-xs text-zinc-400">{r.guardianOrOrg}</div>
              )}
              {(r.idProofMasked || r.idProofNumber) && (
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <span className="font-mono">
                    {r.idProofType || 'ID'}: {r.idProofMasked || r.idProofNumber}
                  </span>
                  {canManageDorm && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRevealResidentTarget({ id: r.id, name: r.name })}
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reveal</span>
                    </Button>
                  )}
                </div>
              )}
              <div className="pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenDocs({ id: r.id, name: r.name })}
                >
                  <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>ID documents</span>
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <RevealIdModal
        open={Boolean(revealResidentTarget)}
        onClose={() => setRevealResidentTarget(null)}
        subjectName={revealResidentTarget?.name ?? ''}
        onReveal={(reason) => revealDormResidentId(revealResidentTarget!.id, reason)}
      />
    </div>
  );
}
